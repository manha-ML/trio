import { z } from 'zod';
import type { Vendor } from '../core/types.js';

export const KINDS = ['frontend', 'backend', 'data', 'infra', 'tests', 'docs', 'design', 'bugfix', 'refactor', 'other'] as const;
const kind = z.enum(KINDS).catch('other');
const list = z.array(z.string()).default([]);
export type Severity = 'blocker' | 'major' | 'minor';
/** AIs also write "critical", "high" or "P1". Only words that clearly mean small count as small: a problem must never shrink by accident. */
export function severityOf(v: unknown): Severity {
  const s = String(v ?? '').toLowerCase();
  if (/^(minor|low|nit\w*|trivial|info\w*|style|cosmetic|suggestion|p[34])\b/.test(s)) return 'minor';
  return /^(block\w*|critical|severe|fatal|p0)\b/.test(s) ? 'blocker' : 'major';
}
const severity = z.unknown().optional().transform(severityOf);

export const Route = z.object({ route: z.enum(['answer', 'solo', 'team']), reply: z.string().default(''), brief: z.string().default(''), kind, why: z.string().default('') });
export const Proposal = z.object({
  approach: z.string().min(1),
  decisions: z.array(z.object({ topic: z.string(), choice: z.string(), why: z.string() })).default([]),
  risks: list, unknowns: list,
});
export const Critique = z.object({
  reviews: z.array(z.object({ label: z.string(), score: z.coerce.number().min(1).max(10), strongest: z.string().default(''), problems: z.array(z.object({ severity, text: z.string() })).default([]) })),
  best_mix: z.string().default(''),
});
export const Task = z.object({
  id: z.string().regex(/^T\d+$/), title: z.string().min(1), kind, size: z.enum(['S', 'M', 'L']),
  description: z.string().min(1), files: list, depends_on: list, acceptance: list,
});
export const Plan = z.object({
  title: z.string().min(1), summary: z.string().min(1),
  decisions: z.array(z.object({ topic: z.string(), choice: z.string(), why: z.string(), rejected: z.string().default('') })).default([]),
  objections: z.array(z.object({ objection: z.string(), answer: z.string() })).default([]),
  assumptions: list, tasks: z.array(Task).min(1).max(20), out_of_scope: list,
});
export const Advice = z.object({ verdict: z.enum(['go', 'revise']), concerns: z.array(z.object({ severity, text: z.string(), fix: z.string().default('') })).default([]), note: z.string().default('') });
export const SignOff = z.object({
  agree: z.boolean(), blocking: z.string().nullable().default(null),
  bids: z.array(z.object({ task: z.string(), confidence: z.coerce.number().min(1).max(5), reason: z.string().default(''), risk: z.string().default('') })).default([]),
});
export const Work = z.object({ status: z.enum(['done', 'blocked']), summary: z.string().default(''), verified: list, left_out: list, question: z.string().nullable().default(null) });
export const Review = z.object({ verdict: z.enum(['approve', 'changes']), summary: z.string().default(''), issues: z.array(z.object({ severity, file: z.string().default(''), text: z.string() })).default([]) });
export const Closing = z.object({ headline: z.string(), changed: list, how_to_try: list, caveats: list });

export type Proposal = z.infer<typeof Proposal>;
export type Critique = z.infer<typeof Critique>;
export type Task = z.infer<typeof Task>;
export type Plan = z.infer<typeof Plan>;
export type Advice = z.infer<typeof Advice>;
export type SignOff = z.infer<typeof SignOff>;
export type Work = z.infer<typeof Work>;
export type Review = z.infer<typeof Review>;

/** What holds a change back. The list counts, not the word "approve" next to it. */
export const seriousIssues = (r: Review): Review['issues'] => r.issues.filter((i) => i.severity !== 'minor');
export const reviewProblems = (r: Review): string[] => (r.verdict === 'changes' && !r.issues.length ? ['You ask for changes but "issues" is empty. List what is wrong, or approve.'] : []);

/** Rules the manager cannot talk its way around. Checked by code, sent back to the manager if broken. */
export function planProblems(p: Plan): string[] {
  const out: string[] = [], ids = new Set(p.tasks.map((t) => t.id));
  if (ids.size !== p.tasks.length) out.push('Two tasks share the same id.');
  for (const t of p.tasks) {
    if (t.size === 'L') out.push(`${t.id} is size L. Split it into S or M tasks that can each be reviewed on their own.`);
    if (!t.acceptance.length) out.push(`${t.id} has no acceptance checks. Say how a reviewer can tell it is done.`);
    for (const d of t.depends_on) if (!ids.has(d) || d === t.id) out.push(`${t.id} depends on ${d}, which is not another task in this plan.`);
  }
  const state = new Map<string, 1 | 2>();
  const loop = (id: string): boolean => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    const hit = (p.tasks.find((t) => t.id === id)?.depends_on ?? []).some(loop);
    state.set(id, 2);
    return hit;
  };
  if (p.tasks.some((t) => loop(t.id))) out.push('Some tasks wait for each other in a circle.');
  return out;
}

export type TaskStatus = 'waiting' | 'working' | 'checking' | 'reviewing' | 'merged' | 'failed' | 'skipped';
export interface TaskState { id: string; owner: Vendor; reviewer: Vendor | null; status: TaskStatus; why: string; round: number; summary?: string; session?: string; note?: string }
export type RunStatus = 'planning' | 'planned' | 'building' | 'ready' | 'merged' | 'discarded' | 'undone';
export interface Run {
  id: string; goal: string; base: string; startBranch: string; status: RunStatus; solo: boolean; createdAt: string;
  proposals: Partial<Record<Vendor, Proposal>>; critiques: Partial<Record<Vendor, { map: Record<string, Vendor>; c: Critique }>>;
  plan: Plan | null; signoffs: Partial<Record<Vendor, SignOff>>; tasks: TaskState[]; notes: string[]; turns: number;
  /** Checks that already failed before anyone touched the code. They are reported, not blamed on a task. */
  brokenBefore: string[];
  /** Serious problems the final review still sees. Shown before you merge. */
  open?: string[];
  /** Someone changed the joined work to fix it. That change needs a review of its own, also after a break. */
  jointFix?: boolean;
  /** Your branch right before and right after the merge, so /undo knows exactly what to take back. */
  merge?: { before: string; commit: string; at: string };
}
