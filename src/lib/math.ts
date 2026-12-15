const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function format(n: number): string {
  return fmt.format(Math.abs(n) < 1e-9 ? 0 : n);
}

export function evaluate(input: string): number | null {
  const s = input
    .replace(/[$,\s_]/g, "")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/(\d)x(?=[\d(])/gi, "$1*");
  if (!s || !/^[\d.()+\-*/^%]+$/.test(s) || !/\d/.test(s)) return null;

  type V = { v: number; pct: boolean };
  let i = 0;
  const peek = () => s[i];
  const plain = (x: V) => (x.pct ? x.v / 100 : x.v);

  function num(): number {
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (!m) throw new Error("number");
    i += m[0].length;
    return parseFloat(m[0]);
  }
  function primary(): number {
    if (peek() === "(") {
      i++;
      const v = expr();
      if (s[i] !== ")") throw new Error("paren");
      i++;
      return v;
    }
    return num();
  }
  function postfix(): V {
    const v = primary();
    if (peek() === "%") {
      i++;
      return { v, pct: true };
    }
    return { v, pct: false };
  }
  function unary(): V {
    if (peek() === "-") {
      i++;
      const u = unary();
      return { v: -u.v, pct: u.pct };
    }
    if (peek() === "+") {
      i++;
      return unary();
    }
    return postfix();
  }
  function power(): V {
    const b = unary();
    if (peek() === "^") {
      i++;
      const e = power();
      return { v: Math.pow(plain(b), plain(e)), pct: false };
    }
    return b;
  }
  function term(): V {
    let l = power();
    while (peek() === "*" || peek() === "/") {
      const op = s[i++];
      const r = power();
      l = { v: op === "*" ? plain(l) * plain(r) : plain(l) / plain(r), pct: false };
    }
    return l;
  }
  function expr(): number {
    let v = plain(term());
    while (peek() === "+" || peek() === "-") {
      const op = s[i++];
      const r = term();
      const rv = r.pct ? (v * r.v) / 100 : r.v;
      v = op === "+" ? v + rv : v - rv;
    }
    return v;
  }

  try {
    const v = expr();
    return i === s.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

const EQ = /^(\[[ x]\] )?(.*?\S)\s*=\s*([^=]*)$/;

export function solveLine(line: string): string | null {
  const m = EQ.exec(line);
  if (!m) return null;
  const v = evaluate(m[2]);
  if (v === null) return null;
  return `${m[1] ?? ""}${m[2]} = ${format(v)}`;
}

export function liveResult(line: string): number | null {
  const lhs = line.includes("=") ? line.slice(0, line.indexOf("=")) : line;
  const t = lhs.replace(/^\[[ x]\] /, "");
  if (!/\d/.test(t) || !/[+*/^%]|\d\s*-/.test(t)) return null;
  return evaluate(t);
}
