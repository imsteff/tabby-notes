import { invoke } from "@tauri-apps/api/core";

export type Side = "left" | "right";

export interface Note {
  id: string;
  body: string;
  color: string;
  theme: string;
  x: number;
  y: number;
  w: number;
  h: number;
  docked: Side | null;
  dockY: number;
  alwaysOnTop: boolean;
  rolled: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export const COLORS = ["butter", "blush", "sage", "mist", "lavender", "midnight"] as const;

export const getNote = (id: string) => invoke<Note>("get_note", { id });
export const saveNote = (note: Note) => invoke<void>("save_note", { note });
export const deleteNote = (id: string) => invoke<void>("delete_note", { id });
export const newNote = (x?: number, y?: number) => invoke<Note>("new_note", { x, y });
