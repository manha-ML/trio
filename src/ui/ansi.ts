// Text from git, from other tools and from the AIs can carry its own colours. Here they become trio's colours.
import { BASIC, colour, contrast, fg, fromCode, hexOf, hue, purple, escape, theme, toCode, toHex, type Tone } from './theme.js';

export interface Span { text: string; color?: string; backgroundColor?: string; bold?: boolean; italic?: boolean; underline?: boolean; strikethrough?: boolean }
/** A basic colour by number, or a full colour. */
type Paint = number | string;
interface Look { fg?: Paint | undefined; bg?: Paint | undefined; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean; strikethrough?: boolean; swap?: boolean }

const COLOURS = /\x1b\[([0-9;:]*)m/g;
/** Everything else a tool can send: cursor moves, links, titles. It has no meaning here. */
const OTHER = /\x1b\](?:[^\x07\x1b]|\x1b(?!\\))*(?:\x07|\x1b\\|$)|\x1b\[(?![0-9;:]*m)[0-?]*[ -/]*[@-~]?|\x1b(?!\[)./g;
/** Only the words. For places where trio uses its own colour. */
export const plain = (text: string): string => (text.includes('\x1b') ? text.replace(OTHER, '').replace(COLOURS, '') : text);

const hexOfPaint = (p: Paint): string => (typeof p === 'number' ? hexOf(BASIC[p]!) : purple(p) ? hexOf('ansiMagenta') : p);
function show(p: Paint): string | undefined {
  if (typeof p === 'number') return colour(BASIC[p]!);
  if (theme().depth < 8) return undefined;
  if (purple(p)) return colour('ansiMagenta');
  if (theme().depth === 24) return p;
  const n = toCode(p), h = hue(fromCode(n));
  return h !== null && h >= 225 && h <= 345 ? colour('ansiMagenta') : `ansi256(${n})`;
}
const fromNumber = (n: number): Paint => (n < 16 ? n : fromCode(Math.min(255, n)));

function change(look: Look, codes: string): Look {
  // The form with colons has room for a colour space before the three values: 38:2::r:g:b. And 4:3 is a kind of underline, not italic.
  const c = codes.replace(/([345]8:2):\d*:(\d+:\d+:\d+)/g, '$1:$2').replace(/\b4:(\d)/g, (_, n: string) => (n === '0' ? '24' : '4')).replace(/:/g, ';').split(';').map((x) => Number(x || 0)); let l = { ...look };
  for (let i = 0; i < c.length; i++) {
    const n = c[i]!;
    if (n === 0) l = {};
    else if (n === 1) l.bold = true; else if (n === 2) l.dim = true; else if (n === 3) l.italic = true; else if (n === 4) l.underline = true; else if (n === 7) l.swap = true; else if (n === 9) l.strikethrough = true;
    else if (n === 22) { delete l.bold; delete l.dim; } else if (n === 23) delete l.italic; else if (n === 24) delete l.underline; else if (n === 27) delete l.swap; else if (n === 29) delete l.strikethrough;
    else if (n >= 30 && n <= 37) l.fg = n - 30; else if (n >= 90 && n <= 97) l.fg = n - 82; else if (n === 39) delete l.fg;
    else if (n >= 40 && n <= 47) l.bg = n - 40; else if (n >= 100 && n <= 107) l.bg = n - 92; else if (n === 49) delete l.bg;
    else if (n === 38 || n === 48 || n === 58) {
      const p: Paint | undefined = c[i + 1] === 5 ? fromNumber(c[i + 2] ?? 0) : c[i + 1] === 2 ? toHex([2, 3, 4].map((k) => Math.min(255, c[i + k] ?? 0))) : undefined;
      i += c[i + 1] === 5 ? 2 : c[i + 1] === 2 ? 4 : 0;
      if (p !== undefined && n !== 58) l[n === 38 ? 'fg' : 'bg'] = p;
    }
  }
  return l;
}
function dress(text: string, l: Look): Span {
  const s: Span = { text };
  for (const k of ['bold', 'italic', 'underline', 'strikethrough'] as const) if (l[k]) s[k] = true;
  let front = l.fg, back = l.bg;
  if (l.swap) { front = l.bg ?? hexOf('bgApp'); back = l.fg ?? hexOf('textMain'); }
  if (back !== undefined) {
    const b = show(back), on = hexOfPaint(back); if (b) s.backgroundColor = b;
    // A tool chose its pair of colours for another palette. If the pair cannot be read here, the text takes the best of ours.
    if (contrast(front === undefined ? hexOf('textMain') : hexOfPaint(front), on) < 4.5) { const best = (['buttonText', 'textMain', 'bgApp'] as Tone[]).sort((x, y) => contrast(hexOf(y), on) - contrast(hexOf(x), on))[0]!; return { ...s, ...fg(best) }; }
  } else if (front === 0 && theme().scheme === 'dark') front = 8; // black on a dark screen cannot be seen
  const f = front === undefined ? (l.dim ? colour('textHint') : undefined) : show(front);
  return f ? { ...s, color: f } : s;
}

/** Lines of pieces, each with its look in trio's colours. A colour that runs over a line end goes on in the next line. */
export function spans(text: string): Span[][] {
  if (!text.includes('\x1b')) return text.split('\n').map((l) => (l ? [{ text: l }] : []));
  const out: Span[][] = [[]]; let look: Look = {};
  text.replace(OTHER, '').split(COLOURS).forEach((part, i) => {
    if (i % 2) { look = change(look, part); return; }
    part.split('\n').forEach((l, k) => { if (k) out.push([]); if (l) out.at(-1)!.push(dress(l, look)); });
  });
  return out;
}
export const styled = (line: Span[] | undefined): boolean => Boolean(line?.some((s) => s.color ?? s.backgroundColor));

/** The same for text that is printed without the full screen, such as "trio history 2". Files and pipes get it unchanged. */
export function recolour(text: string, tty = Boolean(process.stdout.isTTY)): string {
  if (!tty || !text.includes('\x1b')) return text;
  return spans(text).map((l) => l.map((s) => {
    const on = [s.bold && '1', s.italic && '3', s.underline && '4', s.strikethrough && '9', s.color && escape(s.color), s.backgroundColor && escape(s.backgroundColor, true)].filter(Boolean).join(';');
    return on && theme().depth ? `\x1b[${on}m${s.text}\x1b[0m` : s.text;
  }).join('')).join('\n');
}
