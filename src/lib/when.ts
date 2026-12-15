const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_FULL = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAYS_FULL = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY = 864e5;

export const CLOCK = "◷";
const STAMP = /◷ (?:[A-Z][a-z]{2} )?(\d{1,2}) ([A-Z][a-z]{2}) · (\d{1,2}):(\d{2}) (AM|PM)/g;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function nameIndex(t: string, full: string[]) {
  if (t.length < 3) return -1;
  return full.findIndex((f) => f.startsWith(t));
}

function parseTime(t: string): [number, number] | null {
  if (t === "noon") return [12, 0];
  if (t === "midnight") return [0, 0];
  const m = /^(\d{1,2})(?::(\d{2}))?(am|pm|a|p)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59 || h > 23) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].startsWith("p") ? 12 : 0);
  } else if (!m[2] && h >= 1 && h <= 7) {
    h += 12;
  }
  return [h, min];
}

export function parseWhen(words: string[], now = new Date()): Date | null {
  const s = words
    .join(" ")
    .toLowerCase()
    .replace(/(\d)\s+(am|pm)\b/g, "$1$2")
    .replace(/[.,]$/, "")
    .trim();
  if (!s) return null;

  const rel = /^in\s+(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)$/.exec(s);
  if (rel) {
    const u = rel[2][0];
    const ms = u === "m" ? 6e4 : u === "h" ? 36e5 : u === "d" ? DAY : 7 * DAY;
    return new Date(now.getTime() + Number(rel[1]) * ms);
  }

  const toks = s.split(/\s+/).filter((t) => !["at", "on", "next", "this", "by"].includes(t));
  let day: Date | null = null;
  let weekday = -1;
  let time: [number, number] | null = null;
  let evening = false;

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!day && weekday < 0) {
      if (t === "today") {
        day = startOfDay(now);
        continue;
      }
      if (t === "tonight") {
        day = startOfDay(now);
        evening = true;
        continue;
      }
      if (["tomorrow", "tmr", "tmrw", "tom"].includes(t)) {
        day = addDays(startOfDay(now), 1);
        continue;
      }
      const wd = nameIndex(t, DAYS_FULL);
      if (wd >= 0) {
        weekday = wd;
        continue;
      }
      const mo = nameIndex(t, MONTHS_FULL);
      if (mo >= 0 && /^\d{1,2}$/.test(toks[i + 1] ?? "")) {
        day = new Date(now.getFullYear(), mo, Number(toks[++i]));
        if (day.getTime() < startOfDay(now).getTime()) day = new Date(now.getFullYear() + 1, mo, day.getDate());
        continue;
      }
      if (/^\d{1,2}$/.test(t) && nameIndex(toks[i + 1] ?? "", MONTHS_FULL) >= 0) {
        const m2 = nameIndex(toks[++i], MONTHS_FULL);
        day = new Date(now.getFullYear(), m2, Number(t));
        if (day.getTime() < startOfDay(now).getTime()) day = new Date(now.getFullYear() + 1, m2, Number(t));
        continue;
      }
    }
    if (!time) {
      const tm = parseTime(t);
      if (tm) {
        time = tm;
        continue;
      }
    }
    return null;
  }

  if (!day && weekday < 0 && !time) return null;
  const [h, m] = time ?? (evening ? [20, 0] : [9, 0]);

  if (weekday >= 0) {
    const diff = (weekday - now.getDay() + 7) % 7;
    let d = addDays(startOfDay(now), diff);
    d.setHours(h, m);
    if (d.getTime() <= now.getTime()) {
      d = addDays(d, 7);
      d.setHours(h, m);
    }
    return d;
  }
  if (day) {
    const d = new Date(day);
    d.setHours(h, m);
    return d.getTime() > now.getTime() ? d : null;
  }
  let d = startOfDay(now);
  d.setHours(h, m);
  if (d.getTime() <= now.getTime()) {
    d = addDays(d, 1);
    d.setHours(h, m);
  }
  return d;
}

export function stamp(d: Date): string {
  const h = d.getHours() % 12 || 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${CLOCK} ${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} · ${h}:${mm} ${d.getHours() < 12 ? "AM" : "PM"}`;
}

export function findReminder(line: string, now = new Date()): { text: string; at: Date } | null {
  const at = line.lastIndexOf("@");
  if (at < 0 || (at > 0 && !/\s/.test(line[at - 1]))) return null;
  const words = line.slice(at + 1).split(" ");
  for (let k = Math.min(words.length, 5); k >= 1; k--) {
    const d = parseWhen(words.slice(0, k), now);
    if (d) {
      const tail = words.slice(k).join(" ").trim();
      const head = line.slice(0, at);
      return { text: `${head}${stamp(d)}${tail ? " " + tail : ""}`, at: d };
    }
  }
  return null;
}

function fromMatch(m: RegExpExecArray, now: Date): number {
  const mo = MONTHS.indexOf(m[2]);
  let h = Number(m[3]) % 12;
  if (m[5] === "PM") h += 12;
  const build = (y: number) => new Date(y, mo, Number(m[1]), h, Number(m[4])).getTime();
  let t = build(now.getFullYear());
  if (t < now.getTime() - 180 * DAY) t = build(now.getFullYear() + 1);
  else if (t > now.getTime() + 185 * DAY) t = build(now.getFullYear() - 1);
  return t;
}

export function reminderTimes(body: string, now = new Date()): number[] {
  const out: number[] = [];
  for (const m of body.matchAll(STAMP)) out.push(fromMatch(m as RegExpExecArray, now));
  return [...new Set(out)].sort((a, b) => a - b);
}

export function splitStamps(text: string, now = new Date()): { text: string; at?: number }[] {
  const parts: { text: string; at?: number }[] = [];
  let last = 0;
  for (const m of text.matchAll(STAMP)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: text.slice(last, i) });
    parts.push({ text: m[0], at: fromMatch(m as RegExpExecArray, now) });
    last = i + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function relative(t: number, now = Date.now()): string {
  const d = new Date(t);
  const diff = t - now;
  if (diff > 0 && diff < 60 * 6e4) return `in ${Math.max(1, Math.round(diff / 6e4))} min`;
  const h = d.getHours() % 12 || 12;
  const time = `${h}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}`;
  const today = startOfDay(new Date(now)).getTime();
  const that = startOfDay(d).getTime();
  if (that === today) return `Today ${time}`;
  if (that === today + DAY) return `Tomorrow ${time}`;
  if (that > today && that < today + 7 * DAY) return `${DAYS[d.getDay()]} ${time}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${time}`;
}

export function ago(t: number, now = Date.now()): string {
  const s = (now - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
