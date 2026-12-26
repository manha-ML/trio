import { homedir } from 'node:os';
import { handover, run } from '../core/proc.js';
import type { Vendor } from '../core/types.js';

/** Sign-in always runs in the vendor's own CLI and browser page. trio never sees, stores or copies a password or token. */
export const LOGIN: Record<Vendor, { plan: string; args: string[]; out: string[] }> = {
  claude: { plan: 'Claude Pro or Max', args: ['auth', 'login', '--claudeai'], out: ['auth', 'logout'] },
  gpt: { plan: 'ChatGPT Plus or Pro', args: ['login'], out: ['logout'] },
  gemini: { plan: 'Google AI Pro or Ultra', args: ['login'], out: ['logout'] },
};
export const login = (v: Vendor, cmd: string): Promise<number> => handover(cmd, LOGIN[v].args);
/** Also the vendor's own command. trio never touches the files where a login is kept. Returns what it said if it failed. */
export async function logout(v: Vendor, command: string[]): Promise<string> {
  const r = await run(command[0]!, [...command.slice(1), ...LOGIN[v].out], { cwd: homedir(), ms: 60_000 });
  return r.code === 0 ? '' : (r.err || r.out).trim() || `it ended with code ${r.code}`;
}
