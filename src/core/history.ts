import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectDir } from './config.js';
import { NAMES, type TrioEvent, type Vendor } from './types.js';

export type Entry = { at: string } & Extract<TrioEvent, { t: 'msg' | 'phase' | 'notice' }>;
/** Where each AI's own conversation is, and how much of the shared chat it has already seen. */
export interface ChatState { chats: Partial<Record<Vendor, string>>; seen: Partial<Record<Vendor, number>> }
export interface ChatInfo { id: string; startedAt: string; lastAt: string; title: string; messages: number }

/** Things shaped like keys are blanked before anything is written, so a pasted key never lands on disk or reaches another AI. */
const SECRETS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{20,}/g, /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}/g, /\bgithub_pat_[A-Za-z0-9_]{30,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g, /\bya29\.[0-9A-Za-z_-]{20,}/g, /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(rzp|sk|pk|rk)_(live|test)_[A-Za-z0-9]{10,}/g,
];
export const redact = (s: string): string => SECRETS.reduce((t, re) => t.replace(re, '[key removed]'), s);

const speaker = (e: Extract<Entry, { t: 'msg' }>): string => (e.who === 'you' ? 'You' : e.who === 'trio' ? 'trio' : `${NAMES[e.who]}${e.role && e.role !== 'chat' ? `, ${e.role}` : ''}`);
export const when = (iso: string): string => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const describe = (c: ChatInfo, n: number): string => `${n}. ${when(c.lastAt)} · ${c.messages} message${c.messages === 1 ? '' : 's'} · ${c.title}`;
export function transcript(entries: Entry[]): string {
  return entries.map((e) => (e.t === 'msg' ? `\n[${speaker(e)}] ${when(e.at)}\n${e.text}` : e.t === 'phase' ? `\n== ${e.title}` : `- ${e.text}`)).join('\n');
}

/**
 * One chat = one small text file per session, kept with the rest of trio's data in your home folder,
 * never inside the project. It is also the team's shared memory: an AI that missed part of the chat is caught up from here.
 */
export class History {
  readonly id: string;
  entries: Entry[] = [];
  state: ChatState = { chats: {}, seen: {} };
  private onDisk = false;

  constructor(private root: string, id?: string) {
    if (id) {
      const old = History.read(root, id); this.entries = old.entries; this.state = old.state; this.id = id; this.onDisk = true;
      // A crash can leave half a line at the end. Close it, so the next entry is not glued onto it and lost.
      if (!readFileSync(this.file, 'utf8').endsWith('\n')) appendFileSync(this.file, '\n');
      return;
    }
    const d = new Date(), p = (n: number): string => String(n).padStart(2, '0');
    this.id = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${randomBytes(2).toString('hex')}`;
  }
  static dir(root: string): string { return join(projectDir(root), 'chats'); }
  private get file(): string { return join(History.dir(this.root), `${this.id}.jsonl`); }
  get length(): number { return this.entries.length; }
  private write(o: object): void {
    try { appendFileSync(this.file, JSON.stringify(o) + '\n', { mode: 0o600 }); } catch { /* history must never stop the work */ }
  }

  add(e: TrioEvent | { t: string }): void {
    if (e.t !== 'msg' && e.t !== 'phase' && e.t !== 'notice') return;
    const ev = e as Extract<TrioEvent, { t: 'msg' | 'phase' | 'notice' }>;
    const entry: Entry = { ...(ev.t === 'phase' ? ev : { ...ev, text: redact(ev.text) }), at: new Date().toISOString() };
    this.entries.push(entry);
    if (this.onDisk) { this.write(entry); return; }
    // Nothing is saved until somebody actually says something, so opening and closing trio leaves no empty files.
    if (entry.t !== 'msg') return;
    mkdirSync(History.dir(this.root), { recursive: true });
    this.write({ t: 'meta', id: this.id, startedAt: this.entries[0]!.at, root: this.root });
    for (const x of this.entries) this.write(x);
    this.onDisk = true;
  }
  saveState(s: ChatState): void { this.state = s; if (this.onDisk) this.write({ t: 'state', ...s }); }

  /** What was said from entry `from` on, as text for an AI that was not there. `skip` is the message being sent right now. */
  since(from: number, skip = '', max = 8000): string {
    const lines = this.entries.slice(from).filter((e, i, a) => e.t === 'msg' && !(i === a.length - 1 && e.who === 'you' && skip && e.text.endsWith(redact(skip))))
      .map((e) => (e.t === 'msg' ? `[${speaker(e)}] ${e.text}` : ''));
    const all = lines.join('\n\n');
    return all.length > max ? `(earlier parts left out)\n…${all.slice(-max)}` : all;
  }

  static read(root: string, id: string): { entries: Entry[]; state: ChatState; startedAt: string } {
    const entries: Entry[] = []; let state: ChatState = { chats: {}, seen: {} }, startedAt = '';
    for (const line of readFileSync(join(History.dir(root), `${id}.jsonl`), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let o: Record<string, unknown>;
      try { o = JSON.parse(line) as Record<string, unknown>; } catch { continue; } // a half-written last line after a crash
      if (o.t === 'meta') startedAt = String(o.startedAt);
      else if (o.t === 'state') state = { chats: (o.chats ?? {}) as ChatState['chats'], seen: (o.seen ?? {}) as ChatState['seen'] };
      else if (o.t === 'msg' || o.t === 'phase' || o.t === 'notice') entries.push(o as unknown as Entry);
    }
    return { entries, state, startedAt: startedAt || entries[0]?.at || '' };
  }
  /** Saved chats for this project, newest first. */
  static list(root: string): ChatInfo[] {
    const dir = History.dir(root);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => {
      const id = f.slice(0, -6), r = History.read(root, id), msgs = r.entries.filter((e) => e.t === 'msg');
      const first = msgs.find((e) => e.t === 'msg' && e.who === 'you') ?? msgs[0];
      const title = (first?.t === 'msg' ? first.text : '').replace(/^\/\w+\s*/, '').split('\n')[0]!.slice(0, 70);
      return { id, startedAt: r.startedAt, lastAt: r.entries.at(-1)?.at ?? r.startedAt, title: title || '(no text)', messages: msgs.length };
    }).filter((c) => c.messages > 0).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }
  static find(root: string, text: string, max = 12): { n: number; chat: ChatInfo; who: string; snippet: string }[] {
    const q = text.toLowerCase(), out: { n: number; chat: ChatInfo; who: string; snippet: string }[] = [];
    History.list(root).forEach((chat, i) => {
      for (const e of History.read(root, chat.id).entries) {
        if (out.length >= max || e.t !== 'msg') continue;
        const at = e.text.toLowerCase().indexOf(q);
        if (at >= 0) out.push({ n: i + 1, chat, who: speaker(e), snippet: e.text.slice(Math.max(0, at - 50), at + q.length + 90).replace(/\s+/g, ' ') });
      }
    });
    return out;
  }
  /** Your own earlier messages, newest first, for the Up arrow. */
  static inputs(root: string, max = 50): string[] {
    const out: string[] = [];
    for (const c of History.list(root).slice(0, 10)) {
      for (const e of History.read(root, c.id).entries.reverse()) if (e.t === 'msg' && e.who === 'you' && !out.includes(e.text)) out.push(e.text);
      if (out.length >= max) break;
    }
    return out.slice(0, max);
  }
}
