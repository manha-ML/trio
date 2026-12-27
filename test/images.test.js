// Pictures: dragged in, pasted or written as a path, they reach all three AIs, and nothing but a picture you gave ever does.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, realpathSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { HOME, make } from './helpers/shop.js';
const { attach, base64, caption, clipboard, IMAGES, keep, pictures, tidy } = await import('../dist/core/images.js');
const { Gate } = await import('../dist/core/gate.js'), { run } = await import('../dist/core/proc.js');
const dir = mkdtempSync(join(tmpdir(), 'trio pics ')), PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const file = (name, data = PNG) => { const f = join(dir, name); writeFileSync(f, data); return f; };

test('a file you drag in becomes a short name, however the terminal writes its path', async () => {
  const f = file('My Shot.png'), name = /^\[image my-shot-[0-9a-f]{8}\.png\]$/, forms = [f, `"${f}"`, `'${f}'`, pathToFileURL(f).href, ...(process.platform === 'win32' ? [] : [f.replaceAll(' ', '\\ ')])];
  for (const x of forms) { const r = await attach(x, HOME); assert.match(r.text.trim(), name, x); assert.deepEqual(r.problems, []); }
  const r = await attach(`make the cart look like "${f}" please, not like ${join(dir, 'none.png').replaceAll(' ', '_')}`, HOME); assert.match(r.text, /^make the cart look like \[image my-shot-\w+\.png\] please, not like \S.*none\.png$/); assert.equal((await attach('src/logo.png and a.png', HOME)).text, 'src/logo.png and a.png', 'files of the project stay as they are');
  assert.equal(readdirSync(IMAGES).filter((x) => x.startsWith('my-shot')).length, 1, 'the same picture is kept once'); assert.ok(IMAGES.startsWith(HOME), 'never in your project');
});
test('a picture of the project keeps its path, because that file may be the one you mean', async () => {
  const root = mkdtempSync(join(tmpdir(), 'trio-proj-')); mkdirSync(join(root, 'public')); for (const n of ['logo.png', 'old banner.png']) writeFileSync(join(root, 'public', n), PNG);
  const typed = await attach(`make ${join(root, 'public', 'logo.png')} smaller and delete "${join(root, 'public', 'old banner.png')}"`, root); assert.match(typed.text, /^make public\/logo\.png \[image logo-\w+\.png\] smaller and delete "public\/old banner\.png" \[image old-banner-\w+\.png\]$/);
  assert.equal((await attach(typed.text, root)).text, typed.text, 'dragged in first and then sent: still only once'); const dragged = await attach(join(root, 'public', 'old banner.png'), root); assert.match(dragged.text, /^"public\/old banner\.png" \[image old-banner-\w+\.png\]$/); assert.equal((await attach(dragged.text, root)).text, dragged.text);
  assert.match(caption(pictures(typed.text)[0]), /that file is the one meant, not this copy/);
});
test('a path to another computer is never opened, and a web address stays one', async () => {
  // These two spellings start like a network path and still name a file that is there, so opening it would show.
  const f = file('net.png'), net = process.platform === 'win32' ? `\\\\?\\${realpathSync(f)}` : `/${f}`; assert.ok(existsSync(net));
  for (const x of [net, `"${net}"`, `look at "${net}" now`, '\\\\server\\share\\a.png', '<img src="//cdn.example.com/a.png">', 'https://cdn.example.com/a.png', 'file://server/share/a.png']) assert.deepEqual(await attach(x, HOME), { text: x, problems: [] }, x);
});
test('only real pictures are taken, and the reason is said', async () => {
  const fake = await attach(file('secret.png', 'API_KEY=1'), HOME); assert.match(fake.problems[0], /secret\.png is not a picture the AIs can read/); assert.match(fake.text, /secret\.png/); await assert.rejects(keep(file('big.gif', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(61_000_000)]))), /too big/);
  assert.match(await keep(file('photo.jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]))), /photo-\w+\.jpg\]$/);
});
test('only names from the picture folder count, so no text can make trio send another file', async () => {
  const name = await keep(file('a.png')), p = pictures(`look: ${name} and again ${name}`); assert.equal(p.length, 1); assert.equal(p[0].type, 'image/png'); assert.equal(Buffer.from(base64(p[0]), 'base64').equals(PNG), true); assert.ok(caption(p[0]).includes(p[0].path));
  writeFileSync(join(HOME, 'key.png'), 'x'); for (const x of ['[image ../key.png]', '[image /etc/passwd]', `[image ${join(dir, 'a.png')}]`, '[image nothing-12345678.png]', '[image a.png/../../key.png]', '[image config.json]']) assert.deepEqual(pictures(x), [], x);
  const many = []; for (let i = 0; i < 10; i++) many.push(await keep(file(`n${i}.png`, Buffer.concat([PNG, Buffer.from([i])])))); assert.equal(pictures(many.join(' ')).length, 8);
});
test('the picture goes with the task to everyone who works on it, and may be read and copied without a question', async () => {
  const name = await keep(file('design.png')), t = await make({}, {}, { mode: 'auto' }); await t.team.start(() => t.team.team(`Build a shop like ${name}`));
  for (const l of ['idea', 'T1', 'T2', 'reviews T1', 'final review']) assert.equal(pictures(t.log.find((x) => x.label === l).prompt).length, 1, l);
  const path = pictures(name)[0].path, asked = [], g = (mode) => new Gate(mode, { approve: async (r) => { asked.push(r); return { allow: false }; } }), r = { vendor: 'gpt', label: 'T1', access: 'write', cwd: t.repo.dir };
  for (const mode of ['ask', 'edits', 'auto']) assert.equal((await g(mode).request({ ...r, access: 'read', kind: 'read', title: 'x', paths: [path] })).allow, true, mode); assert.equal((await g('auto').request({ ...r, kind: 'command', title: 'x', command: `cp "${path}" src/design.png` })).allow, true); assert.equal(asked.length, 0);
  const kept = pictures(name)[0].path; for (const mode of ['ask', 'edits', 'auto']) { assert.equal((await g(mode).request({ ...r, kind: 'edit', title: 'x', paths: [kept] })).allow, false, 'your picture is not changed'); for (const command of [`mv "${kept}" src/`, `cp src/a.png "${kept}"`, `echo x > "${kept}"`]) assert.equal((await g(mode).request({ ...r, kind: 'command', title: 'x', command })).allow, false, `${mode} ${command}`); }
  assert.equal((await g('auto').request({ ...r, kind: 'edit', title: 'x', paths: [join(HOME, 'config.json')] })).allow, false, 'the rest of that folder is as closed as before');
});
test('old pictures go away, and a clipboard without one is no error', async () => {
  const name = await keep(file('old.png', Buffer.concat([PNG, Buffer.from('old')]))), [p] = pictures(name), then = new Date(Date.now() - 100 * 24 * 3600_000); utimesSync(p.path, then, then); tidy(); assert.equal(existsSync(p.path), false); mkdirSync(IMAGES, { recursive: true });
  if (process.platform === 'linux') await assert.rejects(clipboard(), /On Linux/); else { const c = await clipboard().catch((e) => e.message); assert.ok(c === null || typeof c === 'string'); }
});
// This writes to the clipboard, so it runs only on the test computers and never touches yours.
test('a picture from a real clipboard arrives, and so does a picture file you copied', { skip: !process.env.CI || process.platform === 'linux' ? 'only on the Windows and Mac test computers' : false }, async () => {
  const f = file('clip.png'), WIN = process.platform === 'win32', quote = (x) => (WIN ? `'${x}'` : `"${x}"`);
  const put = async (script) => { const r = WIN ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; ${script}`], { cwd: tmpdir(), ms: 30_000 }) : await run('osascript', ['-e', script], { cwd: tmpdir(), ms: 30_000 }); assert.equal(r.code, 0, r.out + (r.err ?? '')); };
  await put(WIN ? `[Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile(${quote(f)}))` : `set the clipboard to (read (POSIX file ${quote(f)}) as «class PNGf»)`); const a = await clipboard(); assert.match(a ?? 'nothing', /^\[image screenshot-\d+-\w+\.png\]$/); assert.equal(pictures(a)[0].type, 'image/png');
  await put(WIN ? `$l=New-Object Collections.Specialized.StringCollection; [void]$l.Add(${quote(f)}); [Windows.Forms.Clipboard]::SetFileDropList($l)` : `set the clipboard to (POSIX file ${quote(f)})`); assert.match(await clipboard() ?? 'nothing', /^\[image clip-\w+\.png\]$/);
  await put(WIN ? "[Windows.Forms.Clipboard]::SetText('only words')" : 'set the clipboard to "only words"'); assert.equal(await clipboard(), null);
});
