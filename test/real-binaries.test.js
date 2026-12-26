// Runs the vendors' REAL programs. Only their model servers are stand-ins, so no account is needed.
// Needs: npm i -g @anthropic-ai/claude-code @openai/codex @google/gemini-cli   (or TRIO_BIN=folder with them)
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ScriptHost, j, tempHome, tempRepo } from './helpers/fake-team.js';
import { mockAnthropic, mockGemini, mockOpenAI } from './helpers/mock-models.js';
tempHome();
const { Team } = await import('../dist/engine/team.js');
const { DEFAULTS } = await import('../dist/core/config.js');
const { which } = await import('../dist/core/proc.js');
const { Gate } = await import('../dist/core/gate.js');
const { ClaudeAgent } = await import('../dist/agents/claude.js');
const { CodexAgent } = await import('../dist/agents/codex.js');
const { GeminiAgent } = await import('../dist/agents/gemini.js');
const bin = (n) => (process.env.TRIO_BIN ? join(process.env.TRIO_BIN, n) : n);
const missing = ['claude', 'codex', 'gemini'].filter((n) => !which(bin(n)));

const PLAN = { title: 'Three files', summary: 'One each.', tasks: ['a', 'b', 'c'].map((f, i) => ({ id: `T${i + 1}`, title: `File ${f}`, kind: 'other', size: 'S', description: `make ${f}.txt`, files: [`${f}.txt`], depends_on: [], acceptance: ['exists'] })) };
function script(v, write, run) {
  return (p, n) => {
    if (/propose how you would do it/.test(p)) return j({ approach: `plan by ${v}`, decisions: [] });
    if (/Score each from 1 to 10/.test(p)) return j({ reviews: [{ label: 'A', score: 7 }, { label: 'B', score: 6 }] });
    if (/Write the final plan/.test(p)) return j(PLAN);
    if (/You are the advisor/.test(p)) return j({ verdict: 'go', note: 'ok' });
    if (/Bid on every task/.test(p)) return j({ agree: true, bids: PLAN.tasks.map((t, i) => ({ task: t.id, confidence: ['claude', 'gpt', 'gemini'][i] === v ? 5 : 1 })) });
    const own = /You own task (T\d)/.exec(p);
    if (own) { const f = { T1: 'a', T2: 'b', T3: 'c' }[own[1]]; const cwd = undefined; return n === 0 ? write(`${f}.txt`, `made by ${v}`, p, cwd) : n === 1 ? run('node -e "console.log(1)"') : j({ status: 'done', summary: `made ${f}.txt`, verified: ['ran node'] }); }
    if (/Review one change/.test(p)) return j({ verdict: 'approve', summary: 'fine' });
    if (/The team finished/.test(p)) return j({ headline: 'Three files made.' });
    return { text: 'unexpected prompt' };
  };
}

test('the real codex starts the way trio starts it, and says signed out without an account', { skip: which(bin('codex')) ? false : 'not installed: codex', timeout: 60_000 }, async () => {
  const gpt = new CodexAgent(new Gate('ask', {}), [bin('codex')], { CODEX_HOME: mkdtempSync(join(tmpdir(), 'trio-codex-')) });
  const a = await gpt.auth(); gpt.dispose();
  assert.equal(a.problem, undefined); assert.equal(a.installed, true); assert.equal(a.signedIn, false);
});

test('the three real programs plan, build in parallel, review each other and merge', { skip: missing.length ? `not installed: ${missing.join(', ')}` : false, timeout: 180_000 }, async () => {
  const repo = tempRepo({ 'README.md': 'hi\n' });
  const home = mkdtempSync(join(tmpdir(), 'trio-vendor-'));
  let team;
  const dirOf = (t) => join(process.env.TRIO_HOME, 'wt', team.run.id, t);
  const task = { 'a.txt': 'T1', 'b.txt': 'T2', 'c.txt': 'T3' };
  const a = await mockAnthropic(script('claude', (f, c) => ({ tool: 'Write', input: { file_path: join(dirOf(task[f]), f), content: c } }), (command) => ({ tool: 'Bash', input: { command, description: 'x' } })));
  const o = await mockOpenAI(script('gpt', (f, c) => ({ custom: 'apply_patch', input: `*** Begin Patch\n*** Add File: ${f}\n+${c}\n*** End Patch\n` }), (cmd) => ({ tool: 'exec_command', input: { cmd } })));
  const g = await mockGemini(script('gemini', (f, c) => ({ tool: 'write_file', input: { file_path: join(dirOf(task[f]), f), content: c } }), (command) => ({ tool: 'run_shell_command', input: { command, description: 'x' } })));
  mkdirSync(join(home, 'codex')); writeFileSync(join(home, 'codex', 'config.toml'), `model_provider="mock"\nmodel="gpt-6.2-sol"\n[model_providers.mock]\nname="mock"\nbase_url="${o.url}/v1"\nwire_api="responses"\nrequires_openai_auth=false\nsupports_websockets=false\n`);
  mkdirSync(join(home, '.gemini')); writeFileSync(join(home, '.gemini', 'settings.json'), JSON.stringify({ security: { auth: { selectedType: 'gemini-api-key' }, folderTrust: { enabled: false } }, privacy: { usageStatisticsEnabled: false }, general: { disableAutoUpdate: true } }));
  const host = new ScriptHost({ 'Bring the result': 'm' }), events = [];
  const cfg = structuredClone(DEFAULTS); delete cfg.manager.effort; delete cfg.advisor.effort;
  team = new Team(cfg, repo.dir, host, 'edits', (gate) => ({
    claude: new ClaudeAgent(gate, [bin('claude')], { ANTHROPIC_BASE_URL: a.url, ANTHROPIC_API_KEY: 'test', CLAUDE_CONFIG_DIR: join(home, 'claude') }),
    gpt: new CodexAgent(gate, [bin('codex')], { CODEX_HOME: join(home, 'codex') }),
    gemini: new GeminiAgent(gate, [bin('gemini'), '--acp'], { GEMINI_CLI_HOME: home, GEMINI_API_KEY: 'test', GOOGLE_GEMINI_BASE_URL: g.url }),
  }));
  for (const v of ['claude', 'gpt', 'gemini']) team.auth[v] = { installed: true, signedIn: true, subscription: true };
  team.on('event', (e) => e.t !== 'tick' && events.push(e));
  const t0 = Date.now();
  await team.start(() => team.team('make three files'));
  const text = events.map((e) => `${e.t} ${e.who ?? ''} ${e.text ?? e.title}`).join('\n');
  if (process.env.SHOW) console.log(text, `\n${Date.now() - t0} ms`);
  team.dispose(); a.close(); o.close(); g.close();
  assert.equal(team.run.status, 'merged', text);
  assert.deepEqual(['a', 'b', 'c'].map((f) => readFileSync(join(repo.dir, `${f}.txt`), 'utf8').trim()), ['made by claude', 'made by gpt', 'made by gemini']);
  assert.equal(host.asked.filter((x) => x.startsWith('approve')).length, 3, `each command should have asked once:\n${host.asked.join('\n')}`);
  assert.ok(!existsSync(join(process.env.TRIO_HOME, 'wt', team.run.id, 'main')));
});
