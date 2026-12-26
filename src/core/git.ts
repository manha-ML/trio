import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { HOME } from './config.js';
import { run } from './proc.js';
import { secretFile } from './risk.js';

/** Made-up keys and certificates for tests belong in a project. An env file does not, not even there: it often holds a real login. */
const forTests = (f: string): boolean => /(^|\/)(tests?|__tests__|spec|e2e|fixtures?|testdata|mocks?|examples?)\//i.test(f) && /\.(pem|key|p12|pfx|jks|keystore|ppk)$|(^|\/)id_\w+$/i.test(f);
/** An .npmrc is often only settings. It is a secret when there is a login in it. */
function harmless(file: string): boolean {
  if (basename(file).toLowerCase() !== '.npmrc') return false;
  try { return noLogin(readFileSync(file, 'utf8')); } catch { return false; }
}
export const noLogin = (npmrc: string): boolean => !/auth|password|token/i.test(npmrc);

/**
 * git starts programs that are named in the project's own .git folder, and a project from a zip file can bring that folder along.
 * So trio's own calls switch that off. Where your own branch changes (merge, undo), your hooks do run.
 */
const NO_HOOKS = ['-c', `core.hooksPath=${join(HOME, 'no-hooks').replace(/\\/g, '/')}`];

export class Git {
  constructor(public readonly root: string) {}
  /** Told which new files were kept out of a commit. */
  onLeftOut: (files: string[]) => void = () => {};

  static async find(cwd: string): Promise<Git | null> {
    const r = await run('git', ['rev-parse', '--show-toplevel'], { cwd });
    return r.code === 0 ? new Git(r.out.trim()) : null;
  }
  static async init(cwd: string): Promise<Git> {
    const g = new Git(cwd);
    await g.must(['init', '-b', 'main']);
    return g;
  }

  async try(args: string[], cwd = this.root, yourHooks = false): Promise<{ ok: boolean; out: string; err: string }> {
    const plain = args[0] === 'diff' ? ['diff', '--no-ext-diff', '--no-textconv', ...args.slice(1)] : args;
    const r = await run('git', ['-c', 'core.longpaths=true', '-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false', ...(yourHooks ? [] : NO_HOOKS), ...plain], { cwd, ms: 180_000 });
    return { ok: r.code === 0, out: r.out, err: r.err.trim() };
  }
  async must(args: string[], cwd = this.root): Promise<string> {
    const r = await this.try(args, cwd);
    if (!r.ok) throw new Error(`git ${args.slice(0, 3).join(' ')} failed: ${r.err || r.out.trim()}`);
    return r.out.trim();
  }

  async head(cwd = this.root): Promise<string | null> { const r = await this.try(['rev-parse', '--verify', 'HEAD'], cwd); return r.ok ? r.out.trim() : null; }
  async branch(): Promise<string> { return (await this.try(['branch', '--show-current'])).out.trim() || '(detached)'; }
  async dirty(cwd = this.root): Promise<string[]> { return (await this.must(['status', '--porcelain'], cwd)).split('\n').filter(Boolean); }

  /** Commit in one of trio's own branches. Skips your hooks and signing: trio runs the project checks itself. */
  async commitAll(cwd: string, message: string, branch = ''): Promise<boolean> {
    // An engineer may have switched the copy to another branch. What trio commits goes to the copy's own branch, never to yours.
    // What the engineer committed there comes along, so the review and the last step know those commits.
    if (branch && (await this.try(['symbolic-ref', '-q', 'HEAD'], cwd)).out.trim() !== `refs/heads/${branch}`) {
      if ((await this.try(['merge-base', '--is-ancestor', `refs/heads/${branch}`, 'HEAD'], cwd)).ok) await this.must(['update-ref', `refs/heads/${branch}`, 'HEAD'], cwd);
      await this.must(['symbolic-ref', 'HEAD', `refs/heads/${branch}`], cwd);
    }
    await this.must(['add', '-A', '--', '.', ':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.local'], cwd);
    // A key file you never committed yourself must not end up in git because trio commits everything else.
    const secret = (await this.must(['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=A', '-z'], cwd)).split('\0').filter((f) => f && secretFile(f) && !forTests(f) && !harmless(join(cwd, f)));
    if (secret.length) { await this.must(['rm', '--cached', '-q', '--', ...secret.map((f) => `:(top,literal)${f}`)], cwd); this.onLeftOut(secret); }
    if ((await this.try(['diff', '--cached', '--quiet'], cwd)).ok) return false;
    const id = (await this.try(['config', 'user.email'], cwd)).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    await this.must([...id, '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-q', '-m', message], cwd);
    return true;
  }

