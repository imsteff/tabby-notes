import { liveResult, format, solveLine } from "../../src/lib/math";
import { findReminder } from "../../src/lib/when";

const layer = document.querySelector<HTMLElement>(".layer")!;
const cursor = layer.querySelector<HTMLElement>(".cursor")!;
const key = layer.querySelector<HTMLElement>(".key")!;
const toastEl = document.querySelector<HTMLElement>(".toast")!;
const desktop = document.querySelector<HTMLElement>(".desktop")!;
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const small = () => innerWidth < 860;
const COLORS = ["butter", "peach", "blush", "lavender", "mist", "sage", "graphite", "midnight"];
const EDGE = 16;
const TAB = 58;

let stopped = false;
let tucked = false;
let made = 0;
let mouse = { x: innerWidth / 2, y: innerHeight / 3 };

type Side = "left" | "right";

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const W = () => layer.clientWidth;
const H = () => layer.clientHeight;
const pos = (el: HTMLElement) => ({ x: el.offsetLeft, y: el.offsetTop });
const place = (el: HTMLElement, x: number, y: number) => {
  el.style.left = x + "px";
  el.style.top = y + "px";
};
const colorOf = (el: HTMLElement) => COLORS.find((c) => el.classList.contains(c)) ?? "butter";

function tween(ms: number, fn: (t: number) => void, demo = false) {
  return new Promise<void>((done) => {
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      if (demo && stopped) {
        fn(1);
        return done();
      }
      fn(ease(t));
      if (t < 1) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  });
}

let toastTimer = 0;
function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("on"), 3200);
}

function label(note: HTMLElement) {
  const ta = note.querySelector("textarea");
  if (ta) {
    const lines = ta.value.split("\n");
    const tasks = lines.filter((l) => /^\[[ x]\] /.test(l));
    if (tasks.length) return tasks.filter((l) => l.startsWith("[x]")).length + "/" + tasks.length;
    const first = lines.find((l) => l.trim())?.trim() ?? "Note";
    return first.slice(0, 5);
  }
  const tasks = note.querySelectorAll(".task");
  if (tasks.length) return note.querySelectorAll(".task.done").length + "/" + tasks.length;
  return (note.querySelector("b")?.textContent ?? "Note").slice(0, 5);
}

const tabFor = (note: HTMLElement) => layer.querySelector<HTMLElement>(`.tab[data-note="${note.id}"]`);
function refresh(note: HTMLElement) {
  const tab = tabFor(note);
  if (tab) tab.querySelector("span")!.textContent = label(note);
}

function freeTop(side: Side, want: number, self?: HTMLElement) {
  const taken = [...layer.querySelectorAll<HTMLElement>(".tab")]
    .filter((t) => t !== self && t.classList.contains("left") === (side === "left"))
    .map((t) => t.offsetTop)
    .sort((a, b) => a - b);
  let top = Math.max(12, Math.min(H() - TAB - 12, want));
  for (const t of taken) if (Math.abs(top - t) < TAB) top = t + TAB;
  if (top > H() - TAB - 12) {
    top = 12;
    for (const t of taken) if (Math.abs(top - t) < TAB) top = t + TAB;
  }
  return top;
}

function makeTab(note: HTMLElement, side: Side, top: number) {
  const tab = document.createElement("div");
  tab.className = "tab " + colorOf(note) + (side === "left" ? " left" : "");
  tab.dataset.note = note.id;
  tab.innerHTML = "<i></i><span></span>";
  tab.style.top = freeTop(side, top) + "px";
  layer.insertBefore(tab, cursor);
  refresh(note);
  bindTab(tab);
  return tab;
}

async function dock(note: HTMLElement, side: Side, demo = false) {
  const b = pos(note);
  note.classList.remove("lifted");
  note.querySelector("textarea")?.blur();
  const shrink = [
    { transform: "scaleX(1)", transformOrigin: side, opacity: 1 },
    { transform: "scaleX(.15)", transformOrigin: side, opacity: 0 },
  ];
  await note.animate(shrink, { duration: 200, easing: "ease-in" }).finished.catch(() => {});
  note.classList.add("docked");
  const tab = makeTab(note, side, b.y + 10);
  tab.animate([{ transform: `translateX(${side === "left" ? -100 : 100}%)` }, { transform: "none" }], {
    duration: 260,
    easing: "ease-out",
  });
  if (demo) await tween(260, () => {}, true);
  return tab;
}

