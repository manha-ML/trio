// One small shop project and three scripted AIs, for tests of whole team runs. Each test file gets its own trio home.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeAgent, ScriptHost, j, tempHome, tempRepo } from './fake-team.js';
export const HOME = tempHome();
export const { Team } = await import('../../dist/engine/team.js');
export const { DEFAULTS } = await import('../../dist/core/config.js');
export const { LimitError } = await import('../../dist/agents/base.js');
export const V = ['claude', 'gpt', 'gemini'];

const proposal = (v) => j({ approach: `idea from ${v}`, decisions: [{ topic: 'db', choice: `${v}-db`, why: 'fits' }], risks: ['r'], unknowns: [] });
export const PLAN = { title: 'Shop', summary: 'Build it.', decisions: [], objections: [], assumptions: ['INR only'], out_of_scope: [], tasks: [
  { id: 'T1', title: 'Shared types', kind: 'backend', size: 'S', description: 'types', files: ['src/types.js'], depends_on: [], acceptance: ['exists'] },
  { id: 'T2', title: 'Cart', kind: 'frontend', size: 'M', description: 'cart', files: ['src/cart.js'], depends_on: ['T1'], acceptance: ['adds'] },
  { id: 'T3', title: 'Pay', kind: 'backend', size: 'M', description: 'pay', files: ['src/pay.js'], depends_on: ['T1'], acceptance: ['pays'] },
] };
/** One brain for everyone. Behaves well unless a test overrides a label. */
export function brain(over = {}) {
  return async (v, o, log) => {
    const special = over[o.label] ?? over[`${v}:${o.label}`];
    if (special) { const r = await special(v, o, log); if (r !== undefined) return r; }
    if (o.label === 'manager') return j({ route: 'answer', reply: 'hello', brief: '', kind: 'other', why: '' });
    if (o.label === 'idea') return proposal(v);
    if (o.label === 'review ideas') return j({ reviews: [{ label: 'A', score: 8, strongest: 's', problems: [] }, { label: 'B', score: 6, strongest: 's', problems: [{ severity: 'major', text: 'slow' }] }], best_mix: 'mix' });
    if (o.label === 'plan') return j(PLAN);
    if (o.label === 'advise') return j({ verdict: 'go', concerns: [], note: 'fine' });
    if (o.label === 'sign-off') return j({ agree: true, blocking: null, bids: [{ task: 'T1', confidence: v === 'gpt' ? 5 : 2 }, { task: 'T2', confidence: v === 'claude' ? 5 : 2 }, { task: 'T3', confidence: v === 'gemini' ? 5 : 2 }] });
    // The manager takes over what the formula proposes, unless a test says something else.
    if (o.label === 'who builds' || o.label === 'who should build') return j({ tasks: [...o.prompt.split('What a formula proposes')[1].matchAll(/^- (T\d+): (\w+)$/gm)].map((m) => ({ task: m[1], who: m[2], model: '', effort: '', why: '' })) });
    if (/^T\d+$/.test(o.label)) { writeFileSync(join(o.cwd, 'src', `${{ T1: 'types', T2: 'cart', T3: 'pay' }[o.label]}.js`), `// ${o.label} by ${v}\n`); return j({ status: 'done', summary: `${o.label} built`, verified: ['ran it'], left_out: [], question: null }); }
    if (o.label.startsWith('reviews ')) return j({ verdict: 'approve', summary: 'good', issues: [] });
    if (o.label === 'final review') return j({ verdict: 'approve', summary: 'fits together', issues: [] });
    if (o.label === 'report') return j({ headline: 'Done', changed: ['shop'], how_to_try: ['open it'], caveats: [] });
    throw new Error(`no script for ${v} ${o.label}`);
  };
}
export async function make(over = {}, answers = {}, opt = {}) {
  const repo = tempRepo({ 'src/index.js': 'export {};\n', 'README.md': 'hi\n', ...(opt.files ?? {}) });
  const log = [], events = [], host = new ScriptHost(answers);
  const cfg = { ...structuredClone(DEFAULTS), ...(opt.cfg ?? {}) };
  const b = brain(over);
  const team = new Team(cfg, repo.dir, host, opt.mode ?? 'auto', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, b, log)])));
  team.on('event', (e) => e.t !== 'tick' && events.push(e));
  await team.refreshAuth();
  const text = () => events.map((e) => e.text ?? `${e.title} ${e.detail ?? ''}`).join('\n');
  return { team, repo, log, events, host, text };
}
