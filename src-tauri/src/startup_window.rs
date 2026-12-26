use crate::autostart::AutostartMode;
use gtk::prelude::{DisplayExtManual, GtkWindowExt, ObjectExt, WidgetExt};
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path, sync::Mutex};
use tauri::{
    App, Emitter, Listener, LogicalSize, Manager, PhysicalSize, State, Window, WindowEvent,
};

type Size = LogicalSize<u32>;
const FILE_NAME: &str = "startup-window-size.json";
// Only constrain the startup preference. The window manager handles manual resizing.
const MIN_STARTUP_SIZE: Size = Size::new(640, 620);

// Registered before the single-instance plugin starts accepting launches.
// A manual launch or Show Quota can arrive before the first frame is ready.
pub(crate) struct StartupVisibility {
    ready: bool,
    show_requested: bool,
}

impl StartupVisibility {
    pub(crate) fn new(launch: Option<AutostartMode>) -> Self {
        Self {
            ready: false,
            show_requested: launch != Some(AutostartMode::TrayOnly),
        }
    }

    pub(crate) fn request_show(&mut self) -> bool {
        self.show_requested = true;
        self.ready
    }

    fn appearance_ready(&mut self) -> bool {
        self.ready = true;
        self.show_requested
    }
}

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Limits {
    minimum: Size,
    maximum: Size,
    can_use_current_size: bool,
    #[serde(skip)]
    frame: PhysicalSize<u32>,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupWindowSize {
    size: Size,
    default_size: Size,
    limits: Limits,
    #[serde(skip)]
    first_resize: bool,
}

// Editing one dimension must not truncate the other one on a smaller display.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Change {
    Width(f64),
    Height(f64),
    Current,
    Reset,
}

fn read_size(path: &Path) -> Option<Size> {
    let size: Size = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    (size.width > 0 && size.height > 0).then_some(size)
}

fn write_size(path: &Path, size: Option<Size>) -> io::Result<()> {
    let Some(size) = size else {
        return match fs::remove_file(path) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            result => result,
        };
    };

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = path.with_extension(format!("{}.tmp", std::process::id()));
    let result = fs::write(&temp, serde_json::to_vec(&size)?).and_then(|_| fs::rename(&temp, path));
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

fn fit(size: Size, maximum: Size) -> Size {
    Size::new(
        size.width.min(maximum.width),
        size.height.min(maximum.height),
    )
}

fn available_size(work: PhysicalSize<u32>, frame: PhysicalSize<u32>, scale: f64) -> Size {
    // Round down so fractional scaling never pushes an edge off-screen.
    let logical =
        |total: u32, border| ((total.saturating_sub(border) as f64 / scale).floor() as u32).max(1);
    Size::new(
        logical(work.width, frame.width),
        logical(work.height, frame.height),
    )
}

struct Geometry {
    size: Size,
    frame: PhysicalSize<u32>,
}

fn normal_geometry(window: &Window) -> Option<Geometry> {
    // Wayland configure events include the title bar and shadows. GTK reports
    // the size accepted by resize(), and sees fullscreen requests from the WM.
    let (inner, outer, scale) = {
        use gtk::gdk::WindowState;
        let gtk = window.gtk_window().ok()?;
        let gdk = gtk.window()?;
        if gdk
            .state()
            .intersects(WindowState::MAXIMIZED | WindowState::FULLSCREEN)
        {
            return None;
        }
        let (width, height) = gtk.size();
        let rect = gdk.frame_extents();
        let scale = gtk.scale_factor() as f64;
        (
            LogicalSize::new(width, height).to_physical::<u32>(scale),
            LogicalSize::new(rect.width(), rect.height()).to_physical::<u32>(scale),
            scale,
        )
    };
    Some(Geometry {
        size: inner.to_logical(scale),
        frame: PhysicalSize::new(
            outer.width.saturating_sub(inner.width),
            outer.height.saturating_sub(inner.height),
        ),
    })
}

