import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  currentMonitor,
  LogicalSize,
  PhysicalPosition,
  PhysicalSize,
  type Monitor,
} from "@tauri-apps/api/window";
import {
  COLORS,
  EMOJIS,
  IMAGE_EXT,
  addImage,
  addImageFile,
  dropImage,
  firstEmoji,
  imageUrl,
  insertImage,
  joinBody,
  localPos,
  plain,
  removeImage,
  splitBody,
  withTokens,
  deleteNote,
  getNote,
  newNote,
  nextReminder,
  saveNote,
  titleOf,
  type Note,
  type Side,
} from "../lib/notes";
import {
  clearDone,
  items,
  lineAt,
  onEnter,
  replaceLine,
  setDone,
  toggleAt,
  toggleLine,
} from "../lib/checklist";
import { format, liveResult, solveLine } from "../lib/math";
import { findReminder, relative, reminderTimes, splitStamps } from "../lib/when";

const TAB_W = 52;
const TAB_H = 60;
const ROLL_H = 34;
const SNAP = 6;
const MIN_W = 220;
const MIN_H = 160;

const win = getCurrentWebviewWindow();

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

function bounds(mon: Monitor) {
  const a = mon.workArea;
  return {
    left: a.position.x,
    top: a.position.y,
    right: a.position.x + a.size.width,
    bottom: a.position.y + a.size.height,
    scale: mon.scaleFactor,
  };
}

const MARK = /^\[( |x)\] /;
const EQ = /^(.*?\S\s*=\s*)(\S.*)$/;

function inline(text: string, fired: number[]): ReactNode {
  const parts = splitStamps(text);
  if (parts.length === 1 && parts[0].at === undefined) return text;
  const now = Date.now();
  return parts.map((p, i) =>
    p.at === undefined ? (
      p.text
    ) : (
      <span key={i} className={`when${p.at <= now || fired.includes(p.at) ? " past" : ""}`}>
        {p.text}
      </span>
    ),
  );
}

function renderMirror(text: string, fired: number[], top: boolean): ReactNode[] {
  const lines = text.split("\n");
  const out = lines.map((line, i) => {
    let node: ReactNode;
    const m = MARK.exec(line);
    const eq = m ? null : EQ.exec(line);
    if (m) {
      node = (
        <>
          <span className={`box${m[1] === "x" ? " on" : ""}`}>{line.slice(0, 3)}</span>{" "}
          <span className={m[1] === "x" ? "done" : undefined}>{inline(line.slice(4), fired)}</span>
        </>
      );
    } else if (eq && liveResult(eq[1]) !== null) {
      node = (
        <>
          {eq[1]}
          <span className="result">{eq[2]}</span>
        </>
      );
    } else if (top && i === 0 && line.trim()) {
      node = <span className="first">{inline(line, fired)}</span>;
    } else {
      node = inline(line, fired);
    }
    return (
      <span key={i}>
        {node}
        {i < lines.length - 1 ? "\n" : ""}
      </span>
    );
  });
  if (!text || text.endsWith("\n")) out.push(<span key="tail"> </span>);
  return out;
}

const icon = (d: ReactNode, size = 14) => (
  <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {d}
  </svg>
);
const PinIcon = icon(<path d="M9.5 2.5l4 4-2 1-2.5 2.5.5 3-1 1-6-6 1-1 3 .5L9 5z M5.5 10.5 2.5 13.5" />);
const PlusIcon = icon(<path d="M8 3v10M3 8h10" />);
const XIcon = icon(<path d="M4 4l8 8M12 4l-8 8" />);
const CheckIcon = icon(<path d="M3 8.5l3 3 7-7" />, 12);
const BellIcon = icon(<path d="M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3zM6.5 14h3" />, 12);

type Panel = "none" | "colors" | "tasks" | "trash";

function Shot({ name, className }: { name: string; className?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let on = true;
    imageUrl(name).then(
      (u) => on && setSrc(u),
      () => {},
    );
    return () => {
      on = false;
    };
  }, [name]);
  return src ? <img className={className} src={src} alt="" draggable={false} /> : <span className={className} />;
}

async function copyImage(name: string) {
  const blob = await (await fetch(await imageUrl(name))).blob();
  const png = name.endsWith(".png") ? new Blob([blob], { type: "image/png" }) : await toPng(blob);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

async function toPng(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext("2d")?.drawImage(bmp, 0, 0);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("copy failed"))), "image/png"));
}

