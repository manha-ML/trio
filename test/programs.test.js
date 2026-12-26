// Getting and updating the vendors' programs. npm, bash and PowerShell are stand-ins here: nothing is downloaded.
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { FakeAgent, ScriptHost, tempHome } from './helpers/fake-team.js';
const HOME = tempHome();
const { handover, OWN, run, which } = await import('../dist/core/proc.js');
const { install, newer, news, update } = await import('../dist/agents/programs.js');
const { ClaudeAgent } = await import('../dist/agents/claude.js');
const { updateAll } = await import('../dist/ui/update.js');
const { versions } = await import('../dist/core/version.js');
const { Team } = await import('../dist/engine/team.js');
const { DEFAULTS } = await import('../dist/core/config.js');
const WIN = process.platform === 'win32', BIN = join(HOME, 'fakes'), LOG = join(HOME, 'ran.jsonl');
mkdirSync(BIN, { recursive: true });
process.env.PATH = `${BIN}${delimiter}${process.env.PATH}`;
/** A program that writes down how it was called. "body" is what it does then; "a" are its arguments. */
function fake(name, body = '', dir = BIN) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.mjs`), `import { appendFileSync } from 'node:fs'; const a = process.argv.slice(2); appendFileSync(${JSON.stringify(LOG)}, JSON.stringify([${JSON.stringify(name)}, process.cwd(), ...a]) + '\\n');\n${body}`);
  const file = join(dir, WIN ? `${name}.cmd` : name);
  writeFileSync(file, WIN ? `@"${process.execPath}" "%~dp0${name}.mjs" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${join(dir, `${name}.mjs`)}" "$@"\n`); chmodSync(file, 0o755);
  return file;
}
const ran = () => { const x = existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; writeFileSync(LOG, ''); return x; };
const SHELL = WIN ? 'powershell' : 'bash';

