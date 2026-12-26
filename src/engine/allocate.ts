import type { Scores } from '../core/scores.js';
import { NAMES, type Vendor } from '../core/types.js';
import type { SignOff, Task, TaskState } from './schemas.js';

const WEIGHT = { S: 1, M: 2, L: 4 } as const;

/**
 * Who does what. A formula, not the manager's opinion, so the manager cannot favour itself:
 * 50% how sure each AI is, 35% its real results on this kind of work, 15% keeping the load fair.
 */
export function allocate(tasks: Task[], signoffs: Partial<Record<Vendor, SignOff>>, team: Vendor[], scores: Scores): TaskState[] {
  const load = new Map<Vendor, number>(team.map((v) => [v, 0]));
  const total = tasks.reduce((a, t) => a + WEIGHT[t.size], 0);
  const fair = Math.max(1, total / team.length);
  const out: TaskState[] = [];
  // Big tasks first, so the strongest match gets them before the load factor kicks in.
  for (const t of [...tasks].sort((a, b) => WEIGHT[b.size] - WEIGHT[a.size])) {
    const ranked = team.map((v) => {
      const bid = signoffs[v]?.bids.find((b) => b.task === t.id);
      const sure = bid ? (bid.confidence - 1) / 4 : 0.5;
      const record = scores.rate(v, t.kind);
      const room = Math.max(0, 1 - load.get(v)! / (fair * 1.5));
      return { v, bid, record, score: 0.5 * sure + 0.35 * record + 0.15 * room };
    }).sort((a, b) => b.score - a.score || load.get(a.v)! - load.get(b.v)!);
    const w = ranked[0]!;
    load.set(w.v, load.get(w.v)! + WEIGHT[t.size]);
    const n = scores.get(w.v, t.kind).tasks;
    out.push({ id: t.id, owner: w.v, reviewer: null, status: 'waiting', round: 0, why: `${w.bid ? `bid ${w.bid.confidence}/5${w.bid.reason ? `: ${w.bid.reason}` : ''}` : 'no bid'}${n ? `; ${Math.round(w.record * 100)}% on ${n} past ${t.kind} task${n > 1 ? 's' : ''}` : ''}` });
  }
  // Reviews are shared out evenly, and nobody reviews their own work.
  const reviews = new Map<Vendor, number>(team.map((v) => [v, 0]));
  for (const s of out) {
    // On a tie, take the next AI in the circle, so three tasks get three different reviewers.
    const away = (v: Vendor): number => (team.indexOf(v) - team.indexOf(s.owner) + team.length) % team.length;
    const pick = team.filter((v) => v !== s.owner).sort((a, b) => reviews.get(a)! - reviews.get(b)! || away(a) - away(b))[0];
    if (pick) { s.reviewer = pick; reviews.set(pick, reviews.get(pick)! + 1); }
  }
  return tasks.map((t) => out.find((s) => s.id === t.id)!);
}

/** Two tasks clash if one's files are the other's, or sit inside the other's folder. */
export function clash(a: Task, b: Task): boolean {
  const n = (f: string): string => f.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\*.*$/, '').replace(/\/$/, '').toLowerCase();
  return a.files.some((x) => b.files.some((y) => { const p = n(x), q = n(y); return p === q || p === '' || q === '' || p.startsWith(`${q}/`) || q.startsWith(`${p}/`); }));
}
export const seatName = (s: { vendor: Vendor; model?: string; effort?: string }): string => [NAMES[s.vendor], s.model, s.effort].filter(Boolean).join(' · ');
