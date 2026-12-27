/**
 * The last step: your reviewed work becomes one commit, and goes to the server when you say yes.
 * Everything here is trio's own program calling git. No AI takes part in it.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { noLogin, type Git } from '../core/git.js';
import { redact } from '../core/redact.js';
import { secretFile } from '../core/risk.js';
import type { Run } from './schemas.js';
import { barred, branchIn, elsewhere, newBranch } from './wish.js';

/** Stands between your own words and what the manager made of them. */
export const ORDER = "\n\nManager's work order:\n";
/** What must never be in a commit by trio, also when you had it in git before. A bit stricter than what an AI may read. */
export const forbidden = (f: string): boolean => secretFile(f) || /^(google-services.*\.json|googleservice-info.*\.plist)$|\.key$|^\.?token$|\.token$|(^|[._-])(token|(access|refresh|auth|api|bot)[-_]tokens?|api[-_]?keys?|credentials?|private[-_]?key)\.(json|txt|ya?ml|toml|ini|cfg|conf)$/i.test(basename(f));

export interface Last {
  tree: string; /** what the commit goes on top of: where the work started, or what the team pushed there before the review */ start: string; /** commits by the team that stay in the branch */ ahead: number; /** only steps in between by trio, which the clean commit replaces */ steps: string | null; /** this very commit is already there */ commit: string | null; /** and on the server, in this branch */ sent: boolean; server: { name: string; url: string } | null;
  branch: string; /** where the name comes from */ named: 'you' | 'order' | 'here'; /** a branch that was named, but that your own words also rule out */ against: string; /** your words speak of another branch, and it is not clear which */ unsure: boolean; fresh: boolean; message: string; stat: string;
  /** both can be joined with a merge commit, because you are on that branch */ join: boolean; /** files of yours from before the start that go in first, as a commit of their own. Null when there are none */ own: number | null; /** there is no commit in the project yet */ unborn: boolean;
  main: { name: string; /** why it cannot simply move forward */ not: string; /** this work is in it already, on the server when there is one */ done: boolean } | null;
  /** files that must not be committed, and files where something looks like a key */ refused: string[]; keys: string[];
  /** your own earlier commits that go along */ along: number; /** why nothing can be committed at all */ stop: string;
}
/** You said "on a new branch" and gave no name: one made from the commit message, that nobody uses yet. */
export async function freshName(git: Git, run: Run): Promise<string> {
  const base = (run.message?.trim().split('\n')[0] || run.plan?.title || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$|-[^-]*$(?<=.{47})/g, '') || `work-${run.id}`;
  const taken = new Set((await git.try(['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'])).out.split('\n').map((x) => x.trim().replace(/^refs\/(?:heads|remotes\/[^/]+)\//, '')));
  for (let i = 1; ; i++) { const n = i === 1 ? base : `${base}-${i}`; if (!taken.has(n)) return n; }
}
/** Looks at everything the question at the end shows. Changes nothing. */
export async function look(git: Git, run: Run): Promise<Last> {
  const copy = `refs/heads/trio/${run.id}/main`, at = run.done?.commit ?? await git.hash(copy);
  if (!at) throw new Error('The finished work of that run is not there any more.');
  // Starting git takes a moment each time, so whatever does not need another answer first is asked at the same time.
  const [tree, here, heads] = await Promise.all([git.hash(`${at}^{tree}`), git.branch(), git.try(['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads'])]);
  const names = new Set(heads.out.split('\n').map((x) => x.trim()));
  const valid = async (n: string | null | undefined): Promise<string | null> => (n && !/^(?:trio\/\d|HEAD$|-)/.test(n) && (await git.try(['check-ref-format', '--branch', n])).ok ? n : null);
  const known = (n: string): boolean => names.has(n), words = [run.goal.split(ORDER)[0]!, ...run.notes];
  // What you typed at the question, or where it went already, always counts. Then your own words, the newest first, then the work order.
  const typed = await valid(run.done?.branch ?? run.branch), yours = typed ? null : await valid([...words].reverse().map((t) => branchIn(t, known)).find(Boolean)), said = typed || yours ? null : await valid(branchIn(run.goal, known));
  const home = await git.mainBranch((await git.server(run.startBranch))?.name ?? null), no = typed ? new Set<string>() : barred(words, home ?? 'main'), wanted = yours ?? (said === run.startBranch ? null : said), against = wanted && no.has(wanted) ? wanted : '';
  const order = !yours && !against ? wanted : null, given = typed ?? (against ? null : yours);
  // Never a branch you ruled out: then the work gets one of its own, as when you ask for a new one without a name.
  const you = given ?? (!order && (against || newBranch(words.join('\n\n')) || no.has(run.startBranch)) ? await freshName(git, run) : null);
  const branch = you ?? order ?? run.startBranch, server = await git.server(branch);
  // You committed your own open changes while the team worked: the same files, so the work goes on top of your commit.
  const [yoursNow, atStart] = run.own ? await Promise.all([git.hash(`refs/heads/${branch}^{tree}`), git.hash(`${run.base}^{tree}`)]) : [null, null];
  const base = (yoursNow && yoursNow === atStart && await git.hash(`refs/heads/${branch}`)) || run.base, own = base === run.base && run.own ? run.own : null;
  const [tip, there, name, files, old, stat, diff, ownDiff, head] = await Promise.all([git.hash(`refs/heads/${branch}`), server && git.hash(`refs/remotes/${server.name}/${branch}`), git.mainBranch(server?.name ?? null), git.changed(base, at),
    server ? git.unsent(base, server.name) : { count: 0, files: [] as string[] }, git.try(['diff', '--no-color', '--stat=90', base, at]), git.try(['diff', '--no-color', '--no-renames', '-U0', base, at]),
    own && !run.done ? git.try(['diff-tree', '--root', '--no-commit-id', '-r', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '-U0', base]) : null, git.head()]);
  /** The very same commit, made earlier: the same files on the same start. */
  const same = async (c: string | null): Promise<boolean> => {
    if (!c || c === base) return false; if (c === run.done?.commit) return true;
    const [t, p, more] = (await git.try(['show', '-s', '--format=%T %P', c])).out.trim().split(' '); return t === tree && !more && Boolean(p) && (p === base || await team(p!));
  };
  /** The team was there before the review, with your yes: the reviewed work contains that commit. */
  const team = async (h: string | null): Promise<boolean> => Boolean(h) && h !== base && !run.done && (await git.holds(at, h!)) && await git.holds(h!, base);
  const [mine, theirs, tipTeam, thereTeam] = await Promise.all([same(tip), same(there), team(tip), team(there)]);
  const steps = tipTeam && !thereTeam && (await git.try(['log', '--format=%B%x00', `${base}..${tip}`])).out.split('\0').map((x) => x.trim()).filter(Boolean).every((x) => /^Trio-(?:Built|Joined)-By: /m.test(x)) ? tip : null;
  const start = thereTeam ? there! : tipTeam && !steps ? tip! : base, whole = start !== base && (await git.hash(`${start}^{tree}`)) === tree;
  const commit = mine ? tip : theirs ? there : whole ? start : run.done?.commit ?? null;
  /** Is there nothing on it that this work does not have? */
  const fits = async (h: string | null): Promise<boolean> => !h || h === commit || h === base || h === steps || await git.holds(start, h);
  const has = async (h: string | null, c = commit): Promise<boolean> => Boolean(h && c) && (h === c || await git.holds(h!, c!));
  // What git says counts here, not what trio noted down: you can push and merge by hand too.
  const mains = name && name !== branch ? await Promise.all([git.hash(`refs/heads/${name}`), server ? git.hash(`refs/remotes/${server.name}/${name}`) : null]) : [null, null];
  const [tipFits, thereFits, sent, done, ...mainFits] = await Promise.all([fits(tip), fits(there), has(there), has(server ? mains[1]! : mains[0]!), fits(mains[0]!), fits(mains[1]!)]);
  let stop = '';
  if (branch === '(detached)') stop = 'You are not on a branch, and the work order names none.';
  else if (run.reviewed && !run.done && at !== run.reviewed) stop = 'The files changed after the final review.';
  else if (!tipFits && !(run.done && await has(tip))) stop = `"${branch}" has other commits by now, so one clean commit on top of ${start.slice(0, 7)} does not fit there.${branch === here ? ' /merge joins both with a merge commit.' : ''}`;
  else if (!thereFits && !sent) stop = `"${branch}" on ${server!.name} has other commits by now.${run.done ? ' Your commit is safe here. !git pull joins both, then !git push.' : ''}`;
  const main = !name || name === branch ? null : { name, done, not: done || mainFits.every(Boolean) ? '' : `${name} has other commits by now, so it cannot be fast-forwarded` };
  /** An .npmrc is often only settings. What counts is the one that would be committed. */
  const plain = new Set<string>(); for (const f of new Set([...files, ...old.files])) if (/(^|\/)\.npmrc$/i.test(f)) { const r = await git.try(['show', `${at}:${f}`]); if (r.ok && noLogin(r.out) && !old.files.includes(f)) plain.add(f); }
  const safe = (f: string): boolean => !forbidden(f) || plain.has(f);
  return {
    tree: tree!, start, steps, ahead: start === base ? 0 : Number((await git.try(['rev-list', '--count', `${base}..${start}`])).out.trim()) || 0, commit, sent, server, branch, named: you ? 'you' : order ? 'order' : 'here', against, unsure: !you && !order && elsewhere(words, branch, known), fresh: !tip, message: message(run), main, stop, join: Boolean(stop) && !tipFits && branch === here && !run.done, own: own && !commit ? own.files : null, unborn: !head, along: old.count - (own && !commit && old.count ? 1 : 0),
    stat: stat.out.trimEnd(), keys: [...new Set([...keysIn(diff.out), ...keysIn(ownDiff?.out ?? '')])],
    refused: [...files.filter((f) => !safe(f)), ...old.files.filter((f) => !safe(f)).map((f) => `${f} (in an earlier commit of yours that is not on ${server!.name} yet)`)],
  };
}
function message(run: Run): string {
  const text = redact((run.message || run.plan?.title || 'Work by trio').replace(/\r/g, '').replace(/[^\P{C}\n\t]/gu, '')).trim().slice(0, 2000);
  return text || 'Work by trio';
}
/** Files with a new line that looks like it holds a key. */
function keysIn(diff: string): string[] {
  const found = new Set<string>(); let file = '';
  for (const l of diff.split('\n')) { if (l.startsWith('+++ ')) file = l.slice(4).replace(/^"?b\//, '').replace(/"$/, ''); else if (l.startsWith('+') && redact(l) !== l) found.add(file); }
  return [...found];
}

/** What you said yes to. Every commit lands in the branch; the rest only happens when it is named here. */
export interface How { push: boolean; main: boolean }
export interface Landed { commit: string; pushed: boolean; main: boolean; /** your own files moved to the new commit, from there */ moved: { branch: string; before: string } | null; problems: string[] }
/**
 * Does what you said yes to, and nothing more: without "push" nothing leaves this computer. "made" is told about the commit as soon as it
 * is in your branch, so nothing gets lost when the push does not work.
 */
export async function land(git: Git, run: Run, last: Last, how: How, made: (l: Landed) => void): Promise<Landed> {
  const here = await git.branch(), commit = last.commit ?? await git.single(last.tree, last.start, last.message), own = run.own ? { base: run.base, from: run.own.from } : null;
  const first = await git.forward(last.branch, commit, last.steps, own);
  if (!first.ok) throw new Error(`Nothing was committed or pushed: ${short(first.err)}${here === last.branch ? '\nThe work is kept. /finish asks again, and there you can also take only the files, without a commit.' : ''}`);
  const l: Landed = { commit, pushed: run.done?.pushed ?? false, main: run.done?.main ?? false, moved: first.moved ? { branch: last.branch, before: first.moved } : null, problems: [] };
  made(l);
  const main = how.main ? last.main?.name : undefined;
  if (last.server && how.push) {
    const r = await git.push(last.server.name, [`refs/heads/${last.branch}:refs/heads/${last.branch}`, ...(main ? [`${commit}:refs/heads/${main}`] : [])]);
    if (!r.ok) {
      const old = /fetch first|non-fast-forward|\bbehind\b/i.test(r.err);
      l.problems.push(`The push to ${last.server.name} did not work${main ? ', so neither branch went there' : ''}: ${short(r.err)}\nYour commit is safe in "${last.branch}".${old ? ` ${last.server.name} has commits you do not have yet: !git fetch, then look.` : ''} /finish tries again.`);
      return l;
    }
    l.pushed = true;
    if (!(await git.try(['config', '--get', `branch.${last.branch}.merge`])).out.trim()) await git.try(['branch', '-q', `--set-upstream-to=${last.server.name}/${last.branch}`, last.branch]);
  }
  if (main) {
    const r = await git.forward(main, commit, null, own);
    if (r.ok) { l.main = true; if (r.moved) l.moved = { branch: main, before: r.moved }; }
    else if (l.pushed) { l.main = true; l.problems.push(`"${main}" is up to date on ${last.server!.name}, but not in your own folder: ${short(r.err)}`); }
    else l.problems.push(`"${main}" stayed as it was: ${short(r.err)}`);
  }
  made(l);
  return l;
}
const short = (s: string): string => redact(s).trim().slice(0, 600);
/**
 * A push by the team, or by one AI you talk to: which files in it must not leave this computer? The same rule as for the last step.
 * It looks at every commit no server has yet. When the same command also commits, it looks at what would go into that commit.
 */
export async function leaks(git: Git, cwd: string, command: string): Promise<string[]> {
  // The command may go to another folder first: "cd app && git push", "git -C app push".
  const there = [...command.matchAll(/(?:\s-C|\bcd(?:\s+\/d)?|\bpushd|\bset-location(?:\s+-(?:literal)?path)?)\s+(?:"([^"]+)"|'([^']+)'|([^\s"';&|)]+))/gi)].map((m) => resolve(cwd, m[1] ?? m[2] ?? m[3]!));
  const roots = await Promise.all([...new Set([cwd, ...there])].map(async (d) => (existsSync(d) && (await git.try(['rev-parse', '--git-dir'], d)).ok ? d : '')));
  const dirs = roots.filter(Boolean);
  if (!dirs.length) throw new Error('git could not list the files');
  return [...new Set((await Promise.all(dirs.map((d) => leaksIn(git, d, command)))).flat())];
}
async function leaksIn(git: Git, cwd: string, command: string): Promise<string[]> {
  const words = [...new Set(command.split(/[\s"'`;&|()]+/).filter(Boolean))], commits = /\bcommit\b/i.test(command);
  // Every branch, tag or commit the command names goes along, not only the one the copy is on.
  const refs = new Set((await git.try(['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/tags'], cwd)).out.split('\n').map((x) => x.trim()).filter(Boolean));
  const names = words.map((w) => w.replace(/^\+/, '').split(':')[0]!.replace(/[~^].*$/, '').replace(/^refs\/(?:heads|tags)\//, '')).filter(Boolean);
  const named = names.flatMap((n) => [`refs/heads/${n}`, `refs/tags/${n}`].filter((x) => refs.has(x)));
  for (const n of names.filter((x) => /^[0-9a-f]{7,40}$/i.test(x)).slice(0, 10)) if ((await git.try(['rev-parse', '-q', '--verify', `${n}^{commit}`], cwd)).ok) named.push(n);
  const every = /\s--(?:all|mirror|branches)\b/i.test(command) ? ['--branches'] : [], tags = /\s--(?:tags|follow-tags|mirror)\b/i.test(command) ? ['--tags'] : [];
  const range = ['HEAD', ...new Set(named), ...every, ...tags, '--not', '--remotes', '--'], plain = ['--no-color', '--no-ext-diff', '--no-textconv', '-U0'];
  const [sent, text, status, staged] = await Promise.all([
    git.try(['log', '--format=', '--name-only', '--no-renames', '--diff-filter=d', '-z', ...range], cwd), git.try(['log', '-p', '--format=', '--no-renames', ...plain, '-n', '200', ...range], cwd),
    commits ? git.try(['status', '--porcelain', '-z', '-uall', '--no-renames'], cwd) : null, commits ? git.try(['diff', 'HEAD', ...plain], cwd) : null]);
  if (!sent.ok || !text.ok || (status && !status.ok)) throw new Error('git could not list the files');
  // What this command would commit: what is staged, what it adds by name or folder, or everything.
  const all = /\badd\b[^;&|\n]*\s["']?(?:-\w*[Au]\w*|--all|--update|\.{1,2}\/?|\*|:\/)(?=\s|$|["'&;|)])|\bcommit\b[^;&|\n]*\s(?:-[a-z]*a|--all\b)/i.test(command);
  const paths = words.map((w) => w.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')).filter(Boolean);
  const adds = (f: string): boolean => all || paths.some((p) => `/${f}/`.includes(`/${p}/`) || (p.includes('*') && forbidden(f)));
  const open = (status?.out ?? '').split('\0').filter(Boolean).filter((l) => l[0] !== 'D' && l[1] !== 'D').filter((l) => !/[ ?]/.test(l[0]!) || adds(l.slice(3))).map((l) => l.slice(3));
  const top = open.length ? (await git.try(['rev-parse', '--show-toplevel'], cwd)).out.trim() : cwd, bad: string[] = [];
  for (const f of [...new Set([...sent.out.split('\0').map((x) => x.trim()).filter(Boolean), ...open])].filter(forbidden)) {
    // An .npmrc is often only settings. What counts is the one that goes out: the file on disk when it is committed now.
    if (/(^|\/)\.npmrc$/i.test(f)) { const now = open.includes(f) ? await readFile(join(top, f), 'utf8').catch(() => null) : await git.try(['show', `HEAD:${f}`], cwd).then((x) => (x.ok ? x.out : null)); if (now !== null && noLogin(now)) continue; }
    bad.push(f);
  }
  return [...new Set([...bad, ...keysIn(text.out), ...keysIn(staged?.out ?? '')])];
}