fn limits(window: &Window, normal_frame: PhysicalSize<u32>) -> Limits {
    let geometry = normal_geometry(window);
    let can_use_current_size = geometry.is_some();
    let frame = geometry.map_or(normal_frame, |g| g.frame);
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
        .or_else(|| window.available_monitors().ok()?.into_iter().next());
    let maximum = if let Some(monitor) = monitor {
        available_size(monitor.work_area().size, frame, monitor.scale_factor())
    } else {
        let config = &window.config().app.windows[0];
        Size::new(config.width as u32, config.height as u32)
    };
    Limits {
        minimum: fit(MIN_STARTUP_SIZE, maximum),
        maximum,
        can_use_current_size,
        frame,
    }
}

impl Limits {
    fn clamp(self, size: Size) -> Size {
        Size::new(
            size.width.clamp(self.minimum.width, self.maximum.width),
            size.height.clamp(self.minimum.height, self.maximum.height),
        )
    }

    fn apply(
        self,
        size: Size,
        change: Change,
        current: Option<Size>,
    ) -> Result<Option<Size>, String> {
        let result = match change {
            Change::Reset => return Ok(None),
            Change::Current => self.clamp(
                current
                    .filter(|_| self.can_use_current_size)
                    .ok_or("Restore the window before using its size.")?,
            ),
            Change::Width(width) => Size::new(
                (width.round() as u32).clamp(self.minimum.width, self.maximum.width),
                size.height,
            ),
            Change::Height(height) => Size::new(
                size.width,
                (height.round() as u32).clamp(self.minimum.height, self.maximum.height),
            ),
        };
        Ok(Some(result))
    }
}

pub fn setup(app: &mut App) -> tauri::Result<()> {
    let main = app
        .get_webview_window("main")
        .ok_or(tauri::Error::WindowNotFound)?;
    let window = main.as_ref().window();
    let config = &app.config().app.windows[0];
    let default_size = Size::new(config.width as u32, config.height as u32);
    let size = app
        .path()
        .app_config_dir()
        .ok()
        .and_then(|dir| read_size(&dir.join(FILE_NAME)))
        .unwrap_or(default_size);
    let gtk = window.gtk_window()?;
    crate::window_opacity::setup(&window, &gtk);
    // Realize the native surface to measure GTK decorations while still hidden.
    gtk.realize();
    let limits = limits(&window, PhysicalSize::default());
    app.manage(Mutex::new(StartupWindowSize {
        size,
        default_size,
        limits,
        first_resize: true,
    }));

    // Set the initial size before showing the window. Restoring from the tray
    // simply shows the existing window with its current size.
    let initial = limits.clamp(size);
    if gtk.display().backend().is_wayland() {
        // GNOME can auto-maximize a large resizable window on first map.
        // Keep the requested size until the first native configure event.
        gtk.set_default_size(initial.width as i32, initial.height as i32);
        gtk.set_resizable(false);
    }
    let _ = window.set_size(initial);
    // Keep the window hidden until the theme and native opacity are ready.
    let ready_window = window.clone();
    app.once("first-frame", move |_| {
        if ready_window.is_visible().unwrap_or(false) {
            crate::builds::report_ready();
        }
    });
    app.once("appearance-ready", move |event| {
        if let Ok(color) = serde_json::from_str::<String>(event.payload()) {
            paint_startup_background(main, color);
        }
        let visibility = window.state::<Mutex<StartupVisibility>>();
        let show = visibility.lock().unwrap().appearance_ready();
        if show {
            let _ = window.show();
        }
    });
    Ok(())
}

