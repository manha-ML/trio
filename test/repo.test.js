// Guards what goes to GitHub: no key-shaped text in any tracked file, and the ignore list covers the usual leaks.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { redact } from '../dist/core/history.js';
const root = join(import.meta.dirname, '..');
const skip = new Set(['node_modules', 'dist', '.git']);
const walk = (d) => readdirSync(d).flatMap((f) => (skip.has(f) ? [] : statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test('no file in the repo contains anything shaped like a key', () => {
  for (const f of walk(root)) {
    if (/\.(tgz|png|jpg|zip)$/.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    assert.equal(redact(text), text, `${f} contains something that looks like a key`);
    assert.ok(!/(^|[\\/])(\.env(\..*)?|auth\.json|\.credentials\.json|.*\.pem)$/.test(f) || f.endsWith('.env.example'), `${f} should not be in the repo`);
  }
});
test('.gitignore keeps logins, env files and trio data out', () => {
  const lines = readFileSync(join(root, '.gitignore'), 'utf8').split('\n');
  for (const need of ['node_modules/', 'dist/', '.env', '.env.*', '*.pem', '.trio/', 'auth.json', '.credentials.json']) assert.ok(lines.includes(need), need);
});
