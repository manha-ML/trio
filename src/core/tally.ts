import { createReadStream, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { HOME } from './config.js';
import { VENDORS, type Vendor } from './types.js';

/** The label of TRIO's own thinking. It runs on one of your accounts, so it is always shown apart. */
export const MIND = 'trio';
/** Tokens written, by account. "trio" is TRIO's own thinking, which is part of the account it ran on. */
export type Sum = Record<Vendor | 'trio', number>;
const none = (): Sum => ({ claude: 0, gpt: 0, gemini: 0, trio: 0 });
const DAY = 24 * 60 * 60_000;

/** What each AI wrote for you in trio, in all projects: today and in the last 7 days. From trio's own logs, so nothing is guessed. */
export async function tally(now = Date.now(), home = HOME): Promise<{ today: Sum; week: Sum }> {
  const today = none(), week = none(), start = new Date(now).setHours(0, 0, 0, 0), from = now - 7 * DAY, dir = join(home, 'projects');
  let names: string[] = []; try { names = readdirSync(dir); } catch { /* nothing yet */ }
  for (const name of names) {
    const file = join(dir, name, 'log.jsonl');
    try { if (statSync(file).mtimeMs < from) continue; } catch { continue; }
    for await (const line of createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
      if (!line.includes('"t":"turn"') || !line.includes('"tokens":')) continue;
      let e: { at?: string; who?: string; label?: string; tokens?: unknown }; try { e = JSON.parse(line) as typeof e; } catch { continue; } // a line cut off by a crash
      const at = Date.parse(e.at ?? ''), who = VENDORS.find((v) => v === e.who), n = e.tokens;
      if (!who || typeof n !== 'number' || !(n > 0) || !(at >= from && at <= now)) continue;
      for (const sum of at >= start ? [today, week] : [week]) { sum[who] += n; if (e.label === MIND) sum.trio += n; }
    }
  }
  return { today, week };
}
