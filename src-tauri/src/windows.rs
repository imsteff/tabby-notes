use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

use crate::notes::{self, Note};

const WELCOME: &str = "Welcome to Tabby\n[ ] Drag me to the left or right edge of your screen\n[ ] Press Ctrl+Enter to turn a line into a task\n[ ] Type 450 * 1.12 = and press Tab\n\nCtrl+Alt+N opens a new note wherever your mouse is.\nDouble-click the title bar to roll me up.\nTabby lives in your system tray.";

fn label(id: &str) -> String {
    format!("note-{id}")
}

pub fn open(app: &AppHandle, note: &Note) -> tauri::Result<()> {
    let label = label(&note.id);
    if let Some(win) = app.get_webview_window(&label) {
        win.show()?;
        win.set_focus()?;
        return Ok(());
    }
    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title("Tabby")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(note.always_on_top)
        .visible(false)
        .build()?;
    win.set_size(PhysicalSize::new(note.w, note.h))?;
    win.set_position(PhysicalPosition::new(note.x, note.y))?;
    Ok(())
}

pub fn close(app: &AppHandle, id: &str) {
    if let Some(win) = app.get_webview_window(&label(id)) {
        let _ = win.close();
    }
}

pub fn open_all(app: &AppHandle) -> tauri::Result<()> {
    let live: Vec<Note> = notes::all(app)
        .into_iter()
        .filter(|n| n.deleted_at.is_none())
        .collect();
    if live.is_empty() {
        let (x, y, w, h) = centered(app, 340.0, 320.0);
        let note = notes::create(app, WELCOME, x, y, w, h)
            .map_err(|e| tauri::Error::Io(std::io::Error::other(e)))?;
        return open(app, &note);
    }
    for note in &live {
        open(app, note)?;
    }
    Ok(())
}

pub fn show_all(app: &AppHandle) {
    for (name, win) in app.webview_windows() {
        if name.starts_with("note-") {
            let _ = win.show();
        }
    }
}

pub fn hide_all(app: &AppHandle) {
    for (name, win) in app.webview_windows() {
        if name.starts_with("note-") {
            let _ = win.hide();
        }
    }
}

fn centered(app: &AppHandle, w: f64, h: f64) -> (i32, i32, u32, u32) {
    let mon = app.primary_monitor().ok().flatten();
    let scale = mon.as_ref().map(|m| m.scale_factor()).unwrap_or(1.0);
    let (pw, ph) = ((w * scale) as u32, (h * scale) as u32);
    match mon {
        Some(m) => {
            let a = m.work_area();
            (
                a.position.x + (a.size.width as i32 - pw as i32) / 2,
                a.position.y + (a.size.height as i32 - ph as i32) / 2,
                pw,
                ph,
            )
        }
        None => (120, 120, pw, ph),
    }
}

fn create_near(app: &AppHandle, x: i32, y: i32) -> Result<Note, String> {
    let mon = app
        .monitor_from_point(x as f64, y as f64)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());
    let scale = mon.as_ref().map(|m| m.scale_factor()).unwrap_or(1.0);
    let (w, h) = ((320.0 * scale) as u32, (300.0 * scale) as u32);
    let (mut nx, mut ny) = (x - (w as i32) / 2, y - (18.0 * scale) as i32);
    if let Some(m) = &mon {
        let a = m.work_area();
        nx = nx.clamp(a.position.x, a.position.x + a.size.width as i32 - w as i32);
        ny = ny.clamp(a.position.y, a.position.y + a.size.height as i32 - h as i32);
    }
    let note = notes::create(app, "", nx, ny, w, h)?;
    open(app, &note).map_err(|e| e.to_string())?;
    Ok(note)
}

pub fn new_note_at_cursor(app: &AppHandle) {
    let (x, y) = app
        .cursor_position()
        .map(|p| (p.x as i32, p.y as i32))
        .unwrap_or((200, 200));
    let _ = create_near(app, x, y);
}

#[tauri::command]
pub fn new_note(app: AppHandle, x: Option<i32>, y: Option<i32>) -> Result<Note, String> {
    match (x, y) {
        (Some(x), Some(y)) => create_near(&app, x, y),
        _ => {
            let p = app.cursor_position().map_err(|e| e.to_string())?;
            create_near(&app, p.x as i32, p.y as i32)
        }
    }
}
