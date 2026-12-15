import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import NoteWindow from "./note/NoteWindow";
import "./styles.css";

const label = getCurrentWebviewWindow().label;
const id = label.startsWith("note-") ? label.slice(5) : null;

if (!import.meta.env.DEV) {
  document.addEventListener("contextmenu", (e) => e.preventDefault());
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>{id ? <NoteWindow id={id} /> : null}</StrictMode>,
);
