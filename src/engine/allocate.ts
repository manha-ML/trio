import type { Scores } from '../core/scores.js';
import { NAMES, type Vendor } from '../core/types.js';
import type { SignOff, Task, TaskState } from './schemas.js';

/** A number out of a text: the same text gives the same number, and nobody's name makes it higher. */
const draw = (s: string): number => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0)!, 16777619); return (h ^ (h >>> 13)) >>> 0; };
/**
 * Who is best for this kind of work, best first. Only real results count. On a tie the one with the fewest tasks so far
 * goes first, and then a draw that depends on the work itself, so no AI is ahead because of its place in a list.
 */
export function ranked(who: Vendor[], kind: string, scores: Scores, about: string): Vendor[] {
  return [...who].sort((a, b) => scores.rate(b, kind) - scores.rate(a, kind) || scores.total(a) - scores.total(b) || draw(`${about}:${a}`) - draw(`${about}:${b}`));
}

const WEIGHT = { S: 1, M: 2, L: 4 } as const;

/**
 * Who does what, by a formula that knows no favourites: 50% how sure each AI is, 35% its real results on this kind of work,
 * 15% keeping the load fair. The manager starts from this and has to say why for each task. Without its decision this counts.
 */
export function allocate(tasks: Task[], signoffs: Partial<Record<Vendor, SignOff>>, team: Vendor[], scores: Scores): TaskState[] {
  const load = new Map<Vendor, number>(team.map((v) => [v, 0]));
  const total = tasks.reduce((a, t) => a + WEIGHT[t.size], 0);
  const fair = Math.max(1, total / team.length);
  const out: TaskState[] = [];
  // Big tasks first, so the strongest match gets them before the load factor kicks in.
  for (const t of [...tasks].sort((a, b) => WEIGHT[b.size] - WEIGHT[a.size])) {
    const order = ranked(team, t.kind, scores, `${t.id} ${t.title}`);
    const list = team.map((v) => {
      const bid = signoffs[v]?.bids.find((b) => b.task === t.id);
      const sure = bid ? (bid.confidence - 1) / 4 : 0.5;
      const record = scores.rate(v, t.kind);
      const room = Math.max(0, 1 - load.get(v)! / (fair * 1.5));
      return { v, bid, record, score: 0.5 * sure + 0.35 * record + 0.15 * room };
    }).sort((a, b) => b.score - a.score || load.get(a.v)! - load.get(b.v)! || order.indexOf(a.v) - order.indexOf(b.v));
    const w = list[0]!;
    load.set(w.v, load.get(w.v)! + WEIGHT[t.size]);
    const n = scores.get(w.v, t.kind).tasks;
    out.push({ id: t.id, owner: w.v, reviewer: null, status: 'waiting', round: 0, why: `${w.bid ? `bid ${w.bid.confidence}/5${w.bid.reason ? `: ${w.bid.reason}` : ''}` : 'no bid'}${n ? `; ${Math.round(w.record * 100)}% on ${n} past ${t.kind} task${n > 1 ? 's' : ''}` : ''}` });
  }
  return shareReviews(tasks.map((t) => out.find((s) => s.id === t.id)!), out, team);
}
/** Reviews are shared out evenly, and nobody reviews their own work. */
export function shareReviews(all: TaskState[], order: TaskState[], team: Vendor[]): TaskState[] {
  const reviews = new Map<Vendor, number>(team.map((v) => [v, 0]));
  for (const s of order) {
    s.reviewer = null;
    // On a tie, take the next AI in the circle, so three tasks get three different reviewers.
    const away = (v: Vendor): number => (team.indexOf(v) - team.indexOf(s.owner) + team.length) % team.length;
    const pick = team.filter((v) => v !== s.owner).sort((a, b) => reviews.get(a)! - reviews.get(b)! || away(a) - away(b))[0];
    if (pick) { s.reviewer = pick; reviews.set(pick, reviews.get(pick)! + 1); }
  }
  return all;
}

/** Two tasks clash if one's files are the other's, or sit inside the other's folder. */
export function clash(a: Task, b: Task): boolean {
  if (a.read_only || b.read_only) return false;
  const n = (f: string): string => f.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\*.*$/, '').replace(/\/$/, '').toLowerCase();
  return a.files.some((x) => b.files.some((y) => { const p = n(x), q = n(y); return p === q || p === '' || q === '' || p.startsWith(`${q}/`) || q.startsWith(`${p}/`); }));
}
