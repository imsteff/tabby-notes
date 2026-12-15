import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import NoteWindow from "./note/NoteWindow";
import Hub from "./hub/Hub";
import "./styles.css";

const label = getCurrentWebviewWindow().label;

if (!import.meta.env.DEV) {
  document.addEventListener("contextmenu", (e) => e.preventDefault());
}

const view = label === "hub" ? <Hub /> : label.startsWith("note-") ? <NoteWindow id={label.slice(5)} /> : null;

createRoot(document.getElementById("root")!).render(<StrictMode>{view}</StrictMode>);
