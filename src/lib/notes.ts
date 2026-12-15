import { invoke } from "@tauri-apps/api/core";

export type Side = "left" | "right";

export interface Note {
  id: string;
  body: string;
  color: string;
  theme: string;
  emoji: string;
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

export function titleOf(body: string): string {
  const line = body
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
export const getAutostart = () => invoke<boolean>("get_autostart");
export const setAutostart = (on: boolean) => invoke<boolean>("set_autostart", { on });
