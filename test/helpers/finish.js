// Whole team runs with a server of their own, for tests of the last question.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULTS, HOME, Team, V, brain, make } from './shop.js';
import { FakeAgent, ScriptHost } from './fake-team.js';

/** An empty server, which is a folder here. */
export function server(repo) {
  const dir = mkdtempSync(join(tmpdir(), 'trio-server-')), g = (...a) => execFileSync('git', ['--git-dir', dir, ...a], { encoding: 'utf8', stdio: 'pipe' }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', dir]); repo.g('remote', 'add', 'origin', dir);
  return { dir, at: (b) => { try { return g('rev-parse', '-q', '--verify', `refs/heads/${b}`); } catch { return null; } }, files: (b) => g('ls-tree', '-r', '--name-only', b).split('\n') };
}
/** A whole team run with a server. */
export async function shop(goal, answers = {}, mode = 'edits', over = {}, remote = true, ready = () => {}) {
  const t = await make(over, answers, { mode }), srv = remote ? server(t.repo) : null, start = t.repo.g('rev-parse', 'HEAD').trim(), cards = [], watch = (host) => { const choose = host.choose.bind(host); host.choose = (q, c, body) => { cards.push({ q, keys: c.map((x) => x.key), best: c.find((x) => x.best)?.key, labels: c.map((x) => x.label), body }); return choose(q, c, body); }; };
  if (remote) t.repo.g('push', '-q', 'origin', 'main'); watch(t.host); t.team.onItsOwn = true; ready(t.team); await t.team.start(() => t.team.team(goal)); assert.doesNotMatch(t.text(), /missed this step/);
  /** trio started again. Whoever would work now fails the test. */
  const again = async (say, mode2 = 'edits') => { const host = new ScriptHost(say), log = [], said = [], team = new Team(structuredClone(DEFAULTS), t.repo.dir, host, mode2, () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain(), log)]))); team.on('event', (e) => e.t === 'notice' && said.push(e.text)); team.onItsOwn = true; await team.refreshAuth?.(); watch(host); return { team, host, log, said: () => said.join('\n') }; };
  return { ...t, srv, start, cards, again, last: () => cards.filter((c) => c.keys.includes('n') && /branch\?|^What now with|^Merge "/.test(c.q)).at(-1) };
}
/** The saved run on disk, to change it as if trio had stopped in the middle. */
export function saved(id) { const dir = join(HOME, 'projects'), file = readdirSync(dir).map((p) => join(dir, p, 'runs', id, 'run.json')).find(existsSync); return { file, run: JSON.parse(readFileSync(file, 'utf8')) }; }
