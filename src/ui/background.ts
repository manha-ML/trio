import { DEPTH } from './depth.js';
import { isLight, setScheme, toHex, type Scheme } from './theme.js';

type In = NodeJS.ReadStream; type Out = NodeJS.WriteStream;
const ANSWER = /\x1b\]11;rgba?:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)[^\x07\x1b]*(?:\x07|\x1b\\)/i, END = /\x1b\[\?[\d;]*c/;

/**
 * Asks the terminal which background it has. Right after that comes a question every terminal answers, so one that does
 * not know the first question costs no waiting. Keys you press in the meantime are given back.
 */
export async function askTerminal(stdin: In = process.stdin, stdout: Out = process.stdout, ms = 400): Promise<Scheme | null> {
  if (!stdin.isTTY || !stdout.isTTY) return null;
  let got = '';
  await new Promise<void>((done) => {
    const on = (d: Buffer | string): void => { got += String(d); if (END.test(got)) end(); };
    const end = (): void => { clearTimeout(t); stdin.off('data', on); stdin.setRawMode(false); stdin.pause(); done(); };
    const t = setTimeout(end, ms);
    stdin.setRawMode(true); stdin.on('data', on); stdin.resume();
    stdout.write('\x1b]11;?\x07\x1b[c');
  });
  const typed = got.replace(ANSWER, '').replace(END, ''), m = ANSWER.exec(got);
  if (typed) stdin.unshift(Buffer.from(typed));
  await new Promise((r) => setTimeout(r, 100)); // the keyboard is only released a moment later
  return m ? (isLight(toHex(m.slice(1, 4).map((x) => Math.round((parseInt(x, 16) / (16 ** x.length - 1)) * 255)))) ? 'light' : 'dark') : null;
}
/** An answer that came too late must not look like something you typed. */
export const lateAnswer = (input: string): boolean => /\]?11;rgba?:|\[\?[\d;]*c$/.test(input);

/** Some terminals say it in the environment: "text;background", as numbers of the basic colours. */
export function fromEnv(env: Record<string, string | undefined> = process.env): Scheme | null {
  const n = /;(\d+)$/.exec(env.COLORFGBG ?? '')?.[1];
  return n === undefined ? null : n === '7' || n === '15' ? 'light' : 'dark';
}

let seen: Scheme | null = null;
/** "dark" and "light" are your choice. Anything else means: what the terminal says, or dark when it says nothing. */
export function applyTheme(setting: string): Scheme { const s = setting === 'dark' || setting === 'light' ? setting : seen ?? fromEnv() ?? 'dark'; setScheme(s); return s; }
export async function findTheme(setting: string): Promise<Scheme> {
  if (setting !== 'dark' && setting !== 'light' && DEPTH >= 8) seen = await askTerminal();
  return applyTheme(setting);
}
