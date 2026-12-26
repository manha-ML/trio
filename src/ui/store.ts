import { EventEmitter } from 'node:events';
import { StoppedError } from '../agents/base.js';
import type { ActionRequest, Choice, Host, TrioEvent } from '../core/types.js';

export type Item = { id: number } & (Exclude<TrioEvent, { t: 'tick' }> | { t: 'raw'; text: string } | { t: 'welcome' });
type Approval = { allow: boolean; remember?: boolean; message?: string };
export type Prompt =
  | { kind: 'approve'; req: ActionRequest; risky?: string; canRemember: boolean; always?: string; done: (a: Approval) => void }
  | { kind: 'choose'; q: string; choices: Choice[]; body?: string; done: (k: string) => void; fail: (e: Error) => void }
  | { kind: 'text'; q: string; done: (s: string) => void; fail: (e: Error) => void };

/** Holds what is on screen. Lives outside React, so signing in (which hands the terminal over) loses nothing. */
export class Store extends EventEmitter implements Host {
  items: Item[] = [{ id: 0, t: 'welcome' }];
  prompts: Prompt[] = [];
  /** The step the team is in. */
  phase = '';
  /** Nobody has said anything yet, so there is room for the start screen. */
  quiet = true;
  private n = 0;
  /** Called for everything that belongs in the saved chat. */
  saved: ((e: TrioEvent) => void) | null = null;
  private timer: NodeJS.Timeout | null = null;

  add(e: TrioEvent | { t: 'raw'; text: string }, save = true): void {
    if (e.t === 'phase') this.phase = e.title;
    if (e.t === 'msg' || e.t === 'phase') this.quiet = false;
    if (e.t !== 'tick') { this.items = [...this.items, { ...e, id: ++this.n }]; if (save && e.t !== 'raw') this.saved?.(e); }
    this.changed();
  }
  /** Put an old chat back on screen without saving it a second time. */
  replay(entries: TrioEvent[]): void { for (const e of entries) this.add(e, false); }
  /** Redraw at most about 15 times a second, however fast three AIs talk. */
  changed(): void { this.timer ??= setTimeout(() => { this.timer = null; this.emit('change'); }, 66); }
  private push(p: Prompt): void { this.prompts = [...this.prompts, p]; this.changed(); }
  private close(p: Prompt): void { this.prompts = this.prompts.filter((x) => x !== p); this.changed(); }

  approve(req: ActionRequest, o: { risky?: string; canRemember: boolean; always?: string }): Promise<Approval> {
    return new Promise((ok) => { const p: Prompt = { kind: 'approve', req, ...o, done: (a) => { this.close(p); this.add({ t: 'notice', level: a.allow ? 'ok' : 'warn', text: `${a.allow ? (a.remember ? 'Always allowed' : 'Allowed') : 'Not allowed'}: ${req.title}` }); ok(a); } }; this.push(p); });
  }
  choose(q: string, choices: Choice[], body?: string): Promise<string> {
    return new Promise((ok, no) => { const p: Prompt = { kind: 'choose', q, choices, ...(body ? { body } : {}), done: (k) => { this.close(p); ok(k); }, fail: (e) => { this.close(p); no(e); } }; this.push(p); });
  }
  text(q: string): Promise<string> {
    return new Promise((ok, no) => { const p: Prompt = { kind: 'text', q, done: (s) => { this.close(p); ok(s); }, fail: (e) => { this.close(p); no(e); } }; this.push(p); });
  }
  cancelAll(): void { for (const p of [...this.prompts]) { if (p.kind === 'approve') p.done({ allow: false, message: 'Stopped by the user.' }); else p.fail(new StoppedError()); } }
  /** A new chat starts with an empty screen. */
  restart(): void { this.quiet = true; this.phase = ''; this.changed(); }
  unmount(): void { this.items = []; }
}
