# Tabby

Sticky notes for Windows 11 that dock to the edge of your screen.

Drag a note to the left or right edge and it folds into a small tab. Click the tab to open it again. Notes live in the system tray, not the taskbar, and every note is its own frameless window.

## Features (v0.2)

- Edge docking: drag to an edge to fold a note into a tab, drag the tab up or down, click to open
- Checklists: Ctrl+Enter turns a line into a task, Enter continues the list, click the box to tick it
- Quick math: type `450 * 1.12 =` and press Tab; the footer shows a live result for the current line
- Reminders in plain words: type `call mom @fri 3pm` or `@in 30m` and press Tab; at that time Windows shows a notification and the note opens
- Clipboard note: Ctrl+Alt+V makes a note from the copied text at the cursor
- Hub (Ctrl+Alt+F or a left-click on the tray icon): search every note, see what's coming up, restore or delete notes from the trash, settings
- Roll up: double-click the title bar; a rolled-up note shows its title
- Keep on top, eight colours, a "Move to trash?" check, Ctrl+Alt+N for a new note at the cursor
- Tray menu: open Tabby, new, from clipboard, show all, hide all, restore last deleted, launch at startup
- Notes are plain JSON files in `%APPDATA%\app.tabby.notes\notes`

## Develop

```
npm install
npm run tauri dev
```

Needs Node 22, Rust (stable, MSVC) and the Visual Studio C++ build tools.

## Build the installer

```
npm run tauri build
```

The NSIS installer lands in `src-tauri/target/release/bundle/nsis`.
