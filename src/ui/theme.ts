import type { Vendor } from '../core/types.js';
import { DEPTH, type Depth } from './depth.js';

/**
 * Every colour of trio, named by its job. No other file holds a colour code.
 * The rules, checked by test/theme.test.js: nothing with a hue from 225 to 345 degrees, and text has a contrast of at
 * least 4.5 to 1 on every background it can stand on. Only disabled text and line numbers may be weaker.
 */
const DARK = {
  bgApp: '#06161B', bgPanel: '#0B242C', bgHover: '#123A46', bgSelected: '#0C2B55', bgAdded: '#04392A', bgRemoved: '#421A1A',
  border: '#24505C', borderFocused: '#00C6FF',
  textMain: '#E6F1EC', textSecondary: '#A3BCBA', textHint: '#82A4A2', textDisabled: '#5F7F80', textHeading: '#F4C667', textLink: '#7FE0FF',
  aiClaude: '#D9A441', aiGpt: '#4FE3C1', aiGemini: '#7DB4FF',
  statusSuccess: '#5DD36B', statusRunning: '#00C6FF', statusCaution: '#FFE45C', statusWarning: '#FF8B3D', statusError: '#FF7469',
  buttonText: '#06161B',
  buttonMain: '#00C6FF', buttonMainHover: '#7FE0FF', buttonMainPressed: '#0098C7',
  buttonApprove: '#5DD36B', buttonApproveHover: '#8BE596', buttonApprovePressed: '#3FAE4E',
  buttonDeny: '#FF7469', buttonDenyHover: '#FF9A91', buttonDenyPressed: '#D94F45',
  buttonDisabled: '#0B242C', buttonDisabledText: '#5F7F80',
  codeKeyword: '#00C6FF', codeFunction: '#F4C667', codeString: '#9BE58A', codeNumber: '#FF9F5F', codeType: '#4FE3C1', codeProperty: '#A6DDF5',
  codeVariable: '#E6F1EC', codeOperator: '#A3BCBA', codeComment: '#82A4A2', codeSpecial: '#FFE45C', codeError: '#FF7469',
  codeLineNumber: '#5F7F80', codeLineCurrent: '#F4C667', codeMatch: '#FFE45C', codeMatchText: '#06161B',
  diffAdded: '#5DD36B', diffRemoved: '#FF7469', diffFile: '#F4C667', diffHunk: '#7FE0FF',
  // What other tools mean with the sixteen basic colours. "Magenta" is orange on purpose.
  ansiBlack: '#0B242C', ansiRed: '#FF7469', ansiGreen: '#5DD36B', ansiYellow: '#D9A441', ansiBlue: '#7DB4FF', ansiMagenta: '#FF8B3D', ansiCyan: '#00C6FF', ansiWhite: '#A3BCBA',
  ansiBrightBlack: '#82A4A2', ansiBrightRed: '#FF9A91', ansiBrightGreen: '#9BE58A', ansiBrightYellow: '#FFE45C', ansiBrightBlue: '#A6DDF5', ansiBrightMagenta: '#FFB27A', ansiBrightCyan: '#7FE0FF', ansiBrightWhite: '#E6F1EC',
};
export type Tone = keyof typeof DARK;
export type Scheme = 'dark' | 'light';

/** For white terminals. Jobs that share a colour in the dark set share one here too. Filled buttons bring their own background, so they stay the same. */
const LIGHT: Record<Tone, string> = {
  ...DARK,
  bgApp: '#FFFFFF', bgPanel: '#EEF5F3', bgHover: '#D3EEF9', bgSelected: '#D3EEF9', bgAdded: '#D6F0E1', bgRemoved: '#FBE0DD',
  border: '#4F6A6A', borderFocused: '#006A8C',
  textMain: '#0B2A2B', textSecondary: '#3F5C5C', textHint: '#4F6A6A', textDisabled: '#4F6A6A', textHeading: '#7D5608', textLink: '#006A8C',
  aiClaude: '#7D5608', aiGpt: '#04664F', aiGemini: '#1B57B0',
  statusSuccess: '#1A6A2A', statusRunning: '#006A8C', statusCaution: '#9A4200', statusWarning: '#9A4200', statusError: '#B3231A',
  buttonDisabled: '#EEF5F3', buttonDisabledText: '#4F6A6A',
  codeKeyword: '#006A8C', codeFunction: '#7D5608', codeString: '#2C6620', codeNumber: '#9A4200', codeType: '#04664F', codeProperty: '#0C5570',
  codeVariable: '#0B2A2B', codeOperator: '#3F5C5C', codeComment: '#4F6A6A', codeSpecial: '#9A4200', codeError: '#B3231A',
  codeLineNumber: '#4F6A6A', codeLineCurrent: '#7D5608', codeMatch: '#9A4200', codeMatchText: '#FFFFFF',
  diffAdded: '#1A6A2A', diffRemoved: '#B3231A', diffFile: '#7D5608', diffHunk: '#006A8C',
  ansiBlack: '#0B2A2B', ansiRed: '#B3231A', ansiGreen: '#1A6A2A', ansiYellow: '#7D5608', ansiBlue: '#1B57B0', ansiMagenta: '#9A4200', ansiCyan: '#006A8C', ansiWhite: '#3F5C5C',
  ansiBrightBlack: '#4F6A6A', ansiBrightRed: '#B3231A', ansiBrightGreen: '#2C6620', ansiBrightYellow: '#9A4200', ansiBrightBlue: '#0C5570', ansiBrightMagenta: '#9A4200', ansiBrightCyan: '#006A8C', ansiBrightWhite: '#0B2A2B',
};

