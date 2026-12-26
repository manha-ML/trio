import type { Change } from './change.js';
export type Vendor = 'claude' | 'gpt' | 'gemini';
export const VENDORS: readonly Vendor[] = ['claude', 'gpt', 'gemini'];
export const NAMES: Record<Vendor, string> = { claude: 'Claude', gpt: 'GPT', gemini: 'Gemini' };
/** The vendors' own programs, as they are called in a terminal. */
export const PROGRAM: Record<Vendor, string> = { claude: 'claude', gpt: 'codex', gemini: 'agy' };

/** plan = look only · ask = approve everything · edits = file edits run, commands ask · auto = only risky things ask · yolo = nothing asks */
export type Mode = 'plan' | 'ask' | 'edits' | 'auto' | 'yolo';
export const MODES: readonly Mode[] = ['plan', 'ask', 'edits', 'auto', 'yolo'];
export const MODE_HELP: Record<Mode, string> = {
  plan: 'read and discuss only, nothing is changed',
  ask: 'every edit and every command asks you first',
  edits: 'file edits run, commands ask you',
  auto: 'works on its own, asks only before it deletes data',
  yolo: 'nothing asks you (start with --yolo to unlock)',
};

/** A seat is one AI with the model and effort you chose for that job. */
export interface Seat { vendor: Vendor; model?: string; effort?: string }

export type Access = 'read' | 'write';
export type ActionKind = 'read' | 'edit' | 'command' | 'fetch' | 'other';

export interface ActionRequest {
  vendor: Vendor;
  label: string;
  access: Access;
  cwd: string;
  kind: ActionKind;
  title: string;
  command?: string;
  paths?: string[];
  /** A search through every file here that git does not ignore. */
  sweep?: boolean;
  detail?: string;
}
export interface Verdict { allow: boolean; message?: string }

export interface ModelInfo { id: string; name: string; note?: string; efforts: string[]; isDefault?: boolean }
export interface AuthState { installed: boolean; signedIn: boolean; subscription: boolean; plan?: string; version?: string; problem?: string; /** its program did not answer in time, so nobody knows if you are signed in */ noAnswer?: boolean }
export interface QuotaLine { name: string; usedPercent?: number; resetsAt?: number; text?: string }

export type TrioEvent =
  | { t: 'phase'; title: string; detail?: string }
  | { t: 'msg'; who: Vendor | 'trio' | 'you'; role?: string; text: string }
  | { t: 'tool'; who: Vendor; label: string; text: string }
  | { t: 'code'; who: Vendor; label: string; /** the places in one file */ changes: Change[] }
  | { t: 'notice'; level: 'info' | 'ok' | 'warn' | 'error'; text: string }
  | { t: 'tick' };

export interface Choice { key: string; label: string; /** what is set today */ now?: boolean; /** what trio recommends, with the reason if there is one worth saying */ best?: boolean | string; /** choosing this asks for your own words next, so text pasted onto the question goes there */ text?: boolean }
/** Everything the engine needs from whoever is sitting in front of it: the terminal UI, or a headless run. */
export interface Host {
  approve(req: ActionRequest, opts: { risky?: string; canRemember: boolean; /** what "don't ask again" would cover, in words */ always?: string; /** how long that lasts */ scope?: 'project' | 'session' }): Promise<{ allow: boolean; remember?: boolean; message?: string }>;
  choose(question: string, choices: Choice[], body?: string): Promise<string>;
  text(question: string): Promise<string>;
}
