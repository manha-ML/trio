import type { Mode, Vendor } from '../core/types.js';

/** Middle tones, so they can be read on dark and on light terminals. Colour never says something alone: there is always a word or a sign too. */
export const COLOR: Record<Vendor, string> = { claude: '#E08A6B', gpt: '#2FB588', gemini: '#5B95F5' };
export const MODE_COLOR: Record<Mode, string> = { plan: '#5B95F5', ask: '#8E9AA8', edits: '#2FB588', auto: '#D9A23B', yolo: '#E5534B' };
export const ACCENT = '#A77BF3', GOOD = '#2FB588', WARN = '#D9A23B', BAD = '#E5534B', CODE = '#C08BD9';

/** The old Windows console has no picture for these signs, so it gets plain ones. */
const rich = process.platform !== 'win32' || Boolean(process.env.WT_SESSION ?? process.env.TERM_PROGRAM ?? process.env.ConEmuPID);
export const SPIN = rich ? ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] : ['|', '/', '-', '\\'];
export const SIGN = rich ? { on: '●', off: '○', ok: '✓', no: '✗', now: '▸', point: '❯', dot: '·' } : { on: '●', off: '○', ok: '√', no: 'x', now: '►', point: '>', dot: '·' };

export const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, Math.max(0, n - 1))}…` : s);
export const clock = (ms: number): string => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** A colour between the three team colours, from 0 (Claude) over 0.5 (GPT) to 1 (Gemini). */
export function blend(at: number): string {
  const stops = [COLOR.claude, COLOR.gpt, COLOR.gemini].map(rgb), x = Math.max(0, Math.min(1, at)) * 2, i = Math.min(1, Math.floor(x));
  return `#${stops[i]!.map((c, k) => Math.round(c + (stops[i + 1]![k]! - c) * (x - i)).toString(16).padStart(2, '0')).join('')}`;
}

/** Colour for text printed outside the full screen, such as the login menu. Plain text for files, pipes, old terminals and NO_COLOR. */
export function paint(hex: string, text: string, out: { isTTY?: boolean; getColorDepth?: () => number } = process.stdout): string {
  return out.isTTY && (out.getColorDepth?.() ?? 1) >= 24 ? `\x1b[1;38;2;${rgb(hex).join(';')}m${text}\x1b[0m` : text;
}
