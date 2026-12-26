import { join } from 'node:path';
import { HOME, readJson, writeJson } from './config.js';
import { VENDORS, type Vendor } from './types.js';

/** What actually happened, per AI and kind of work. No brand opinions: everyone starts equal. */
export interface Record_ { tasks: number; firstPass: number; rework: number; failed: number }
type Table = Partial<Record<Vendor, Record<string, Record_>>>;
const file = (): string => join(HOME, 'scores.json'), modelFile = (): string => join(HOME, 'scores-models.json');
const none = (): Record_ => ({ tasks: 0, firstPass: 0, rework: 0, failed: 0 });

export class Scores {
  private t: Table = readJson<Table>(file()) ?? {};
  /** The same, per model, so an AI can see which of its models did well here. */
  private m: Table = readJson<Table>(modelFile()) ?? {};
  get(v: Vendor, kind: string): Record_ { return this.t[v]?.[kind] ?? none(); }
  model(v: Vendor, name: string): Record_ { return this.m[v]?.[name] ?? none(); }
  /** All finished tasks of one AI. */
  total(v: Vendor): number { return Object.values(this.t[v] ?? {}).reduce((a, r) => a + r.tasks, 0); }
  /** 0 to 1. Starts at 0.5 for everyone and moves only with evidence, so one lucky task decides nothing. */
  rate(v: Vendor, kind: string): number {
    const own = this.get(v, kind);
    const all = Object.values(this.t[v] ?? {}).reduce((a, r) => ({ n: a.n + r.tasks, ok: a.ok + r.firstPass }), { n: 0, ok: 0 });
    const overall = (all.ok + 2) / (all.n + 4);
    return (own.firstPass + 3 * overall) / (own.tasks + 3);
  }
  add(v: Vendor, kind: string, r: { firstPass: boolean; rework: number; failed: boolean }, model = ''): void {
    this.t = readJson<Table>(file()) ?? this.t; // another trio window may have added results
    const more = (o: Record_): Record_ => ({ tasks: o.tasks + 1, rework: o.rework + r.rework, firstPass: o.firstPass + (r.firstPass ? 1 : 0), failed: o.failed + (r.failed ? 1 : 0) });
    (this.t[v] ??= {})[kind] = more(this.get(v, kind));
    writeJson(file(), this.t);
    if (!model) return;
    this.m = readJson<Table>(modelFile()) ?? this.m;
    (this.m[v] ??= {})[model] = more(this.model(v, model));
    writeJson(modelFile(), this.m);
  }
  modelRows(): { vendor: Vendor; model: string; r: Record_ }[] { return VENDORS.flatMap((v) => Object.entries(this.m[v] ?? {}).map(([model, r]) => ({ vendor: v, model, r }))); }
  rows(): { vendor: Vendor; kind: string; r: Record_; rate: number }[] {
    return VENDORS.flatMap((v) => Object.entries(this.t[v] ?? {}).map(([kind, r]) => ({ vendor: v, kind, r, rate: this.rate(v, kind) })));
  }
}