export default function NoteWindow({ id }: { id: string }) {
  const [note, setNote] = useState<Note | null>(null);
  const noteRef = useRef<Note | null>(null);
  const segRefs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const posRef = useRef<number | null>(null);
  const caretRef = useRef<number | null>(null);
  const suppressUntil = useRef(0);
  const saveTimer = useRef<number | undefined>(undefined);
  const [caret, setCaret] = useState(0);
  const [panel, setPanel] = useState<Panel>("none");
  const [copied, setCopied] = useState(false);
  const [ping, setPing] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [shotMsg, setShotMsg] = useState("");
  const [, tick] = useState(0);

  const suppress = () => {
    suppressUntil.current = Date.now() + 600;
  };
  const suppressed = () => Date.now() < suppressUntil.current;

  const commit = useCallback((patch: Partial<Note>, immediate = true) => {
    const cur = noteRef.current;
    if (!cur) return;
    const next = { ...cur, ...patch };
    noteRef.current = next;
    setNote(next);
    window.clearTimeout(saveTimer.current);
    if (immediate) {
      void saveNote(next);
    } else {
      saveTimer.current = window.setTimeout(() => {
        if (noteRef.current) void saveNote(noteRef.current);
      }, 400);
    }
  }, []);

  const flash = (msg: string) => {
    setShotMsg(msg);
    window.setTimeout(() => setShotMsg(""), 2500);
  };

  const withImages = async (f: () => Promise<Note>) => {
    try {
      const n = await f();
      const cur = noteRef.current;
      if (!cur) return;
      const next = { ...cur, images: n.images };
      noteRef.current = next;
      setNote(next);
    } catch (err) {
      flash(String(err));
    }
  };

  const insertShot = async (f: () => Promise<Note>) => {
    try {
      const n = await f();
      const cur = noteRef.current;
      if (!cur) return;
      const name = n.images.find((x) => !cur.images.includes(x));
      if (!name) return;
      const r = insertImage(cur.body, cur.images, posRef.current ?? cur.body.length, name);
      caretRef.current = r.pos;
      commit({ images: n.images, body: r.text, reminders: reminderTimes(r.text) });
    } catch (err) {
      flash(String(err));
    }
  };

  const dropShot = (name: string) => {
    const cur = noteRef.current;
    if (!cur) return;
    const text = dropImage(cur.body, cur.images, name);
    commit({ body: text, reminders: reminderTimes(text) });
    void withImages(() => removeImage(id, name));
  };

  const at = (p: number) => {
    posRef.current = p;
    setCaret(p);
  };

  const focusAt = (p: number) => {
    const n = noteRef.current;
    if (!n) return;
    const [i, local] = localPos(splitBody(n.body, n.images), p);
    const ta = segRefs.current[i];
    if (!ta) return;
    ta.focus();
    ta.setSelectionRange(local, local);
    at(p);
  };

  const focusEditor = () => segRefs.current[0]?.focus();

  useEffect(() => {
    const un = getCurrentWebview().onDragDropEvent(async (e) => {
      const p = e.payload;
      if (p.type === "enter") setDropping(p.paths.some((x) => IMAGE_EXT.test(x)));
      else if (p.type === "leave") setDropping(false);
      else if (p.type === "drop") {
        setDropping(false);
        const paths = p.paths.filter((x) => IMAGE_EXT.test(x));
        if (!paths.length && p.paths.length) flash("Only images can be dropped here");
        for (const path of paths) await insertShot(() => addImageFile(id, path));
      }
    });
    const onPaste = async (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (!files.length || e.clipboardData?.getData("text/plain")) return;
      e.preventDefault();
      for (const f of files) {
        const b = new Uint8Array(await f.arrayBuffer());
        await insertShot(() => addImage(id, b));
      }
    };
    window.addEventListener("paste", onPaste);
    return () => {
      void un.then((f) => f());
      window.removeEventListener("paste", onPaste);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const closeViewer = () => {
    setViewing(null);
    setSure(false);
  };

  const setBody = (text: string, pos?: number) => {
    if (pos !== undefined) caretRef.current = pos;
    commit({ body: text, reminders: reminderTimes(text) }, false);
  };

  useEffect(() => {
    if (caretRef.current === null) return;
    const p = caretRef.current;
    caretRef.current = null;
    focusAt(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.body]);

  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30000);
    return () => window.clearInterval(t);
  }, []);

  const applyOpen = async (n: Note, x: number, y: number) => {
    suppress();
    await win.setMinSize(null);
    await win.setResizable(!n.rolled);
    const h = n.rolled ? Math.round(ROLL_H * (await win.scaleFactor())) : n.h;
    await win.setSize(new PhysicalSize(n.w, h));
    await win.setPosition(new PhysicalPosition(x, y));
    if (!n.rolled) await win.setMinSize(new LogicalSize(MIN_W, MIN_H));
  };

  const applyTab = async (side: Side, y: number, mon: Monitor) => {
    const b = bounds(mon);
    const tw = Math.round(TAB_W * b.scale);
    const th = Math.round(TAB_H * b.scale);
    const yy = clamp(y, b.top, b.bottom - th);
    suppress();
    await win.setMinSize(null);
    await win.setResizable(false);
    await win.setSize(new PhysicalSize(tw, th));
    const [outer, inner] = await Promise.all([win.outerSize(), win.innerSize()]);
    const frame = Math.round((outer.width - inner.width) / 2);
    const x = side === "left" ? b.left - frame : b.right - tw - frame;
    await win.setPosition(new PhysicalPosition(x, yy));
    return yy;
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const got = await getNote(id);
      if (!alive) return;
      const n = { ...got, body: withTokens(got.body, got.images) };
      noteRef.current = n;
      setNote(n);
      const mon = await currentMonitor();
      if (n.docked && mon) {
        await applyTab(n.docked, n.dockY, mon);
      } else if (n.rolled) {
        suppress();
        await win.setMinSize(null);
        await win.setResizable(false);
        await win.setSize(new PhysicalSize(n.w, Math.round(ROLL_H * (await win.scaleFactor()))));
      } else {
        await win.setMinSize(new LogicalSize(MIN_W, MIN_H));
      }
      await win.show();
      if (!n.body) {
        await win.setFocus();
        window.setTimeout(focusEditor, 50);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const settle = async () => {
    const n = noteRef.current;
    if (!n) return;
    const [pos, size, mon] = await Promise.all([win.outerPosition(), win.outerSize(), currentMonitor()]);
    if (!mon) {
      commit(n.docked ? { dockY: pos.y } : { x: pos.x, y: pos.y });
      return;
    }
    const b = bounds(mon);
    if (n.docked) {
      const away = n.docked === "left" ? pos.x - b.left : b.right - (pos.x + size.width);
      if (away > 40 * b.scale) {
        const x = clamp(pos.x, b.left, b.right - n.w);
        const y = clamp(pos.y, b.top, b.bottom - n.h);
        await applyOpen(n, x, y);
        commit({ docked: null, x, y });
      } else {
        const y = await applyTab(n.docked, pos.y, mon);
        commit({ dockY: y });
      }
      return;
    }
    const snap = SNAP * b.scale;
    if (pos.x <= b.left + snap) {
      const y = await applyTab("left", pos.y, mon);
      commit({ docked: "left", dockY: y });
    } else if (pos.x + size.width >= b.right - snap) {
      const y = await applyTab("right", pos.y, mon);
      commit({ docked: "right", dockY: y });
    } else {
      commit({ x: pos.x, y: pos.y });
    }
  };

  const undock = async () => {
    const n = noteRef.current;
    if (!n?.docked) return;
    const [mon, pos] = await Promise.all([currentMonitor(), win.outerPosition()]);
    let x = pos.x;
    let y = pos.y;
    if (mon) {
      const b = bounds(mon);
      const inset = Math.round(12 * b.scale);
      const h = n.rolled ? Math.round(ROLL_H * b.scale) : n.h;
      x = n.docked === "left" ? b.left + inset : b.right - n.w - inset;
      y = clamp(n.dockY, b.top, b.bottom - h);
    }
    await applyOpen(n, x, y);
    commit({ docked: null, x, y });
    await win.setFocus();
    window.setTimeout(focusEditor, 30);
  };

  const setRolled = async (rolled: boolean) => {
    const n = noteRef.current;
    if (!n || n.docked || n.rolled === rolled) return;
    suppress();
    if (rolled) {
      await win.setMinSize(null);
      await win.setResizable(false);
      await win.setSize(new PhysicalSize(n.w, Math.round(ROLL_H * (await win.scaleFactor()))));
    } else {
      await win.setResizable(true);
      await win.setSize(new PhysicalSize(n.w, n.h));
      await win.setMinSize(new LogicalSize(MIN_W, MIN_H));
    }
    setPanel("none");
    commit({ rolled });
  };

  useEffect(() => {
    let moveTimer: number | undefined;
    let sizeTimer: number | undefined;
    const unMove = win.onMoved(() => {
      if (suppressed()) return;
      window.clearTimeout(moveTimer);
      moveTimer = window.setTimeout(() => void settle(), 350);
    });
    const unSize = win.onResized(() => {
      if (suppressed()) return;
      const n = noteRef.current;
      if (!n || n.docked || n.rolled) return;
      window.clearTimeout(sizeTimer);
      sizeTimer = window.setTimeout(async () => {
        const [s, p] = await Promise.all([win.innerSize(), win.outerPosition()]);
        commit({ w: s.width, h: s.height, x: p.x, y: p.y });
      }, 350);
    });
    const unReveal = win.listen("reveal", async () => {
      if (noteRef.current?.docked) await undock();
      if (noteRef.current?.rolled) await setRolled(false);
      setPing(true);
      window.setTimeout(() => setPing(false), 1600);
      focusEditor();
    });
    return () => {
      void unMove.then((f) => f());
      void unSize.then((f) => f());
      void unReveal.then((f) => f());
      window.clearTimeout(moveTimer);
      window.clearTimeout(sizeTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit]);

  const togglePin = async () => {
    const n = noteRef.current;
    if (!n) return;
    await win.setAlwaysOnTop(!n.alwaysOnTop);
    commit({ alwaysOnTop: !n.alwaysOnTop });
  };

  const addNote = async () => {
    const n = noteRef.current;
    if (!n || n.docked) {
      await newNote();
      return;
    }
    const s = await win.scaleFactor();
    await newNote(Math.round(n.x + n.w / 2 + 40 * s), Math.round(n.y + 58 * s));
  };

  const askDelete = () => {
    const n = noteRef.current;
    if (!n) return;
    if (!n.body.trim() && !n.images.length) void deleteNote(id);
    else setPanel("trash");
  };

  const parts = useMemo(() => splitBody(note?.body ?? "", note?.images ?? []), [note?.body, note?.images]);
  const last = parts.texts.length - 1;
  const g = (i: number, local: number) => parts.starts[i] + local;

  const onKeyDown = (i: number) => (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const text = noteRef.current?.body ?? "";
    const pos = g(i, ta.selectionStart);
    const ctrl = e.ctrlKey || e.metaKey;
    const plainKey = !e.shiftKey && !ctrl && !e.altKey && ta.selectionStart === ta.selectionEnd;
    const head = ta.selectionStart === 0;
    const tail = ta.selectionEnd === ta.value.length;
    if (plainKey && i > 0 && ((e.key === "ArrowUp" && !ta.value.slice(0, ta.selectionStart).includes("\n")) || (e.key === "ArrowLeft" && head))) {
      e.preventDefault();
      focusAt(g(i - 1, parts.texts[i - 1].length));
      return;
    }
    if (plainKey && i < last && ((e.key === "ArrowDown" && !ta.value.slice(ta.selectionEnd).includes("\n")) || (e.key === "ArrowRight" && tail))) {
      e.preventDefault();
      focusAt(parts.starts[i + 1]);
      return;
    }
    if (ctrl && e.key === "Enter") {
      e.preventDefault();
      const r = toggleLine(text, pos);
      setBody(r.text, r.pos);
      return;
    }
    if (ctrl && e.key.toLowerCase() === "n") {
      e.preventDefault();
      void addNote();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && ta.selectionStart === ta.selectionEnd) {
      let t = text;
      let p = pos;
      const { start, end, line } = lineAt(t, p);
      const rem = p === end ? findReminder(line) : null;
      if (rem) {
        t = replaceLine(t, start, end, rem.text);
        p = start + rem.text.length;
      }
      const r = onEnter(t, p);
      if (r) {
        e.preventDefault();
        setBody(r.text, r.pos);
      } else if (rem) {
        e.preventDefault();
        setBody(t.slice(0, p) + "\n" + t.slice(p), p + 1);
      }
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const { start, end, line } = lineAt(text, pos);
      const solved = solveLine(line);
      if (solved) {
        setBody(replaceLine(text, start, end, solved), start + solved.length);
        return;
      }
      const rem = findReminder(line);
      if (rem) setBody(replaceLine(text, start, end, rem.text), start + rem.text.length);
      return;
    }
    if (e.key === "Escape") {
      setPanel("none");
      closeViewer();
    }
  };

  const onClick = (i: number) => (e: MouseEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const p = g(i, ta.selectionStart);
    setPanel("none");
    at(p);
    if (ta.selectionStart !== ta.selectionEnd) return;
    const t = toggleAt(noteRef.current?.body ?? "", p);
    if (t) setBody(t, p);
  };

  const list = useMemo(() => items(note?.body ?? ""), [note?.body]);
  const done = list.filter((i) => i.done).length;
  const current = note ? lineAt(note.body, caret) : null;
  const live = current ? liveResult(current.line) : null;
  const pending = current ? findReminder(current.line) : null;
  const next = note ? nextReminder(note) : null;

  const copy = async () => {
    if (live === null) return;
    await navigator.clipboard.writeText(format(live));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  const applyPending = () => {
    if (!note || !current || !pending) return;
    setBody(replaceLine(note.body, current.start, current.end, pending.text), current.start + pending.text.length);
  };

  if (!note) return null;

  if (note.docked) {
    const title = titleOf(note.body);
    return (
      <div className={`tab tab-${note.docked}`} data-color={note.color}>
        <div className="tab-grip" data-tauri-drag-region title="Drag to move">
          <i />
          <i />
          <i />
        </div>
        <button className={`tab-face${note.emoji ? " has-emoji" : ""}`} onClick={undock} title={title}>
          {note.emoji ? (
            <>
              <span className="tab-emoji">{note.emoji}</span>
              {list.length > 0 && (
                <span className="tab-count small">
                  {done}/{list.length}
                </span>
              )}
            </>
          ) : list.length > 0 ? (
            <span className="tab-count">
              {done}/{list.length}
            </span>
          ) : plain(note.body).trim() ? (
            <span className={`tab-words${title.split(/\s+/).some((w) => w.length > 7) ? " tight" : ""}`}>{title}</span>
          ) : note.images.length ? (
            <Shot name={note.images[0]} className="tab-thumb" />
          ) : (
            <span className="tab-initial">+</span>
          )}
          {next !== null && <span className="tab-bell">{BellIcon}</span>}
        </button>
      </div>
    );
  }

  return (
    <div className={`note${note.rolled ? " rolled" : ""}${ping ? " ping" : ""}`} data-color={note.color}>
      <div className="bar" data-tauri-drag-region onDoubleClick={() => void setRolled(!note.rolled)}>
        <button
          className={`icon dot${panel === "colors" ? " on" : ""}`}
          onClick={() => setPanel(panel === "colors" ? "none" : "colors")}
          title="Colour"
          aria-label="Colour"
        />
        <button
          className={`icon pin${note.alwaysOnTop ? " on" : ""}`}
          onClick={togglePin}
          title={note.alwaysOnTop ? "Unpin" : "Keep on top"}
          aria-label="Keep on top"
        >
          {PinIcon}
        </button>
        <span className="title" data-tauri-drag-region>
          {note.rolled ? titleOf(note.body) : ""}
        </span>
        <button className="icon" onClick={addNote} title="New note (Ctrl+N)" aria-label="New note">
          {PlusIcon}
        </button>
        <button className="icon" onClick={askDelete} title="Move to trash" aria-label="Move to trash">
          {XIcon}
        </button>
      </div>
      {panel === "colors" && (
        <div className="pop colors">
          {COLORS.map((c) => (
            <button
              key={c}
              className={`swatch${c === note.color ? " sel" : ""}`}
              data-color={c}
              title={c}
              aria-label={c}
              onClick={() => {
                commit({ color: c });
                setPanel("none");
              }}
            />
          ))}
          <div className="pop-label">Tab icon</div>
          <button
            className={`emo none${note.emoji ? "" : " sel"}`}
            title="First letter"
            aria-label="First letter"
            onClick={() => commit({ emoji: "" })}
          >
            Aa
          </button>
          {EMOJIS.map((e) => (
            <button
              key={e}
              className={`emo${note.emoji === e ? " sel" : ""}`}
              aria-label={e}
              onClick={() => commit({ emoji: e })}
            >
              {e}
            </button>
          ))}
          <input
            className="emo-own"
            placeholder="Or type one (Win + .)"
            value=""
            onChange={(ev) => {
              const e = firstEmoji(ev.target.value);
              if (e) commit({ emoji: e });
            }}
          />
        </div>
      )}
      {panel === "trash" && (
        <div className="confirm">
          <span>Move this note to the trash?</span>
          <button onClick={() => setPanel("none")}>Keep</button>
          <button className="danger" onClick={() => void deleteNote(id)}>
            Trash
          </button>
        </div>
      )}
      <div className="editor">
        {parts.texts.map((t, i) => (
          <Fragment key={i}>
            {i > 0 && (
              <button className="pic" onClick={() => setViewing(parts.names[i - 1])} title="View image">
                <Shot name={parts.names[i - 1]} />
              </button>
            )}
            <div className="seg">
              <div className="mirror" aria-hidden="true">
                {renderMirror(t, note.fired, i === 0)}
              </div>
              <textarea
                ref={(el) => {
                  segRefs.current[i] = el;
                }}
                value={t}
                onChange={(e) => {
                  const texts = [...parts.texts];
                  texts[i] = e.target.value;
                  at(g(i, e.target.selectionStart));
                  setBody(joinBody(texts, parts.names));
                }}
                onKeyDown={onKeyDown(i)}
                onKeyUp={(e) => at(g(i, e.currentTarget.selectionStart))}
                onFocus={(e) => at(g(i, e.currentTarget.selectionStart))}
                onClick={onClick(i)}
                placeholder={last === 0 ? "Write something, or paste a screenshot…" : undefined}
                spellCheck={false}
              />
            </div>
          </Fragment>
        ))}
      </div>
      <div className="foot">
        {list.length > 0 && (
          <button
            className={`chip${panel === "tasks" ? " on" : ""}`}
            onClick={() => setPanel(panel === "tasks" ? "none" : "tasks")}
            title="Checklist"
          >
            {CheckIcon}
            <span>
              {done}/{list.length}
            </span>
          </button>
        )}
        {next !== null && !pending && (
          <span className="chip soft" title="Next reminder">
            {BellIcon}
            <span>{relative(next)}</span>
          </span>
        )}
        {shotMsg ? (
          <span className="hint">{shotMsg}</span>
        ) : (
          list.length === 0 &&
          next === null &&
          !pending &&
          live === null && <span className="hint">Tip: type 12*3= or lunch @fri 1pm, then press Tab</span>
        )}
        <span className="spacer" />
        {pending ? (
          <button className="chip accent" onClick={applyPending} title="Set reminder (Tab)">
            {BellIcon}
            <span>{relative(pending.at.getTime())}</span>
            <kbd>Tab</kbd>
          </button>
        ) : (
          live !== null && (
            <button className="chip accent" onClick={copy} title="Copy result">
              = {format(live)}
              {copied ? " ✓" : ""}
            </button>
          )
        )}
      </div>
      {panel === "tasks" && (
        <div className="pop tasks">
          {list.map((it) => (
            <label key={it.start}>
              <input
                type="checkbox"
                checked={it.done}
                onChange={(e) => setBody(setDone(note.body, it, e.target.checked))}
              />
              <span className={it.done ? "done" : undefined}>{it.text || "…"}</span>
            </label>
          ))}
          {done > 0 && (
            <button className="clear" onClick={() => setBody(clearDone(note.body))}>
              Clear {done} done
            </button>
          )}
        </div>
      )}
      {viewing && (
        <div className="viewer">
          <button className="viewer-img" onClick={closeViewer} title="Close (Esc)">
            <Shot name={viewing} />
          </button>
          <div className="viewer-bar">
            <button className="chip" onClick={closeViewer}>
              Back
            </button>
            <span className="spacer" />
            <button
              className="chip"
              onClick={() =>
                void copyImage(viewing).then(
                  () => flash("Image copied"),
                  () => flash("Could not copy the image"),
                )
              }
            >
              Copy
            </button>
            {sure ? (
              <button
                className="chip danger"
                onClick={() => {
                  const name = viewing;
                  closeViewer();
                  dropShot(name);
                }}
              >
                Remove for good
              </button>
            ) : (
              <button className="chip" onClick={() => setSure(true)}>
                Remove
              </button>
            )}
          </div>
        </div>
      )}
      {dropping && <div className="drop">Drop to add</div>}
    </div>
  );
}
