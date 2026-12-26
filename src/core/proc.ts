import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { spawn } from 'cross-spawn';

export const WIN = process.platform === 'win32';

/**
 * Subscription only. If one of these is set, the vendor CLI can silently switch from your plan to paid
 * API billing (or to another server), so no child process ever sees them.
 */
const BILLING_VARS = /^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL|CUSTOM_HEADERS|BEDROCK.*|VERTEX.*|FOUNDRY.*)|CLAUDE_CODE_USE_.*|CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|OPENAI_(API_KEY|BASE_URL|ORG.*|PROJECT.*)|CODEX_(API_KEY|ACCESS_TOKEN)|GEMINI_API_KEY|GOOGLE_(API_KEY|GENAI_.*|GEMINI_.*|APPLICATION_CREDENTIALS|CLOUD_PROJECT|CLOUD_LOCATION))$/i;

export function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!BILLING_VARS.test(k)) env[k] = v;
  // Vendor installers use these folders; a terminal opened before the install does not have them on PATH yet.
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const extraDirs = [join(homedir(), '.local', 'bin'), ...(WIN ? [join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'agy', 'bin')] : ['/opt/homebrew/bin', '/usr/local/bin'])];
  const have = (env[pathKey] ?? '').split(delimiter);
  env[pathKey] = [...have, ...extraDirs.filter((d) => !have.includes(d))].join(delimiter);
  return { ...env, ...extra };
}

export function which(cmd: string): string | null {
  if (isAbsolute(cmd)) return existsSync(cmd) ? cmd : null;
  const env = cleanEnv();
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  const exts = WIN ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (env[pathKey] ?? '').split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) { const f = join(dir, cmd + ext); if (existsSync(f)) return f; }
  }
  return null;
}

const live = new Set<ChildProcessWithoutNullStreams>();

/** Kill the CLI and everything it started. A plain kill() leaves dev servers and test runners behind. */
export function killTree(p: ChildProcessWithoutNullStreams): void {
  live.delete(p);
  if (p.pid === undefined || p.exitCode !== null || p.signalCode !== null) return;
  if (WIN) { spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); return; }
  try { process.kill(-p.pid, 'SIGTERM'); } catch { p.kill('SIGTERM'); }
  const pid = p.pid;
  setTimeout(() => { if (p.exitCode === null && p.signalCode === null) try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ } }, 2000).unref();
}
export function killAll(): void { for (const p of [...live]) killTree(p); }
process.on('exit', killAll);

/** cross-spawn finds .cmd shims on Windows. Prompts never go in args: cmd.exe breaks on newlines and quotes. */
export function start(cmd: string, args: string[], o: { cwd: string; env?: Record<string, string> }): ChildProcessWithoutNullStreams {
  const p = spawn(cmd, args, { cwd: o.cwd, env: cleanEnv(o.env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: !WIN }) as ChildProcessWithoutNullStreams;
  live.add(p);
  p.on('exit', () => live.delete(p));
  p.stdin.on('error', () => { /* the process went away; its exit handler reports it */ });
  return p;
}

export interface RunResult { code: number; out: string; err: string }

export function run(cmd: string, args: string[], o: { cwd: string; ms?: number; input?: string; signal?: AbortSignal; shell?: boolean; env?: Record<string, string> }): Promise<RunResult> {
  return new Promise((resolve) => {
    const p = o.shell
      ? (nodeSpawn(cmd, { cwd: o.cwd, env: cleanEnv(o.env), shell: true, windowsHide: true, detached: !WIN }) as ChildProcessWithoutNullStreams)
      : start(cmd, args, { cwd: o.cwd, ...(o.env ? { env: o.env } : {}) });
    live.add(p);
    let out = '', err = '', done = false;
    const cap = 4_000_000;
    p.stdout.on('data', (d: Buffer) => { if (out.length < cap) out += d.toString('utf8'); });
    p.stderr.on('data', (d: Buffer) => { if (err.length < cap) err += d.toString('utf8'); });
    const finish = (code: number, extra = ''): void => { if (done) return; done = true; clearTimeout(timer); live.delete(p); o.signal?.removeEventListener('abort', onAbort); resolve({ code, out, err: err + extra }); };
    const onAbort = (): void => { killTree(p); finish(130, '\nstopped'); };
    const timer = setTimeout(() => { killTree(p); finish(124, `\ntimed out after ${Math.round((o.ms ?? 60_000) / 1000)}s`); }, o.ms ?? 60_000);
    o.signal?.addEventListener('abort', onAbort);
    p.on('error', (e) => finish(127, e.message));
    p.on('close', (c) => finish(c ?? 1));
    p.stdin.on('error', () => { /* closed early */ });
    p.stdin.end(o.input ?? '');
  });
}

/** Hand the real terminal to a vendor's own command, used for sign-in and installs. */
export function handover(cmd: string, args: string[], shell = false): Promise<number> {
  return new Promise((resolve) => {
    const p = shell ? nodeSpawn(cmd, { stdio: 'inherit', shell: true, env: cleanEnv() }) : spawn(cmd, args, { stdio: 'inherit', env: cleanEnv() });
    p.on('error', () => resolve(127));
    p.on('close', (c) => resolve(c ?? 1));
  });
}

/** Split a stream into lines without breaking multi-byte characters or half-received lines. */
export function onLines(stream: NodeJS.ReadableStream, fn: (line: string) => void): void {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (d: string) => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (l.trim()) fn(l); }
  });
  stream.on('end', () => { if (buf.trim()) fn(buf); });
}
