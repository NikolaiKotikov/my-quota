use crate::startup_window::StartupVisibility;
use gtk::{
    cairo, gdk,
    prelude::{DisplayExtManual, GtkWindowExt, WidgetExt},
};
use serde::Deserialize;
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    App, AppHandle, Emitter, Manager, State, Wry,
};

const REFRESH_MENU_ID: &str = "refresh-usage";
const CLICK_THROUGH_MENU_ID: &str = "click-through";
const SHOW_MENU_ID: &str = "show";
const QUIT_MENU_ID: &str = "quit";
const USAGE_MENU_ID_PREFIX: &str = "usage-";
const MAX_USAGE_ROWS: usize = 30;
const MAX_ROW_CHARACTERS: usize = 140;

pub struct TrayMenuState {
    menu: Menu<Wry>,
    refresh: MenuItem<Wry>,
    click_through: CheckMenuItem<Wry>,
    restore_window: Arc<Mutex<Option<WindowRestore>>>,
    update_lock: Mutex<()>,
}

#[derive(Debug, PartialEq, Eq)]
struct WindowRestore {
    pinned: bool,
    maximized: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayMenuSnapshot {
    rows: Vec<String>,
    refreshing: bool,
    account_status: AccountStatus,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
enum AccountStatus {
    Loading,
    Ready,
    Partial,
}

impl AccountStatus {
    fn message(&self, empty: bool) -> Option<&'static str> {
        match self {
            Self::Loading => Some("Loading accounts…"),
            Self::Partial => Some("Could not load all accounts · Show Quota"),
            Self::Ready if empty => Some("No connected account usage yet"),
            Self::Ready => None,
        }
    }
}

struct NormalizedRows {
    rows: Vec<String>,
    hidden_count: usize,
}

fn build_menu(app: &AppHandle, window: &gtk::ApplicationWindow) -> tauri::Result<TrayMenuState> {
    let refresh = MenuItem::with_id(app, REFRESH_MENU_ID, "Refresh usage", false, None::<&str>)?;
    let click_through = CheckMenuItem::with_id(
        app,
        CLICK_THROUGH_MENU_ID,
        "Click-through",
        window.display().supports_input_shapes(),
        false,
        None::<&str>,
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &refresh,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::separator(app)?,
            &click_through,
            &MenuItem::with_id(app, SHOW_MENU_ID, "Show Quota", true, None::<&str>)?,
            &MenuItem::with_id(app, QUIT_MENU_ID, "Quit Quota", true, None::<&str>)?,
        ],
    )?;
    let state = TrayMenuState {
        menu,
        refresh,
        click_through,
        restore_window: Arc::default(),
        update_lock: Mutex::new(()),
    };
    update_usage(
        app,
        &state,
        &TrayMenuSnapshot {
            rows: Vec::new(),
            refreshing: false,
            account_status: AccountStatus::Loading,
        },
    )?;

