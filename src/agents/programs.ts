import { existsSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { HOME, readJson, writeJson } from '../core/config.js';
import { OWN, run, which, WIN, type RunResult } from '../core/proc.js';
import { NAMES, type Vendor } from '../core/types.js';
import { short } from './base.js';

/**
 * Getting and updating the three official programs, always from the vendor itself and never changed by trio.
 * They cannot be ordinary dependencies of trio: Google's is not on npm, a copy inside trio would grow old and miss new
 * models, and npm 12 and later skip the install step of a dependency.
 */
const PACKAGE: Partial<Record<Vendor, string>> = { claude: '@anthropic-ai/claude-code', gpt: '@openai/codex' };
/** npm 12 and later skip a package's own install step unless you name it. For Claude that step brings the program itself. Older versions ignore this switch. */
const ALLOW = `--allow-scripts=${PACKAGE.claude}`;
const args = (packages: string[]): string[] => ['install', '-g', ...(packages.includes(PACKAGE.claude!) ? [ALLOW] : []), ...packages];
const GOOGLE = WIN ? 'irm https://antigravity.google/cli/install.ps1 | iex' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash';
/** The same by hand, for when it does not work. */
export const byHand = (v: Vendor): string => (PACKAGE[v] ? `npm ${args([PACKAGE[v]!]).join(' ')}` : `${GOOGLE}${WIN ? '   (in PowerShell)' : ''}`);

/** Hundreds of megabytes, also on a slow connection. */
const MS = 30 * 60_000;
/** What went wrong, in the program's own words, without the lines that say nothing. */
const why = (r: RunResult): string => short(`${r.err}\n${r.out}`.split('\n').map((x) => x.replace(/^npm (error|ERR!) ?/, '').trim()).filter((x) => x && !/^npm (warn|notice)|^(code|syscall|errno|path) |complete log/i.test(x)).slice(0, 3).join(' '), 240) || `it ended with code ${r.code}`;

async function npm(packages: string[]): Promise<string> {
  const go = (more: string[] = []): Promise<RunResult> => run('npm', [...args(packages), ...more], { cwd: homedir(), ms: MS });
  let r = await go();
  // The folder for everyone's programs belongs to the administrator here, and after "sudo npm" often npm's own store of
  // downloads too. trio has a folder of its own for both, so it never needs a password.
  if (r.code && /\b(EACCES|EPERM|EROFS)\b/.test(r.err + r.out)) {
    const cache = join(OWN, '.cache');
    mkdirSync(OWN, { recursive: true, mode: 0o700 });
    r = await go(['--prefix', OWN, '--cache', cache]);
    try { rmSync(cache, { recursive: true, force: true, maxRetries: 3 }); } catch { /* only costs space */ }
  }
  return r.code ? why(r) : '';
}
async function google(): Promise<string> {
  const r = WIN ? await run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', GOOGLE], { cwd: homedir(), ms: MS })
    : await run('bash', ['-c', `set -o pipefail; ${GOOGLE}`], { cwd: homedir(), ms: MS });
  return r.code ? why(r) : '';
}
export type Problems = Partial<Record<Vendor, string>>;
/** Gets the programs that are missing. Says for each one that failed what went wrong; one that fails does not stop the others. */
export async function install(list: Vendor[]): Promise<Problems> {
  const out: Problems = {}, npms = list.filter((v) => PACKAGE[v]);
  const packages = async (): Promise<void> => {
    if (!npms.length) return;
    // One npm at a time: two of them would write to the same folder.
    const bad = await npm(npms.map((v) => PACKAGE[v]!));
    if (bad && npms.length === 1) out[npms[0]!] = bad;
    else if (bad) for (const v of npms) { const x = await npm([PACKAGE[v]!]); if (x) out[v] = x; }
  };
  const agy = async (): Promise<void> => { if (list.includes('gemini')) { const x = await google(); if (x) out.gemini = x; } };
  await Promise.all([packages(), agy()]);
  return out;
}

/** Did this program come through npm? Then it is a link into npm's folder, or on Windows a small file next to that folder. */
function viaNpm(v: Vendor, at: string): boolean {
  const pkg = PACKAGE[v]?.split('/').join(sep);
  if (!pkg) return false;
  try { return realpathSync(at).includes(join('node_modules', pkg) + sep) || (WIN && existsSync(join(dirname(at), 'node_modules', pkg))); } catch { return false; }
}
/**
 * Updates one program. What came through npm is fetched again with npm, because Claude's own update command leaves an empty
 * shell behind with npm 12. Everything else has its own update command, which knows how it was installed.
 * Returns what went wrong, or nothing.
 */
export async function update(v: Vendor, cmd: string): Promise<string> {
  const at = which(cmd);
  if (at && viaNpm(v, at)) return (await install([v]))[v] ?? '';
  const r = await run(cmd, ['update'], { cwd: homedir(), ms: MS });
  return r.code ? why(r) : '';
}

/** Installed with npm, and not run from a folder with the source. */
export const FROM_NPM = /[\\/]node_modules[\\/]trio-cli[\\/]/.test(decodeURIComponent(import.meta.url));
export const updateTrio = (): Promise<string> => run('npm', ['install', '-g', 'trio-cli@latest'], { cwd: homedir(), ms: MS }).then((r) => (r.code ? why(r) : ''));

const numbers = (s: string): number[] => (/^(\d+)\.(\d+)\.(\d+)/.exec(s) ?? []).slice(1).map(Number);
export function newer(a: string, b: string): boolean {
  const x = numbers(a), y = numbers(b);
  if (x.length < 3 || y.length < 3) return false;
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i]! > y[i]!;
}
/** The newest version on npm's public list, or nothing. Only the name of the package is sent. */
export async function newest(name: Vendor | 'trio'): Promise<string> {
  const pkg = name === 'trio' ? 'trio-cli' : PACKAGE[name];
  if (!pkg) return '';
  try {
    const r = await fetch(`https://registry.npmjs.org/${pkg}/latest`, { signal: AbortSignal.timeout(8000) });
    const v = r.ok ? ((await r.json()) as { version?: unknown }).version : '';
    return typeof v === 'string' && /^\d+\.\d+\.\d+[\w.+-]{0,30}$/.test(v) ? v : '';
  } catch { return ''; }
}

const NEWS = join(HOME, 'updates.json');
/**
 * Once a day: is something newer out? Each version is told only once. New models need a new version of their program,
 * so without this you would never hear of them. Google's program keeps itself up to date.
 */
export async function news(have: Partial<Record<Vendor | 'trio', string | undefined>>, look = newest, now = Date.now()): Promise<string> {
  let was: { at: number; told: Record<string, string> } = { at: 0, told: {} };
  try { was = { ...was, ...readJson<typeof was>(NEWS) }; } catch { /* unreadable: start again */ }
  if (now - was.at < 86_400_000 && now >= was.at) return '';
  const names = (Object.keys(have) as (Vendor | 'trio')[]).filter((n) => have[n]);
  const found = (await Promise.all(names.map(async (n) => ({ n, v: await look(n) })))).filter((x) => x.v);
  if (!found.length) return ''; // no connection: look again next time
  const fresh = found.filter((x) => newer(x.v, have[x.n]!) && was.told[x.n] !== x.v);
  writeJson(NEWS, { at: now, told: { ...was.told, ...Object.fromEntries(fresh.map((x) => [x.n, x.v])) } });
  return fresh.length ? `New: ${fresh.map((x) => `${x.n === 'trio' ? 'trio' : NAMES[x.n]} ${x.v} (you have ${have[x.n]})`).join(', ')}. New models come with new versions. /update gets them.` : '';
}