// GTK can draw the empty WebView several times before WebKit produces its
// first frame. Fill just those draws with the resolved CSS background, then
// disconnect as soon as the page can paint its own background.
fn paint_startup_background(main: tauri::WebviewWindow, color: String) {
    let app = main.app_handle().clone();
    let target = main.clone();
    let _ = main.with_webview(move |webview| {
        let Ok(color) = gtk::gdk::RGBA::parse(&color) else {
            return;
        };
        let handler = webview.inner().connect_draw(move |_, context| {
            context.set_source_rgba(color.red(), color.green(), color.blue(), color.alpha());
            context.set_operator(gtk::cairo::Operator::Source);
            let _ = context.paint();
            gtk::glib::Propagation::Proceed
        });
        app.once("first-frame", move |_| {
            let _ = target.with_webview(move |webview| webview.inner().disconnect(handler));
        });
    });
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if window.label() != "main"
        || !matches!(
            event,
            WindowEvent::Moved(_)
                | WindowEvent::Resized(_)
                | WindowEvent::ScaleFactorChanged { .. }
                | WindowEvent::Focused(true)
        )
    {
        return;
    }
    let Some(state) = window.try_state::<Mutex<StartupWindowSize>>() else {
        return;
    };
    let Ok(previous) = state.lock().map(|s| s.limits) else {
        return;
    };
    let next = limits(window, previous.frame);
    let Ok(mut settings) = state.lock() else {
        return;
    };
    // Some Linux window managers first report the decorations when mapping
    // the window. Only refine the initial fit, never a later manual resize.
    let initial = settings.first_resize;
    if matches!(event, WindowEvent::Resized(_)) {
        settings.first_resize = false;
    }
    settings.limits = next;
    let size = settings.size;
    drop(settings);
    if initial && matches!(event, WindowEvent::Resized(_)) {
        let _ = window.set_resizable(window.config().app.windows[0].resizable);
    }
    if previous == next {
        return;
    }
    if initial && next.can_use_current_size && next.clamp(size) != previous.clamp(size) {
        let _ = window.set_size(next.clamp(size));
    }
    let _ = window.emit("startup-window-limits-changed", next);
}

#[tauri::command]
pub fn get_startup_window_size(
    state: State<'_, Mutex<StartupWindowSize>>,
) -> Result<StartupWindowSize, String> {
    state
        .lock()
        .map(|settings| *settings)
        .map_err(|_| "Could not read startup window size.".into())
}