/** For dark terminals with 256 colours. null = left out there: tinted backgrounds make coloured text hard to read. */
const CODES: Record<Tone, number | null> = {
  bgApp: 233, bgPanel: 235, bgHover: 237, bgSelected: 24, bgAdded: null, bgRemoved: null, border: 239, borderFocused: 45,
  textMain: 255, textSecondary: 250, textHint: 109, textDisabled: 66, textHeading: 222, textLink: 117,
  aiClaude: 179, aiGpt: 79, aiGemini: 75,
  statusSuccess: 77, statusRunning: 45, statusCaution: 227, statusWarning: 208, statusError: 203,
  buttonText: 233, buttonMain: 45, buttonMainHover: 117, buttonMainPressed: 45, buttonApprove: 77, buttonApproveHover: 114, buttonApprovePressed: 77,
  buttonDeny: 203, buttonDenyHover: 203, buttonDenyPressed: 203, buttonDisabled: 235, buttonDisabledText: 66,
  codeKeyword: 45, codeFunction: 222, codeString: 114, codeNumber: 215, codeType: 79, codeProperty: 153, codeVariable: 255, codeOperator: 250,
  codeComment: 109, codeSpecial: 227, codeError: 203, codeLineNumber: 66, codeLineCurrent: 222, codeMatch: 227, codeMatchText: 233,
  diffAdded: 77, diffRemoved: 203, diffFile: 222, diffHunk: 117,
  ansiBlack: 235, ansiRed: 203, ansiGreen: 77, ansiYellow: 179, ansiBlue: 75, ansiMagenta: 208, ansiCyan: 45, ansiWhite: 250,
  ansiBrightBlack: 109, ansiBrightRed: 203, ansiBrightGreen: 114, ansiBrightYellow: 227, ansiBrightBlue: 153, ansiBrightMagenta: 215, ansiBrightCyan: 117, ansiBrightWhite: 255,
};

export const TONES = Object.keys(DARK) as Tone[];
/** The sixteen basic colours in the order tools number them. */
export const BASIC: Tone[] = ['ansiBlack', 'ansiRed', 'ansiGreen', 'ansiYellow', 'ansiBlue', 'ansiMagenta', 'ansiCyan', 'ansiWhite', 'ansiBrightBlack', 'ansiBrightRed', 'ansiBrightGreen', 'ansiBrightYellow', 'ansiBrightBlue', 'ansiBrightMagenta', 'ansiBrightCyan', 'ansiBrightWhite'];
export const AI: Record<Vendor, Tone> = { claude: 'aiClaude', gpt: 'aiGpt', gemini: 'aiGemini' };

