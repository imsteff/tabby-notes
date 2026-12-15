use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

use crate::{images, windows};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    #[serde(default)]
    pub body: String,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default)]
    pub emoji: String,
    #[serde(default)]
    pub images: Vec<String>,
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    #[serde(default)]
    pub docked: Option<String>,
    #[serde(default)]
    pub dock_y: i32,
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default)]
    pub rolled: bool,
    #[serde(default)]
    pub reminders: Vec<i64>,
    #[serde(default)]
    pub fired: Vec<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub deleted_at: Option<i64>,
}

fn default_color() -> String {
    "butter".into()
}

fn default_theme() -> String {
    "classic".into()
}

#[derive(Default)]
pub struct Store(pub Mutex<HashMap<String, Note>>);

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn title(note: &Note) -> String {
    let line = note
        .body
        .lines()
        .filter(|l| !l.starts_with("![](tabby:"))
        .map(|l| l.trim_start_matches("[ ] ").trim_start_matches("[x] ").trim())
        .find(|l| !l.is_empty())
        .unwrap_or("Untitled note");
    line.chars().take(80).collect()
}

fn dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    let d = app.path().app_data_dir()?.join("notes");
    fs::create_dir_all(&d)?;
    Ok(d)
}

pub fn load(app: &AppHandle) -> tauri::Result<()> {
    let mut map = HashMap::new();
    for entry in fs::read_dir(dir(app)?)? {
        let path = entry?.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(text) = fs::read_to_string(&path) {
            if let Ok(note) = serde_json::from_str::<Note>(&text) {
                map.insert(note.id.clone(), note);
            }
        }
    }
    *app.state::<Store>().0.lock().unwrap() = map;
    Ok(())
}

fn write(app: &AppHandle, note: &Note) -> tauri::Result<()> {
    let path = dir(app)?.join(format!("{}.json", note.id));
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(note)?)?;
    fs::rename(tmp, path)?;
    Ok(())
}

pub fn put(app: &AppHandle, note: Note) -> Result<(), String> {
    {
        let store = app.state::<Store>();
        let mut map = store.0.lock().unwrap();
        write(app, &note).map_err(|e| e.to_string())?;
        map.insert(note.id.clone(), note);
    }
    let _ = app.emit("notes-changed", ());
    Ok(())
}

pub fn update(app: &AppHandle, id: &str, f: impl FnOnce(&mut Note)) -> Result<Note, String> {
    let note = {
        let store = app.state::<Store>();
        let mut map = store.0.lock().unwrap();
        let mut note = map.get(id).cloned().ok_or("note not found")?;
        f(&mut note);
        write(app, &note).map_err(|e| e.to_string())?;
        map.insert(note.id.clone(), note.clone());
        note
    };
    let _ = app.emit("notes-changed", ());
    Ok(note)
}

pub fn get(app: &AppHandle, id: &str) -> Option<Note> {
    app.state::<Store>().0.lock().unwrap().get(id).cloned()
}

pub fn all(app: &AppHandle) -> Vec<Note> {
    let mut list: Vec<Note> = app
        .state::<Store>()
        .0
        .lock()
        .unwrap()
        .values()
        .cloned()
        .collect();
    list.sort_by_key(|n| n.created_at);
    list
}

pub fn create(app: &AppHandle, body: &str, x: i32, y: i32, w: u32, h: u32) -> Result<Note, String> {
    let t = now();
    let note = Note {
        id: uuid::Uuid::new_v4().to_string(),
        body: body.into(),
        color: default_color(),
        theme: default_theme(),
        emoji: String::new(),
        images: Vec::new(),
        x,
        y,
        w,
        h,
        docked: None,
        dock_y: y,
        always_on_top: false,
        rolled: false,
        reminders: Vec::new(),
        fired: Vec::new(),
        created_at: t,
        updated_at: t,
        deleted_at: None,
    };
    put(app, note.clone())?;
    Ok(note)
}

fn remove(app: &AppHandle, id: &str) -> Result<(), String> {
    let path = dir(app).map_err(|e| e.to_string())?.join(format!("{id}.json"));
    let store = app.state::<Store>();
    let mut map = store.0.lock().unwrap();
    if path.exists() {
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    if let Some(note) = map.remove(id) {
        images::delete_files(app, &note.images);
    }
    Ok(())
}

pub fn restore_last(app: &AppHandle) {
    let last = all(app)
        .into_iter()
        .filter(|n| n.deleted_at.is_some())
        .max_by_key(|n| n.deleted_at);
    if let Some(note) = last {
        if let Ok(note) = update(app, &note.id, |n| n.deleted_at = None) {
            let _ = windows::open(app, &note);
        }
    }
}

#[tauri::command]
pub fn get_note(app: AppHandle, id: String) -> Result<Note, String> {
    get(&app, &id).ok_or_else(|| "note not found".into())
}

#[tauri::command]
pub fn list_notes(app: AppHandle) -> Vec<Note> {
    all(&app)
}

#[tauri::command]
pub fn save_note(app: AppHandle, note: Note) -> Result<(), String> {
    let id = note.id.clone();
    update(&app, &id, move |old| {
        let fired = std::mem::take(&mut old.fired);
        let deleted_at = old.deleted_at;
        let images = std::mem::take(&mut old.images);
        *old = note;
        old.fired = fired;
        old.images = images;
        old.deleted_at = deleted_at;
        old.updated_at = now();
    })
    .map(|_| ())
}

#[tauri::command]
pub async fn delete_note(app: AppHandle, id: String) -> Result<(), String> {
    let note = get(&app, &id).ok_or("note not found")?;
    if note.body.trim().is_empty() && note.images.is_empty() {
        windows::close(&app, &id);
        remove(&app, &id)?;
        let _ = app.emit("notes-changed", ());
        return Ok(());
    }
    update(&app, &id, |n| n.deleted_at = Some(now()))?;
    windows::close(&app, &id);
    Ok(())
}

#[tauri::command]
pub async fn restore_note(app: AppHandle, id: String) -> Result<(), String> {
    let note = update(&app, &id, |n| n.deleted_at = None)?;
    windows::open(&app, &note).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn purge_note(app: AppHandle, id: String) -> Result<(), String> {
    windows::close(&app, &id);
    remove(&app, &id)?;
    let _ = app.emit("notes-changed", ());
    Ok(())
}

#[tauri::command]
pub fn empty_trash(app: AppHandle) -> Result<(), String> {
    for note in all(&app).into_iter().filter(|n| n.deleted_at.is_some()) {
        remove(&app, &note.id)?;
    }
    let _ = app.emit("notes-changed", ());
    Ok(())
}
