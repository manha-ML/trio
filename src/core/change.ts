import { redact } from './redact.js';

/** One place in a file where an AI changed something, as its own program reports it. */
export interface Change { path: string; /** each with "+", "-" or a space in front */ lines: string[]; /** number of the first line, when it is known */ at?: number; /** what happened to the whole file */ file?: 'new' | 'gone'; /** not for the screen, because it may hold a key */ hidden?: boolean }

const cut = (s: string): string[] => { const l = s.replace(/\r\n?/g, '\n').split('\n'); if (l.at(-1) === '') l.pop(); return l; };
const AROUND = 2, MOST = 250_000;

/** What is different between two texts, with two lines around each place. "from" is the number of the first line, when the texts are only a part of the file. */
export function compare(path: string, before: string, after: string, from: number | null = 1): Change[] {
  const a = cut(before), b = cut(after); let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const x = a.slice(s, a.length - e), y = b.slice(s, b.length - e), all: string[] = a.slice(0, s).map((l) => ` ${l}`);
  if (!x.length && !y.length) return [];
  if (x.length * y.length > MOST) all.push(...x.map((l) => `-${l}`), ...y.map((l) => `+${l}`));
  else {
    // The longest run of lines both have, found from the end, so it can be read from the start.
    const w = y.length + 1, t = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let k = y.length - 1; k >= 0; k--) t[i * w + k] = x[i] === y[k] ? t[(i + 1) * w + k + 1]! + 1 : Math.max(t[(i + 1) * w + k]!, t[i * w + k + 1]!);
    let i = 0, k = 0;
    while (i < x.length || k < y.length) {
      if (i < x.length && k < y.length && x[i] === y[k]) { all.push(` ${x[i++]}`); k++; }
      else if (i < x.length && (k >= y.length || t[(i + 1) * w + k]! >= t[i * w + k + 1]!)) all.push(`-${x[i++]}`);
      else all.push(`+${y[k++]}`);
    }
  }
  all.push(...a.slice(a.length - e).map((l) => ` ${l}`));
  const near = all.map((_, i) => all.slice(Math.max(0, i - AROUND), i + AROUND + 1).some((l) => l[0] !== ' ')), out: Change[] = []; let n = from ?? 0;
  all.forEach((l, i) => { if (near[i]) { if (!near[i - 1]) out.push({ path, lines: [], ...(from === null ? {} : { at: n }) }); out.at(-1)!.lines.push(l); } if (l[0] !== '-') n++; });
  return out;
}
/** Reads the "@@ -1,2 +1,3 @@" form that git and GPT's program use. */
export function fromPatch(path: string, patch: string): Change[] {
  const out: Change[] = [];
  for (const l of cut(patch)) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l);
    if (h) out.push({ path, lines: [], at: Number(h[1]) }); else if (out.length && /^[-+ ]/.test(l)) out.at(-1)!.lines.push(l); else if (out.length && l === '') out.at(-1)!.lines.push(' ');
  }
  return out.filter((c) => c.lines.length);
}
export const whole = (path: string, text: string, file: 'new' | 'gone'): Change[] => [{ path, lines: cut(text).map((l) => `${file === 'new' ? '+' : '-'}${l}`), at: 1, file }];
export const count = (c: Change[], sign: '+' | '-'): number => c.reduce((n, x) => n + x.lines.filter((l) => l[0] === sign).length, 0);
/** Without anything that looks like a key. A private key goes over many lines, and each of them has to go. */
export function clean(lines: string[]): string[] {
  let key = false;
  return lines.map((l) => {
    if (/-----BEGIN [A-Z ]*PRIVATE KEY/.test(l)) key = true;
    const out = key || /^.\s*["'`]?[A-Za-z0-9+/]{60,}={0,2}(?:\\n)?["'`]?[,;+]?\s*$/.test(l) ? `${l[0]}[key removed]` : l[0] + redact(l.slice(1));
    if (/-----END /.test(l)) key = false;
    return out;
  });
}