// ---------- colour sums ----------
const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const toHex = (c: number[]): string => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
/** 0 to 360, or null for greys. */
export function hue(hex: string): number | null {
  const [r, g, b] = rgb(hex) as [number, number, number], top = Math.max(r, g, b), d = top - Math.min(r, g, b);
  if (!d) return null;
  return ((top === r ? (g - b) / d : top === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
}
/** Would people call this purple, violet, magenta or pink? Almost-greys do not count. */
export function purple(hex: string): boolean { const c = rgb(hex), h = hue(hex); return h !== null && h >= 225 && h <= 345 && Math.max(...c) - Math.min(...c) > 12; }
const light = (hex: string): number => { const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** 1 to 21, as in the accessibility guidelines. */
export const contrast = (a: string, b: string): number => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const isLight = (hex: string): boolean => light(hex) > 0.4;
/** The colour of a 256-colour code from 16 up. */
export function fromCode(n: number): string {
  if (n >= 232) return toHex(Array<number>(3).fill(8 + (n - 232) * 10));
  return toHex([Math.floor((n - 16) / 36), Math.floor((n - 16) / 6) % 6, (n - 16) % 6].map((v) => (v ? v * 40 + 55 : 0)));
}
const nearest = new Map<string, number>();
/** The closest 256-colour code that is not purple. With "side" it is never weaker: text not lighter, backgrounds not darker. */
export function toCode(hex: string, side?: 'text' | 'back'): number {
  const key = hex + side, hit = nearest.get(key); if (hit !== undefined) return hit;
  const want = rgb(hex); let best = 16, gap = Infinity;
  for (let n = 16; n < 256; n++) {
    const c = fromCode(n), h = hue(c);
    if (h !== null && h >= 225 && h <= 345) continue;
    if ((side === 'text' && light(c) > light(hex) + 0.002) || (side === 'back' && light(c) < light(hex) - 0.002)) continue;
    const d = rgb(c).reduce((s, v, i) => s + (v - want[i]!) ** 2, 0);
    if (d < gap) { gap = d; best = n; }
  }
  nearest.set(key, best); return best;
}

// ---------- the theme in use ----------
let scheme: Scheme = 'dark', depth: Depth = DEPTH;
export const setScheme = (s: Scheme): void => { scheme = s; };
export const setDepth = (d: Depth): void => { depth = d; };
export const theme = (): { scheme: Scheme; depth: Depth } => ({ scheme, depth });
/** The full colour behind a tone, also when the terminal shows fewer. */
export const hexOf = (t: Tone, s: Scheme = scheme): string => (s === 'dark' ? DARK : LIGHT)[t];
/** The 256-colour code of a tone. The light set has no codes of its own, so each light colour gets the closest one that is at least as easy to read. */
export function codeOf(t: Tone, s: Scheme = scheme): number | null {
  if (s === 'dark' || CODES[t] === null || (/^button/.test(t) && !/Disabled/.test(t))) return CODES[t];
  return toCode(LIGHT[t], /^bg|^buttonDisabled$|^codeMatchText$/.test(t) ? 'back' : 'text');
}
/** What the screen library needs. Nothing on terminals with 16 colours or fewer: those are the terminal's own, and could be purple. */
export function colour(t: Tone): string | undefined {
  if (depth < 8) return undefined;
  if (depth === 24) return hexOf(t);
  const n = codeOf(t); return n === null ? undefined : `ansi256(${n})`;
}
export const fg = (t: Tone): { color?: string } => { const c = colour(t); return c ? { color: c } : {}; };
export const bg = (t: Tone): { backgroundColor?: string } => { const c = colour(t); return c ? { backgroundColor: c } : {}; };

/** The escape code for a colour as "colour" gives it. */
export function escape(c: string, back = false): string {
  const n = /^ansi256\((\d+)\)$/.exec(c);
  return `${back ? 48 : 38};${n ? `5;${n[1]}` : `2;${rgb(c).join(';')}`}`;
}
/** Colour for text printed outside the full screen, such as the login menu. Plain text for files, pipes and NO_COLOR. */
export function paint(t: Tone, text: string, bold = false): string {
  const c = colour(t);
  return c ? `\x1b[${bold ? '1;' : ''}${escape(c)}m${text}\x1b[${bold ? '22;' : ''}39m` : text;
}

// ---------- signs ----------
/** The old Windows console has no picture for some signs, so it gets plain ones. */
const rich = process.platform !== 'win32' || Boolean(process.env.WT_SESSION ?? process.env.TERM_PROGRAM ?? process.env.ConEmuPID);
/** A dot on the ground, on its way, and at the top of its jump. */
export const HOP = rich ? ['.', '•', '˙'] as const : ['.', 'o', "'"] as const;
/** The faces of the three: awake, blinking, glad and asleep. All the same width. */
export const FACE = rich ? { open: '(•‿•)', blink: '(-‿-)', glad: '(^‿^)', sleep: '(-_-)' } as const : { open: '(o_o)', blink: '(-_-)', glad: '(^_^)', sleep: '(-.-)' } as const;
export const SIGN = { down: '↓', on: '●', off: '○', dot: '·', caution: '!', warning: '▲', bar: '▌', ...(rich ? { ok: '✓', no: '✗', now: '▸', point: '❯' } : { ok: '√', no: 'x', now: '►', point: '>' }) };

export const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, Math.max(0, n - 1))}…` : s);
/** "42s", "6m 20s", "1h 6m 20s" */
export const took = (ms: number): string => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}h ` : ''}${h || m ? `${m}m ` : ''}${s % 60}s`; };
/** "940", "81.4k", "1.2M" */
export const many = (n: number): string => (n < 1000 ? String(n) : n < 999_950 ? `${(n / 1000).toFixed(1)}k` : `${(n / 1_000_000).toFixed(1)}M`);
/** "1h 6m 20s · ↓ 81.4k tokens". Without tokens as long as the program told none. */
export const spent = (ms: number, tokens = 0, word = ' tokens'): string => `${took(ms)}${tokens ? ` ${SIGN.dot} ${SIGN.down} ${many(tokens)}${word}` : ''}`;