function undock(tab: HTMLElement, x?: number, y?: number) {
  const note = document.getElementById(tab.dataset.note!)!;
  const left = tab.classList.contains("left");
  const top = tab.offsetTop;
  tab.remove();
  note.classList.remove("docked");
  const nx = x ?? (left ? 28 : W() - note.offsetWidth - 72);
  const ny = y ?? Math.max(8, Math.min(H() - note.offsetHeight - 8, top - 10));
  place(note, ...clamp(note, nx, ny));
  layer.insertBefore(note, cursor);
  note.animate([{ scale: ".6", opacity: 0 }, { scale: "1", opacity: 1 }], { duration: 220, easing: "ease-out" });
  return note;
}

function clamp(note: HTMLElement, x: number, y: number): [number, number] {
  return [Math.max(0, Math.min(W() - note.offsetWidth, x)), Math.max(0, Math.min(H() - 30, y))];
}

function takeOver() {
  if (stopped) return;
  stopped = true;
  cursor.classList.remove("on");
  key.classList.remove("on");
}

function dragNote(note: HTMLElement, e: PointerEvent) {
  const start = pos(note);
  const sx = e.clientX;
  const sy = e.clientY;
  note.classList.add("lifted");
  layer.insertBefore(note, cursor);
  const move = (ev: PointerEvent) => place(note, ...clamp(note, start.x + ev.clientX - sx, start.y + ev.clientY - sy));
  const up = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    const p = pos(note);
    if (p.x >= W() - note.offsetWidth - EDGE) dock(note, "right");
    else if (p.x <= EDGE) dock(note, "left");
    else note.classList.remove("lifted");
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
}

function bindNote(note: HTMLElement) {
  note.querySelector<HTMLElement>(".bar")!.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest(".x")) return;
    e.preventDefault();
    takeOver();
    dragNote(note, e);
  });
  note.querySelectorAll<HTMLElement>(".task").forEach((t) =>
    t.addEventListener("click", () => {
      takeOver();
      t.classList.toggle("done");
      refresh(note);
    }),
  );
}

function bindTab(tab: HTMLElement) {
  tab.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    takeOver();
    const sx = e.clientX;
    const sy = e.clientY;
    const top = tab.offsetTop;
    const left = tab.classList.contains("left");
    let moved = false;
    const move = (ev: PointerEvent) => {
      const out = (ev.clientX - sx) * (left ? 1 : -1);
      const dy = ev.clientY - sy;
      if (Math.abs(dy) > 4) moved = true;
      if (out > 40) {
        cleanup();
        const note = document.getElementById(tab.dataset.note!)!;
        const w = note.offsetWidth || 240;
        const n = undock(tab, ev.clientX - w / 2, ev.clientY - 15);
        dragNote(n, ev);
        return;
      }
      tab.style.top = Math.max(8, Math.min(H() - tab.offsetHeight - 8, top + dy)) + "px";
    };
    const up = () => {
      cleanup();
      if (!moved) {
        const n = undock(tab);
        n.querySelector("textarea")?.focus();
      }
    };
    const cleanup = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  });
}

function lineAt(ta: HTMLTextAreaElement) {
  const v = ta.value;
  const start = v.lastIndexOf("\n", ta.selectionStart - 1) + 1;
  const endAt = v.indexOf("\n", ta.selectionStart);
  const end = endAt < 0 ? v.length : endAt;
  return { start, end, text: v.slice(start, end) };
}

function replaceLine(ta: HTMLTextAreaElement, start: number, end: number, text: string) {
  ta.setRangeText(text, start, end, "end");
  ta.dispatchEvent(new Event("input"));
}

