import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import type { Config } from './config.js';
import { run, TOO_LATE, which } from './proc.js';
import { NAMES, PROGRAM, VENDORS, type Vendor } from './types.js';

/** trio's own version, from package.json, so there is one place to change it. */
export const VERSION = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version;

/** The number in what a program says about its version. */
export const versionIn = (r: { out: string; err: string }): string => /\d+\.\d+[\w.+-]*/.exec(`${r.out} ${r.err}`)?.[0] ?? '';

/** trio and everything it starts, one line each. Asks each program for its version only, never about your account. "known" is what the sign-in check already found out. */
export async function versions(cfg: Config, known: Partial<Record<Vendor, string | undefined>> = {}): Promise<string[]> {
  const programs: [string, string][] = [...VENDORS.map((v): [string, string] => [NAMES[v], (cfg.commands[v] ?? [PROGRAM[v]])[0]!]), ['git', 'git']];
  const found = await Promise.all(programs.map(async ([name, cmd]) => {
    if (!which(cmd)) return [name, 'not installed'];
    const seen = VENDORS.find((v) => NAMES[v] === name && known[v]);
    if (seen) return [name, known[seen]!];
    const r = await run(cmd, ['--version'], { cwd: homedir(), ms: 20_000 });
    return [name, r.code && r.code !== TOO_LATE ? 'installed, but it does not start' : versionIn(r) || 'installed, but it did not say its version'];
  }));
  return [['trio', VERSION], ...found, ['Node.js', process.versions.node]].map(([name, v]) => `${name!.padEnd(8)} ${v}`);
}
