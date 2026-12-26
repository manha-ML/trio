import { homedir } from 'node:os';
import { handover, run, WIN } from '../core/proc.js';
import type { Vendor } from '../core/types.js';

/** Sign-in always runs in the vendor's own CLI and browser page. trio never sees, stores or copies a password or token. */
export const LOGIN: Record<Vendor, { plan: string; install: string; installShell: string; args: string[]; out: string[] }> = {
  claude: { plan: 'Claude Pro or Max', install: 'npm install -g @anthropic-ai/claude-code', installShell: 'npm install -g @anthropic-ai/claude-code', args: ['auth', 'login', '--claudeai'], out: ['auth', 'logout'] },
  gpt: { plan: 'ChatGPT Plus or Pro', install: 'npm install -g @openai/codex', installShell: 'npm install -g @openai/codex', args: ['login'], out: ['logout'] },
  gemini: {
    plan: 'Google AI Pro or Ultra',
    install: WIN ? 'irm https://antigravity.google/cli/install.ps1 | iex   (in PowerShell)' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    installShell: WIN ? 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://antigravity.google/cli/install.ps1 | iex"' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    args: ['login'], out: ['logout'],
  },
};
export const install = (v: Vendor): Promise<number> => handover(LOGIN[v].installShell, [], true);
export const login = (v: Vendor, cmd: string): Promise<number> => handover(cmd, LOGIN[v].args);
/** Also the vendor's own command. trio never touches the files where a login is kept. Returns what it said if it failed. */
export async function logout(v: Vendor, command: string[]): Promise<string> {
  const r = await run(command[0]!, [...command.slice(1), ...LOGIN[v].out], { cwd: homedir(), ms: 60_000 });
  return r.code === 0 ? '' : (r.err || r.out).trim() || `it ended with code ${r.code}`;
}
