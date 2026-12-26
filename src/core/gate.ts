import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { classify, rememberKey, unwrap } from './risk.js';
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
const isSecret = (p: string): boolean => /(^|[\\/])(\.ssh|\.aws|\.gnupg|\.kube|\.netrc|\.npmrc|\.codex|\.credentials[^\\/]*|id_(rsa|ed25519)[^\\/]*|\.env(\.(?!example|sample|template)[\w.-]+)?)([\\/]|$)/i.test(p);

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
    const paths = r.paths ?? [];
    const outside = paths.filter((p) => !inside(r.cwd, p));
    const secret = paths.find(isSecret);
    const risk = r.kind === 'command' ? classify(r.command ?? '') : null;

    if (this.mode === 'yolo' && !readOnly) return { d: 'allow' };

    if (r.kind === 'read') {
      if (secret) return { d: 'ask', risky: `reads a file that may hold secrets (${basename(secret)})` };
      const personal = outside.find((p) => inside(homedir(), p));
      return personal && this.mode !== 'auto' && this.mode !== 'yolo' ? { d: 'ask', risky: `reads your files outside the project (${personal})`, key: `read:${dirname(personal)}` } : { d: 'allow' };
    }
    if (readOnly) {
      if (r.kind === 'fetch') return { d: 'allow' };
      if (r.kind === 'command' && risk?.level === 'safe') return { d: 'allow' };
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
      if (risk?.level === 'safe' || this.mode === 'auto') return { d: 'allow' };
      return this.ask(`cmd:${rememberKey(r.command ?? '')}`);
    }
    if (r.kind === 'fetch') return this.mode === 'ask' ? this.ask('fetch') : { d: 'allow' };
    return this.ask(`tool:${r.title.split(' ')[0]}`);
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
      const a = await this.host.approve(r, { ...(now.risky ? { risky: now.risky } : {}), canRemember: now.key !== undefined });
      if (a.allow && a.remember && now.key) this.remembered.add(now.key);
      return a.allow ? { allow: true } : { allow: false, message: a.message?.trim() || 'The user said no. Do not try the same thing another way; choose a different approach or finish and explain.' };
    });
    this.queue = turn.catch(() => undefined);
    this.pending.add(r);
    const v = await turn.finally(() => this.pending.delete(r));
    this.log(r, v, 'user');
    return v;
  }
  allowAlways(prefix: string): void { this.remembered.add(`cmd:${prefix.trim()}`); }
  get rules(): string[] { return [...this.remembered]; }
}
export const prettyCommand = (c: string): string => unwrap(c).trim();
