import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, extname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME } from './config.js';
import { run, WIN } from './proc.js';
import { inside } from './reach.js';

/**
 * Pictures you give to the team. trio keeps a copy under ~/.trio, never in your project, and your text holds only its name:
 * [image cart-3f2a91bc.png]. Whoever is given that text is given the picture too, today and when the work goes on tomorrow.
 */
export const IMAGES = join(HOME, 'images');
const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
/** Claude takes up to 5 MB in base64, which is the smallest limit of the three. */
const MOST = 3_700_000, HUGE = 60_000_000, AT_ONCE = 8, KEPT_DAYS = 90;

export interface Picture { name: string; path: string; type: string }

/** What a file really is, by its first bytes. The name can say anything. */
function typeOf(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
  if (/^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return '.gif';
  return b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? '.webp' : null;
}
const ps = (script: string, env: Record<string, string>): Promise<{ code: number; out: string }> => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], { cwd: tmpdir(), ms: 20_000, env });
const quoted = (s: string): string => `"${s.replace(/[\\"]/g, '\\$&')}"`;

/** A smaller copy, made with what the computer has. False when that is not possible. */
async function shrink(from: string, to: string): Promise<boolean> {
  if (WIN) await ps("Add-Type -AssemblyName System.Drawing; $i=[Drawing.Image]::FromFile($env:TRIO_FROM); $k=[Math]::Min(1,2000/[Math]::Max($i.Width,$i.Height)); $b=New-Object Drawing.Bitmap ([int]($i.Width*$k)),([int]($i.Height*$k)); $g=[Drawing.Graphics]::FromImage($b); $g.Clear([Drawing.Color]::White); $g.InterpolationMode='HighQualityBicubic'; $g.DrawImage($i,0,0,$b.Width,$b.Height); $b.Save($env:TRIO_TO,[Drawing.Imaging.ImageFormat]::Jpeg)", { TRIO_FROM: from, TRIO_TO: to });
  else if (process.platform === 'darwin') await run('sips', ['-s', 'format', 'jpeg', '-Z', '2000', from, '--out', to], { cwd: tmpdir(), ms: 20_000 });
  return existsSync(to) && statSync(to).size > 0 && statSync(to).size <= MOST;
}
/** Takes a copy of a picture and returns how it is called in your text. */
export async function keep(file: string): Promise<string> {
  const size = statSync(file).size, name = basename(file);
  if (size > HUGE) throw new Error(`${name} is too big for a picture (${Math.round(size / 1_000_000)} MB).`);
  const data = readFileSync(file), ext = typeOf(data); if (!ext) throw new Error(`${name} is not a picture the AIs can read. PNG, JPG, GIF and WebP work.`);
  mkdirSync(IMAGES, { recursive: true, mode: 0o700 });
  const stem = `${basename(file, extname(file)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'picture'}-${createHash('sha256').update(data).digest('hex').slice(0, 8)}`;
  if (size <= MOST) { const to = join(IMAGES, stem + ext); if (!existsSync(to)) writeFileSync(to, data, { mode: 0o600 }); return `[image ${stem}${ext}]`; }
  const to = join(IMAGES, `${stem}.jpg`);
  if (!existsSync(to) && !(await shrink(file, to))) { rmSync(to, { force: true }); throw new Error(`${name} is too big (${(size / 1_000_000).toFixed(1)} MB). Up to 3.7 MB works.`); }
  return `[image ${stem}.jpg]`;
}

/** The pictures a text speaks of. Only names from trio's own folder count, so no text can make trio send any other file. */
export function pictures(text: string): Picture[] {
  const names = [...new Set([...text.matchAll(/\[image ([a-z0-9][a-z0-9-]*\.(?:png|jpg|gif|webp))\]/g)].map((m) => m[1]!))];
  return names.map((name) => ({ name, path: join(IMAGES, name), type: TYPES[extname(name)]! })).filter((p) => existsSync(p.path)).slice(-AT_ONCE);
}
/** What stands before a picture, so an AI knows which one it is, and where the file is when the project needs it. */
export const caption = (p: Picture): string => `[image ${p.name}], given by the user. A copy of it, to look at or to copy from: ${p.path}\nWhen the user's text names a file of the project right before it, that file is the one meant, not this copy.`;
export const base64 = (p: Picture): string => readFileSync(p.path).toString('base64');

