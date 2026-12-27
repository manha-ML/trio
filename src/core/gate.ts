import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { guarded, lasts, REMOVES, stops } from './auto.js';
import { HOME } from './config.js';
import { IMAGES } from './images.js';
import { inside, locked, namedPaths, withoutTools } from './reach.js';
import { redact } from './redact.js';
import { MIND } from './tally.js';
import { classify, movesBranches, parts, reaching, rememberable, saving, secretFile, unwrap } from './risk.js';
import type { ActionRequest, Host, Mode, Verdict } from './types.js';
export { inside };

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

type Scope = 'project' | 'session';
type Decision = { d: 'allow' } | { d: 'deny'; why: string } | { d: 'ask'; risky?: string; /** what "don't ask again" would cover */ key?: string; /** and how long; only commands are kept for the project */ scope?: Scope };
/** A yes to these very words, and nothing else. Not offered when a key or password stands in them, because it would be saved. */
const exact = (command: string, scope: Scope | null): { key?: string; scope?: Scope } => { const c = unwrap(command).trim(); return scope && c.length <= 2000 && redact(c) === c ? { key: `exact:${c}`, scope } : {}; };

/** The label of a talk about a question that waits for the user. */
export const TALK = 'discussion';
/** Where the AIs and trio keep their settings and logins. A change there could switch off the questions themselves. */
const PRIVATE = [HOME, ...['.trio', '.claude', '.claude.json', '.codex', '.gemini', '.antigravity'].map((x) => join(homedir(), x))];
const unasked = (push: boolean): string => `The user has not asked for a ${push ? 'push, so nothing is pushed' : 'commit, so nothing is added or committed'}. That is no error and nothing is missing: leave ${push ? 'the work on this computer' : 'your changes in the files'} and go on with your task. Do not try it another way and do not ask for it. If you think they did ask for it, tell them to write: ${push ? 'commit and push it' : 'commit it'}`;
/** Git commands that send work to a server. */
const SENDS = /\b(push|send-pack|gh|glab|hub)\b/i;
const COPIES = join(HOME, 'wt'), COPY = /^(cp|copy|xcopy|robocopy|copy-item|cpi)\b/i, MOVE = /^(mv|move|move-item|mi|ren|rename|rename-item)\b/i;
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
  /** In auto mode: why a git command of the team still needs your yes, going by your own words. The team knows them. */
  limit: (part: string) => string | null = () => null;
  /** Did the user ask for that, a commit or a push? The team knows their words. Without that an AI may not do it, and nobody is bothered with a question. */
  asked: (r: ActionRequest, push: boolean, part?: string) => boolean = () => true;
  /** Files with keys or logins that this git command would send out. */
  leaks: (cwd: string, command: string) => Promise<string[]> = async () => [];
  /** "kept": the rules you saved for this project, and where a new one goes. */
  constructor(public mode: Mode, public host: Host, private log: (r: ActionRequest, v: Verdict, how: string) => void = () => {}, private kept: { rules: string[]; save: (key: string, on: boolean) => void; /** the project's own folder */ root?: string } = { rules: [], save: () => {} }) { for (const k of kept.rules) this.remembered.add(k); }

  decide(r: ActionRequest): Decision {
    const readOnly = r.access === 'read' || this.mode === 'plan', saves = !readOnly && r.kind === 'command' && this.hereabouts(r) ? saving(r.command ?? '') : [];
    const no = saves.find((x) => !this.asked(r, SENDS.test(x), x)); if (no) return { d: 'deny', why: unasked(SENDS.test(no) && this.asked(r, false)) };
    if (this.mode === 'yolo' && !readOnly) return { d: 'allow' };
    const risk = r.kind === 'command' ? classify(r.command ?? '') : null;
    const paths = r.kind === 'command' ? namedPaths(r.command ?? '', r.cwd) : r.paths ?? [];
    const given = this.given(r), outside = paths.filter((p) => !inside(r.cwd, p) && !given(p));
    const secret = paths.find(secretFile);

    // Looking: a vendor's own read and search tools, and commands that only look. The same rules for both.
    if (r.kind === 'read' || risk?.level === 'safe') {
      if (this.mode === 'auto') { const key = paths.find((p) => guarded(p, this.own(r))); return key ? { d: 'ask', risky: `reads a file that may hold secrets (${basename(key)})` } : { d: 'allow' }; }
      if (secret) return { d: 'ask', risky: `reads a file that may hold secrets (${basename(secret)})` };
      const own = r.sweep ? secretHere(r.cwd, true) : r.kind === 'command' && sweeps(r.command ?? '') ? secretHere(r.cwd) : undefined;
      if (own) return { d: 'ask', risky: `searches every file here, also ${own}`, key: 'read:search in every file here' };
      const personal = outside.find((p) => inside(homedir(), p));
      return personal && this.mode !== 'yolo' ? { d: 'ask', risky: `reads your files outside the project (${personal})`, key: `read:${dirname(personal)}` } : { d: 'allow' };
    }
    if (readOnly) {
      if (r.kind === 'fetch') return { d: 'allow' };
      return { d: 'deny', why: 'This step is read-only. Do not change files or run commands that change anything; answer from what you can read.' };
    }
    if (r.kind === 'edit') {
      if (paths.some((p) => /(^|[\\/])\.git([\\/]|$)/.test(p))) return { d: 'ask', risky: 'edits git internals' };
      const auto = this.mode === 'auto', key = auto ? paths.find((p) => guarded(p, this.own(r))) : secret;
      if (key) return { d: 'ask', risky: `edits a file that may hold secrets (${basename(key)})` };
      if (auto && outside.length) return this.elsewhere(r, outside);
      if (outside.length) return { d: 'ask', risky: `writes outside the working folder (${outside[0]})` };
      if (!paths.length) return { d: 'ask' };
      return this.mode === 'ask' ? this.ask('edit') : { d: 'allow' };
    }
    if (r.kind === 'command') {
      const command = r.command ?? '';
      // A work copy shares git with your project, so a push or a branch moved there reaches further than the copy, and nobody has reviewed it yet.
      const far = !inside(COPIES, r.cwd) ? [] : outside.length && movesBranches(command) ? [command] : reaching(command);
      const early = (risky: string): Decision => ({ d: 'ask', risky, ...exact(command, 'session') });
      const why = far.some((x) => SENDS.test(x)) ? 'sends out work that is not reviewed yet' : 'changes a branch or tag of your project before the review';
      if (this.mode === 'auto') {
        const stop = risk?.level === 'risky' ? stops(command, this.own(r), inside(COPIES, r.cwd)) : null;
        if (stop) return { d: 'ask', risky: stop, ...exact(command, lasts(command, r.cwd)) };
        const next = this.elsewhere(r, namedPaths(withoutTools(command), r.cwd).filter((p) => !inside(r.cwd, p)));
        const no = next.d === 'allow' ? far.map((x) => this.limit(x)).find(Boolean) : null;
        return no ? early(no) : next;
      }
      const away = outside.find((p) => !temporary(p)), stop = risk?.level === 'risky' ? risk.why : null;
      if (stop) return { d: 'ask', risky: stop, ...(away ? {} : exact(command, lasts(command, r.cwd))) };
      if (away) return { d: 'ask', risky: `works outside the project (${away})` };
      if (far.length) return early(why);
      const needs = rememberable(r.command ?? '');
      if (!needs) return { d: 'ask', ...exact(command, 'project') };
      const open = [...new Set(needs.filter((n) => !this.covered(n.words)).map((n) => n.key))];
      // "Always" answers for one command. With two new ones in a line it would be unclear what you said yes to, so then it is that whole line.
      return !open.length ? { d: 'allow' } : open.length === 1 ? { d: 'ask', key: `cmd:${open[0]}`, scope: 'project' } : { d: 'ask', ...exact(command, 'project') };
    }
    if (r.kind === 'fetch') return this.mode === 'ask' ? this.ask('fetch') : { d: 'allow' };
    if (this.mode === 'auto') return REMOVES.test(r.title) || /\b(drop|truncate)\s+(table|database|schema)\b|\bdelete\s+from\b/i.test(r.detail ?? '') ? { d: 'ask', risky: 'may delete something' } : { d: 'allow' };
    return this.ask(`tool:${r.title.split(' ')[0]}`);
  }
  /** Is it about this project? In a throwaway folder of its own, as for a test, an AI may use git as it likes. */
  private hereabouts(r: ActionRequest): boolean {
    const there = [...(r.command ?? '').matchAll(/(?:\s-C|\bcd(?:\s+\/d)?|\bpushd|\bset-location(?:\s+-(?:literal)?path)?)\s+("[^"]+"|'[^']+'|[^\s"';&|)]+)/gi)].map((m) => namedPaths(`cat ${m[1]}`, r.cwd)[0]).filter((p) => p !== undefined);
    return !there.length || there.some((p) => this.own(r).some((d) => inside(d, p) || inside(p, d)));
  }
  /** The folders an AI works in: where it is now, and the project itself. */
  private own(r: ActionRequest): string[] { return this.kept.root ? [r.cwd, this.kept.root] : [r.cwd]; }
  /** The pictures you gave to the team are theirs to look at and to copy, wherever they work, but not to change or to move away. */
  private given(r: ActionRequest): (p: string) => boolean {
    const there = (word: string | undefined): boolean => Boolean(word) && namedPaths(`cat ${word}`, r.cwd).some((p) => inside(IMAGES, p));
    const changes = r.kind === 'edit' || (r.kind === 'command' && parts(unwrap(r.command ?? '')).some((x) => MOVE.test(x) || (COPY.test(x) && there(/("[^"]*"|'[^']*'|\S+)\s*$/.exec(x)?.[1])) || [...x.matchAll(/>\s*("[^"]*"|'[^']*'|[^\s>&|]+)/g)].some((m) => there(m[1]))));
    return (p) => !changes && inside(IMAGES, p);
  }
  /** Auto mode, outside the working folder. That goes on, except in two places. */
  private elsewhere(r: ActionRequest, away: string[]): Decision {
    const given = this.given(r), outside = away.filter((p) => !given(p));
    // A task has its own copy. Your real folder and the other copies stay as they are, and nobody has to ask you for that.
    const taken = (p: string): boolean => inside(COPIES, p) || Boolean(this.kept.root && inside(this.kept.root, p));
    if (inside(COPIES, r.cwd) && outside.some(taken)) {
      const from = r.kind === 'command' && parts(unwrap(r.command ?? '')).every((x) => { const named = namedPaths(x, r.cwd), last = namedPaths(`cat ${/("[^"]*"|'[^']*'|\S+)\s*$/.exec(x)?.[1] ?? ''}`, r.cwd); return !named.some((p) => !inside(r.cwd, p) && taken(p)) || (COPY.test(x) && !last.some((p) => !inside(r.cwd, p) && taken(p))); });
      if (!from) return { d: 'deny', why: `That is outside your own copy of the project. Your copy has the same files: work only in ${r.cwd}. Reading elsewhere and copying a file from there into your copy is fine.` };
    }
    const own = outside.find((p) => !inside(COPIES, p) && PRIVATE.some((d) => inside(d, p)));
    return own ? { d: 'ask', risky: `changes the settings of trio or of an AI (${own})` } : { d: 'allow' };
  }
  /** "npm test" covers "npm test -- --watch", never "npm test2" and never a second command behind &&. */
  private covered(words: string[]): boolean {
    return this.rules.some((k) => { const w = k.startsWith('cmd:') ? k.slice(4).split(/\s+/) : []; return w.length > 0 && w.every((x, i) => words[i] === x); });
  }
  private ask(key: string): Decision { return this.remembered.has(key) ? { d: 'allow' } : { d: 'ask', key }; }
  private settle(d: Decision): Decision { return d.d === 'ask' && d.key && this.remembered.has(d.key) ? { d: 'allow' } : d; }

  /** The decision, after a look at what a push would send. A key that is out cannot be taken back, so no saved yes and no words of yours cover that. */
  private async judge(r: ActionRequest): Promise<Decision> {
    const d = this.settle(this.decide(r)), command = r.kind === 'command' ? r.command ?? '' : '';
    if (d.d === 'deny' || this.mode === 'yolo' || !reaching(command).some((x) => SENDS.test(x))) return d;
    const files = await this.leaks(r.cwd, command).catch(() => null);
    return !files ? { d: 'ask', risky: 'sends out work, and trio could not check it for keys' } : files.length ? { d: 'ask', risky: `sends out what may be a key or login: ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}` } : d;
  }
  async request(r: ActionRequest, signal?: AbortSignal): Promise<Verdict> {
    const first = await this.judge(r);
    if (first.d === 'allow') { this.log(r, { allow: true }, 'policy'); return { allow: true }; }
    if (first.d === 'deny') { const v = { allow: false, message: first.why }; this.log(r, v, 'policy'); return v; }
    // While you talk about a question, that talk must not raise another one: this queue may be waiting for the first.
    if (r.label === TALK || r.label === MIND) { const v = { allow: false, message: 'Nobody can approve this now. Answer from what you can read without asking.' }; this.log(r, v, 'policy'); return v; }
    // One question on screen at a time. Decide again when our turn comes: you may have said "always" or changed mode meanwhile.
    const turn = this.queue.then(async (): Promise<Verdict> => {
      if (signal?.aborted) return { allow: false, message: 'Stopped by the user.' };
      const now = await this.judge(r);
      if (now.d === 'allow') return { allow: true };
      if (now.d === 'deny') return { allow: false, message: now.why };
      const a = await this.host.approve(r, { ...(now.risky ? { risky: now.risky } : {}), canRemember: now.key !== undefined, ...(now.key ? { always: always(now.key), scope: now.scope ?? 'session' } : {}) });
      if (a.allow && a.remember && now.key) this.remember(now.key, now.scope);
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
    this.remember(`cmd:${p}`, 'project'); return true;
  }
  private remember(key: string, scope: Scope = 'session'): void { this.remembered.add(key); if (scope === 'project') this.kept.save(key, true); }
  /** Ask about this again. */
  forget(key: string): void { this.remembered.delete(key); this.kept.save(key, false); }
  get rules(): string[] { return [...this.remembered]; }
}
/** A rule in words, for the question on screen and for /status. */
export const always = (key: string): string => (key.startsWith('exact:') ? 'exactly this command' : key === 'edit' ? 'file edits' : key === 'fetch' ? 'using the internet' : key.startsWith('read:search') ? key.slice(5) : key.startsWith('read:') ? `reading in ${key.slice(5)}` : `"${key.replace(/^\w+:/, '')}"`);
export const prettyCommand = (c: string): string => unwrap(c).trim();
