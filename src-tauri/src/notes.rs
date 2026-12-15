use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

use crate::windows;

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
    write(app, &note).map_err(|e| e.to_string())?;
    app.state::<Store>()
        .0
        .lock()
        .unwrap()
        .insert(note.id.clone(), note);
    Ok(())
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
        x,
        y,
        w,
        h,
        docked: None,
        dock_y: y,
        always_on_top: false,
        rolled: false,
        created_at: t,
        updated_at: t,
        deleted_at: None,
    };
    put(app, note.clone())?;
    Ok(note)
}

pub fn restore_last(app: &AppHandle) {
    let last = all(app)
        .into_iter()
        .filter(|n| n.deleted_at.is_some())
        .max_by_key(|n| n.deleted_at);
    if let Some(note) = last {
        let _ = restore_note(app.clone(), note.id);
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
pub fn save_note(app: AppHandle, mut note: Note) -> Result<(), String> {
    note.updated_at = now();
    put(&app, note)
}

#[tauri::command]
pub fn delete_note(app: AppHandle, id: String) -> Result<(), String> {
    let mut note = get(&app, &id).ok_or("note not found")?;
    note.deleted_at = Some(now());
    put(&app, note)?;
    windows::close(&app, &id);
    Ok(())
}

#[tauri::command]
pub fn restore_note(app: AppHandle, id: String) -> Result<(), String> {
    let mut note = get(&app, &id).ok_or("note not found")?;
    note.deleted_at = None;
    put(&app, note.clone())?;
    windows::open(&app, &note).map_err(|e| e.to_string())
}
