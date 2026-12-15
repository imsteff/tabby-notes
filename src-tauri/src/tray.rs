use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};
use tauri_plugin_autostart::ManagerExt;

use crate::{notes, windows};

pub struct AutostartItem(pub CheckMenuItem<Wry>);

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let hub = MenuItem::with_id(app, "hub", "Open Tabby\tCtrl+Alt+F", true, None::<&str>)?;
    let new_note = MenuItem::with_id(app, "new", "New note\tCtrl+Alt+N", true, None::<&str>)?;
    let clip = MenuItem::with_id(app, "clip", "New note from clipboard\tCtrl+Alt+V", true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Show all notes", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "Hide all notes", true, None::<&str>)?;
    let restore = MenuItem::with_id(app, "restore", "Restore last deleted note", true, None::<&str>)?;
    let enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "Launch at startup", true, enabled, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Tabby", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &hub,
            &PredefinedMenuItem::separator(app)?,
            &new_note,
            &clip,
            &show,
            &hide,
            &restore,
            &PredefinedMenuItem::separator(app)?,
            &autostart,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    app.manage(AutostartItem(autostart));

    TrayIconBuilder::with_id("tabby")
        .icon(app.default_window_icon().cloned().expect("app icon"))
        .tooltip("Tabby")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "hub" => windows::later(app, windows::open_hub),
            "new" => windows::later(app, windows::new_note_at_cursor),
            "clip" => windows::later(app, windows::new_note_from_clipboard),
            "show" => windows::show_all(app),
            "hide" => windows::hide_all(app),
            "restore" => windows::later(app, notes::restore_last),
            "autostart" => {
                let on = !app.autolaunch().is_enabled().unwrap_or(false);
                let _ = set_autostart(app.clone(), on);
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
                windows::later(tray.app_handle(), windows::open_hub);
            }
        })
        .build(app)?;
    Ok(())
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, on: bool) -> Result<bool, String> {
    let launcher = app.autolaunch();
    let res = if on { launcher.enable() } else { launcher.disable() };
    res.map_err(|e| e.to_string())?;
    let now = launcher.is_enabled().unwrap_or(on);
    let _ = app.state::<AutostartItem>().0.set_checked(now);
    Ok(now)
}
