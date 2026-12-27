// Two trio windows, on one computer or one project, must not undo or break each other's work.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeAgent, ScriptHost, tempRepo } from './helpers/fake-team.js';
import { DEFAULTS, HOME, Team, V, brain, make } from './helpers/shop.js';
const { loadConfig, projectDir, saveConfig } = await import('../dist/core/config.js');
const { Scores } = await import('../dist/core/scores.js');
const { Git } = await import('../dist/core/git.js');
const { lock } = await import('../dist/core/lock.js');

test('a run that another window works on cannot be taken over, until that window is gone', async () => {
  const t = await make({}, { 'to this branch': 'n' });
  await t.team.start(() => t.team.team('Build a shop and commit it')); assert.equal(t.team.run.status, 'ready', t.text());
  const dir = join(projectDir(t.repo.dir), 'runs', t.team.run.id), file = join(dir, 'open.lock');
  assert.ok(!existsSync(file), 'it is given back when the work is done');
  const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  try {
    writeFileSync(file, String(other.pid));
    const said = [], second = new Team(structuredClone(DEFAULTS), t.repo.dir, new ScriptHost({ 'to this branch': 'p' }), 'auto', () => Object.fromEntries(V.map((v) => [v, new FakeAgent(v, brain(), [])])));
    second.on('event', (e) => e.t === 'notice' && said.push(e.text)); await second.refreshAuth();
    await second.start(() => second.resume());
    assert.match(said.join('\n'), /Another trio window is working on "Shop"/); assert.equal(second.run, null); assert.ok(!existsSync(join(t.repo.dir, 'src/pay.js')));
    const long = new Date(Date.now() - 10 * 60_000); utimesSync(file, long, long);
    assert.ok(lock(file) !== null, 'nobody has touched it for ten minutes, so it was left behind'); writeFileSync(file, String(other.pid));
  } finally { other.kill(); await new Promise((r) => other.once('close', r)); }
  // The first window still thinks the run is ready. It must see what really happened to it.
  const run = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')); writeFileSync(join(dir, 'run.json'), JSON.stringify({ ...run, status: 'merged' }));
  t.team.run.status = 'ready'; await t.team.start(() => t.team.merge()); assert.match(t.text(), /That result is already in your branch/); assert.ok(!existsSync(join(t.repo.dir, 'src/pay.js')), 'not merged twice');
  await t.team.start(() => t.team.discard()); assert.match(t.text(), /already in your branch/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')).status, 'merged');
});

test('settings and scores from two windows are both kept', () => {
  const a = loadConfig(); a.mode = 'edits'; saveConfig(a);
  writeFileSync(join(HOME, 'config.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(HOME, 'config.json'), 'utf8')), manager: { vendor: 'gemini' }, members: { ...a.members, gpt: { enabled: false } } }));
  a.council = 'light'; a.members.claude = { enabled: true, model: 'm1' }; saveConfig(a);
  const now = loadConfig(); assert.equal(now.manager.vendor, 'gemini'); assert.equal(now.council, 'light'); assert.equal(now.mode, 'edits'); assert.equal(now.members.gpt.enabled, false); assert.equal(now.members.claude.model, 'm1');
  const one = new Scores(), two = new Scores(), before = one.get('gpt', 'docs').tasks, r = { firstPass: true, rework: 0, failed: false };
  one.add('gpt', 'docs', r); two.add('gpt', 'docs', r); assert.equal(new Scores().get('gpt', 'docs').tasks, before + 2);
});

test('after signing in again, the model list is read again', async () => {
  const t = await make(); let account = 'old';
  t.team.agents.gpt.models = async () => [{ id: account, name: account, efforts: [] }];
  assert.equal((await t.team.models('gpt'))[0].id, 'old'); account = 'new';
  assert.equal((await t.team.models('gpt'))[0].id, 'old'); t.team.resetAgent('gpt'); assert.equal((await t.team.models('gpt'))[0].id, 'new');
});

test('new key files stay out of a commit and you are told, also in the very first commit', async () => {
  const repo = tempRepo({ 'a.txt': 'x' }), git = await Git.find(repo.dir), told = []; git.onLeftOut = (f) => told.push(...f);
  for (const f of ['b.txt', '.env.staging', '.env.example', 'server.pem']) writeFileSync(join(repo.dir, f), 'x\n');
  assert.ok(await git.commitAll(repo.dir, 'work')); assert.deepEqual(repo.g('ls-files').trim().split('\n').sort(), ['.env.example', 'a.txt', 'b.txt']);
  assert.deepEqual(told.sort(), ['.env.staging', 'server.pem']); assert.ok(existsSync(join(repo.dir, 'server.pem')), 'the file itself is not touched');
  // Renaming a harmless file, a test folder, or signs that mean something to git do not get a secret in. Settings without a login do.
  repo.g('mv', '.env.example', '.env.live'); mkdirSync(join(repo.dir, 'e2e')); mkdirSync(join(repo.dir, 'test')); told.length = 0;
  for (const f of ['e2e/.env.staging', 'test/fake.pem', '[ab].pem']) writeFileSync(join(repo.dir, f), 'x\n'); writeFileSync(join(repo.dir, '.npmrc'), 'engine-strict=true\n');
  assert.ok(await git.commitAll(repo.dir, 'more')); assert.deepEqual(told.sort(), ['.env.live', '.env.staging', '[ab].pem', 'e2e/.env.staging', 'server.pem']);
  assert.deepEqual(repo.g('ls-files').trim().split('\n').sort(), ['.npmrc', 'a.txt', 'b.txt', 'test/fake.pem']);
  assert.equal(await git.commitAll(repo.dir, 'nothing left'), false, 'only secrets are left, so there is no commit and no error');
  const { mkdtempSync } = await import('node:fs'), { tmpdir } = await import('node:os'), dir = mkdtempSync(join(tmpdir(), 'trio-new-')), fresh = new Git(dir); execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  writeFileSync(join(dir, '.env.prod'), 'x'); writeFileSync(join(dir, 'a'), 'x'); assert.ok(await fresh.commitAll(dir, 'First commit')); assert.equal((await fresh.must(['ls-files'])).trim(), 'a');
});
