export const UNCHECKED = "[ ] ";
export const CHECKED = "[x] ";
const MARK = /^\[( |x)\] /;

export function lineAt(text: string, pos: number) {
  const p = Math.min(Math.max(pos, 0), text.length);
  const start = text.lastIndexOf("\n", p - 1) + 1;
  const nl = text.indexOf("\n", p);
  const end = nl === -1 ? text.length : nl;
  return { start, end, line: text.slice(start, end) };
}

export function replaceLine(text: string, start: number, end: number, line: string) {
  return text.slice(0, start) + line + text.slice(end);
}

export function toggleLine(text: string, pos: number) {
  const { start, end, line } = lineAt(text, pos);
  let next: string;
  let delta: number;
  if (line.startsWith(UNCHECKED)) {
    next = CHECKED + line.slice(4);
    delta = 0;
  } else if (line.startsWith(CHECKED)) {
    next = line.slice(4);
    delta = -4;
  } else {
    next = UNCHECKED + line;
    delta = 4;
  }
  return { text: replaceLine(text, start, end, next), pos: Math.max(start, pos + delta) };
}

export function onEnter(text: string, pos: number) {
  const { start, end, line } = lineAt(text, pos);
  if (!MARK.test(line)) return null;
  if (line.length === 4) return { text: replaceLine(text, start, end, ""), pos: start };
  return { text: text.slice(0, pos) + "\n" + UNCHECKED + text.slice(pos), pos: pos + 5 };
}

export function toggleAt(text: string, pos: number): string | null {
  const { start, end, line } = lineAt(text, pos);
  const m = MARK.exec(line);
  if (!m || pos - start > 3) return null;
  const next = (m[1] === "x" ? UNCHECKED : CHECKED) + line.slice(4);
  return replaceLine(text, start, end, next);
}

export interface Item {
  start: number;
  text: string;
  done: boolean;
}

export function items(text: string): Item[] {
  const out: Item[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const m = MARK.exec(line);
    if (m) out.push({ start: offset, text: line.slice(4), done: m[1] === "x" });
    offset += line.length + 1;
  }
  return out;
}

export function setDone(text: string, item: Item, done: boolean) {
  return text.slice(0, item.start) + (done ? CHECKED : UNCHECKED) + text.slice(item.start + 4);
}

export function clearDone(text: string) {
  return text
    .split("\n")
    .filter((l) => !l.startsWith(CHECKED))
    .join("\n");
}