function newNote(x: number, y: number) {
  takeOver();
  const note = document.createElement("div");
  note.className = "note " + COLORS[made % COLORS.length];
  note.id = "u" + ++made;
  note.style.setProperty("--rot", (made % 2 ? -1.5 : 1.5) + "deg");
  note.innerHTML =
    '<div class="bar"><i class="dot"></i><button class="x" type="button" aria-label="Close note">×</button></div>' +
    '<textarea spellcheck="false" placeholder="Type 12*3= or lunch @fri 1pm, then press Tab"></textarea><div class="foot"></div>';
  layer.insertBefore(note, cursor);
  place(note, ...clamp(note, x - 120, y - 15));
  bindNote(note);
  const ta = note.querySelector("textarea")!;
  const foot = note.querySelector<HTMLElement>(".foot")!;
  const fit = () => {
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
  };
  const live = () => {
    const r = liveResult(lineAt(ta).text);
    foot.textContent = r === null ? "" : "= " + format(r);
  };
  ta.addEventListener("input", () => {
    fit();
    live();
  });
  ta.addEventListener("keyup", live);
  ta.addEventListener("click", live);
  ta.addEventListener("keydown", (e) => {
    const l = lineAt(ta);
    if (e.key === "Tab" && !e.shiftKey) {
      const math = solveLine(l.text);
      const rem = math ? null : findReminder(l.text);
      if (math || rem) {
        e.preventDefault();
        replaceLine(ta, l.start, l.end, (math ?? rem!.text));
        if (rem) {
          const when = rem.at.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
          toast(`Reminder set for ${when}. In the app, Windows tells you when it is time.`);
        }
      }
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const t = l.text;
      const next = t.startsWith("[ ] ") ? "[x] " + t.slice(4) : t.startsWith("[x] ") ? t.slice(4) : "[ ] " + t;
      replaceLine(ta, l.start, l.end, next);
    } else if (e.key === "Enter" && /^\[[ x]\] ./.test(l.text) && ta.selectionStart === l.end) {
      e.preventDefault();
      ta.setRangeText("\n[ ] ", ta.selectionStart, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input"));
    } else if (e.key === "Escape") {
      dock(note, note.offsetLeft + note.offsetWidth / 2 < W() / 2 ? "left" : "right");
    }
    refresh(note);
  });
  note.querySelector(".x")!.addEventListener("click", () => {
    note.animate([{ opacity: 1 }, { opacity: 0, scale: ".9" }], { duration: 160 }).finished.then(() => note.remove());
  });
  note.animate([{ scale: ".7", opacity: 0 }, { scale: "1", opacity: 1 }], { duration: 220, easing: "ease-out" });
  ta.focus();
  return note;
}

function tuckAll() {
  const open = [...layer.querySelectorAll<HTMLElement>(".note:not(.docked)")].filter(
    (n) => !n.contains(document.activeElement),
  );
  if (!open.length) return;
  open.forEach((n, i) => setTimeout(() => dock(n, n.offsetLeft + n.offsetWidth / 2 < W() / 2 ? "left" : "right"), i * 120));
  toast("Notes tucked into the edge. Click a tab to open one.");
}

function layout() {
  const n1 = document.getElementById("n1")!;
  const n2 = document.getElementById("n2")!;
  const n3 = document.getElementById("n3")!;
  const n4 = document.getElementById("n4")!;
  n1.style.setProperty("--rot", "-2deg");
  n2.style.setProperty("--rot", "2.5deg");
  [n1, n2, n3, n4].forEach(bindNote);
  for (const [n, top] of [[n3, 0.2], [n4, 0.2 + TAB / H()]] as const) {
    n.classList.add("docked");
    makeTab(n, "right", H() * top);
  }
  const hero = desktop.offsetHeight;
  if (small() || scrollY > hero * 0.45) {
    for (const n of [n1, n2]) {
      n.classList.add("docked");
      makeTab(n, "right", H() * 0.2);
    }
    tucked = scrollY > hero * 0.45;
    return false;
  }
  const x = Math.max(W() * 0.56, 620);
  place(n1, Math.min(x, W() - 520), Math.min(150, hero * 0.2));
  place(n2, Math.min(x + 210, W() - 300), Math.min(330, hero * 0.45));
  return true;
}

let cx = 0;
let cy = 0;
const check = () => {
  if (stopped) throw new Error("stop");
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)).then(check);
const putCursor = (x: number, y: number) => {
  cx = x;
  cy = y;
  cursor.style.transform = `translate(${x}px, ${y}px)`;
};
async function go(x: number, y: number, ms = 700, drag?: HTMLElement) {
  const fx = cx;
  const fy = cy;
  const d = drag && pos(drag);
  await tween(
    ms,
    (t) => {
      putCursor(fx + (x - fx) * t, fy + (y - fy) * t);
      if (drag && d) place(drag, d.x + (cx - fx), d.y + (cy - fy));
    },
    true,
  );
  check();
}
async function click() {
  cursor.classList.add("down");
  await wait(140);
  cursor.classList.remove("down");
}
const at = (el: HTMLElement, fx = 0.5, fy = 0.5): [number, number] => {
  const r = el.getBoundingClientRect();
  return [r.left + r.width * fx, r.top + r.height * fy];
};

