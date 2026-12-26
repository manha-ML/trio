import { NAMES, VENDORS, type QuotaLine, type Vendor } from '../core/types.js';
import type { Team } from '../engine/team.js';

/** When a limit starts again, in your own time. */
export const resets = (ms: number | undefined): string => (ms ? `, resets ${new Date(ms).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : '');
const bar = (percent: number): string => { const n = Math.max(0, Math.min(10, Math.round(percent / 10))); return `${'█'.repeat(n)}${'░'.repeat(10 - n)}`; };
const one = (x: QuotaLine): string => `${x.name ? `${x.name}: ` : ''}${x.usedPercent !== undefined ? `${bar(x.usedPercent)} ${x.usedPercent}% used` : x.text ?? ''}${resets(x.resetsAt)}`;

/** How much of its plan one AI has used, as its own program says. Never a guess: when it says nothing, so does trio. */
export async function usage(team: Team, v: Vendor): Promise<string> {
  const a = team.auth[v], name = `**${NAMES[v]}**`, rest = team.restingUntil(v);
  if (!team.cfg.members[v].enabled) return `${name} is switched off`;
  if (!a?.installed || !a.signedIn || !a.subscription) return `${name} ${team.problem(v) || 'has not answered the sign-in check yet'}`;
  const head = `${name}${a.plan ? ` ${a.plan} plan` : ''}${rest ? `, limit reached${resets(rest)}` : ''}`;
  const lines = await team.agents[v].quota().catch((e: Error) => [{ name: '', text: `could not be read: ${e.message}` }] as QuotaLine[]);
  if (lines.length) return `${head}\n${lines.map((x) => `- ${one(x)}`).join('\n')}`;
  return `${head}\n- ${v === 'claude' ? 'Claude only tells this along with an answer, and there was none yet since trio was opened. To see it now, run claude and type /usage' : 'its program did not say'}`;
}
/** Everyone at the same time, each printed as soon as it answers, so nobody waits for the slowest. */
export async function allUsage(team: Team, show: (text: string) => void, only?: Vendor): Promise<void> {
  await Promise.all((only ? [only] : VENDORS).map(async (v) => show(await usage(team, v))));
}
