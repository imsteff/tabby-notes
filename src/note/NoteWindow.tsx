import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import {
  currentMonitor,
  LogicalSize,
  PhysicalPosition,
  PhysicalSize,
  type Monitor,
} from "@tauri-apps/api/window";
import { COLORS, deleteNote, getNote, newNote, saveNote, type Note, type Side } from "../lib/notes";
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

const TAB_W = 52;
const TAB_H = 60;
const ROLL_H = 36;
const SNAP = 6;
const MIN_W = 200;
const MIN_H = 140;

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

function renderMirror(text: string): ReactNode[] {
  const lines = text.split("\n");
  const out = lines.map((line, i) => {
    let node: ReactNode = line;
    const m = MARK.exec(line);
    if (m) {
      node = (
        <>
          <span className="mark">{line.slice(0, 3)}</span>{" "}
          <span className={m[1] === "x" ? "done" : undefined}>{line.slice(4)}</span>
        </>
      );
    } else {
      const eq = EQ.exec(line);
      if (eq && liveResult(eq[1]) !== null) {
        node = (
          <>
            {eq[1]}
            <span className="result">{eq[2]}</span>
          </>
        );
      }
    }
    return (
      <span key={i}>
        {node}
        {i < lines.length - 1 ? "\n" : ""}
      </span>
    );
  });
  if (text.endsWith("\n")) out.push(<span key="tail"> </span>);
  return out;
}