#[tauri::command]
pub fn set_startup_window_size(
    window: Window,
    state: State<'_, Mutex<StartupWindowSize>>,
    change: Change,
) -> Result<Size, String> {
    let dir = window.path().app_config_dir().map_err(|e| e.to_string())?;
    let current = if matches!(change, Change::Current) {
        normal_geometry(&window).map(|geometry| geometry.size)
    } else {
        None
    };
    let mut settings = state
        .lock()
        .map_err(|_| "Could not access startup window size.")?;
    let saved = settings.limits.apply(settings.size, change, current)?;
    write_size(&dir.join(FILE_NAME), saved).map_err(|e| e.to_string())?;
    settings.size = saved.unwrap_or(settings.default_size);
    Ok(settings.size)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_tray_login_waits_for_an_explicit_show_request() {
        for launch in [None, Some(AutostartMode::TrayAndWindow)] {
            let mut visibility = StartupVisibility::new(launch);
            assert!(visibility.appearance_ready());
            assert!(visibility.request_show());
        }
        let mut hidden = StartupVisibility::new(Some(AutostartMode::TrayOnly));
        assert!(!hidden.appearance_ready());
        assert!(hidden.request_show());
    }

    #[test]
    fn an_early_show_request_waits_for_appearance_and_overrides_tray_only() {
        let mut hidden = StartupVisibility::new(Some(AutostartMode::TrayOnly));
        assert!(!hidden.request_show());
        assert!(hidden.appearance_ready());
        assert!(hidden.request_show());
    }

    fn normal_limits() -> Limits {
        Limits {
            minimum: MIN_STARTUP_SIZE,
            maximum: Size::new(1280, 720),
            can_use_current_size: true,
            frame: PhysicalSize::default(),
        }
    }

    #[test]
    fn main_window_allows_manual_resizing_without_a_configured_minimum() {
        let config: tauri::Config =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let main = &config.app.windows[0];
        assert!(main.resizable);
        assert_eq!((main.min_width, main.min_height), (None, None));
    }

    #[test]
    fn work_area_excludes_the_frame_before_scaling_and_rounds_down() {
        assert_eq!(
            available_size(
                PhysicalSize::new(1937, 1126),
                PhysicalSize::new(16, 45),
                1.5
            ),
            Size::new(1280, 720),
        );
    }

    #[test]
    fn launching_on_a_smaller_screen_does_not_replace_the_preference() {
        let saved = Size::new(1600, 1000);
        let maximum = Size::new(870, 580);
        let small = Limits {
            minimum: fit(normal_limits().minimum, maximum),
            maximum,
            ..normal_limits()
        };
        assert_eq!(small.clamp(saved), maximum);
        assert_eq!(small.clamp(Size::new(360, 300)), Size::new(640, 580));
        assert_eq!(normal_limits().clamp(saved), Size::new(1280, 720));
        let large = Limits {
            maximum: Size::new(1920, 1040),
            ..normal_limits()
        };
        assert_eq!(large.clamp(saved), saved);
    }

    #[test]
    fn an_edit_rounds_and_limits_only_the_requested_axis() {
        let saved = Size::new(1600, 1000);
        let edit = |change| normal_limits().apply(saved, change, None).unwrap().unwrap();
        assert_eq!(edit(Change::Width(-20.0)), Size::new(640, 1000));
        assert_eq!(edit(Change::Width(1001.6)), Size::new(1002, 1000));
        assert_eq!(edit(Change::Height(9999.0)), Size::new(1600, 720));
    }

    #[test]
    fn capture_uses_the_live_logical_size_only_in_normal_window_mode() {
        let saved = Size::new(1180, 834);
        let current = PhysicalSize::new(1500, 975).to_logical(1.5);
        let mut limits = normal_limits();
        assert_eq!(
            limits.apply(saved, Change::Current, Some(current)).unwrap(),
            Some(Size::new(1000, 650))
        );
        limits.can_use_current_size = false;
        assert!(limits.apply(saved, Change::Current, Some(current)).is_err());
        assert_eq!(limits.apply(saved, Change::Reset, None).unwrap(), None);
    }

    #[test]
    fn capturing_a_small_window_raises_only_the_dimensions_below_the_startup_minimum() {
        let saved = Size::new(1180, 834);
        for (current, expected) in [
            (Size::new(500, 700), Size::new(640, 700)),
            (Size::new(900, 400), Size::new(900, 620)),
            (Size::new(360, 300), Size::new(640, 620)),
        ] {
            assert_eq!(
                normal_limits()
                    .apply(saved, Change::Current, Some(current))
                    .unwrap(),
                Some(expected)
            );
        }
    }

    #[test]
    fn invalid_storage_is_ignored_and_reset_removes_the_override() {
        let dir = std::env::temp_dir().join(format!(
            "quota-size-{}-{}",
            std::process::id(),
            rand::random::<u64>()
        ));
        let path = dir.join(FILE_NAME);
        let saved = Size::new(1280, 760);
        assert_eq!(read_size(&path), None);
        write_size(&path, Some(saved)).unwrap();
        assert_eq!(read_size(&path), Some(saved));
        for invalid in [
            "broken",
            "{}",
            r#"{"width":0,"height":834}"#,
            r#"{"width":1100,"height":-1}"#,
        ] {
            fs::write(&path, invalid).unwrap();
            assert_eq!(read_size(&path), None);
        }
        write_size(&path, Some(saved)).unwrap();
        write_size(&path, None).unwrap();
        write_size(&path, None).unwrap();
        assert!(!path.exists());
        fs::remove_dir(dir).unwrap();
    }
}
