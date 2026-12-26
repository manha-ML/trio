import { byHand, FROM_NPM, install, newer, newest, update, updateTrio } from '../agents/programs.js';
import { NAMES, PROGRAM, VENDORS, type Vendor } from '../core/types.js';
import { VERSION } from '../core/version.js';
import type { Team } from '../engine/team.js';

/** What updating needs from outside, so a test can stand in for it. */
export interface UpdateIo { say: (level: 'info' | 'ok' | 'warn', text: string) => void; update: typeof update; install: typeof install; newest: typeof newest; updateTrio: typeof updateTrio; fromNpm: boolean }
export const REAL: Omit<UpdateIo, 'say'> = { update, install, newest, updateTrio, fromNpm: FROM_NPM };

/**
 * Brings the vendors' programs, and trio itself, to the newest version. Each program knows the newest models only when it is
 * new itself; trio reads the model lists from them, so nothing about a model has to change in trio.
 */
export async function updateAll(team: Team, io: UpdateIo, only?: Vendor): Promise<boolean> {
  let ok = true;
  const one = async (v: Vendor): Promise<void> => {
    if (team.cfg.commands[v]) { io.say('info', `${NAMES[v]} runs with your own command, so update it yourself: ${team.cfg.commands[v]!.join(' ')}`); return; }
    const there = Boolean(team.auth[v]?.installed), was = there ? team.auth[v]?.version ?? '' : '', models = team.modelIds(v);
    // A program that is still running cannot be replaced on Windows.
    team.resetAgent(v);
    let bad = there ? await io.update(v, PROGRAM[v]) : (await io.install([v]))[v] ?? '';
    await team.refreshAuth(v);
    // An update can leave a program that does not start. Getting it again repairs that.
    if (there && !team.auth[v]?.installed) { bad = (await io.install([v]))[v] ?? ''; await team.refreshAuth(v); }
    const a = team.auth[v], now = a?.version ?? '';
    if (!a?.installed || (bad && now === was)) { ok = false; io.say('warn', `${NAMES[v]} could not be updated${bad ? `: ${bad}` : ''}\nYou can do it yourself: ${byHand(v)}`); return; }
    if (!now) { ok = false; io.say('warn', `${NAMES[v]} did not say its version. It may only be slow to start: try again in a minute.`); return; }
    const list = a.signedIn && a.subscription ? await team.models(v).then(() => team.modelIds(v), () => []) : [];
    const fresh = models.length ? list.filter((m) => !models.includes(m)).map((m) => team.modelName(v, m)) : [];
    const top = await io.newest(v);
    if (newer(top, now)) { io.say('warn', `${NAMES[v]} stays on ${now}, although ${top} is out. Another copy or its own settings may hold it back. You can try it yourself: ${byHand(v)}`); return; }
    io.say('ok', `${NAMES[v]} ${was && was !== now ? `${was} → ${now}` : was ? `${now} is up to date` : `${now} is installed`}.${fresh.length ? ` New to choose from: ${fresh.join(', ')}.` : ''}`);
  };
  const list = (only ? [only] : VENDORS).filter((v) => only || team.cfg.members[v].enabled);
  // Claude and GPT one after the other: both can come through npm, and two npm at a time get in each other's way.
  await Promise.all([(async () => { for (const v of list) if (v !== 'gemini') await one(v); })(), list.includes('gemini') ? one('gemini') : undefined]);
  if (only) return ok;
  const now = await io.newest('trio');
  if (!now) { io.say('warn', `trio ${VERSION}: npm did not answer, so it is not known if there is a newer one.`); return ok; }
  if (!newer(now, VERSION)) { io.say('ok', `trio ${VERSION} is up to date.`); return ok; }
  if (!io.fromNpm) { io.say('info', `trio ${now} is out. This trio (${VERSION}) runs from a folder with its source, so update it there.`); return ok; }
  const bad = await io.updateTrio();
  if (bad) { io.say('warn', `trio could not be updated: ${bad}\nYou can do it yourself: npm install -g trio-cli@latest`); return false; }
  io.say('ok', `trio ${VERSION} → ${now}. Close trio and open it again to use it.`);
  return ok;
}