/**
 * The file a word names, as terminals write it when you drag one in: in quotes, with backslashes before spaces, or as a file: address.
 * Empty when there is none. A path to another computer (\\\\server\\... or //server/...) is never even looked at: Windows would send your login there.
 */
function fileIn(word: string): string { const p = pathIn(word); return /^[\\/]{2}/.test(p) || !isAbsolute(p) || !existsSync(p) ? '' : p; }
function pathIn(word: string): string {
  let w = word.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  if (/^file:\/\//i.test(w)) { try { w = fileURLToPath(w); } catch { return ''; } }
  else if (!WIN) w = w.replace(/\\(.)/g, '$1');
  return w.startsWith('~/') ? join(homedir(), w.slice(2)) : w;
}
const ANY = String.raw`\.(?:png|jpe?g|gif|webp)`;
const WORD = new RegExp(String.raw`"[^"\n]+${ANY}"|'[^'\n]+${ANY}'|(?:file:\/\/\/?|~\/|(?<![:/\\])\/|(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\)(?:\\ |[^\s"'\[\]])*?${ANY}(?![\w.-])`, 'gi');
/**
 * Replaces every full path of a picture in your text by its short name. What is no picture stays as you wrote it.
 * A picture that belongs to the project keeps its path too, because you may mean that file: "make public/logo.png smaller".
 */
export async function attach(text: string, root: string): Promise<{ text: string; problems: string[] }> {
  const problems: string[] = []; let out = '', last = 0;
  const all = text.trim(), whole = new RegExp(`${ANY}$`, 'i').test(all) && !/\n/.test(all) && fileIn(all) ? [{ 0: text, index: 0 }] : [...text.matchAll(WORD)];
  for (const m of whole) {
    const path = fileIn(m[0]); if (!path) continue;
    try { const name = named(path, root) + await keep(path); out += text.slice(last, m.index) + name; last = m.index + m[0].length; } catch (e) { problems.push((e as Error).message); }
  }
  return { text: out + text.slice(last), problems };
}

/** How a file of the project is called in it, the same in your folder and in every work copy. */
function named(path: string, root: string): string {
  if (!inside(root, path)) return '';
  const r = relative(realpathSync(root), realpathSync(path)).replace(/\\/g, '/'); return `${/\s/.test(r) ? `"${r}"` : r} `;
}

/** The picture in your clipboard, or the picture file you copied there. Null when there is none. */
export async function clipboard(): Promise<string | null> {
  mkdirSync(join(HOME, 'tmp'), { recursive: true, mode: 0o700 }); const to = join(HOME, 'tmp', `screenshot-${process.pid}.png`); rmSync(to, { force: true });
  try {
    if (WIN) {
      const r = await ps("Add-Type -AssemblyName System.Windows.Forms,System.Drawing; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $c=[Windows.Forms.Clipboard]; if($c::ContainsFileDropList()){$c::GetFileDropList()[0]}elseif($c::ContainsImage()){$c::GetImage().Save($env:TRIO_TO,[Drawing.Imaging.ImageFormat]::Png)}", { TRIO_TO: to });
      const file = r.out.trim(); if (file && fileIn(file)) return new RegExp(`${ANY}$`, 'i').test(file) ? await keep(file) : null;
    } else if (process.platform === 'darwin') {
      // A file copied in Finder comes with its icon as a picture, so the file goes first.
      const file = (await run('osascript', ['-e', 'POSIX path of (the clipboard as «class furl»)'], { cwd: tmpdir(), ms: 20_000 })).out.trim();
      if (file && fileIn(file)) return new RegExp(`${ANY}$`, 'i').test(file) ? await keep(file) : null;
      await run('osascript', ['-e', 'set d to the clipboard as «class PNGf»', '-e', `set f to open for access POSIX file ${quoted(to)} with write permission`, '-e', 'write d to f', '-e', 'close access f'], { cwd: tmpdir(), ms: 20_000 });
    } else throw new Error('On Linux trio cannot read pictures from the clipboard. Drag the file in, or type its full path.');
    return existsSync(to) && statSync(to).size ? await keep(to) : null;
  } finally { rmSync(to, { force: true }); }
}
/** Pictures nobody used for a long time go away again. */
export function tidy(now = Date.now()): void {
  let names: string[] = []; try { names = readdirSync(IMAGES); } catch { return; }
  for (const n of names) { const f = join(IMAGES, n); try { if (now - statSync(f).mtimeMs > KEPT_DAYS * 24 * 60 * 60_000) rmSync(f, { force: true }); } catch { /* in use */ } }
}
