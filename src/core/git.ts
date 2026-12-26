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
  try { return !/auth|password|token/i.test(readFileSync(file, 'utf8')); } catch { return false; }
}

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
  async commitAll(cwd: string, message: string): Promise<boolean> {
    await this.must(['add', '-A', '--', '.', ':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/.env', ':(exclude,glob)**/.env.local'], cwd);
    // A key file you never committed yourself must not end up in git because trio commits everything else.
    const secret = (await this.must(['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=A', '-z'], cwd)).split('\0').filter((f) => f && secretFile(f) && !forTests(f) && !harmless(join(cwd, f)));
    if (secret.length) { await this.must(['rm', '--cached', '-q', '--', ...secret.map((f) => `:(top,literal)${f}`)], cwd); this.onLeftOut(secret); }
    if ((await this.try(['diff', '--cached', '--quiet'], cwd)).ok) return false;
    const id = (await this.try(['config', 'user.email'], cwd)).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    await this.must([...id, '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-q', '-m', message], cwd);
    return true;
  }

  async addWorktree(dir: string, branch: string, base: string): Promise<void> {
    mkdirSync(dirname(dir), { recursive: true });
    await this.try(['worktree', 'prune']);
    if (existsSync(dir)) await this.removeWorktree(dir);
    const exists = (await this.try(['rev-parse', '--verify', `refs/heads/${branch}`])).ok;
    await this.must(exists ? ['worktree', 'add', '-q', dir, branch] : ['worktree', 'add', '-q', '-b', branch, dir, base]);
  }
  async addDetached(dir: string, base: string): Promise<void> {
    mkdirSync(dirname(dir), { recursive: true });
    if (existsSync(dir)) await this.removeWorktree(dir);
    await this.must(['worktree', 'add', '-q', '--detach', dir, base]);
  }
  async removeWorktree(dir: string): Promise<void> {
    await this.try(['worktree', 'remove', '--force', dir]);
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows can hold a lock; pruned next time */ }
    await this.try(['worktree', 'prune']);
  }
  /** Put a worktree back to its last commit. True if something had to be undone. */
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
  /** Does any remote already have this commit, as far as this folder knows? */
  async pushed(commit: string): Promise<boolean> { return (await this.try(['branch', '-r', '--contains', commit])).out.trim() !== ''; }
  /** Move the branch back. Uncommitted changes stay; git refuses if they are in files it would have to change. */
  async moveBack(to: string): Promise<{ ok: boolean; out: string; err: string }> { return this.try(['reset', '--keep', to], this.root, true); }
  /** Reverse a merge with a new commit. If that clashes, everything is put back as it was. */
  async revertMerge(commit: string): Promise<{ ok: boolean; out: string; err: string }> {
    if ((await this.try(['rev-parse', '-q', '--verify', 'REVERT_HEAD'])).ok) return { ok: false, out: '', err: 'you are in the middle of a git revert of your own' };
    const id = (await this.try(['config', 'user.email'])).ok ? [] : ['-c', 'user.name=trio', '-c', 'user.email=trio@localhost'];
    const r = await this.try([...id, 'revert', '-m', '1', '--no-edit', commit], this.root, true);
    if (!r.ok && (await this.try(['rev-parse', '-q', '--verify', 'REVERT_HEAD'])).ok) await this.try(['revert', '--abort']);
    return r;
  }
}
