import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  emptyTrash,
  focusNote,
  getAutostart,
  listNotes,
  newNote,
  nextReminder,
  purgeNote,
  restoreNote,
  setAutostart,
  plain,
  titleOf,
  type Note,
} from "../lib/notes";
import { items } from "../lib/checklist";
import { ago, relative } from "../lib/when";

const win = getCurrentWebviewWindow();

type View = "notes" | "trash" | "settings";

const SHORTCUTS: [string, string][] = [
  ["Ctrl+Alt+N", "New note where your mouse is"],
  ["Ctrl+Alt+V", "New note from what you copied"],
  ["Ctrl+Alt+F", "Open this window"],
  ["Ctrl+Enter", "Turn a line into a task, or back"],
  ["Tab", "Solve 450*1.12= or set @fri 3pm"],
  ["Ctrl+N", "New note from inside a note"],
  ["Double-click title", "Roll a note up or down"],
];

function preview(body: string): string {
  const lines = plain(body).split("\n");
  const first = lines.findIndex((l) => l.replace(/^\[[ x]\] /, "").trim());
  return lines
    .slice(first + 1)
    .map((l) => l.replace(/^\[ \] /, "☐ ").replace(/^\[x\] /, "☑ "))
    .join("\n")
    .trim();
}

function Highlight({ text, q }: { text: string; q: string }): ReactNode {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

const Logo = (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <rect x="3" y="3" width="15" height="18" rx="4" fill="#fbd34d" />
    <rect x="15" y="7" width="6" height="8" rx="2.5" fill="#f59e0b" />
    <path d="M7 9h7M7 13h5" stroke="#78350f" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export default function Hub() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [q, setQ] = useState("");
  const [view, setView] = useState<View>("notes");
  const [auto, setAuto] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => setNotes(await listNotes()), []);

  useEffect(() => {
    void load();
    void getAutostart().then(setAuto);
    void win.show().then(() => win.setFocus());
    window.setTimeout(() => searchRef.current?.focus(), 60);
    const unChanged = listen("notes-changed", () => void load());
    const unFocus = win.onFocusChanged(({ payload }) => {
      if (payload) {
        void load();
        searchRef.current?.focus();
      }
    });
    return () => {
      void unChanged.then((f) => f());
      void unFocus.then((f) => f());
    };
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (q) setQ("");
      else void win.hide();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [q]);

  const live = useMemo(
    () => notes.filter((n) => n.deletedAt === null).sort((a, b) => b.updatedAt - a.updatedAt),
    [notes],
  );
  const trash = useMemo(
    () => notes.filter((n) => n.deletedAt !== null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
    [notes],
  );
  const shown = useMemo(() => {
    const src = view === "trash" ? trash : live;
    const s = q.trim().toLowerCase();
    return s ? src.filter((n) => plain(n.body).toLowerCase().includes(s)) : src;
  }, [view, live, trash, q]);
  const upcoming = useMemo(
    () =>
      live
        .map((n) => ({ n, at: nextReminder(n) }))
        .filter((r): r is { n: Note; at: number } => r.at !== null)
        .sort((a, b) => a.at - b.at)
        .slice(0, 3),
    [live],
  );

  const toggleAuto = async () => setAuto(await setAutostart(!auto));

  return (
    <div className="hub">
      <header className="hub-bar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          {Logo}
          <span>Tabby</span>
        </div>
        <nav className="seg">
          {(["notes", "trash", "settings"] as View[]).map((v) => (
            <button key={v} className={view === v ? "on" : undefined} onClick={() => setView(v)}>
              {v === "notes" ? `Notes ${live.length}` : v === "trash" ? `Trash ${trash.length}` : "Settings"}
            </button>
          ))}
        </nav>
        <span className="grow" data-tauri-drag-region />
        <button className="win-btn" onClick={() => void win.minimize()} aria-label="Minimise">
          <svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 6h8" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
        <button className="win-btn close" onClick={() => void win.hide()} aria-label="Close">
          <svg viewBox="0 0 12 12" width="12" height="12"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.3" /></svg>
        </button>
      </header>

      {view !== "settings" && (
        <div className="hub-tools">
          <div className="search">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={view === "trash" ? "Search the trash" : "Search all notes"}
              spellCheck={false}
            />
          </div>
          {view === "notes" ? (
            <button className="primary" onClick={() => void newNote()}>
              + New note
            </button>
          ) : (
            trash.length > 0 &&
            (confirmEmpty ? (
              <span className="inline-confirm">
                Delete {trash.length} for good?
                <button onClick={() => setConfirmEmpty(false)}>Cancel</button>
                <button
                  className="danger"
                  onClick={() => {
                    void emptyTrash();
                    setConfirmEmpty(false);
                  }}
                >
                  Delete
                </button>
              </span>
            ) : (
              <button className="ghost" onClick={() => setConfirmEmpty(true)}>
                Empty trash
              </button>
            ))
          )}
        </div>
      )}

      <main className="hub-main">
        {view === "notes" && upcoming.length > 0 && !q && (
          <section className="upcoming">
            <h2>Coming up</h2>
            {upcoming.map(({ n, at }) => (
              <button key={n.id} className="up-row" onClick={() => void focusNote(n.id)}>
                <span className="up-dot" data-color={n.color} />
                <span className="up-title">{titleOf(n.body)}</span>
                <span className="up-time">{relative(at)}</span>
              </button>
            ))}
          </section>
        )}

        {view === "notes" && (
          <section className="grid">
            {shown.map((n) => {
              const list = items(n.body);
              const done = list.filter((i) => i.done).length;
              const next = nextReminder(n);
              return (
                <button key={n.id} className="card" data-color={n.color} onClick={() => void focusNote(n.id)}>
                  <span className="card-title">
                    <Highlight text={titleOf(n.body)} q={q} />
                  </span>
                  <span className="card-body">
                    <Highlight text={preview(n.body)} q={q} />
                  </span>
                  <span className="card-meta">
                    <span>{ago(n.updatedAt)}</span>
                    {list.length > 0 && (
                      <span>
                        ✓ {done}/{list.length}
                      </span>
                    )}
                    {next !== null && <span>◷ {relative(next)}</span>}
                    {n.images.length > 0 && <span>▣ {n.images.length === 1 ? "1 image" : `${n.images.length} images`}</span>}
                    {n.docked && <span>Docked</span>}
                    {n.alwaysOnTop && <span>On top</span>}
                  </span>
                </button>
              );
            })}
            {shown.length === 0 && (
              <p className="empty">
                {q ? `Nothing matches “${q}”.` : "No notes yet. Press Ctrl+Alt+N anywhere to start one."}
              </p>
            )}
          </section>
        )}

        {view === "trash" && (
          <section className="rows">
            {shown.map((n) => (
              <div key={n.id} className="row">
                <span className="up-dot" data-color={n.color} />
                <span className="row-text">
                  <strong>
                    <Highlight text={titleOf(n.body)} q={q} />
                  </strong>
                  <small>Deleted {ago(n.deletedAt ?? 0)}</small>
                </span>
                <button className="ghost" onClick={() => void restoreNote(n.id)}>
                  Restore
                </button>
                <button className="ghost danger-text" onClick={() => void purgeNote(n.id)}>
                  Delete for good
                </button>
              </div>
            ))}
            {shown.length === 0 && <p className="empty">{q ? `Nothing matches “${q}”.` : "The trash is empty."}</p>}
          </section>
        )}

        {view === "settings" && (
          <section className="settings">
            <div className="set-row">
              <div>
                <strong>Launch at startup</strong>
                <small>Open Tabby quietly in the tray when Windows starts.</small>
              </div>
              <button className={`switch${auto ? " on" : ""}`} onClick={toggleAuto} role="switch" aria-checked={auto}>
                <i />
              </button>
            </div>
            <h2>Shortcuts</h2>
            <div className="keys">
              {SHORTCUTS.map(([k, d]) => (
                <div key={k} className="key-row">
                  <kbd>{k}</kbd>
                  <span>{d}</span>
                </div>
              ))}
            </div>
            <h2>Reminders</h2>
            <p className="note-text">
              End a line with <code>@in 20m</code>, <code>@3pm</code>, <code>@tomorrow</code>, <code>@fri 9:30am</code> or{" "}
              <code>@dec 24</code> and press Tab. Tabby shows a Windows notification and opens the note when it is time.
            </p>
            <p className="note-text muted">Your notes stay on this PC. Tabby 0.2.0</p>
          </section>
        )}
      </main>
    </div>
  );
}
