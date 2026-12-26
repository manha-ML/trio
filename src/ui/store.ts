import { EventEmitter } from 'node:events';
import { StoppedError } from '../agents/base.js';
import { NAMES, type ActionRequest, type Choice, type Host, type TrioEvent } from '../core/types.js';

export type Item = { id: number } & (Exclude<TrioEvent, { t: 'tick' }> | { t: 'raw'; text: string } | { t: 'welcome' });
type Approval = { allow: boolean; remember?: boolean; message?: string };
export type Prompt =
  | { kind: 'approve'; req: ActionRequest; risky?: string; canRemember: boolean; always?: string; scope?: 'project' | 'session'; done: (a: Approval) => void }
  | { kind: 'choose'; q: string; choices: Choice[]; body?: string; /** you opened it yourself with a command, so Esc closes it and nothing changes */ menu?: boolean; done: (k: string) => void; fail: (e: Error) => void }
  | { kind: 'text'; q: string; /** what is already in the field */ start?: string; done: (s: string) => void; fail: (e: Error) => void };

/** Holds what is on screen. Lives outside React, so signing in (which hands the terminal over) loses nothing. */
export class Store extends EventEmitter implements Host {
  items: Item[] = [{ id: 0, t: 'welcome' }];
  prompts: Prompt[] = [];
  /** Questions you put aside with Esc, to talk about them first. They keep waiting. */
  private aside = new Set<Prompt>();
  /** The question that is on screen now. */
  get open(): Prompt | undefined { return this.prompts.find((p) => !this.aside.has(p)); }
  /** The question you put aside, if there is one. */
  get waiting(): Prompt | undefined { return this.prompts.find((p) => this.aside.has(p)); }
  putAside(p: Prompt): void { this.aside.add(p); if (!this.open) this.release(); this.changed(); }
  private pasted = '';
  /** You pasted onto a question that takes your own answer: go to the text field, with the text in it. Nothing is sent yet. */
  pasteAnswer(p: Prompt & { kind: 'choose' }, key: string, text: string): void { this.pasted = text; p.done(key); setImmediate(() => { this.pasted = ''; }); }
  takeBack(): void { this.aside.clear(); this.changed(); }
  /** When you pressed a key last. The dots at the top of the work area hop along. */
  poked = 0;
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
  /** What came in while a question was in front. Every new line above it would push the question around, so it comes after your answer. */
  private held: Item[] = [];
  get later(): number { return this.held.length; }
  /** Everything the team says and does. It is saved at once, also when it is shown later. */
  hear(e: TrioEvent): void {
    if (e.t === 'tick' || !this.open) { if (e.t === 'tick') this.changed(); else this.add(e); return; }
    if (e.t === 'phase') this.phase = e.title;
    this.held.push({ ...e, id: ++this.n }); this.saved?.(e); this.changed();
  }
  private release(): void { if (this.held.length) { this.items = [...this.items, ...this.held]; if (this.held.some((x) => x.t === 'msg' || x.t === 'phase')) this.quiet = false; this.held = []; } }
  /** Put an old chat back on screen without saving it a second time. */
  replay(entries: TrioEvent[]): void { for (const e of entries) this.add(e, false); }
  /** Redraw at most about 15 times a second, however fast three AIs talk. */
  changed(): void { this.timer ??= setTimeout(() => { this.timer = null; this.emit('change'); }, 66); }
  private push(p: Prompt): void { this.prompts = [...this.prompts, p]; this.changed(); }
  private close(p: Prompt): void { this.aside.delete(p); this.prompts = this.prompts.filter((x) => x !== p); this.release(); this.changed(); }

  approve(req: ActionRequest, o: { risky?: string; canRemember: boolean; always?: string; scope?: 'project' | 'session' }): Promise<Approval> {
    return new Promise((ok) => { const p: Prompt = { kind: 'approve', req, ...o, done: (a) => { this.close(p); this.add({ t: 'notice', level: a.allow ? 'ok' : 'warn', text: `${a.allow ? (a.remember ? (o.scope === 'project' ? 'Always allowed in this project' : 'Allowed until you close trio') : 'Allowed') : 'Not allowed'}: ${req.title}` }); ok(a); } }; this.push(p); });
  }
  /** The settings menus. Esc closes one, and whatever waits for the answer stops quietly. */
  menu(q: string, choices: Choice[]): Promise<string> { return this.choose(q, choices, undefined, true); }
  choose(q: string, choices: Choice[], body?: string, menu = false): Promise<string> {
    return new Promise((ok, no) => { const p: Prompt = { kind: 'choose', q, choices, ...(body ? { body } : {}), ...(menu ? { menu } : {}), done: (k) => { this.close(p); ok(k); }, fail: (e) => { this.close(p); no(e); } }; this.push(p); });
  }
  text(q: string): Promise<string> {
    const start = this.pasted; this.pasted = '';
    return new Promise((ok, no) => { const p: Prompt = { kind: 'text', q, ...(start ? { start } : {}), done: (s) => { this.close(p); ok(s); }, fail: (e) => { this.close(p); no(e); } }; this.push(p); });
  }
  cancelAll(): void { for (const p of [...this.prompts]) { if (p.kind === 'approve') p.done({ allow: false, message: 'Stopped by the user.' }); else p.fail(new StoppedError()); } }
  /** A new chat starts with an empty screen. */
  restart(): void { this.quiet = true; this.phase = ''; this.changed(); }
  unmount(): void { this.items = []; }
}

/** A waiting question in words, for the AI you talk about it with. */
export function inWords(p: Prompt): string {
  if (p.kind === 'text') return p.q;
  if (p.kind === 'choose') return `${p.q}\n${p.choices.map((c) => `- ${c.label}`).join('\n')}${p.body ? `\n\n${p.body}` : ''}`;
  const { req } = p;
  return `${NAMES[req.vendor]} asks for permission${req.label === 'chat' ? '' : ` while working on ${req.label}`}: ${req.command ?? req.title}${p.risky ? `\ntrio marked it, because it ${p.risky}.` : ''}\n- Yes, this once\n${p.canRemember ? "- Yes, and don't ask again\n" : ''}- No, and tell it what to do instead${req.detail ? `\n\n${req.detail.slice(0, 4000)}` : ''}`;
}
