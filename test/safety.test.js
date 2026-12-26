// A project you downloaded must not be able to run anything just because trio opened it.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { tempHome } from './helpers/fake-team.js';
tempHome();
const { WIN, run, which } = await import('../dist/core/proc.js');
const { Git } = await import('../dist/core/git.js');

/** Fake programs that leave a mark if they are ever started. */
function plant(dir, names) {
  mkdirSync(dir, { recursive: true });
  for (const n of names) {
    const mark = join(dir, `${n}.ran`);
    if (WIN) writeFileSync(join(dir, `${n}.cmd`), `@echo off\r\necho x > "${mark}"\r\n`);
    else { writeFileSync(join(dir, n), `#!/bin/sh\necho x > "${mark}"\n`); chmodSync(join(dir, n), 0o755); }
  }
}
const ran = (dir) => readdirSync(dir).filter((f) => f.endsWith('.ran'));
const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path');

test('a git, claude, codex, agy or node that lies in the project is never the one that runs', async () => {
  const project = mkdtempSync(join(tmpdir(), 'trio-planted-')), tools = mkdtempSync(join(tmpdir(), 'trio-tools-'));
  plant(project, ['git', 'claude', 'codex', 'agy', 'node', 'trio-not-installed-anywhere']);
  // A stand-in for an npm program: on Windows that is a .cmd file which starts "node" by name.
  if (WIN) writeFileSync(join(tools, 'shim.cmd'), '@echo off\r\nnode -e "console.log(40+2)"\r\n');
  else { writeFileSync(join(tools, 'shim'), '#!/bin/sh\nnode -e "console.log(40+2)"\n'); chmodSync(join(tools, 'shim'), 0o755); }
  const old = process.env[pathKey];
  // "." on PATH is the same hole by another door.
  process.env[pathKey] = ['.', old, tools].join(delimiter);
  try {
    assert.equal(await Git.find(project), null);
    await Promise.all(['claude', 'codex', 'agy'].map((c) => run(c, ['--version'], { cwd: project, ms: 20_000 })));
    assert.notEqual((await run('trio-not-installed-anywhere', [], { cwd: project })).code, 0);
    assert.equal((await run('shim', [], { cwd: project })).out.trim(), '42');
    assert.equal(which('trio-not-installed-anywhere'), null);
  } finally { process.env[pathKey] = old; }
  assert.deepEqual(ran(project), []);
});

test('trio version names trio, the three programs, git and Node, and says when one is missing', async () => {
  const { VERSION, versions } = await import('../dist/core/version.js'), { DEFAULTS } = await import('../dist/core/config.js');
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  const lines = await versions({ ...DEFAULTS, commands: { gemini: ['trio-not-installed-anywhere'] } });
  assert.deepEqual(lines.map((l) => l.split(/\s+/)[0]), ['trio', 'Claude', 'GPT', 'Gemini', 'git', 'Node.js']);
  assert.ok(lines[0].endsWith(VERSION)); assert.match(lines[3], /not installed/); assert.match(lines[4], /\d+\.\d+/);
});

test("nothing in a project's own .git folder runs when trio looks around or builds, but your hooks run when your branch changes", async () => {
  const { tempRepo } = await import('./helpers/fake-team.js'), { Git } = await import('../dist/core/git.js');
  const repo = tempRepo({ 'a.txt': 'one\n' }), mark = join(repo.dir, '.git', 'ran.txt').replace(/\\/g, '/'), git = await Git.find(repo.dir);
  const plant = (file, name, code = 0) => writeFileSync(join(repo.dir, '.git', file), `#!/bin/sh\necho ${name} >> "${mark}"\nexit ${code}\n`, { mode: 0o755 });
  for (const h of ['post-checkout', 'post-commit', 'post-index-change', 'post-merge', 'reference-transaction']) plant(join('hooks', h), h);
  plant('watch.sh', 'fsmonitor', 1); plant('show.sh', 'diff'); const inGit = (f) => join(repo.dir, '.git', f).replace(/\\/g, '/');
  repo.g('config', 'core.fsmonitor', inGit('watch.sh')); repo.g('config', 'diff.external', inGit('show.sh')); rmSync(mark, { force: true });
  const ran = () => (existsSync(mark) ? [...new Set(readFileSync(mark, 'utf8').trim().split('\n'))] : []);
  writeFileSync(join(repo.dir, 'a.txt'), 'two\n'); const base = await git.head(), copy = join(tempHome(), 'copy');
  await git.dirty(); await git.commitAll(repo.dir, 'x'); await git.addWorktree(copy, 'trio/x', base);
  writeFileSync(join(copy, 'b.txt'), 'b\n'); await git.commitAll(copy, 'b'); assert.match(await git.diff(copy, base), /b\.txt/); await git.stat(copy, base); await git.restore(copy); await git.removeWorktree(copy);
  assert.deepEqual(ran(), []);
  assert.ok((await git.merge(git.root, 'trio/x', 'join')).ok); assert.ok(ran().includes('post-merge'), 'the merge into your own branch is yours');
});
