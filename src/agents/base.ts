import type { Gate } from '../core/gate.js';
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
  onText?: (chunk: string) => void;
  onMessage?: (text: string) => void;
  onTool?: (text: string) => void;
}
export interface TurnResult { text: string; session: string; tokens?: number }

export class LimitError extends Error { constructor(message: string, public until?: number) { super(message); this.name = 'LimitError'; } }
export class AuthError extends Error { constructor(message: string) { super(message); this.name = 'AuthError'; } }
export class StoppedError extends Error { constructor() { super('stopped'); this.name = 'StoppedError'; } }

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
}

export const short = (s: string, n = 100): string => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > n ? `${one.slice(0, n - 1)}…` : one; };