test('all three come from their vendors: one npm for Claude and GPT with Claude\'s own install step, and Google\'s installer', async () => {
  fake('npm'); fake(SHELL);
  assert.deepEqual(await install(['claude', 'gpt', 'gemini']), {});
  const all = ran(), npm = all.filter((x) => x[0] === 'npm'), agy = all.filter((x) => x[0] === SHELL);
  assert.deepEqual(npm.map((x) => x.slice(2)), [['install', '-g', '--allow-scripts=@anthropic-ai/claude-code', '@anthropic-ai/claude-code', '@openai/codex']]);
  assert.equal(agy.length, 1); assert.match(agy[0].at(-1), WIN ? /irm https:\/\/antigravity\.google\/cli\/install\.ps1/ : /pipefail; curl -fsSL https:\/\/antigravity\.google\/cli\/install\.sh/);
  assert.ok(all.every((x) => x[1].toLowerCase().endsWith(homedir().toLowerCase().split(/[\\/]/).pop())), 'from the home folder, so a project has no say');
});
test('one that fails does not stop the others, and says why in one line', async () => {
  fake('npm', "if (a.includes('@openai/codex')) { console.error('npm warn old\\nnpm error code E500\\nnpm error the disk is full\\nnpm error A complete log of this run'); process.exit(1); }"); fake(SHELL, "console.error('no connection'); process.exit(3);");
  assert.deepEqual(await install(['claude', 'gpt', 'gemini']), { gpt: 'the disk is full', gemini: 'no connection' });
  assert.deepEqual(ran().filter((x) => x[0] === 'npm').map((x) => x.at(-1) + x.length), ['@openai/codex7', '@anthropic-ai/claude-code6', '@openai/codex5']);
});
test('without the right to the folder for everyone, the programs go to a folder of trio, and are found and updated there', async () => {
  fake('npm', "if (!a.includes('--prefix')) { console.error('npm error code EACCES\\nnpm error permission denied'); process.exit(243); }");
  assert.deepEqual(await install(['gpt']), {}); assert.deepEqual(ran().map((x) => x.slice(2)), [['install', '-g', '@openai/codex'], ['install', '-g', '@openai/codex', '--prefix', OWN, '--cache', join(OWN, '.cache')]]);
  fake('trio-test-program', '', WIN ? OWN : join(OWN, 'bin')); assert.ok(which('trio-test-program')?.startsWith(OWN));
});
test('what came through npm is updated with npm, because Claude\'s own update leaves an empty shell with npm 12', async () => {
  fake('npm'); const place = join(HOME, 'global'), pkg = join(place, WIN ? 'node_modules' : 'lib/node_modules', '@anthropic-ai', 'claude-code');
  // On macOS and Linux npm makes a link into its folder; on Windows it puts a small .cmd next to it.
  let cmd = fake('claude', '', WIN ? place : pkg); mkdirSync(pkg, { recursive: true }); if (!WIN) { mkdirSync(join(place, 'bin')); symlinkSync(cmd, join(place, 'bin', 'claude')); cmd = join(place, 'bin', 'claude'); }
  assert.equal(await update('claude', cmd), ''); assert.deepEqual(ran().map((x) => [x[0], ...x.slice(2)]), [['npm', 'install', '-g', '--allow-scripts=@anthropic-ai/claude-code', '@anthropic-ai/claude-code']]);
});
test('anything else is updated with its own command, and what it says when it fails is passed on', async () => {
  fake('good'); fake('bad', "console.error('try again later'); process.exit(1);");
  assert.equal(await update('claude', 'good'), ''); assert.deepEqual(ran().map((x) => x.slice(2)), [['update']]); assert.equal(await update('claude', 'bad'), 'try again later');
});
test('an empty shell without the Claude program counts as missing, so it is fetched again', async () => {
  const shell = fake('shell', "console.error('Error: claude native binary not installed.'); process.exit(1);"), odd = fake('odd', "if (a[0] === '--version') console.log('2.1.0'); else { console.error('strange'); process.exit(1); }");
  const auth = (c) => new ClaudeAgent({}, [c]).auth();
  // The file itself is no program: macOS and Windows refuse to start it at all, and Node throws.
  const empty = join(BIN, WIN ? 'empty.exe' : 'empty'); writeFileSync(empty, 'echo "Error: claude native binary not installed." >&2\nexit 1\n'); chmodSync(empty, 0o755);
  assert.notEqual((await run(empty, ['--version'], { cwd: HOME })).code, 0); assert.notEqual(await handover(empty, ['--version']), 0); assert.equal((await auth(empty)).installed, false);
  assert.equal((await auth(shell)).installed, false); const x = await auth(odd); assert.equal(x.installed, true, 'one that starts is there, whatever it says about the account'); assert.equal(x.problem, 'strange');
  assert.match((await versions({ commands: { claude: [shell] } })).join('\n'), /Claude +installed, but it does not start/);
});
test('once a day trio looks for newer versions, tells each one once, and needs no connection', async () => {
  const day = 86_400_000, look = (list) => async (n) => list[n] ?? '', have = { claude: '2.1.9', gpt: '0.9.0', trio: '1.0.0' };
  assert.equal(await news(have, look({}), day), '', 'offline'); // and that does not use up the day
  assert.equal(await news(have, look({ claude: '2.1.10', gpt: '0.9.0', trio: '0.9.9' }), day + 1), 'New: Claude 2.1.10 (you have 2.1.9). New models come with new versions. /update gets them.');
  let asked = 0; assert.equal(await news(have, async () => { asked++; return '9.9.9'; }, day + 5000), ''); assert.equal(asked, 0, 'not again on the same day');
  assert.match(await news(have, look({ claude: '2.1.10', gpt: '0.10.0' }), 3 * day), /^New: GPT 0\.10\.0 \(you have 0\.9\.0\)\. /);
  assert.equal(await news({ gpt: undefined }, look({ gpt: '9.0.0' }), 9 * day), '', 'not for a program you do not have');
  assert.deepEqual([newer('1.2.10', '1.2.9'), newer('1.2.9', '1.2.10'), newer('2.0.0', '1.9.9'), newer('1.2.3', '1.2.3'), newer('x', '1.0.0'), newer('1.0.0', '')], [true, false, true, false, false, false]);
});
test('/update brings each program to the newest version, names the new models, repairs a broken one, and trio last', async () => {
  const IN = (version) => ({ installed: true, signedIn: true, subscription: true, version });
  const auth = { claude: IN('1.0.0'), gpt: IN('0.1.0'), gemini: { installed: false, signedIn: false, subscription: false } }, models = { claude: ['old'], gpt: ['g'], gemini: [] }, said = [], did = [];
  const V = Object.keys(auth), team = new Team(structuredClone(DEFAULTS), tmpdir(), new ScriptHost(), 'ask', () => Object.fromEntries(V.map((v) => { const a = new FakeAgent(v, () => '', []); a.auth = async () => auth[v]; a.models = async () => models[v].map((id) => ({ id, name: `Claude ${id.toUpperCase()}`, efforts: [], isDefault: false })); return [v, a]; })));
  await team.refreshAuth(); await team.learnModels();
  const io = (o = {}) => ({ say: (l, t) => said.push(`${l} ${t}`), newest: async (n) => (n === 'trio' ? '99.0.0' : ''), updateTrio: async () => { did.push('trio'); return ''; }, fromNpm: true,
    update: async (v) => { did.push(v); if (v === 'claude') { auth.claude = IN('1.1.0'); models.claude = ['old', 'new']; } else auth.gpt = { installed: false }; return ''; },
    install: async ([v]) => { did.push(`get ${v}`); auth[v] = { ...IN('0.2.0'), ...(v === 'gemini' ? { signedIn: false } : {}) }; return {}; }, ...o });
  assert.equal(await updateAll(team, io()), true, said.join('\n'));
  assert.deepEqual(did.filter((x) => !/gemini/.test(x)), ['claude', 'gpt', 'get gpt', 'trio']); assert.ok(did.includes('get gemini'));
  for (const x of ['ok Claude 1.0.0 → 1.1.0. New to choose from: NEW.', 'ok GPT 0.1.0 → 0.2.0.', 'ok Gemini 0.2.0 is installed.']) assert.ok(said.includes(x), said.join('\n')); assert.match(said.at(-1), /^ok trio .* → 99\.0\.0\. Close trio and open it again/);
  said.length = did.length = 0; assert.equal(await updateAll(team, io({ update: async () => 'no connection' }), 'claude'), false); assert.match(said.join(), /^warn Claude could not be updated: no connection\nYou can do it yourself: npm install -g --allow-scripts=@anthropic-ai\/claude-code @anthropic-ai\/claude-code$/); assert.deepEqual(did, []);
  said.length = 0; await updateAll(team, io({ newest: async () => '3.0.0', update: async () => '' }), 'claude'); assert.match(said.join(), /^warn Claude stays on 1\.1\.0, although 3\.0\.0 is out\./, 'never "up to date" when it is not');
  said.length = 0; await updateAll(team, io({ update: async () => { auth.claude = IN(''); return ''; } }), 'claude'); assert.match(said.join(), /^warn Claude did not say its version/); auth.claude = IN('1.1.0');
  said.length = 0; team.cfg.members.gemini.enabled = team.cfg.members.gpt.enabled = false; team.cfg.commands = { claude: ['/my/claude'] };
  await updateAll(team, io({ fromNpm: false })); assert.deepEqual(did, [], 'your own command and a trio from source stay as they are'); assert.match(said.join('\n'), /your own command[\s\S]*runs from a folder with its source/);
});
