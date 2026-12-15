use std::thread;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::{notes, windows};

pub fn start(app: AppHandle) {
    thread::spawn(move || loop {
        tick(&app);
        thread::sleep(Duration::from_secs(10));
    });
}

fn tick(app: &AppHandle) {
    let t = notes::now();
    for note in notes::all(app) {
        if note.deleted_at.is_some() {
            continue;
        }
        let due: Vec<i64> = note
            .reminders
            .iter()
            .copied()
            .filter(|r| *r <= t && !note.fired.contains(r))
            .collect();
        if due.is_empty() {
            continue;
        }
        let Ok(note) = notes::update(app, &note.id, |n| n.fired.extend(due)) else {
            continue;
        };
        let title = notes::title(&note);
        let id = note.id.clone();
        let _ = app
            .notification()
            .builder()
            .title("Tabby reminder")
            .body(title)
            .show();
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || windows::reveal(&handle, &id));
    }
}