async function demo() {
  const note = document.getElementById("n1")!;
  const dentist = note.querySelectorAll<HTMLElement>(".task")[1];
  const expr = note.querySelector<HTMLElement>(".expr")!;
  const answer = note.querySelector<HTMLElement>("strong")!;
  const text = expr.textContent ?? "";

  putCursor(W() * 0.62, H() + 20);
  cursor.classList.add("on");
  await wait(300);

  for (;;) {
    const home = pos(note);
    await go(...at(note.querySelector<HTMLElement>(".bar")!, 0.35));
    cursor.classList.add("down");
    note.classList.add("lifted");
    await wait(200);
    await go(W() - note.offsetWidth * 0.65, cy + 40, 1100, note);
    cursor.classList.remove("down");
    const tab = await dock(note, "right", true);
    check();
    await wait(900);

    await go(...at(tab, 0.5, 0.4), 800);
    cursor.classList.add("down");
    await wait(200);
    undock(tab, cx - note.offsetWidth * 0.35, cy - 15);
    note.classList.add("lifted");
    await go(home.x + note.offsetWidth * 0.35, home.y + 15, 1100, note);
    cursor.classList.remove("down");
    note.classList.remove("lifted");
    await wait(500);

    await go(...at(dentist, 0.06, 0.55), 700);
    await click();
    dentist.classList.add("done");
    await wait(600);

    await go(...at(expr, 1.02, 0.6), 600);
    answer.textContent = "";
    expr.textContent = "";
    for (const ch of text) {
      expr.textContent += ch;
      await wait(70);
    }
    const kb = expr.getBoundingClientRect();
    key.style.left = kb.right + 6 + "px";
    key.style.top = kb.top - 26 + "px";
    key.classList.add("on");
    await wait(450);
    key.classList.remove("on");
    answer.textContent = "504";
    answer.classList.remove("pop");
    void answer.offsetWidth;
    answer.classList.add("pop");
    await wait(900);

    await go(W() * 0.86, H() * 0.86, 900);
    await wait(2200);
    dentist.classList.remove("done");
    await wait(600);
  }
}

function clock() {
  const now = new Date();
  const el = document.querySelector(".clock")!;
  el.querySelector("b")!.textContent = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  el.querySelector("small")!.textContent = now.toLocaleDateString();
}

document.querySelectorAll<HTMLElement>(".bento, .steps").forEach((list) =>
  [...list.children].forEach((el, i) => (el as HTMLElement).style.setProperty("--d", i * 0.08 + "s")),
);
const seen = new IntersectionObserver(
  (entries) =>
    entries.forEach((e) => {
      if (e.isIntersecting) {
        e.target.classList.add("in");
        seen.unobserve(e.target);
      }
    }),
  { rootMargin: "0px 0px -10% 0px" },
);
document.querySelectorAll(".reveal").forEach((el) => seen.observe(el));

const animate = layout();
layer.classList.remove("pending");
clock();
setInterval(clock, 15000);

addEventListener("pointermove", (e) => (mouse = { x: e.clientX, y: e.clientY }), { passive: true });
layer.addEventListener("pointerdown", takeOver, true);
addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.altKey && e.key.toLowerCase() === "n") {
    e.preventDefault();
    newNote(mouse.x, mouse.y);
  }
});
document.querySelector(".tray-tabby")!.addEventListener("click", (e) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  newNote(r.left - 80, r.top - 230);
});
addEventListener(
  "scroll",
  () => {
    const past = scrollY > desktop.offsetHeight * 0.45;
    if (past && !tucked) {
      tucked = true;
      takeOver();
      tuckAll();
    } else if (scrollY < 40) tucked = false;
  },
  { passive: true },
);
addEventListener("resize", () => {
  layer.querySelectorAll<HTMLElement>(".note:not(.docked)").forEach((n) => place(n, ...clamp(n, n.offsetLeft, n.offsetTop)));
  layer.querySelectorAll<HTMLElement>(".tab").forEach((t) => (t.style.top = Math.min(t.offsetTop, H() - TAB - 12) + "px"));
});

if (animate && !reduce) setTimeout(() => demo().catch(() => {}), 1200);
