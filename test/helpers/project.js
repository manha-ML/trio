// A project of your own with files that are not committed yet, for tests of how a run starts and ends.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeAgent, ScriptHost } from './fake-team.js';
import { DEFAULTS, Team, V, brain, make } from './shop.js';

/** One project with a scripted team. "unborn": git is there, but nobody ever committed anything. */
export async function project({ unborn = false, answers = { 'to this branch': 'p' }, over = {}, mode = 'edits', own = () => {} } = {}) {
  const t = await make(over, answers, { mode }), dir = t.repo.dir, at = (f) => join(dir, f), read = (f) => readFileSync(at(f), 'utf8'), write = (f, s) => writeFileSync(at(f), s);
  if (unborn) { rmSync(at('.git'), { recursive: true, force: true }); t.repo.g('init', '-q', '-b', 'main'); t.repo.g('config', 'core.autocrlf', 'false'); t.repo.g('config', 'user.name', 'Test'); t.repo.g('config', 'user.email', 't@t'); }
  const head = () => { try { return t.repo.g('rev-parse', '-q', '--verify', 'HEAD').trim(); } catch { return null; } }, state = () => `${t.repo.g('symbolic-ref', 'HEAD')}${head()}\n${t.repo.g('status', '--porcelain', '-uall')}`, subjects = (b = 'HEAD') => t.repo.g('log', '--format=%s', b).trim().split('\n');
  own({ write, g: t.repo.g });
  const again = async (say) => { const host = new ScriptHost(say), said = [], team = new Team(structuredClone(DEFAULTS), dir, host, mode, () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain(), [])]))); team.on('event', (e) => e.t === 'notice' && said.push(e.text)); await team.refreshAuth(); return { team, host, said: () => said.join('\n') }; };
  return { ...t, read, write, at, head, state, subjects, again, before: state(), start: head(), go: (goal = 'Build a shop, commit and push it') => t.team.start(() => t.team.team(goal)) };
}
/** Changed, staged and new files, and two that hold secrets. */
export const mine = ({ write, g }) => { write('README.md', 'my new words\n'); write('staged.txt', 'staged\n'); g('add', 'staged.txt'); write('notes.txt', 'loose\n'); write('.env', 'A=1\n'); write('server.pem', 'x\n'); };