    // Hiding the window can reset its stacking order and input region.
    let toggle = state.click_through.clone();
    let restore = state.restore_window.clone();
    let reapply = move |window: &gtk::ApplicationWindow| {
        if matches!(toggle.is_checked(), Ok(true)) {
            pin_window(window, &restore);
            set_input_passthrough(window, true);
        }
    };
    window.connect_map(reapply.clone());
    // GTK can report maximization only after a hidden window reappears.
    if window.display().backend().is_x11() && crate::is_gnome() {
        window.connect_is_maximized_notify(move |window| {
            if window.is_maximized() {
                reapply(window);
            }
        });
    }
    Ok(state)
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    let main = app
        .get_webview_window("main")
        .ok_or(tauri::Error::WindowNotFound)?;
    let state = build_menu(app.handle(), &main.gtk_window()?)?;
    TrayIconBuilder::with_id("quota-main")
        .icon(tauri::include_image!("icons/tray.png"))
        .menu(&state.menu)
        .tooltip("Quota")
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            REFRESH_MENU_ID => {
                let _ = app.emit("tray-refresh-requested", ());
            }
            CLICK_THROUGH_MENU_ID => {
                let state = app.state::<TrayMenuState>();
                if let Ok(window) = main.gtk_window() {
                    apply_click_through(&window, &state);
                } else if let Ok(enabled) = state.click_through.is_checked() {
                    let _ = state.click_through.set_checked(!enabled);
                }
            }
            SHOW_MENU_ID => show_main_window(app),
            QUIT_MENU_ID if !crate::builds::switching() => app.exit(0),
            id if id.starts_with(USAGE_MENU_ID_PREFIX) => show_main_window(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;
    app.manage(state);

    Ok(())
}

#[tauri::command]
pub fn update_tray_menu(
    app: AppHandle,
    state: State<'_, TrayMenuState>,
    snapshot: TrayMenuSnapshot,
) -> Result<(), String> {
    let _guard = state
        .update_lock
        .lock()
        .map_err(|_| "Tray menu update lock is unavailable.".to_string())?;

    update_usage(&app, &state, &snapshot).map_err(|error| error.to_string())
}

fn is_pinned_on_x11(window: &gtk::ApplicationWindow) -> bool {
    let Some(surface) = window.window() else {
        return false;
    };
    // Mutter can set _NET_WM_STATE_ABOVE without updating GDK's ABOVE flag.
    // GDK translates the 32-bit X11 atoms to native pointer-sized GdkAtoms.
    let above = gdk::Atom::intern("_NET_WM_STATE_ABOVE")
        .value()
        .to_ne_bytes();
    gdk::property_get(
        &surface,
        &gdk::Atom::intern("_NET_WM_STATE"),
        &gdk::SELECTION_TYPE_ATOM,
        0,
        4096,
        0,
    )
    .is_some_and(|(_, _, bytes)| bytes.chunks_exact(above.len()).any(|atom| atom == above))
}

fn pin_window(window: &gtk::ApplicationWindow, restore: &Mutex<Option<WindowRestore>>) {
    if !window.display().backend().is_x11() {
        return;
    }
    let unmaximize = window.is_maximized() && crate::is_gnome();
    {
        // On remap, don't mistake our own pin for a manual one.
        let mut restore = restore.lock().unwrap();
        let previous = restore.get_or_insert_with(|| WindowRestore {
            pinned: is_pinned_on_x11(window),
            maximized: false,
        });
        previous.maximized |= unmaximize;
    }
    // Mutter accepts ABOVE on a maximized window but still allows it
    // to fall behind other windows. Request ABOVE again after unmaximizing.
    if unmaximize {
        window.set_keep_above(false);
        window.unmaximize();
    }
    window.set_keep_above(true);
}

fn apply_click_through(window: &gtk::ApplicationWindow, state: &TrayMenuState) {
    let Ok(enabled) = state.click_through.is_checked() else {
        return;
    };
    if enabled {
        pin_window(window, &state.restore_window);
    } else {
        let previous = state.restore_window.lock().unwrap().take();
        if let Some(previous) = previous {
            // GTK may have cleared a manual pin while the window was hidden.
            window.set_keep_above(previous.pinned);
            if previous.maximized {
                window.maximize();
            }
        }
    }
    set_input_passthrough(window, enabled);
}

fn set_input_passthrough(window: &gtk::ApplicationWindow, enabled: bool) {
    // GTK intersects this region with the frame, including the title bar.
    // Removing it restores GTK's normal input area, excluding drop shadows.
    window.input_shape_combine_region(enabled.then(cairo::Region::create).as_ref());
    window.set_accept_focus(!enabled);
    window.set_focus_on_map(!enabled);
    // Wayland commits the input region on the next frame. Request one even when idle.
    window.queue_draw();
}

pub(crate) fn show_main_window(app: &AppHandle) {
    let visibility = app.state::<Mutex<StartupVisibility>>();
    if !visibility.lock().unwrap().request_show() {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let toggle = &app.state::<TrayMenuState>().click_through;
        if matches!(toggle.is_checked(), Ok(false)) {
            let _ = window.set_focus();
        }
    }
}

fn update_usage(
    app: &AppHandle,
    state: &TrayMenuState,
    snapshot: &TrayMenuSnapshot,
) -> tauri::Result<()> {
    state.refresh.set_text(if snapshot.refreshing {
        "Refreshing usage..."
    } else {
        "Refresh usage"
    })?;
    state
        .refresh
        .set_enabled(!snapshot.refreshing && snapshot.account_status != AccountStatus::Loading)?;

    // Keep the native checkbox attached and usable throughout usage updates.
    for item in state.menu.items()? {
        if item.id().as_ref().starts_with(USAGE_MENU_ID_PREFIX) {
            state.menu.remove(&item)?;
        }
    }
    let mut position = 2; // After Refresh usage and the first separator.
    let mut insert = |id: &str, text: &str| -> tauri::Result<()> {
        let item = MenuItem::with_id(app, id, text, true, None::<&str>)?;
        state.menu.insert(&item, position)?;
        position += 1;
        Ok(())
    };

    let normalized = normalize_rows(&snapshot.rows);
    if let Some(message) = snapshot.account_status.message(normalized.rows.is_empty()) {
        insert("usage-status", message)?;
    }
    if snapshot.account_status != AccountStatus::Loading {
        for (index, text) in normalized.rows.iter().enumerate() {
            insert(&format!("{USAGE_MENU_ID_PREFIX}{index}"), text)?;
        }

        if normalized.hidden_count > 0 {
            insert(
                "usage-more",
                &format!("{} more accounts · Show Quota", normalized.hidden_count),
            )?;
        }
    }

    Ok(())
}

fn normalize_rows(rows: &[String]) -> NormalizedRows {
    let valid_rows: Vec<String> = rows.iter().filter_map(|row| normalize_row(row)).collect();
    let hidden_count = valid_rows.len().saturating_sub(MAX_USAGE_ROWS);

    NormalizedRows {
        rows: valid_rows.into_iter().take(MAX_USAGE_ROWS).collect(),
        hidden_count,
    }
}

fn normalize_row(row: &str) -> Option<String> {
    let compact = row.split_whitespace().collect::<Vec<_>>().join(" ");
    if compact.is_empty() {
        return None;
    }

    let escaped = compact.replace('&', "&&");
    let mut characters = escaped.chars();
    let shortened: String = characters.by_ref().take(MAX_ROW_CHARACTERS).collect();

    if characters.next().is_some() {
        Some(format!("{shortened}..."))
    } else {
        Some(shortened)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a GTK display"]
    fn click_through_survives_usage_updates_and_resets_with_a_new_menu() {
        let app = tauri::Builder::default()
            .any_thread()
            .build(tauri::generate_context!())
            .unwrap();
        let window = gtk::ApplicationWindow::builder().build();
        let state = build_menu(app.handle(), &window).unwrap();
        let x11 = window.display().backend().is_x11();
        assert!(!state.click_through.is_checked().unwrap());
        state.click_through.set_checked(true).unwrap();
        apply_click_through(&window, &state);
        assert_eq!(
            *state.restore_window.lock().unwrap(),
            x11.then_some(WindowRestore {
                pinned: false,
                maximized: false,
            })
        );
        assert!(!window.is_visible());
        assert!(!window.accepts_focus());
        assert!(!window.gets_focus_on_map());

        for account_status in [AccountStatus::Partial, AccountStatus::Ready] {
            let snapshot = TrayMenuSnapshot {
                rows: vec!["Codex".into(), "Cursor".into()],
                refreshing: account_status == AccountStatus::Partial,
                account_status,
            };
            update_usage(app.handle(), &state, &snapshot).unwrap();
            let items = state.menu.items().unwrap();
            let toggle = items[items.len() - 3].as_check_menuitem().unwrap();
            assert_eq!(toggle.id(), state.click_through.id());
            assert!(toggle.is_checked().unwrap());
        }

        let next = build_menu(app.handle(), &gtk::ApplicationWindow::builder().build()).unwrap();
        assert!(!next.click_through.is_checked().unwrap());

        state.click_through.set_checked(false).unwrap();
        apply_click_through(&window, &state);
        assert!(state.restore_window.lock().unwrap().is_none());
        assert!(!window.is_visible());
        assert!(window.accepts_focus());
        assert!(window.gets_focus_on_map());

        if x11 {
            check_manual_pin_is_preserved(&window, &state);
        }
    }

    fn check_manual_pin_is_preserved(window: &gtk::ApplicationWindow, state: &TrayMenuState) {
        // Model the window manager's state without requiring a running WM.
        window.realize();
        gdk::property_change(
            &window.window().unwrap(),
            &gdk::Atom::intern("_NET_WM_STATE"),
            &gdk::SELECTION_TYPE_ATOM,
            32,
            gdk::PropMode::Replace,
            gdk::ChangeData::ULongs(&[
                gdk::Atom::intern("_NET_WM_STATE_STICKY").value() as _,
                gdk::Atom::intern("_NET_WM_STATE_ABOVE").value() as _,
            ]),
        );
        assert!(is_pinned_on_x11(window));
        for enabled in [true, false] {
            state.click_through.set_checked(enabled).unwrap();
            apply_click_through(window, state);
            assert_eq!(
                *state.restore_window.lock().unwrap(),
                enabled.then_some(WindowRestore {
                    pinned: true,
                    maximized: false,
                })
            );
            assert!(is_pinned_on_x11(window));
        }
    }

    #[test]
    fn only_an_empty_completed_load_shows_the_empty_message() {
        assert_eq!(
            AccountStatus::Loading.message(true),
            Some("Loading accounts…")
        );
        for empty in [true, false] {
            assert_eq!(
                AccountStatus::Partial.message(empty),
                Some("Could not load all accounts · Show Quota")
            );
        }
        assert_eq!(AccountStatus::Ready.message(false), None);
        assert_eq!(
            AccountStatus::Ready.message(true),
            Some("No connected account usage yet")
        );
    }

    #[test]
    fn normalizes_whitespace_and_menu_mnemonics() {
        assert_eq!(
            normalize_row("  Codex & Cursor\n5h 80%  "),
            Some("Codex && Cursor 5h 80%".to_string())
        );
        assert_eq!(normalize_row(" \n\t "), None);
    }

    #[test]
    fn caps_long_rows_without_breaking_unicode() {
        let row = "é".repeat(MAX_ROW_CHARACTERS + 1);
        let normalized = normalize_row(&row).expect("row should remain visible");

        assert_eq!(normalized.chars().count(), MAX_ROW_CHARACTERS + 3);
        assert!(normalized.ends_with("..."));
    }

    #[test]
    fn limits_large_account_lists() {
        let rows: Vec<String> = (0..35).map(|index| format!("Account {index}")).collect();
        let normalized = normalize_rows(&rows);

        assert_eq!(normalized.rows.len(), MAX_USAGE_ROWS);
        assert_eq!(normalized.hidden_count, 5);
    }
}
