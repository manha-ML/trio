import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { namedPaths } from './reach.js';
import { classify, parts, rememberable, secretFile, unwrap } from './risk.js';
import type { ActionRequest, Host, Mode, Verdict } from './types.js';

/** Resolve symlinks even for files that do not exist yet (macOS /tmp is really /private/tmp). */
function real(p: string): string {
  if (existsSync(p)) return realpathSync.native(p);
  const up = dirname(p);
  return up === p ? p : join(real(up), basename(p));
}
export function inside(dir: string, file: string): boolean {
  const r = relative(real(dir), real(isAbsolute(file) ? file : resolve(dir, file)));
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}
const temporary = (p: string): boolean => [tmpdir(), ...(process.platform === 'win32' ? [] : ['/tmp'])].some((t) => inside(t, p));

/** Does this command search every file here, also the hidden ones? Then a .env in the folder would be shown as well. */
function sweeps(command: string): boolean {
  const cmd = unwrap(command);
  return (/\bselect-string\b/i.test(cmd) && /\s-r(ec\w*)?\b/i.test(cmd))
    || parts(cmd).some((p) => !/\s--include/.test(p) && /^[ef]?grep\b.*\s(-[a-z]*r|--(dereference-)?recursive)|^rg\b.*\s(-[a-z]*u|-\.|--hidden|--no-ignore|--unrestricted)|^ag\b.*\s(-[a-z]*[ua]|--hidden|--unrestricted|--all)/i.test(p));
}
function secretHere(dir: string, skipIgnored = false): string | undefined {
  try {
    const rules = skipIgnored && existsSync(join(dir, '.gitignore')) ? readFileSync(join(dir, '.gitignore'), 'utf8').split('\n').map((l) => l.trim().replace(/^(\*\*)?\//, '')) : [];
    return readdirSync(dir).filter(secretFile).find((f) => !rules.some((l) => l === f || (l.endsWith('*') && l.length > 1 && f.startsWith(l.slice(0, -1))) || (l.startsWith('*.') && f.endsWith(l.slice(1)))));
  } catch { return undefined; }
}

type Decision = { d: 'allow' } | { d: 'deny'; why: string } | { d: 'ask'; risky?: string; key?: string };

/**
 * The single place where permission is decided. Each vendor CLI is told to ask about everything;
 * this class answers. One policy for three AIs, so no AI is looser than another.
 */
export class Gate {
  private remembered = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private pending = new Set<ActionRequest>();
  /** True while you still have to answer something for this piece of work. That time is not held against the AI. */
  waiting(vendor: string, label: string): boolean { return [...this.pending].some((r) => r.vendor === vendor && r.label === label); }
  constructor(public mode: Mode, public host: Host, private log: (r: ActionRequest, v: Verdict, how: string) => void = () => {}) {}

  decide(r: ActionRequest): Decision {
    const readOnly = r.access === 'read' || this.mode === 'plan';
    if (this.mode === 'yolo' && !readOnly) return { d: 'allow' };
    const risk = r.kind === 'command' ? classify(r.command ?? '') : null;
    const paths = r.kind === 'command' ? namedPaths(r.command ?? '', r.cwd) : r.paths ?? [];
    const outside = paths.filter((p) => !inside(r.cwd, p));
    const secret = paths.find(secretFile);

    // Looking: a vendor's own read and search tools, and commands that only look. The same rules for both.
    if (r.kind === 'read' || risk?.level === 'safe') {
      if (secret) return { d: 'ask', risky: `reads a file that may hold secrets (${basename(secret)})` };
      const own = r.sweep ? secretHere(r.cwd, true) : r.kind === 'command' && sweeps(r.command ?? '') ? secretHere(r.cwd) : undefined;
      if (own) return { d: 'ask', risky: `searches every file here, also ${own}`, key: 'read:search in every file here' };
      const personal = outside.find((p) => inside(homedir(), p));
      return personal && this.mode !== 'auto' && this.mode !== 'yolo' ? { d: 'ask', risky: `reads your files outside the project (${personal})`, key: `read:${dirname(personal)}` } : { d: 'allow' };
    }
    if (readOnly) {
      if (r.kind === 'fetch') return { d: 'allow' };
      return { d: 'deny', why: 'This step is read-only. Do not change files or run commands that change anything; answer from what you can read.' };
    }
    if (r.kind === 'edit') {
      if (paths.some((p) => /(^|[\\/])\.git([\\/]|$)/.test(p))) return { d: 'ask', risky: 'edits git internals' };
      if (secret) return { d: 'ask', risky: `edits a file that may hold secrets (${basename(secret)})` };
      if (outside.length) return { d: 'ask', risky: `writes outside the working folder (${outside[0]})` };
      if (!paths.length) return { d: 'ask' };
      return this.mode === 'ask' ? this.ask('edit') : { d: 'allow' };
    }
    if (r.kind === 'command') {
      if (risk?.level === 'risky') return { d: 'ask', risky: risk.why };
      const away = outside.find((p) => !temporary(p));
      if (away) return { d: 'ask', risky: `works outside the project (${away})` };
      if (this.mode === 'auto') return { d: 'allow' };
      const needs = rememberable(r.command ?? '');
      if (!needs) return { d: 'ask' };
      const open = [...new Set(needs.filter((n) => !this.covered(n.words)).map((n) => n.key))];
      // "Always" answers for one command. With two new ones in a line it would be unclear what you said yes to.
      return !open.length ? { d: 'allow' } : open.length === 1 ? { d: 'ask', key: `cmd:${open[0]}` } : { d: 'ask' };
    }
    if (r.kind === 'fetch') return this.mode === 'ask' ? this.ask('fetch') : { d: 'allow' };
    return this.ask(`tool:${r.title.split(' ')[0]}`);
  }
  /** "npm test" covers "npm test -- --watch", never "npm test2" and never a second command behind &&. */
  private covered(words: string[]): boolean {
    return this.rules.some((k) => { const w = k.startsWith('cmd:') ? k.slice(4).split(/\s+/) : []; return w.length > 0 && w.every((x, i) => words[i] === x); });
  }
  private ask(key: string): Decision { return this.remembered.has(key) ? { d: 'allow' } : { d: 'ask', key }; }
  private settle(d: Decision): Decision { return d.d === 'ask' && d.key && this.remembered.has(d.key) ? { d: 'allow' } : d; }

  async request(r: ActionRequest, signal?: AbortSignal): Promise<Verdict> {
    const first = this.settle(this.decide(r));
    if (first.d === 'allow') { this.log(r, { allow: true }, 'policy'); return { allow: true }; }
    if (first.d === 'deny') { const v = { allow: false, message: first.why }; this.log(r, v, 'policy'); return v; }
    // One question on screen at a time. Decide again when our turn comes: you may have said "always" or changed mode meanwhile.
    const turn = this.queue.then(async (): Promise<Verdict> => {
      if (signal?.aborted) return { allow: false, message: 'Stopped by the user.' };
      const now = this.settle(this.decide(r));
      if (now.d === 'allow') return { allow: true };
      if (now.d === 'deny') return { allow: false, message: now.why };
      const a = await this.host.approve(r, { ...(now.risky ? { risky: now.risky } : {}), canRemember: now.key !== undefined, ...(now.key ? { always: always(now.key) } : {}) });
      if (a.allow && a.remember && now.key) this.remembered.add(now.key);
      return a.allow ? { allow: true } : { allow: false, message: a.message?.trim() || 'The user said no. Do not try the same thing another way; choose a different approach or finish and explain.' };
    });
    this.queue = turn.catch(() => undefined);
    this.pending.add(r);
    const v = await turn.finally(() => this.pending.delete(r));
    this.log(r, v, 'user');
    return v;
  }
  /** From /allow. False when the command could start anything, so it always has to ask. */
  allowAlways(prefix: string): boolean {
    const p = prefix.trim().replace(/\s+/g, ' '), line = `${p} x`, one = rememberable(line);
    if (one?.length !== 1 || unwrap(line) !== line) return false;
    this.remembered.add(`cmd:${p}`); return true;
  }
  get rules(): string[] { return [...this.remembered]; }
}
/** A rule in words, for the question on screen and for /status. */
export const always = (key: string): string => (key === 'edit' ? 'file edits' : key === 'fetch' ? 'using the internet' : key.startsWith('read:search') ? key.slice(5) : key.startsWith('read:') ? `reading in ${key.slice(5)}` : `"${key.replace(/^\w+:/, '')}"`);
export const prettyCommand = (c: string): string => unwrap(c).trim();
