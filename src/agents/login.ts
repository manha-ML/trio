import { handover, WIN } from '../core/proc.js';
import type { Vendor } from '../core/types.js';

/** Sign-in always runs in the vendor's own CLI and browser page. trio never sees, stores or copies a password or token. */
export const LOGIN: Record<Vendor, { plan: string; install: string; installShell: string; args: string[] }> = {
  claude: { plan: 'Claude Pro or Max', install: 'npm install -g @anthropic-ai/claude-code', installShell: 'npm install -g @anthropic-ai/claude-code', args: ['auth', 'login', '--claudeai'] },
  gpt: { plan: 'ChatGPT Plus or Pro', install: 'npm install -g @openai/codex', installShell: 'npm install -g @openai/codex', args: ['login'] },
  gemini: {
    plan: 'Google AI Pro or Ultra',
    install: WIN ? 'irm https://antigravity.google/cli/install.ps1 | iex   (in PowerShell)' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    installShell: WIN ? 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://antigravity.google/cli/install.ps1 | iex"' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    args: ['login'],
  },
};
export const install = (v: Vendor): Promise<number> => handover(LOGIN[v].installShell, [], true);
export const login = (v: Vendor, cmd: string): Promise<number> => handover(cmd, LOGIN[v].args);
