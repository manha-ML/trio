import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import type { Config } from './config.js';
import { run, which } from './proc.js';
import { NAMES, VENDORS } from './types.js';

/** trio's own version, from package.json, so there is one place to change it. */
export const VERSION = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version;

/** trio and everything it starts, one line each. Asks each program for its version only, never about your account. */
export async function versions(cfg: Config): Promise<string[]> {
  const programs: [string, string][] = [...VENDORS.map((v): [string, string] => [NAMES[v], (cfg.commands[v] ?? [{ claude: 'claude', gpt: 'codex', gemini: 'agy' }[v]])[0]!]), ['git', 'git']];
  const found = await Promise.all(programs.map(async ([name, cmd]) => {
    if (!which(cmd)) return [name, 'not installed'];
    const r = await run(cmd, ['--version'], { cwd: homedir(), ms: 20_000 });
    return [name, /\d+\.\d+[\w.+-]*/.exec(`${r.out} ${r.err}`)?.[0] ?? 'installed, but it did not say its version'];
  }));
  return [['trio', VERSION], ...found, ['Node.js', process.versions.node]].map(([name, v]) => `${name!.padEnd(8)} ${v}`);
}
