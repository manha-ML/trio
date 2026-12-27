import './temp.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function tempHome() { const d = mkdtempSync(join(tmpdir(), 'trio-home-')); process.env.TRIO_HOME = d; return d; }
export function tempRepo(files) {
  const d = mkdtempSync(join(tmpdir(), 'trio-repo-'));
  for (const [f, c] of Object.entries(files)) { mkdirSync(join(d, f, '..'), { recursive: true }); writeFileSync(join(d, f), c); }
  const g = (...a) => execFileSync('git', a, { cwd: d, encoding: 'utf8' });
  g('init', '-q', '-b', 'main'); g('config', 'core.autocrlf', 'false'); g('config', 'user.name', 'Test'); g('config', 'user.email', 't@t'); g('add', '-A'); g('commit', '-qm', 'start');
  return { dir: d, g };
}
export const j = (o) => ({ text: '```json\n' + JSON.stringify(o) + '\n```' });

/** An AI whose answers come from a function, so a test can make it behave well or badly. */
export class FakeAgent {
  constructor(vendor, brain, log) { this.vendor = vendor; this.brain = brain; this.log = log; this.n = 0; }
  async turn(o) {
    this.log.push({ vendor: this.vendor, label: o.label, access: o.access, prompt: o.prompt, session: o.session, cwd: o.cwd, model: o.model, effort: o.effort });
    await new Promise((r) => setTimeout(r, 5));
    if (o.signal?.aborted) { const { StoppedError } = await import('../../dist/agents/base.js'); throw new StoppedError(); }
    const id = o.session ?? `${this.vendor}-${++this.n}`; o.onSession?.(id); // real programs tell the name of the conversation at the start
    const r = await this.brain(this.vendor, o, this.log);
    const out = typeof r === 'string' ? { text: r } : r;
    o.onMessage?.(out.text); // real programs report each message as it is written
    return { session: id, ...out };
  }
  async models() { return []; }
  async auth() { return { installed: true, signedIn: true, subscription: true }; }
  async quota() { return []; }
  dispose() {}
}
export class ScriptHost {
  constructor(answers = {}) { this.answers = answers; this.asked = []; }
  pick(q) { for (const [k, v] of Object.entries(this.answers)) if (q.includes(k)) return typeof v === 'function' ? v(q) : v; return undefined; }
  async approve(r) { this.asked.push(`approve ${r.title}`); return { allow: true }; }
  async choose(q, c, body) { this.asked.push(q); this.lastBody = body; return this.pick(q) ?? c[0].key; }
  async text(q) { this.asked.push(q); return this.pick(q) ?? ''; }
}
