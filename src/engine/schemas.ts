import { z } from 'zod';
import type { ModelInfo, Vendor } from '../core/types.js';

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

export const Route = z.object({ route: z.enum(['answer', 'direct', 'finish', 'solo', 'team']), reply: z.string().default(''), brief: z.string().default(''), kind, why: z.string().default(''), /** for "finish": the user does not want it on the branch it would go to */ new_branch: z.boolean().default(false) });
/** TRIO's own short answers. They only ever inform: nothing in them is taken for the user's word. */
export const Heard = z.object({ reply: z.string().default(''), pass: z.boolean().default(true) });
export const Explained = z.object({ what: z.string().min(1), fix: list });
export const Stuck = z.object({ hint: z.string().default(''), why: z.string().default('') });
export const Tip = z.object({ advice: z.string().min(1), why: z.string().default('') });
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
  /** Only finds something out and changes no file, so there is no change to review: it is accepted on its report. */
  read_only: z.unknown().optional().transform((v) => /^(true|yes)$/i.test(String(v))),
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
  bids: z.array(z.object({ task: z.string(), confidence: z.coerce.number().min(1).max(5), reason: z.string().default(''), risk: z.string().default(''), /** which of its own models it would use, when you left that to it */ model: z.unknown().optional().transform((v) => (typeof v === 'string' ? v.trim() : '')), effort: z.unknown().optional().transform((v) => (typeof v === 'string' ? v.trim() : '')) })).default([]),
});
const word = z.unknown().optional().transform((v) => (typeof v === 'string' ? v.trim() : ''));
/** Which AI builds which task, with which of its models. */
export const Staff = z.object({ tasks: z.array(z.object({ task: z.string(), who: z.string().transform((v) => v.trim().toLowerCase()), model: word, effort: word, why: z.string().default('') })) });
export type Staff = z.infer<typeof Staff>;
/** Every task needs somebody who can work today, with a model that this AI really has. "models": what each one can choose from; empty when there is no choice. */
export function staffProblems(s: Staff, ids: string[], models: Partial<Record<Vendor, ModelInfo[]>>): string[] {
  const out: string[] = [], who = Object.keys(models);
  for (const id of ids) {
    const x = s.tasks.find((t) => t.task === id);
    if (!x) { out.push(`${id} has nobody. Name one AI for it.`); continue; }
    if (!who.includes(x.who)) { out.push(`${id}: "${x.who}" cannot work now. Choose from: ${who.join(', ')}.`); continue; }
    const list = models[x.who as Vendor]!;
    if (x.model && list.length && !modelIn(list, x.model)) out.push(`${id}: ${x.who} has no model "${x.model}". Choose from: ${list.map((m) => m.id).join(', ')}.`);
  }
  return out;
}
export const modelIn = (list: ModelInfo[], name: string): ModelInfo | undefined => list.find((m) => m.id !== 'default' && [m.id, m.name].some((x) => x.toLowerCase() === name.toLowerCase()));
export const Work = z.object({ status: z.enum(['done', 'blocked']), summary: z.string().default(''), verified: list, left_out: list, question: z.string().nullable().default(null) });
export const Review = z.object({ verdict: z.enum(['approve', 'changes']), summary: z.string().default(''), issues: z.array(z.object({ severity, file: z.string().default(''), text: z.string() })).default([]) });
export const Closing = z.object({ commit: z.string().default(''), headline: z.string(), changed: list, how_to_try: list, caveats: list });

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
export interface TaskState { id: string; owner: Vendor; reviewer: Vendor | null; status: TaskStatus; why: string; round: number; /** how many of your messages its builder has been given */ told?: number; /** TRIO's own idea was tried once, after it was not accepted */ helped?: boolean; /** what the manager chose for it. Counts only while that AI has the task */ pick?: { who: Vendor; model: string; effort: string }; /** the AI whose model for this task failed, so it goes on with its usual one */ usual?: Vendor; summary?: string; session?: string; note?: string; /** finished without changing a file, so the report is the result */ report?: boolean; /** no other AI was free to look at it */ unreviewed?: boolean }
export type RunStatus = 'planning' | 'planned' | 'building' | 'ready' | 'merged' | 'discarded' | 'undone' | /** finished, and no file had to change */ 'reported';
export interface Run {
  id: string; goal: string; base: string; startBranch: string; status: RunStatus; solo: boolean; createdAt: string;
  proposals: Partial<Record<Vendor, Proposal>>; critiques: Partial<Record<Vendor, { map: Record<string, Vendor>; c: Critique }>>;
  plan: Plan | null; signoffs: Partial<Record<Vendor, SignOff>>; tasks: TaskState[]; notes: string[]; turns: number;
  /** How many of your messages were built in after all tasks were joined. */
  heard?: number;
  /** Checks that already failed before anyone touched the code. They are reported, not blamed on a task. */
  brokenBefore: string[];
  /** "base" is trio's private copy of your files as they were at the start, with changes you had not committed. "from" is your last commit then, if there was one. */
  own?: { from: string | null; files: number };
  /** Who had no part in the plan, and why. */
  missing?: Partial<Record<Vendor, string>>;
  /** Checks that fail now that everything is joined. */
  failing?: string[];
  /** Serious problems the final review still sees. Shown before you merge. */
  open?: string[];
  /** Someone changed the joined work to fix it. That change needs a review of its own, also after a break. */
  jointFix?: boolean;
  /** Your branch right before and right after the merge, so /undo knows exactly what to take back. */
  merge?: { before: string; commit: string; at: string; /** when it is not the branch the work started from */ branch?: string };
  /** The commit message the manager suggests. You see it before anything is committed. */
  message?: string;
  /** A branch you named at the end. */
  branch?: string;
  /** The joined work as the last check and review saw it, and how the checks went. Only this gets committed. */
  reviewed?: string; checked?: { cmd: string; ok: boolean }[];
  /** The work is in your files, not committed. "kept": files where your version stayed. "took": files where the team's version replaced yours, which is saved in the folder of the run. */
  placed?: { base: string; commit: string; at: string; files: number; kept: string[]; took: string[]; /** new files that are never committed, such as a .env */ extra?: string[] };
  /** The one clean commit trio made of it, and how far it went. */
  done?: { branch: string; commit: string; pushed: boolean; main: boolean; /** there was one to push to */ server: boolean; at: string };
}
