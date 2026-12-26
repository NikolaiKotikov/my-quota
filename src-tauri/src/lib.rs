use std::sync::Mutex;
use tauri::WindowEvent;

mod accounts;
mod autostart;
mod builds;
pub mod chrome;
mod codex;
mod cursor;
pub mod external_open;
mod oauth;
mod refresh_alarm;
mod refresh_http;
mod startup_window;
mod tray;
mod window_opacity;

fn is_gnome() -> bool {
    std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|desktop| {
        desktop
            .split(':')
            .any(|name| name.eq_ignore_ascii_case("GNOME"))
    })
}

pub fn run() {
    if builds::handle_cli() {
        return;
    }
    // GTK 3 ignores keep-above requests on native Wayland. Prefer XWayland
    // on GNOME, keeping GTK's fallback and any explicit GDK_BACKEND choice.
    // This only affects Quota, not browsers or other processes it starts.
    if is_gnome() {
        gtk::gdk::set_allowed_backends("x11,*");
    }

    let launch = autostart::launch_mode(std::env::args_os());
    tauri::Builder::default()
        .manage(refresh_alarm::RefreshAlarm::default())
        .manage(Mutex::new(startup_window::StartupVisibility::new(launch)))
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if autostart::launch_mode(args).is_none() {
                tray::show_main_window(app);
            }
        }))
        .setup(|app| {
            tray::setup(app)?;
            startup_window::setup(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            startup_window::on_window_event(window, event);
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            builds::running_build,
            builds::build_catalog,
            builds::delete_build,
            builds::switch_build,
            refresh_alarm::set_refresh_alarm,
            window_opacity::set_window_opacity,
            autostart::get_autostart_mode,
            autostart::set_autostart_mode,
            startup_window::get_startup_window_size,
            startup_window::set_startup_window_size,
            tray::update_tray_menu,
            chrome::list_chrome_profiles,
            external_open::open_external_url,
            external_open::open_account_url,
            codex::list_codex_accounts,
            codex::import_codex_from_local,
            codex::codex_oauth_login_start,
            codex::codex_oauth_login_complete,
            codex::codex_oauth_login_cancel,
            codex::refresh_codex_account,
            codex::delete_codex_account,
            cursor::list_cursor_accounts,
            cursor::import_cursor_from_local,
            cursor::cursor_oauth_login_start,
            cursor::cursor_oauth_login_complete,
            cursor::cursor_oauth_login_cancel,
            cursor::refresh_cursor_account,
            cursor::delete_cursor_account,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Quota");
}
