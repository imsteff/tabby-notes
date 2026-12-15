mod images;
mod notes;
mod reminders;
mod tray;
mod windows;

use tauri::RunEvent;
use tauri_plugin_global_shortcut::{Code, Modifiers, ShortcutState};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::later(app, windows::open_hub);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_shortcuts(["ctrl+alt+n", "ctrl+alt+v", "ctrl+alt+f"])
                .expect("valid shortcuts")
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let mods = Modifiers::CONTROL | Modifiers::ALT;
                    if shortcut.matches(mods, Code::KeyN) {
                        windows::later(app, windows::new_note_at_cursor);
                    } else if shortcut.matches(mods, Code::KeyV) {
                        windows::later(app, windows::new_note_from_clipboard);
                    } else if shortcut.matches(mods, Code::KeyF) {
                        windows::later(app, windows::open_hub);
                    }
                })
                .build(),
        )
        .manage(notes::Store::default())
        .setup(|app| {
            let handle = app.handle().clone();
            notes::load(&handle)?;
            tray::build(&handle)?;
            windows::open_all(&handle)?;
            reminders::start(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notes::get_note,
            notes::list_notes,
            notes::save_note,
            notes::delete_note,
            notes::restore_note,
            notes::purge_note,
            notes::empty_trash,
            images::add_image,
            images::add_image_file,
            images::read_image,
            images::remove_image,
            windows::new_note,
            windows::focus_note,
            tray::get_autostart,
            tray::set_autostart
        ])
        .build(tauri::generate_context!())
        .expect("error while building Tabby")
        .run(|_app, event| {
            if let RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