const PinIcon = (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path
      d="M9.5 1.5 14.5 6.5 12.5 7.5 11 9 11.5 13.5 10.5 14.5 7 11 3.5 14.5 2.5 13.5 5 10 1.5 6.5 2.5 5.5 7 6 8.5 4.5Z"
      fill="currentColor"
    />
  </svg>
);
const PlusIcon = (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
const XIcon = (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);
const CheckIcon = (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
    <path d="M2.5 8.5l3.5 3.5 7.5-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

type Panel = "none" | "colors" | "tasks";

export default function NoteWindow({ id }: { id: string }) {
  const [note, setNote] = useState<Note | null>(null);
  const noteRef = useRef<Note | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<number | null>(null);
  const suppressUntil = useRef(0);
  const saveTimer = useRef<number | undefined>(undefined);
  const [caret, setCaret] = useState(0);
  const [panel, setPanel] = useState<Panel>("none");
  const [copied, setCopied] = useState(false);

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

  const setBody = (text: string, pos?: number) => {
    if (pos !== undefined) caretRef.current = pos;
    commit({ body: text }, false);
  };

  useEffect(() => {
    if (caretRef.current === null || !taRef.current) return;
    const p = caretRef.current;
    caretRef.current = null;
    taRef.current.setSelectionRange(p, p);
    setCaret(p);
  }, [note?.body]);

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
    const x = side === "left" ? b.left : b.right - tw;
    suppress();
    await win.setMinSize(null);
    await win.setResizable(false);
    await win.setSize(new PhysicalSize(tw, th));
    await win.setPosition(new PhysicalPosition(x, yy));
    return yy;
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const n = await getNote(id);
      if (!alive) return;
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
        window.setTimeout(() => taRef.current?.focus(), 50);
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
        const [s, p] = await Promise.all([win.outerSize(), win.outerPosition()]);
        commit({ w: s.width, h: s.height, x: p.x, y: p.y });
      }, 350);
    });
    return () => {
      void unMove.then((f) => f());
      void unSize.then((f) => f());
      window.clearTimeout(moveTimer);
      window.clearTimeout(sizeTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit]);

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
  };

  const toggleRoll = async () => {
    const n = noteRef.current;
    if (!n || n.docked) return;
    const rolled = !n.rolled;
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
    commit({ rolled });
  };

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

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const text = ta.value;
    const pos = ta.selectionStart;
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      const r = toggleLine(text, pos);
      setBody(r.text, r.pos);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
      e.preventDefault();
      void addNote();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && ta.selectionStart === ta.selectionEnd) {
      const r = onEnter(text, pos);
      if (r) {
        e.preventDefault();
        setBody(r.text, r.pos);
      }
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const { start, end, line } = lineAt(text, pos);
      const solved = solveLine(line);
      if (solved) setBody(replaceLine(text, start, end, solved), start + solved.length);
      return;
    }
    if (e.key === "Escape") setPanel("none");
  };

  const onClick = (e: MouseEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    setPanel("none");
    setCaret(ta.selectionStart);
    if (ta.selectionStart !== ta.selectionEnd) return;
    const t = toggleAt(ta.value, ta.selectionStart);
    if (t) setBody(t, ta.selectionStart);
  };

  const list = useMemo(() => items(note?.body ?? ""), [note?.body]);
  const done = list.filter((i) => i.done).length;
  const live = useMemo(() => {
    if (!note) return null;
    return liveResult(lineAt(note.body, caret).line);
  }, [note, caret]);

  const copy = async () => {
    if (live === null) return;
    await navigator.clipboard.writeText(format(live));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  if (!note) return null;

  if (note.docked) {
    const initial = note.body.trim().charAt(0);
    return (
      <div className={`tab tab-${note.docked}`} data-color={note.color}>
        <div className="tab-grip" data-tauri-drag-region title="Drag to move">
          <i />
          <i />
          <i />
        </div>
        <button className="tab-face" onClick={undock} title="Open note">
          {list.length > 0 ? (
            <span className="tab-count">
              {done}/{list.length}
            </span>
          ) : (
            <span className="tab-initial">{initial ? initial.toUpperCase() : "+"}</span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className={`note${note.rolled ? " rolled" : ""}`} data-color={note.color}>
      <div className="bar" data-tauri-drag-region onDoubleClick={toggleRoll}>
        <button
          className={`icon dot${panel === "colors" ? " on" : ""}`}
          onClick={() => setPanel(panel === "colors" ? "none" : "colors")}
          title="Colour"
          aria-label="Colour"
        />
        <button
          className={`icon${note.alwaysOnTop ? " on" : ""}`}
          onClick={togglePin}
          title={note.alwaysOnTop ? "Unpin" : "Keep on top"}
          aria-label="Keep on top"
        >
          {PinIcon}
        </button>
        <span className="spacer" data-tauri-drag-region />
        <button className="icon" onClick={addNote} title="New note (Ctrl+N)" aria-label="New note">
          {PlusIcon}
        </button>
        <button className="icon" onClick={() => deleteNote(id)} title="Delete note" aria-label="Delete note">
          {XIcon}
        </button>
      </div>
      {panel === "colors" && (
        <div className="colors">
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
        </div>
      )}
      <div className="editor">
        <div className="mirror" ref={mirrorRef} aria-hidden="true">
          {renderMirror(note.body)}
        </div>
        <textarea
          ref={taRef}
          value={note.body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
          onClick={onClick}
          onScroll={(e) => {
            if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
          placeholder="Type a note…"
          spellCheck={false}
        />
      </div>
      <div className="foot">
        {list.length > 0 ? (
          <button
            className={`chip${panel === "tasks" ? " on" : ""}`}
            onClick={() => setPanel(panel === "tasks" ? "none" : "tasks")}
          >
            {CheckIcon}
            <span>
              {done}/{list.length}
            </span>
          </button>
        ) : (
          <span className="hint">Ctrl+Enter task · 12*3= Tab</span>
        )}
        <span className="spacer" />
        {live !== null && (
          <button className="chip result" onClick={copy} title="Copy result">
            = {format(live)}
            {copied ? " ✓" : ""}
          </button>
        )}
      </div>
      {panel === "tasks" && (
        <div className="tasks">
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
              Clear done
            </button>
          )}
        </div>
      )}
    </div>
  );
}
