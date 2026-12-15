use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

use crate::{notes, windows};

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let new_note = MenuItem::with_id(app, "new", "New note\tCtrl+Alt+N", true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Show all notes", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "Hide all notes", true, None::<&str>)?;
    let restore = MenuItem::with_id(app, "restore", "Restore last deleted note", true, None::<&str>)?;
    let enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "Launch at startup", true, enabled, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Tabby", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &new_note,
            &show,
            &hide,
            &restore,
            &PredefinedMenuItem::separator(app)?,
            &autostart,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    TrayIconBuilder::with_id("tabby")
        .icon(app.default_window_icon().cloned().expect("app icon"))
        .tooltip("Tabby")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "new" => windows::new_note_at_cursor(app),
            "show" => windows::show_all(app),
            "hide" => windows::hide_all(app),
            "restore" => notes::restore_last(app),
            "autostart" => {
                let launcher = app.autolaunch();
                if launcher.is_enabled().unwrap_or(false) {
                    let _ = launcher.disable();
                } else {
                    let _ = launcher.enable();
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                windows::show_all(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}
