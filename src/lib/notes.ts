import { invoke } from "@tauri-apps/api/core";

export type Side = "left" | "right";

export interface Note {
  id: string;
  body: string;
  color: string;
  theme: string;
  emoji: string;
  images: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  docked: Side | null;
  dockY: number;
  alwaysOnTop: boolean;
  rolled: boolean;
  reminders: number[];
  fired: number[];
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export const COLORS = ["butter", "peach", "blush", "lavender", "mist", "sage", "graphite", "midnight"] as const;

export const EMOJIS = ["😊", "🐱", "⭐", "❤️", "🔥", "✅", "📌", "💡", "📚", "💼", "🛒", "💰", "🏠", "✈️", "🎵", "☕", "🌱"];

export function firstEmoji(text: string): string {
  const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const { segment } of seg.segment(text)) if (/\p{Extended_Pictographic}/u.test(segment)) return segment;
  return "";
}

const TOKEN = /^!\[\]\(tabby:([0-9a-f-]{36}\.(?:png|jpg|gif|webp|bmp))\)$/;

export const imageToken = (name: string) => `![](tabby:${name})`;

export function plain(body: string): string {
  return body
    .split("\n")
    .filter((l) => !TOKEN.test(l))
    .join("\n");
}

export interface Parts {
  texts: string[];
  starts: number[];
  names: string[];
}

export function splitBody(body: string, images: string[]): Parts {
  const texts: string[] = [];
  const starts: number[] = [];
  const names: string[] = [];
  let cur: string[] = [];
  let start = 0;
  let pos = 0;
  for (const line of body.split("\n")) {
    const m = TOKEN.exec(line);
    if (m && images.includes(m[1])) {
      texts.push(cur.join("\n"));
      starts.push(start);
      names.push(m[1]);
      cur = [];
      start = pos + line.length + 1;
    } else {
      cur.push(line);
    }
    pos += line.length + 1;
  }
  texts.push(cur.join("\n"));
  starts.push(start);
  return { texts, starts, names };
}

export function joinBody(texts: string[], names: string[]): string {
  const out = [texts[0]];
  names.forEach((n, i) => out.push(imageToken(n), texts[i + 1]));
  return out.join("\n");
}

export function withTokens(body: string, images: string[]): string {
  const used = splitBody(body, images).names;
  const missing = images.filter((n) => !used.includes(n));
  return missing.length ? [...missing.map(imageToken), body].join("\n") : body;
}

function partAt(p: Parts, pos: number): number {
  let i = p.starts.length - 1;
  while (i > 0 && p.starts[i] > pos) i--;
  return i;
}

export function localPos(p: Parts, pos: number): [number, number] {
  const i = partAt(p, pos);
  return [i, Math.min(Math.max(pos - p.starts[i], 0), p.texts[i].length)];
}

export function insertImage(body: string, images: string[], pos: number, name: string) {
  const p = splitBody(body, images);
  const [i, local] = localPos(p, pos);
  let before = p.texts[i].slice(0, local);
  let after = p.texts[i].slice(local);
  if (before.endsWith("\n")) before = before.slice(0, -1);
  if (after.startsWith("\n")) after = after.slice(1);
  p.texts.splice(i, 1, before, after);
  p.names.splice(i, 0, name);
  const text = joinBody(p.texts, p.names);
  return { text, pos: splitBody(text, [...images, name]).starts[i + 1] };
}

export function dropImage(body: string, images: string[], name: string): string {
  const p = splitBody(body, images);
  const k = p.names.indexOf(name);
  if (k < 0) return body;
  const a = p.texts[k];
  const b = p.texts[k + 1];
  p.texts.splice(k, 2, !a ? b : !b ? a : `${a}\n${b}`);
  p.names.splice(k, 1);
  return joinBody(p.texts, p.names);
}

export function titleOf(body: string): string {
  const line = plain(body)
    .split("\n")
    .map((l) => l.replace(/^\[[ x]\] /, "").trim())
    .find((l) => l.length > 0);
  return line ?? "Untitled note";
}

export function nextReminder(n: Pick<Note, "reminders" | "fired">, now = Date.now()): number | null {
  const next = n.reminders.filter((r) => r > now && !n.fired.includes(r));
  return next.length ? Math.min(...next) : null;
}

export const getNote = (id: string) => invoke<Note>("get_note", { id });
export const listNotes = () => invoke<Note[]>("list_notes");
export const saveNote = (note: Note) => invoke<void>("save_note", { note });
export const deleteNote = (id: string) => invoke<void>("delete_note", { id });
export const restoreNote = (id: string) => invoke<void>("restore_note", { id });
export const purgeNote = (id: string) => invoke<void>("purge_note", { id });
export const emptyTrash = () => invoke<void>("empty_trash");
export const newNote = (x?: number, y?: number) => invoke<Note>("new_note", { x, y });
export const focusNote = (id: string) => invoke<void>("focus_note", { id });
export const addImage = (id: string, bytes: Uint8Array) =>
  invoke<Note>("add_image", bytes, { headers: { "x-note": id } });
export const addImageFile = (id: string, path: string) => invoke<Note>("add_image_file", { id, path });
export const removeImage = (id: string, name: string) => invoke<Note>("remove_image", { id, name });

const urls = new Map<string, Promise<string>>();
export function imageUrl(name: string): Promise<string> {
  let u = urls.get(name);
  if (!u) {
    u = invoke<ArrayBuffer>("read_image", { name }).then((b) => URL.createObjectURL(new Blob([b])));
    u.catch(() => urls.delete(name));
    urls.set(name, u);
  }
  return u;
}

export const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i;
export const getAutostart = () => invoke<boolean>("get_autostart");
export const setAutostart = (on: boolean) => invoke<boolean>("set_autostart", { on });
