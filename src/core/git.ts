import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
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

/** Your files as they were when the work started: a commit that only trio knows, on top of "from", your last own commit. Null when the project had none. */
export interface Own { base: string; from: string | null }

/** Folders that programs fill by themselves. */
const JUNK = ['node_modules', '.venv', 'venv', '__pycache__', '.next', '.gradle', '.trio'];

export class Git {
  /** "store": for a folder without git, trio's own store, which lies outside of it. The folder itself gets no .git and nothing changes in it. */
  constructor(public readonly root: string, public readonly store: string | null = null) {}
  /** Told which new files were kept out of a commit. */
  onLeftOut: (files: string[]) => void = () => {};

  static async find(cwd: string): Promise<Git | null> {
    const r = await run('git', ['rev-parse', '--show-toplevel'], { cwd });
    return r.code === 0 ? new Git(r.out.trim()) : null;
  }
  /** For a folder without git: the same work with copies, a review and /undo, and no trace of git in the folder. */
  static async apart(root: string, store: string): Promise<Git> {
    const g = new Git(root, store);
    if (!existsSync(join(store, 'HEAD'))) {
      mkdirSync(store, { recursive: true, mode: 0o700 }); await g.must(['init', '-q', '-b', 'main']); await g.must(['config', 'core.autocrlf', 'false']);
      mkdirSync(join(store, 'info'), { recursive: true }); writeFileSync(join(store, 'info', 'exclude'), `${JUNK.map((x) => `${x}/`).join('\n')}\n.DS_Store\nThumbs.db\n`);
    }
    return g;
  }
  /** Why a folder without git should not be copied as one project, or nothing. */
  static notOne(root: string): string {
    if (resolve(root) === resolve(homedir()) || dirname(resolve(root)) === resolve(root)) return 'This is not the folder of one project';
    let files = 0, bytes = 0; const todo = [root];
    while (todo.length) {
      const dir = todo.pop()!; let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of list) {
        if (e.name === '.git') return 'There are git projects inside this folder';
        if (e.isDirectory()) { if (!JUNK.includes(e.name)) todo.push(join(dir, e.name)); continue; }
        try { bytes += statSync(join(dir, e.name)).size; } catch { /* a broken link */ }
        if (++files > 20_000 || bytes > 500_000_000) return 'This folder is very big';
      }
    }
    return '';
  }
  private env(cwd: string): Record<string, string> { return this.store && cwd === this.root ? { GIT_DIR: this.store, GIT_WORK_TREE: this.root } : {}; }

  async try(args: string[], cwd = this.root, yourHooks = false, env?: Record<string, string>): Promise<{ ok: boolean; out: string; err: string }> {
    const plain = args[0] === 'diff' ? ['diff', '--no-ext-diff', '--no-textconv', ...args.slice(1)] : args;
    const r = await run('git', ['-c', 'core.longpaths=true', '-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false', ...(yourHooks ? [] : NO_HOOKS), ...plain], { cwd, ms: 180_000, env: { ...this.env(cwd), ...env } });
    return { ok: r.code === 0, out: r.out, err: r.err.trim() };
  }
  async must(args: string[], cwd = this.root, env?: Record<string, string>): Promise<string> {
    const r = await this.try(args, cwd, false, env);
    if (!r.ok) throw new Error(`git ${args.slice(0, 3).join(' ')} failed: ${r.err || r.out.trim()}`);
    return r.out.trim();
  }

  async head(cwd = this.root): Promise<string | null> { const r = await this.try(['rev-parse', '--verify', 'HEAD'], cwd); return r.ok ? r.out.trim() : null; }
  async branch(): Promise<string> { return (await this.try(['branch', '--show-current'])).out.trim() || '(detached)'; }
  async dirty(cwd = this.root): Promise<string[]> { return (await this.must(['status', '--porcelain'], cwd)).split('\n').filter(Boolean); }

  /** Puts every file on git's list, except logins and keys, and returns those. "env" can name another list than the project's own. */
  private async gather(cwd: string, which: string, secret: (file: string) => boolean, env?: Record<string, string>): Promise<string[]> {
    await this.must(['add', '-A', '--', '.', ':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.local'], cwd, env);
    const left = (await this.must(['diff', '--cached', '--name-only', '--no-renames', `--diff-filter=${which}`, '-z'], cwd, env)).split('\0').filter((f) => f && secret(f) && !harmless(join(cwd, f)));
    if (left.length) await this.must(['reset', '-q', '--', ...left.map((f) => `:(top,literal)${f}`)], cwd, env);
    return left;
  }
  /**
   * Your files as they are now, open changes too, as a commit that only trio knows. Your branch, your files and what you
   * staged stay as they are: this works on a list of its own. When everything is committed already, it is your last commit.
   * "secret" files are left out, and one you had committed before stays as it was in that commit.
   */
  async snapshot(id: string, secret: (file: string) => boolean): Promise<Own & { files: string[]; left: string[] }> {
    const from = await this.head(), list = join(HOME, 'tmp', `list-${id}`), yours = await this.list(), env = { GIT_INDEX_FILE: list };
    mkdirSync(dirname(list), { recursive: true });
    try {
      if (existsSync(yours)) cpSync(yours, list);
      const left = await this.gather(this.root, 'd', secret, env), files = (await this.must(['diff', '--cached', '--name-only', '--no-renames', '-z'], this.root, env)).split('\0').filter(Boolean);
      if (from && !files.length) return { base: from, from, files, left };
      const base = await this.commitTree(await this.must(['write-tree'], this.root, env), from, from ? 'Work in progress before trio' : 'First commit');
      await this.must(['update-ref', `refs/trio/${id}/start`, base]);
      return { base, from, files, left };
    } finally { for (const f of [list, `${list}.lock`]) rmSync(f, { force: true }); }
  }
  /** Where git keeps the list of this folder's files, which is what you staged. */
  private async list(): Promise<string> { return resolve(this.root, await this.must(['rev-parse', '--git-path', 'index'])); }
  /**
   * Brings your files as they were at the start into your branch, as a commit of their own, so that the finished work fits on top.
   * Only the branch and git's list change, never a file. Returns how to take that back, or null when there is nothing to bring in.
   */
  async adopt(branch: string, own: Own | null): Promise<(() => Promise<void>) | null> {
    const ref = `refs/heads/${branch}`, at = own && await this.hash(ref);
    if (!own || at !== own.from) return null;
    if (at) {
      // You put those changes away in the meantime. Then the work goes on top of your last commit, like any other.
      const [mine, open] = await Promise.all([this.try(['diff', '--name-only', '--no-renames', '-z', at, own.base]), this.try(['status', '--porcelain', '-z', '-uall', '--no-renames'])]), files = new Set(mine.out.split('\0').filter(Boolean));
      if (mine.ok && open.ok && !open.out.split('\0').some((l) => files.has(l.slice(3)))) return null;
    }
    const list = await this.list(), staged = existsSync(list) ? readFileSync(list) : null;
    const back = async (): Promise<void> => { await this.must(at ? ['update-ref', ref, at, own.base] : ['update-ref', '-d', ref, own.base]); if (staged) writeFileSync(list, staged); else rmSync(list, { force: true }); };
    await this.must(['update-ref', '-m', 'trio: your changes from before the work', ref, own.base, at ?? '0'.repeat(own.base.length)]);
    const r = await this.try(['read-tree', '-m', '-i', own.base]);
    if (!r.ok) { await back(); throw new Error(r.err || 'git could not read the list of files'); }
    await this.try(['update-index', '-q', '--refresh']);
    return back;
  }
  /** The other way round, for /undo: that commit is taken apart again, and your changes are open as before. No file changes. */
  async release(branch: string, own: Own, home: string): Promise<boolean> {
    const ref = `refs/heads/${branch}`;
    if (!(await this.try(own.from ? ['update-ref', '-m', 'trio: undo', ref, own.from, own.base] : ['update-ref', '-d', ref, own.base])).ok) return false;
    if (!(await this.try(own.from ? ['read-tree', '-m', '-i', own.from] : ['read-tree', '--empty'])).ok) { await this.try(['update-ref', ref, own.base]); return false; }
    if (own.from) await this.try(['update-index', '-q', '--refresh']); else if (home !== branch) await this.try(['symbolic-ref', 'HEAD', `refs/heads/${home}`]);
    return true;
  }

  /** Commit in one of trio's own branches. Skips your hooks and signing: trio runs the project checks itself. */
  async commitAll(cwd: string, message: string, branch = ''): Promise<boolean> {
    // An engineer may have switched the copy to another branch. What trio commits goes to the copy's own branch, never to yours.
    // What the engineer committed there comes along, so the review and the last step know those commits.
    if (branch && (await this.try(['symbolic-ref', '-q', 'HEAD'], cwd)).out.trim() !== `refs/heads/${branch}`) {
      if ((await this.try(['merge-base', '--is-ancestor', `refs/heads/${branch}`, 'HEAD'], cwd)).ok) await this.must(['update-ref', `refs/heads/${branch}`, 'HEAD'], cwd);
      await this.must(['symbolic-ref', 'HEAD', `refs/heads/${branch}`], cwd);
    }
    // A key file you never committed yourself must not end up in git because trio commits everything else.
    const secret = await this.gather(cwd, 'A', (f) => secretFile(f) && !forTests(f));
    const fresh = secret.filter((f) => !this.aside.files.includes(f)); if (fresh.length) this.onLeftOut(fresh);
    if ((await this.try(['diff', '--cached', '--quiet'], cwd)).ok) return false;
    const id = (await this.try(['config', 'user.email'], cwd)).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    await this.must([...id, '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-q', '-m', message], cwd);
    return true;
  }

  /** Files a copy has and git was not given: new keys and .env files. */
  async notInGit(dir: string): Promise<string[]> {
    const [open, env] = await Promise.all([this.try(['ls-files', '-o', '--exclude-standard', '-z'], dir), this.try(['ls-files', '-o', '-z', '--', ':(glob)**/.env', ':(glob)**/.env.*', ':(exclude,glob)**/node_modules/**'], dir)]);
    return [...new Set(`${open.out}\0${env.out}`.split('\0').filter(Boolean))].filter(secretFile);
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
    await this.must(['reset', '--hard', '-q', commit], dir); this.bringAside(dir); return true;
  }
  async restore(dir: string): Promise<boolean> {
    const { files } = this.aside, open = files.length ? (await this.must(['status', '--porcelain', '-uall', '--', '.', ...files.map((f) => `:(exclude,top,literal)${f}`)], dir)).trim().length : (await this.dirty(dir)).length;
    if (open) { await this.must(['reset', '--hard', '-q'], dir); await this.must(['clean', '-fdq'], dir); }
    this.bringAside(dir);
    return open > 0;
  }
  /** New key and .env files of the team, and where they are kept. No commit has them, so a copy gets them from there. */
  aside: { from: string; files: string[] } = { from: '', files: [] };
  bringAside(dir: string): void { for (const f of this.aside.files) { mkdirSync(dirname(join(dir, f)), { recursive: true }); cpSync(join(this.aside.from, f), join(dir, f)); } }
  copyInto(dir: string, files: string[]): void {
    for (const f of files) if (existsSync(join(this.root, f))) cpSync(join(this.root, f), join(dir, f), { recursive: true });
  }

  async diff(cwd: string, base: string, max = 60_000): Promise<string> {
    const d = await this.must(['diff', '--no-color', `${base}...HEAD`, '--', '.', ':(exclude,glob)**/package-lock.json', ':(exclude,glob)**/pnpm-lock.yaml', ':(exclude,glob)**/yarn.lock'], cwd);
    return d.length > max ? `${d.slice(0, max)}\n[diff cut at ${max} characters; read the files for the rest]` : d;
  }
  async stat(cwd: string, base: string): Promise<string> { return (await this.try(['diff', '--no-color', '--stat', `${base}...HEAD`], cwd)).out.trimEnd(); }

  /** "apart": the two may have no common commit, as when you made the first one yourself in the meantime. */
  async merge(cwd: string, branch: string, message: string, apart = false): Promise<{ ok: boolean; conflicts: string[]; err: string }> {
    const id = (await this.try(['config', 'user.email'], cwd)).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    const r = await this.try([...id, 'merge', '--no-ff', ...(apart ? ['--allow-unrelated-histories'] : []), '-m', message, branch], cwd, cwd === this.root);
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
  async single(tree: string, parent: string, message: string): Promise<string> { return this.commitTree(tree, parent, message, (await this.try(['config', '--bool', 'commit.gpgsign'])).out.trim() === 'true'); }
  private async commitTree(tree: string, parent: string | null, message: string, sign = false): Promise<string> {
    const id = (await this.try(['config', 'user.email'])).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    const r = await run('git', [...id, 'commit-tree', tree, ...(parent ? ['-p', parent] : []), ...(sign ? ['-S'] : []), '-F', '-'], { cwd: this.root, input: `${message}\n`, ms: 180_000, env: this.env(this.root) }), commit = r.out.trim();
    if (r.code !== 0 || !/^[0-9a-f]{40,64}$/.test(commit)) throw new Error(`git could not make the commit: ${r.err.trim() || r.out.trim()}`);
    return commit;
  }
  /**
   * Moves a branch of yours forward to that commit, or makes it. Only ever forward, so no commit is lost. When you are on that branch, your files follow.
   * "steps": when the branch stands exactly there, it holds only steps in between by trio, and the commit takes their place.
   * "own": your open changes from the start go in first. When it does not work out, everything is as it was.
   * "moved" is where your files were right before, when they followed.
   */
  async forward(branch: string, commit: string, steps: string | null = null, own: Own | null = null): Promise<{ ok: boolean; err: string; moved: string | null }> {
    const ref = `refs/heads/${branch}`, at = await this.hash(ref), no = (err: string): { ok: boolean; err: string; moved: null } => ({ ok: !err, err, moved: null });
    if (at === commit) return no('');
    if (at && at !== steps && !(await this.holds(commit, at))) return no(`"${branch}" has other commits by now`);
    const here = await this.branch(), first = here !== branch && !at && own?.from === null && !(await this.head());
    if (here === branch || first) {
      // Without any commit there is no branch to stay on, so your folder goes along to the new one.
      if (first) await this.must(['symbolic-ref', 'HEAD', ref]);
      const home = async (): Promise<void> => { if (first) await this.must(['symbolic-ref', 'HEAD', `refs/heads/${here}`]); };
      let back: (() => Promise<void>) | null;
      try { back = await this.adopt(branch, own); } catch (e) { await home(); return no((e as Error).message); }
      // The commit brings your open changes from the start along, also when you had put them away. /undo then opens them again.
      const moved = own && at === own.from ? own.base : at, r = await this.try(['merge', '--ff-only', '-q', commit], this.root, true);
      if (r.ok) return { ok: true, err: '', moved };
      await back?.(); await home(); return no(r.err || r.out.trim() || 'git could not move the branch');
    }
    if ((await this.try(['worktree', 'list', '--porcelain'])).out.split('\n').includes(`branch ${ref}`)) return no(`"${branch}" is open in another folder (git worktree)`);
    const r = await this.try(['update-ref', '-m', 'trio: finished work', ref, commit, at ?? '0'.repeat(commit.length)]);
    return no(r.ok ? '' : r.err || 'git could not move the branch');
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
  /**
   * Puts what changed between two commits into your files, and nothing else: no commit, no branch, and what you staged stays.
   * What you changed in other places of the same files stays too. It is all or nothing: "clash" names the files that could not take
   * it, and then no file was touched. "skip" leaves files out.
   */
  async put(from: string, to: string, skip: string[] = []): Promise<{ files: string[]; clash: string[]; err: string }> {
    const patch = join(HOME, 'tmp', `work-${process.pid}-${Date.now()}.patch`), left = new Set(skip); mkdirSync(dirname(patch), { recursive: true });
    const all = (await this.must(['diff', '--name-only', '--no-renames', '-z', from, to])).split('\0').filter(Boolean);
    try {
      // A file that is the same already needs nothing, also when you copied it over yourself.
      for (const again of [true, false]) {
        const files = all.filter((f) => !left.has(f)); if (!files.length) return { files: [], clash: [], err: '' };
        // Through a file, never as text of ours: a source file can be in any encoding.
        await this.must(['diff', '--no-color', '--binary', '--full-index', '--no-renames', '-U3', '--src-prefix=a/', '--dst-prefix=b/', `--output=${patch}`, from, to, '--', '.', ...[...left].map((f) => `:(exclude,top,literal)${f}`)]);
        const r = await this.sameEndings(files, () => this.try(['apply', '--whitespace=nowarn', patch], this.root, false, { LC_ALL: 'C' })); if (r.ok) return { files, clash: [], err: '' };
        const clash = files.filter((f) => r.err.split('\n').some((l) => l.startsWith(`error: ${f}: `) || l.startsWith(`error: patch failed: ${f}:`))), same = again ? await this.already(to, clash) : [];
        if (!same.length) return { files: [], clash, err: r.err || 'git could not change the files' };
        for (const f of same) left.add(f);
      }
      return { files: [], clash: [], err: 'git could not change the files' };
    } finally { rmSync(patch, { force: true }); }
  }
  /** On Windows git can write a whole file with other line endings because one line changed. Your files keep the ones they have, and a new file gets what the files around it use. */
  private async sameEndings<T>(files: string[], job: () => Promise<T>): Promise<T> {
    if ((await this.try(['config', 'core.autocrlf'])).out.trim() !== 'true') return job();
    const read = (f: string): Buffer | null => { try { const b = readFileSync(join(this.root, f)); return b.includes(0) ? null : b; } catch { return null; } }, kind = (f: string): string => { const b = read(f); return !b ? '' : b.includes('\r\n') ? 'crlf' : b.includes(10) ? 'lf' : ''; };
    const had = new Map(files.map((f) => [f, existsSync(join(this.root, f)) ? kind(f) || 'none' : ''])), top = readdirSync(this.root, { withFileTypes: true }).filter((e) => e.isFile()).slice(0, 30).map((e) => kind(e.name)), seen = [...had.values(), ...top];
    const lf = (f: string): boolean => had.get(f) === 'lf' || (!had.get(f) && seen.includes('lf') && !seen.includes('crlf')), r = await job();
    for (const f of files) if (lf(f)) { const b = read(f); if (b?.includes('\r\n')) writeFileSync(join(this.root, f), Buffer.from(b.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')); }
    return r;
  }
  /** Which of these files are on disk exactly as in that commit? */
  private async already(commit: string, files: string[]): Promise<string[]> {
    const same = await Promise.all(files.map(async (f) => { const want = await this.hash(`${commit}:${f}`); if (!existsSync(join(this.root, f))) return !want; return Boolean(want) && (await this.try(['hash-object', `--path=${f}`, '--', join(this.root, f)])).out.trim() === want; }));
    return files.filter((_, i) => same[i]);
  }
  /** Writes these files as they are in that commit, over whatever is there. Not one of them is staged. */
  async overwrite(commit: string, files: string[]): Promise<void> {
    const list = join(HOME, 'tmp', `list-${process.pid}-${Date.now()}`), env = { GIT_INDEX_FILE: list }; mkdirSync(dirname(list), { recursive: true });
    try {
      await this.must(['read-tree', commit], this.root, env);
      await this.sameEndings(files, async () => { for (const f of files) if (await this.hash(`${commit}:${f}`)) await this.must(['checkout-index', '-f', '--', f], this.root, env); else rmSync(join(this.root, f), { force: true }); });
    } finally { for (const f of [list, `${list}.lock`]) rmSync(f, { force: true }); }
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