  private static copies = new Map<string, Promise<unknown>>();
  /**
   * Work copies are made and removed one after the other. git looks at all of them each time, and stops when it finds one
   * that is only half there. Another trio window can still be in the way, so a clash is tried again.
   */
  private alone<T>(job: () => Promise<T>): Promise<T> {
    const tries = async (): Promise<T> => { for (let i = 1; ; i++) try { return await job(); } catch (e) { if (i > 4 || !/commondir|gitdir|\.lock|cannot lock ref|File exists/i.test((e as Error).message)) throw e; await new Promise((r) => setTimeout(r, i * 250)); } };
    const mine = (Git.copies.get(this.root) ?? Promise.resolve()).then(tries, tries);
    Git.copies.set(this.root, mine.catch(() => undefined)); return mine;
  }
  addWorktree(dir: string, branch: string, base: string): Promise<void> {
    return this.alone(async () => {
      mkdirSync(dirname(dir), { recursive: true });
      await this.try(['worktree', 'prune']);
      if (existsSync(dir)) await this.dropCopy(dir);
      await this.must(await this.hash(`refs/heads/${branch}`) ? ['worktree', 'add', '-q', dir, branch] : ['worktree', 'add', '-q', '-b', branch, dir, base]);
    });
  }
  addDetached(dir: string, base: string): Promise<void> {
    return this.alone(async () => { mkdirSync(dirname(dir), { recursive: true }); if (existsSync(dir)) await this.dropCopy(dir); await this.must(['worktree', 'add', '-q', '--detach', dir, base]); });
  }
  removeWorktree(dir: string): Promise<void> { return this.alone(() => this.dropCopy(dir)); }
  private async dropCopy(dir: string): Promise<void> {
    await this.try(['worktree', 'remove', '--force', dir]);
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows can hold a lock; pruned next time */ }
    await this.try(['worktree', 'prune']);
  }
  /** Put a worktree back to its last commit. True if something had to be undone. */
  /** Put a work copy back to that commit, with whatever was changed or committed in it since. */
  async takeBack(dir: string, commit: string, branch: string): Promise<boolean> {
    // First back to the copy's own branch. A copy that was switched to one of yours would otherwise move your branch.
    const away = (await this.try(['symbolic-ref', '-q', 'HEAD'], dir)).out.trim() !== `refs/heads/${branch}`;
    if (away) await this.must(['symbolic-ref', 'HEAD', `refs/heads/${branch}`], dir);
    const files = (await this.restore(dir)) || away;
    if (!(await this.try(['log', '--oneline', '-1', `${commit}..HEAD`], dir)).out.trim()) return files;
    await this.must(['reset', '--hard', '-q', commit], dir); return true;
  }
  async restore(dir: string): Promise<boolean> {
    if (!(await this.dirty(dir)).length) return false;
    await this.must(['reset', '--hard', '-q'], dir);
    await this.must(['clean', '-fdq'], dir);
    return true;
  }
  copyInto(dir: string, files: string[]): void {
    for (const f of files) if (existsSync(join(this.root, f))) cpSync(join(this.root, f), join(dir, f), { recursive: true });
  }

  async diff(cwd: string, base: string, max = 60_000): Promise<string> {
    const d = await this.must(['diff', '--no-color', `${base}...HEAD`, '--', '.', ':(exclude,glob)**/package-lock.json', ':(exclude,glob)**/pnpm-lock.yaml', ':(exclude,glob)**/yarn.lock'], cwd);
    return d.length > max ? `${d.slice(0, max)}\n[diff cut at ${max} characters; read the files for the rest]` : d;
  }
  async stat(cwd: string, base: string): Promise<string> { return (await this.try(['diff', '--no-color', '--stat', `${base}...HEAD`], cwd)).out.trimEnd(); }

  async merge(cwd: string, branch: string, message: string): Promise<{ ok: boolean; conflicts: string[]; err: string }> {
    const id = (await this.try(['config', 'user.email'], cwd)).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    const r = await this.try([...id, 'merge', '--no-ff', '-m', message, branch], cwd, cwd === this.root);
    if (r.ok) return { ok: true, conflicts: [], err: '' };
    const conflicts = (await this.try(['diff', '--name-only', '--diff-filter=U'], cwd)).out.split('\n').filter(Boolean);
    return { ok: false, conflicts, err: r.err || r.out.trim() };
  }

  /** Is this commit part of the branch you are on? */
  async contains(commit: string): Promise<boolean> { return (await this.try(['merge-base', '--is-ancestor', commit, 'HEAD'])).ok; }
  /** What a name stands for, or null when there is no such thing. */
  async hash(name: string): Promise<string | null> { const r = await this.try(['rev-parse', '-q', '--verify', name]); return r.ok ? r.out.trim() : null; }
  async holds(newer: string, older: string): Promise<boolean> { return (await this.try(['merge-base', '--is-ancestor', older, newer])).ok; }
  /** One new commit with exactly the files of "tree" on top of "parent", in your name. Nothing is switched and no branch moves. Your setting to sign commits counts. */
  async single(tree: string, parent: string, message: string): Promise<string> {
    const id = (await this.try(['config', 'user.email'])).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'], sign = (await this.try(['config', '--bool', 'commit.gpgsign'])).out.trim() === 'true' ? ['-S'] : [];
    const r = await run('git', [...id, 'commit-tree', tree, '-p', parent, ...sign, '-F', '-'], { cwd: this.root, input: `${message}\n`, ms: 180_000 }), commit = r.out.trim();
    if (r.code !== 0 || !/^[0-9a-f]{40,64}$/.test(commit)) throw new Error(`git could not make the commit: ${r.err.trim() || r.out.trim()}`);
    return commit;
  }
  /**
   * Moves a branch of yours forward to that commit, or makes it. Only ever forward, so no commit is lost. When you are on that branch, your files follow.
   * "steps": when the branch stands exactly there, it holds only steps in between by trio, and the commit takes their place.
   */
  async forward(branch: string, commit: string, steps: string | null = null): Promise<{ ok: boolean; err: string }> {
    const ref = `refs/heads/${branch}`, at = await this.hash(ref);
    if (at === commit) return { ok: true, err: '' };
    if (at && at !== steps && !(await this.holds(commit, at))) return { ok: false, err: `"${branch}" has other commits by now` };
    if (await this.branch() === branch) { const r = await this.try(['merge', '--ff-only', '-q', commit], this.root, true); return { ok: r.ok, err: r.err || r.out.trim() }; }
    if ((await this.try(['worktree', 'list', '--porcelain'])).out.split('\n').includes(`branch ${ref}`)) return { ok: false, err: `"${branch}" is open in another folder (git worktree)` };
    const r = await this.try(['update-ref', '-m', 'trio: finished work', ref, commit, at ?? '0'.repeat(commit.length)]);
    return { ok: r.ok, err: r.err };
  }
  /** The server a branch is pushed to: the one you set for it, or the only one there is, or "origin". */
  async server(branch: string): Promise<{ name: string; url: string } | null> {
    const all = (await this.try(['remote'])).out.split('\n').map((x) => x.trim()).filter((x) => /^[^-\s]/.test(x)); if (!all.length) return null;
    const set = all.length < 2 ? [] : await Promise.all([`branch.${branch}.pushRemote`, 'remote.pushDefault', `branch.${branch}.remote`].map(async (k) => (await this.try(['config', '--get', k])).out.trim()));
    const name = [...set, all.length === 1 ? all[0]! : 'origin'].find((x) => all.includes(x));
    return name ? { name, url: (await this.try(['remote', 'get-url', '--push', name])).out.trim().replace(/\/\/[^@/\s]*@/, '//') } : null;
  }
  /** The main branch of this project, by its real name. */
  async mainBranch(server: string | null): Promise<string | null> {
    const head = server ? (await this.try(['symbolic-ref', '-q', '--short', `refs/remotes/${server}/HEAD`])).out.trim() : '';
    if (head) return head.slice(server!.length + 1);
    for (const n of ['main', 'master']) if (await this.hash(`refs/heads/${n}`) || (server && await this.hash(`refs/remotes/${server}/${n}`))) return n;
    return null;
  }
  /** A normal push of exactly these branches: never with force, no tags, and all of them or none. Your own hooks run, as when you push yourself. It cannot stop to ask for a password. */
  async push(server: string, refs: string[]): Promise<{ ok: boolean; err: string }> {
    const ssh: Record<string, string> = process.env.GIT_SSH_COMMAND || process.env.GIT_SSH || (await this.try(['config', '--get', 'core.sshCommand'])).ok ? {} : { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' };
    const r = await run('git', ['-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', 'push', '--no-force', '--no-follow-tags', '--recurse-submodules=check', ...(refs.length > 1 ? ['--atomic'] : []), server, ...refs], { cwd: this.root, ms: 600_000, env: { GIT_TERMINAL_PROMPT: '0', ...ssh } });
    return { ok: r.code === 0, err: r.err.trim() || r.out.trim() || `git ended with code ${r.code}` };
  }
  /** Files that are new or changed between two commits. */
  async changed(from: string, to: string): Promise<string[]> { return (await this.must(['diff', '--name-only', '--no-renames', '--diff-filter=d', '-z', from, to])).split('\0').filter(Boolean); }
  /** Your own earlier commits below "commit" that this server does not have yet, as far as this folder knows. They go along with a push. */
  async unsent(commit: string, server: string): Promise<{ count: number; files: string[] }> {
    const range = [commit, '--not', `--remotes=${server}`], count = Number((await this.try(['rev-list', '--count', ...range])).out.trim()) || 0;
    return { count, files: count ? [...new Set((await this.try(['log', '--format=', '--name-only', '--no-renames', '--diff-filter=d', '-z', ...range])).out.split('\0').map((x) => x.trim()).filter(Boolean))] : [] };
  }
  /** Does any remote already have this commit, as far as this folder knows? */
  async pushed(commit: string): Promise<boolean> { return (await this.try(['branch', '-r', '--contains', commit])).out.trim() !== ''; }
  /** Move the branch back. Uncommitted changes stay; git refuses if they are in files it would have to change. */
  async moveBack(to: string): Promise<{ ok: boolean; out: string; err: string }> { return this.try(['reset', '--keep', to], this.root, true); }
  /** Reverse a merge, or a single commit, with a new commit. If that clashes, everything is put back as it was. */
  async revertMerge(commit: string): Promise<{ ok: boolean; out: string; err: string }> {
    if ((await this.try(['rev-parse', '-q', '--verify', 'REVERT_HEAD'])).ok) return { ok: false, out: '', err: 'you are in the middle of a git revert of your own' };
    const id = (await this.try(['config', 'user.email'])).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    const joined = (await this.try(['rev-list', '--parents', '-n', '1', commit])).out.trim().split(/\s+/).length > 2;
    const r = await this.try([...id, 'revert', ...(joined ? ['-m', '1'] : []), '--no-edit', commit], this.root, true);
    if (!r.ok && (await this.try(['rev-parse', '-q', '--verify', 'REVERT_HEAD'])).ok) await this.try(['revert', '--abort']);
    return r;
  }
}
