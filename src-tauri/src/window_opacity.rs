use gtk::{
    cairo, gdk, glib,
    prelude::{
        Cast, CastNone, DisplayExtManual, GtkWindowExt, ObjectExt, StyleContextExt, WidgetExt,
    },
};
use tauri::{Emitter, Window};

pub fn setup(window: &Window, gtk: &gtk::ApplicationWindow) {
    // Keep the title and system buttons on the same surface even when the
    // window manager would normally draw the frame outside GTK.
    if gtk.is_decorated() && gtk.titlebar().is_none() {
        let header = gtk::HeaderBar::builder()
            .title(gtk.title().unwrap_or_default())
            .has_subtitle(false)
            .show_close_button(true)
            .visible(true)
            .build();
        header.style_context().add_class("default-decoration");
        gtk.set_titlebar(Some(&header));
    }

    gtk.connect_grab_notify(follow_dropdown);
    if let Some(screen) = WidgetExt::screen(gtk).filter(|s| s.display().backend().is_x11()) {
        let target = window.clone();
        screen.connect_composited_changed(move |_| {
            let _ = target.emit("window-compositing-changed", ());
        });
    }
}

// WebKit opens <select> lists in separate GTK windows. A grab can also
// belong to the tray menu, which must keep its own appearance.
fn follow_dropdown(main: &gtk::ApplicationWindow, was_grabbed: bool) {
    if main.opacity() == 1.0 {
        return;
    }
    if was_grabbed {
        // The popup may already have lost its transient parent on dismissal.
        main.queue_draw();
        return;
    }
    let Some(popup) = gtk::grab_get_current().and_downcast::<gtk::Window>() else {
        return;
    };
    if popup.type_hint() != gdk::WindowTypeHint::Combo
        || popup.transient_for().as_ref() != Some(main.upcast_ref())
    {
        return;
    }
    popup.set_opacity(main.opacity());

    // Remove the pixels behind the list after GTK paints the main window.
    // Otherwise the two translucent surfaces stack and text shows through.
    main.connect_closure(
        "draw",
        true,
        glib::closure_local!(@watch popup => move |main: &gtk::ApplicationWindow, cr: &cairo::Context| -> bool {
            if popup.is_mapped() && main.opacity() < 1.0 {
                clear_behind_dropdown(main, popup, cr);
            }
            false
        }),
    );
    popup.connect_map(redraw_parent);
    popup.connect_unmap(redraw_parent);
    popup.connect_configure_event(|popup, _| {
        redraw_parent(popup);
        false
    });
}

fn clear_behind_dropdown(main: &gtk::ApplicationWindow, popup: &gtk::Window, cr: &cairo::Context) {
    let (Some(base), Some(list)) = (main.window(), popup.window()) else {
        return;
    };
    let (_, x, y) = base.origin();
    let (_, left, top) = list.origin();
    // Wayland can report the parent origin before it has positioned the
    // popup, or when it declines to show a keyboard-triggered popup.
    if (left, top) == (x, y) {
        return;
    }
    cr.set_operator(cairo::Operator::Clear);
    cr.rectangle(
        (left - x) as f64,
        (top - y) as f64,
        list.width() as f64,
        list.height() as f64,
    );
    let _ = cr.fill();
}

fn redraw_parent(popup: &gtk::Window) {
    if let Some(parent) = popup.transient_for() {
        parent.queue_draw();
    }
}

fn can_composite(screen: &gdk::Screen) -> bool {
    // GTK may be using XWayland even in a Wayland session.
    !screen.display().backend().is_x11()
        || (screen.is_composited() && screen.rgba_visual().is_some())
}

fn window_alpha(percent: u8, supported: bool) -> f64 {
    if supported && (30..=100).contains(&percent) {
        f64::from(percent) / 100.0
    } else {
        1.0
    }
}

#[tauri::command]
pub fn set_window_opacity(window: Window, percent: u8) -> tauri::Result<bool> {
    let gtk = window.gtk_window()?;
    let supported = WidgetExt::screen(&gtk).as_ref().is_none_or(can_composite);
    gtk.set_opacity(window_alpha(percent, supported));
    Ok(supported)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opacity_applies_to_the_window_only_in_the_supported_range() {
        assert_eq!(window_alpha(30, true), 0.3);
        assert_eq!(window_alpha(81, true), 0.81);
        assert_eq!(window_alpha(100, true), 1.0);
        assert_eq!(window_alpha(29, true), 1.0);
        assert_eq!(window_alpha(101, true), 1.0);
        assert_eq!(window_alpha(30, false), 1.0);
    }
}
