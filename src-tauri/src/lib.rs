mod notes;
mod tray;
mod windows;

use tauri::RunEvent;
use tauri_plugin_global_shortcut::{Code, Modifiers, ShortcutState};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::show_all(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_shortcuts(["ctrl+alt+n"])
                .expect("valid shortcut")
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed
                        && shortcut.matches(Modifiers::CONTROL | Modifiers::ALT, Code::KeyN)
                    {
                        windows::new_note_at_cursor(app);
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
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notes::get_note,
            notes::list_notes,
            notes::save_note,
            notes::delete_note,
            notes::restore_note,
            windows::new_note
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
