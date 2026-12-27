import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { Mode, Seat, Vendor } from './types.js';

export interface Config {
  manager: Seat;
  advisor: Seat | null;
  members: Record<Vendor, { enabled: boolean; model?: string; effort?: string }>;
  mode: Exclude<Mode, 'yolo'>;
  /** full = proposals + anonymous critique + sign-off. light = skips the critique round to save quota. */
  council: 'full' | 'light';
  parallel: number;
  reviewRounds: number;
  turnMinutes: number;
  /** TRIO thinks along, on the plan of your advisor or manager. Off saves that quota; everything else works the same. */
  trio: boolean;
  /** Colours for a dark or a light terminal. auto asks the terminal. */
  theme: 'auto' | 'dark' | 'light';
  /** Override if a CLI is not on PATH, e.g. { "gemini": ["C:\\tools\\agy.exe", "acp"] } */
  commands: Partial<Record<Vendor, string[]>>;
  onboarded: boolean;
}

/** Per project: how to prepare a fresh copy and how to prove the code works. */
export interface ProjectConfig { setup: string | null; checks: string[]; copy: string[]; confirmed: boolean }

export const HOME = process.env.TRIO_HOME ?? join(homedir(), '.trio');

export const DEFAULTS: Config = {
  manager: { vendor: 'claude', effort: 'high' },
  advisor: { vendor: 'gpt', effort: 'high' },
  members: { claude: { enabled: true }, gpt: { enabled: true }, gemini: { enabled: true } },
  mode: 'ask',
  council: 'full',
  parallel: 3,
  reviewRounds: 2,
  turnMinutes: 45,
  trio: true,
  theme: 'auto',
  commands: {},
  onboarded: false,
};

export function readJson<T>(file: string): T | null {
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')) as T; }
  catch (e) { throw new Error(`${file} is not valid JSON: ${(e as Error).message}`); }
}

/** Write to a side file and rename, so a crash can never leave half a file behind. Only you can read what trio stores. */
export function writeJson(file: string, value: unknown, replacer?: (key: string, v: unknown) => unknown): void {
  mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, replacer, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, file);
}

export function loadConfig(): Config {
  const saved = readJson<Partial<Config>>(join(HOME, 'config.json')) ?? {};
  const c = { ...structuredClone(DEFAULTS), ...saved, members: { ...structuredClone(DEFAULTS.members), ...saved.members } };
  known = structuredClone(c);
  return c;
}
/** The settings as this window last read or wrote them. */
let known: Config = structuredClone(DEFAULTS);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** Writes only what changed here, so a second trio window does not put back what the first one changed. */
export function saveConfig(c: Config): void {
  const file = join(HOME, 'config.json'), now = readJson<Partial<Config>>(file) ?? structuredClone(c);
  const changed = Object.fromEntries(Object.entries(c).filter(([k, v]) => k !== 'members' && !same(v, known[k as keyof Config])));
  // Each setting of an AI by itself: switching one off here must not undo the model you chose for it in another window.
  const members = Object.fromEntries(Object.entries(c.members).map(([v, mine]) => {
    const was = known.members[v as Vendor], disk = now.members?.[v as Vendor], out: Record<string, unknown> = { ...(disk ?? mine) };
    for (const k of ['enabled', 'model', 'effort'] as const) if (!same(mine[k], was?.[k])) { if (mine[k] === undefined) delete out[k]; else out[k] = mine[k]; }
    return [v, out];
  }));
  writeJson(file, { ...now, ...changed, members });
  known = structuredClone(c);
}

/** Everything trio stores about a project lives here, never inside the repo. */
export function projectDir(root: string): string {
  // One folder has several spellings on Windows: git says C:/x, node says C:\x, and %TEMP% may use short names like RUNNER~1.
  let one = resolve(root);
  try { one = realpathSync.native(one); } catch { /* not there (any more): the plain spelling has to do */ }
  const id = createHash('sha256').update(one.toLowerCase()).digest('hex').slice(0, 8);
  return join(HOME, 'projects', `${basename(one).replace(/[^\w.-]/g, '_').slice(0, 24)}-${id}`);
}

export function detectProject(root: string): ProjectConfig {
  const has = (f: string): boolean => existsSync(join(root, f));
  const checks: string[] = [];
  let setup: string | null = null;
  if (has('package.json')) {
    const scripts = readJson<{ scripts?: Record<string, string> }>(join(root, 'package.json'))?.scripts ?? {};
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm';
    if (pm === 'npm') setup = has('package-lock.json') ? 'npm ci' : null;
    else setup = `${pm} install --frozen-lockfile`;
    for (const s of ['typecheck', 'lint', 'test', 'build']) {
      const body = scripts[s];
      if (body && !/no test specified/.test(body) && !/--watch\b/.test(body)) checks.push(`${pm} run ${s}`);
    }
  } else if (has('Cargo.toml')) checks.push('cargo check', 'cargo test');
  else if (has('go.mod')) checks.push('go vet ./...', 'go test ./...');
  else if (has('pyproject.toml') || has('pytest.ini')) { if (has('uv.lock')) setup = 'uv sync'; checks.push(has('uv.lock') ? 'uv run pytest -q' : 'pytest -q'); }
  return { setup, checks, copy: [], confirmed: false };
}
export function loadProject(root: string): ProjectConfig {
  const saved = readJson<ProjectConfig>(join(projectDir(root), 'project.json'));
  return saved ?? detectProject(root);
}
const allowedFile = (root: string): string => join(projectDir(root), 'allowed.json');
/** The commands you never want to be asked about again in this project. If the file cannot be read, trio just asks. */
export function loadAllowed(root: string): string[] {
  try { const x = readJson<unknown>(allowedFile(root)); return Array.isArray(x) ? x.filter((k): k is string => typeof k === 'string' && /^(cmd|exact):\S/.test(k)) : []; } catch { return []; }
}
/** Adds or removes one, and keeps what another trio window saved in the meantime. */
export function saveAllowed(root: string, key: string, on: boolean): void { const list = new Set(loadAllowed(root)); if (on) list.add(key); else list.delete(key); writeJson(allowedFile(root), [...list]); }
export const saveProject = (root: string, p: ProjectConfig): void => writeJson(join(projectDir(root), 'project.json'), p);
