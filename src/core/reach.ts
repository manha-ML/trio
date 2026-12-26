import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { parts, unwrap } from './risk.js';

const WIN = process.platform === 'win32';
const env = (name: string): string | undefined => Object.entries(process.env).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];

/** Ways to write "my home folder", or another folder of yours, without spelling it out. */
const PLACES: Record<string, () => string | undefined> = {
  home: homedir, userprofile: homedir, homepath: homedir,
  appdata: () => env('APPDATA'), localappdata: () => env('LOCALAPPDATA'), onedrive: () => env('OneDrive'), xdg_config_home: () => env('XDG_CONFIG_HOME') ?? join(homedir(), '.config'),
};
const START = String.raw`(?<=^|[\s"'\`=(<>,;|&\[{@+])`, REST = String.raw`[^\s"'\`<>|;&(){},]*`;
const PLACE = new RegExp(String.raw`${START}(?:~(?=[\\/\s"']|$)|\$\{?(?:env:)?(\w+)\}?|%(\w+)%)(${REST})`, 'gi');
const DRIVE = new RegExp(String.raw`${START}[a-z]:[\\/]${REST}`, 'gi');
const SLASH = new RegExp(String.raw`${START}/(?!/)${REST}`, 'gi');
const UP = new RegExp(String.raw`${START}(?:[\w.@-]+[\\/])*\.\.(?:[\\/]${REST})?(?=$|[\s"'\`<>|;&(){},])`, 'g');
const QUOTED = /"([^"\n]*)"|'([^'\n]*)'/g;

/** One written path as a full path, or null when it is something else, such as a web route or the switch /s. */
function full(text: string, base: string): string | null {
  const place = /^(?:~|\$\{?(?:env:)?(\w+)\}?|%(\w+)%)([\s\S]*)$/i.exec(text);
  if (place) {
    const name = (place[1] ?? place[2] ?? 'home').toLowerCase(), dir = PLACES[name]?.();
    return dir && /^([\\/]|$)/.test(place[3]!) ? join(dir, place[3]!) : null;
  }
  if (/^[a-z]:[\\/]/i.test(text)) return WIN ? resolve(text) : null;
  if (text.startsWith('/')) {
    // Git Bash writes C:\Users as /c/Users.
    const m = /^\/([a-z])(\/.*|$)/i.exec(text);
    if (WIN) return m && existsSync(`${m[1]}:\\`) ? resolve(`${m[1]}:\\${m[2]!.slice(1)}`) : null;
    return existsSync(`/${text.split('/')[1]}`) ? resolve(text) : null;
  }
  return /(^|[\\/])\.\.([\\/]|$)/.test(text) ? resolve(base, text) : null;
}

/**
 * The files and folders outside plain sight that a command names: ~, $HOME, full paths and "..".
 * It follows cd, and leaves out the program that is started. It reads what is written, so a script can still hide things.
 */
export function namedPaths(command: string, cwd: string): string[] {
  const out = new Set<string>();
  let base = cwd;
  for (const part of parts(unwrap(command))) {
    const program = /^\s*(?:\w+=\S*\s+)*(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(part);
    const started = program?.[1] ?? program?.[2] ?? program?.[3] ?? '';
    const rest = program ? part.slice(program[0].length) : part;
    // An assignment such as X=~/a is not a program, and neither is a redirect.
    const text = /[=<>]/.test(started) ? part : rest;
    const found: string[] = [];
    for (const m of text.matchAll(QUOTED)) found.push(m[1] ?? m[2] ?? '');
    for (const re of [PLACE, DRIVE, SLASH, UP]) for (const m of text.matchAll(re)) found.push(m[0]);
    const paths = found.map((f) => full(f.trim(), base)).filter((p): p is string => p !== null);
    for (const p of paths) out.add(p);
    if (/^(cd|chdir|pushd|set-location|sl)$/i.test(started)) {
      const to = rest.trim().replace(/^\/d\s+/i, '').replace(/^-(literal)?path\s+/i, '').replace(/^(["'])(.*)\1$/, '$2');
      if (!to) out.add(homedir());
      base = paths[0] ?? (to && !isAbsolute(to) ? resolve(base, to) : base);
    }
  }
  return [...out].filter((p) => !/^[\\/]dev[\\/](null|stdin|stdout|stderr|tty|fd)/.test(p));
}
