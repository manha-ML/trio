import type { Change } from '../core/change.js';
import { tmpdir } from 'node:os';
import type { Gate } from '../core/gate.js';
import { run } from '../core/proc.js';
import { versionIn } from '../core/version.js';
import type { Access, AuthState, ModelInfo, QuotaLine, Vendor } from '../core/types.js';

export interface TurnOpts {
  prompt: string;
  cwd: string;
  access: Access;
  label: string;
  model?: string | undefined;
  effort?: string | undefined;
  /** Continue an earlier conversation with this AI. */
  session?: string | undefined;
  signal?: AbortSignal | undefined;
  /** The name of this conversation, as soon as it is known, so it can go on after an interruption. */
  onSession?: (id: string) => void;
  onText?: (chunk: string) => void;
  onMessage?: (text: string) => void;
  /** How many tokens it wrote in this turn so far, as its own program counts them. */
  onTokens?: (out: number) => void;
  /** "edit": it is changing files, and onChange tells what came out of it */
  onTool?: (text: string, edit?: boolean) => void;
  /** Files were really changed. Empty when the program does not say what is different. */
  onChange?: (changes: Change[], text: string) => void;
}
export interface TurnResult { text: string; session: string; tokens?: number }

export class LimitError extends Error { constructor(message: string, public until?: number) { super(message); this.name = 'LimitError'; } }
export class AuthError extends Error { constructor(message: string) { super(message); this.name = 'AuthError'; } }
export class StoppedError extends Error { constructor() { super('stopped'); this.name = 'StoppedError'; } }

/** Lets you stop while trio is still waiting for a program. */
export function orStopped<T>(wait: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return wait;
  return new Promise<T>((ok, no) => {
    const stop = (): void => no(new StoppedError());
    if (signal.aborted) { stop(); return; }
    signal.addEventListener('abort', stop, { once: true });
    wait.then(ok, no).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** Turn a vendor's error text into something the engine can act on. */
export function toError(text: string, until?: number): Error {
  if (/rate.?limit|usage.?limit|quota|limit (reached|exceeded)|too many requests|resource.?exhausted|\b429\b|hit your .*limit|out of credits/i.test(text)) return new LimitError(text, until);
  if (/not (logged|signed) in|log ?in|unauthori[sz]ed|authenticat|\b401\b|sign in/i.test(text)) return new AuthError(text);
  return new Error(text);
}

export abstract class Agent {
  abstract readonly vendor: Vendor;
  constructor(protected gate: Gate, protected command: string[], protected env: Record<string, string> = {}) {}
  abstract turn(o: TurnOpts): Promise<TurnResult>;
  abstract models(): Promise<ModelInfo[]>;
  abstract auth(): Promise<AuthState>;
  abstract quota(): Promise<QuotaLine[]>;
  dispose(): void { /* nothing running */ }
  protected async version(): Promise<string> { return versionIn(await run(this.command[0]!, ['--version'], { cwd: tmpdir(), ms: 60_000 })); }
}

export const short = (s: string, n = 100): string => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > n ? `${one.slice(0, n - 1)}…` : one; };
