// What an AI changes is shown while it works: the file, the first lines with their numbers, and never a key.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { open } from './helpers/terminal.js';
import { make } from './helpers/shop.js';
process.env.WT_SESSION ??= 'test';
const { createElement: h } = await import('react');
const { clean, compare, count, fromPatch, whole } = await import('../dist/core/change.js'), { Changed } = await import('../dist/ui/text.js');
const terms = []; after(() => { for (const t of terms) t.close(); });
const show = async (changes, columns = 70) => { const t = await open(h(Changed, { who: 'gpt', label: 'T2', changes }), { columns }); terms.push(t); return t.text(); };

test('two versions of a file become the places that differ, with the right line numbers', () => {
  const old = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`), now = [...old]; now[9] = 'ten'; now.splice(30, 0, 'extra');
  const c = compare('a.js', old.join('\n'), now.join('\n')); assert.deepEqual(c.map((x) => x.at), [8, 29]); assert.deepEqual(c[0].lines, [' line 8', ' line 9', '-line 10', '+ten', ' line 11', ' line 12']); assert.deepEqual(c[1].lines, [' line 29', ' line 30', '+extra', ' line 31', ' line 32']);
  assert.deepEqual(compare('a', 'x\r\ny\r\n', 'x\ny\n'), [], 'only the line ends'); assert.deepEqual(compare('a', '', 'a\nb\n')[0].lines, ['+a', '+b']); assert.equal(compare('a', 'a\nb', 'a\nc', null)[0].at, undefined);
  assert.deepEqual(fromPatch('a', '@@ -3,2 +3,3 @@ f\n x\n-y\n+z\n+w\n@@ -20 +21 @@\n-q\n+r\n\\ No newline at end of file\n').map((x) => [x.at, x.lines]), [[3, [' x', '-y', '+z', '+w']], [21, ['-q', '+r']]]);
  const t = Date.now(), big = compare('a', Array.from({ length: 9000 }, (_, i) => `a${i}`).join('\n'), Array.from({ length: 9000 }, (_, i) => `b${i}`).join('\n')); assert.equal(count(big, '+'), 9000); assert.ok(Date.now() - t < 1500, 'a huge change does not hold up the screen');
});
test('the chat shows who changed what, the first twelve lines, and how many more there are', async () => {
  const s = await show(compare('src/cart.js', 'const a = 1;\nreturn a;\n', 'const a = 2;\nreturn a;\n')); assert.match(s, /GPT T2 changes src\/cart\.js \+1 -1/); assert.match(s, / 1 - const a = 1;/); assert.match(s, / 1 \+ const a = 2;/); assert.match(s, / 2 {3}return a;/);
  const long = await show(whole('src/new.js', Array.from({ length: 30 }, (_, i) => `let v${i + 1} = '${'x'.repeat(90)}';`).join('\n'), 'new')); assert.match(long, /writes src\/new\.js \+30/); assert.match(long, /12 \+ let v12/); assert.doesNotMatch(long, /let v13/); assert.match(long, /… 18 more lines/); assert.ok(long.split('\n').every((l) => [...l].length <= 70), 'long lines are cut');
  assert.match(await show([{ path: '.env', lines: [], hidden: true }]), /changes \.env \(not shown, it may hold secrets\)/);
});
test('a team run shows the code of every engineer, without keys, and keeps it out of the saved chat', async () => {
  const key = `${'gh'}p_${'a1B2'.repeat(9)}`, seen = []; const t = await make({ T1: (v, o) => { const f = join(o.cwd, 'src', 'types.js'); o.onTool(`Edit ${f}`, true); writeFileSync(f, 'x'); o.onChange(whole(f, `const k = "${key}";\nok();`, 'new'), `Edit ${f}`); o.onChange(whole(join(o.cwd, '.env'), 'A=b', 'new'), 'Edit .env'); o.onChange([], 'Edit something'); return undefined; } }, { 'to this branch': 'n' });
  t.team.on('event', (e) => seen.push(e)); await t.team.start(() => t.team.team('Build a shop')); const code = seen.filter((e) => e.t === 'code');
  assert.equal(code[0].changes[0].path, 'src/types.js'); assert.equal(code[0].label, 'T1'); assert.ok(code[0].changes[0].lines.includes('+ok();')); assert.doesNotMatch(JSON.stringify(seen), new RegExp(key)); assert.deepEqual([code[1].changes[0].hidden, code[1].changes[0].lines], [true, []]);
  assert.ok(seen.some((e) => e.t === 'tool' && e.text === 'Edit something'), 'a program that tells no details still gets its line'); assert.ok(!seen.some((e) => e.t === 'tool' && /types\.js/.test(e.text)), 'not shown twice');
});
test('a private key goes over many lines, and none of them is shown', () => {
  const word = 'PRIVATE KEY', body = ['q7Zk'.repeat(16), 'Lm0x'.repeat(9)], lines = ['+const a = 1;', `+-----BEGIN RSA ${word}-----`, ...body.map((l) => `+${l}`), `+-----END RSA ${word}-----`, '+const b = 2;'], out = clean(lines);
  assert.equal(out.length, lines.length); assert.deepEqual([out[0], out.at(-1)], ['+const a = 1;', '+const b = 2;']); for (const l of body) assert.ok(!out.join('\n').includes(l)); assert.ok(!clean([`+${body[0]}`]).join('').includes(body[0]), 'also when the first line of the key is not part of the change');
});

test('a file keeps its short name when its folder is reached through a link, as on a Mac', async () => {
  const { shown } = await import('../dist/core/reach.js'), top = mkdtempSync(join(tmpdir(), 'trio-link-')), dir = join(top, 'real'), link = join(top, 'link'); mkdirSync(join(dir, 'src'), { recursive: true }); symlinkSync(dir, link, 'junction');
  for (const [from, file] of [[link, join(dir, 'src', 'new.js')], [dir, join(link, 'src', 'new.js')], [link, join(link, 'src', 'new.js')], [dir, 'src/new.js']]) assert.equal(shown(from, file), 'src/new.js', `${from} ${file}`);
  assert.equal(shown(dir, join(top, 'other.js')), join(top, 'other.js'), 'outside the folder it is named in full');
});
