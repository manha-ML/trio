import { join } from 'node:path';
import { HOME, readJson, writeJson } from './config.js';
import { VENDORS, type Vendor } from './types.js';

/** What actually happened, per AI and kind of work. No brand opinions: everyone starts equal. */
export interface Record_ { tasks: number; firstPass: number; rework: number; failed: number }
type Table = Partial<Record<Vendor, Record<string, Record_>>>;
const file = (): string => join(HOME, 'scores.json');

export class Scores {
  private t: Table = readJson<Table>(file()) ?? {};
  get(v: Vendor, kind: string): Record_ { return this.t[v]?.[kind] ?? { tasks: 0, firstPass: 0, rework: 0, failed: 0 }; }
  /** 0 to 1. Starts at 0.5 for everyone and moves only with evidence, so one lucky task decides nothing. */
  rate(v: Vendor, kind: string): number {
    const own = this.get(v, kind);
    const all = Object.values(this.t[v] ?? {}).reduce((a, r) => ({ n: a.n + r.tasks, ok: a.ok + r.firstPass }), { n: 0, ok: 0 });
    const overall = (all.ok + 2) / (all.n + 4);
    return (own.firstPass + 3 * overall) / (own.tasks + 3);
  }
  add(v: Vendor, kind: string, r: { firstPass: boolean; rework: number; failed: boolean }): void {
    this.t = readJson<Table>(file()) ?? this.t; // another trio window may have added results
    const o = { ...this.get(v, kind) };
    o.tasks++; o.rework += r.rework; if (r.firstPass) o.firstPass++; if (r.failed) o.failed++;
    (this.t[v] ??= {})[kind] = o;
    writeJson(file(), this.t);
  }
  rows(): { vendor: Vendor; kind: string; r: Record_; rate: number }[] {
    return VENDORS.flatMap((v) => Object.entries(this.t[v] ?? {}).map(([kind, r]) => ({ vendor: v, kind, r, rate: this.rate(v, kind) })));
  }
}
