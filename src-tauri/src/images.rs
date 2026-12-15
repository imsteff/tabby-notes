use std::fs;
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

use crate::notes::{self, Note};

const MAX: u64 = 20 * 1024 * 1024;

pub fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("images");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn kind(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if b.starts_with(b"\xff\xd8\xff") {
        Some("jpg")
    } else if b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a") {
        Some("gif")
    } else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("webp")
    } else if b.starts_with(b"BM") {
        Some("bmp")
    } else {
        None
    }
}

fn valid(name: &str) -> bool {
    let mut parts = name.splitn(2, '.');
    let stem = parts.next().unwrap_or("");
    let ext = parts.next().unwrap_or("");
    uuid::Uuid::parse_str(stem).is_ok() && matches!(ext, "png" | "jpg" | "gif" | "webp" | "bmp")
}

fn store(app: &AppHandle, id: &str, bytes: &[u8]) -> Result<Note, String> {
    if bytes.len() as u64 > MAX {
        return Err("image is larger than 20 MB".into());
    }
    let ext = kind(bytes).ok_or("not a supported image")?;
    notes::get(app, id).ok_or("note not found")?;
    let name = format!("{}.{ext}", uuid::Uuid::new_v4());
    fs::write(dir(app)?.join(&name), bytes).map_err(|e| e.to_string())?;
    notes::update(app, id, |n| {
        n.images.push(name);
        n.updated_at = notes::now();
    })
}

pub fn delete_files(app: &AppHandle, names: &[String]) {
    if let Ok(d) = dir(app) {
        for name in names.iter().filter(|n| valid(n)) {
            let _ = fs::remove_file(d.join(name));
        }
    }
}

#[tauri::command]
pub async fn add_image(app: AppHandle, request: Request<'_>) -> Result<Note, String> {
    let id = request
        .headers()
        .get("x-note")
        .and_then(|v| v.to_str().ok())
        .ok_or("missing note id")?
        .to_string();
    match request.body() {
        InvokeBody::Raw(bytes) => store(&app, &id, bytes),
        _ => Err("expected image bytes".into()),
    }
}

#[tauri::command]
pub async fn add_image_file(app: AppHandle, id: String, path: PathBuf) -> Result<Note, String> {
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX {
        return Err("not an image file under 20 MB".into());
    }
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    store(&app, &id, &bytes)
}

#[tauri::command]
pub async fn read_image(app: AppHandle, name: String) -> Result<Response, String> {
    if !valid(&name) {
        return Err("bad image name".into());
    }
    let bytes = fs::read(dir(&app)?.join(&name)).map_err(|e| e.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn remove_image(app: AppHandle, id: String, name: String) -> Result<Note, String> {
    let note = notes::update(&app, &id, |n| {
        n.images.retain(|i| i != &name);
        n.updated_at = notes::now();
    })?;
    delete_files(&app, &[name]);
    Ok(note)
}
