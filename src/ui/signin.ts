import { LOGIN } from '../agents/login.js';
import { saveConfig } from '../core/config.js';
import { NAMES, VENDORS, type Vendor } from '../core/types.js';
import type { Team } from '../engine/team.js';
import { AI, paint } from './theme.js';

/** What signing in needs from the terminal, so a test can stand in for it. */
export interface SignInIo {
  /** The typed answer in small letters, or null when nobody can type any more. */
  ask: (q: string) => Promise<string | null>;
  say: (text: string) => void;
  install: (v: Vendor) => Promise<unknown>;
  login: (v: Vendor, cmd: string) => Promise<unknown>;
}

const name = (v: Vendor): string => paint(AI[v], NAMES[v], true);
const ready = (team: Team, v: Vendor): boolean => Boolean(team.auth[v]?.signedIn && team.auth[v]?.subscription);
const readyText = (team: Team, v: Vendor): string => { const plan = team.auth[v]?.plan; return `${name(v)} is ready${plan ? `, ${plan} plan` : ''}.`; };
const no = (x: string | null): boolean => x === null || x === 'n' || x === 'no';

/**
 * Pick an account, sign in to it in the browser, then pick from the ones that are left. The last number skips, except the
 * very first time: trio can do nothing without an AI, so one account has to be ready first. The others can always wait.
 * With "only", that one account and no menu. Every sign-in runs in the vendor's own program and page.
 */
export async function signIn(team: Team, io: SignInIo, only?: Vendor): Promise<boolean> {
  if (only) {
    if (!team.cfg.members[only].enabled) { team.cfg.members[only].enabled = true; io.say(`${NAMES[only]} was switched off. It is on again.`); }
    await team.refreshAuth(only);
    await one(team, io, only);
  } else await menu(team, io);
  const any = VENDORS.some((v) => ready(team, v));
  team.cfg.onboarded ||= any; saveConfig(team.cfg);
  return any;
}

async function menu(team: Team, io: SignInIo): Promise<void> {
  io.say('\nChecking your accounts...');
  await team.refreshAuth();
  const first = !team.cfg.onboarded, must = (): boolean => first && !VENDORS.some((v) => ready(team, v));
  // While one is still needed, those you switched off are offered too, so there is always a way to go on.
  const left = (): Vendor[] => VENDORS.filter((v) => (must() || team.cfg.members[v].enabled) && !ready(team, v));
  const done = VENDORS.filter((v) => team.cfg.members[v].enabled && ready(team, v));
  for (const v of done) io.say(`  ${readyText(team, v)}`);
  let word = done.length ? 'next' : 'first';
  for (let list = left(); list.length; list = left()) {
    const needed = must(), skip = needed ? 0 : list.length + 1, last = skip || list.length;
    io.say(`\nWhich account do you want to log in to ${word}?\n${list.map((v, i) => `  ${paint('textLink', String(i + 1), true)}  ${name(v)} (${LOGIN[v].plan})${!team.cfg.members[v].enabled ? ', switched off' : team.auth[v]?.installed ? '' : ', not installed yet'}${list.length > 1 && v === team.cfg.manager.vendor ? '  (recommended first: it manages the team)' : ''}`).join('\n')}\n${skip ? `  ${paint('textLink', String(skip), true)}  Skip, log in later` : 'trio needs at least one of these to work. You can add the others later.'}`);
    const x = await io.ask(`Type a number, 1 to ${last}: `);
    if (x === null && needed) { io.say('\nNo account yet. Start trio again when you want to log in.'); return; }
    if (x === null || x === String(skip)) { io.say('\nYou can log in later: type /login in trio.'); return; }
    const v = /^\d+$/.test(x) ? list[Number(x) - 1] : undefined;
    if (!v) { io.say(needed && /^s(kip)?$/.test(x) ? 'The first account cannot be skipped. After it, you can skip the others.' : `Please type a number from 1 to ${last}.`); continue; }
    if (!team.cfg.members[v].enabled) { team.cfg.members[v].enabled = true; io.say(`${NAMES[v]} is switched on again.`); await team.refreshAuth(v); if (ready(team, v)) { io.say(`  ${readyText(team, v)}`); continue; } }
    await one(team, io, v);
    if (ready(team, v)) word = 'next';
  }
  if (VENDORS.some((v) => ready(team, v))) io.say('\nAll your accounts are ready. To use a different one, type /login claude, /login gpt or /login gemini.');
}

async function one(team: Team, io: SignInIo, v: Vendor): Promise<void> {
  if (!team.auth[v]?.installed) {
    io.say(`\n${NAMES[v]} is not installed. The official install command is:\n  ${LOGIN[v].install}`);
    const x = await io.ask('Run it now? [Y/n, or "off" if you do not use this AI] ');
    if (x === 'off') { team.cfg.members[v].enabled = false; io.say(`${NAMES[v]} is switched off. "/use ${v} on" brings it back.`); return; }
    if (no(x)) return;
    await io.install(v);
    io.say('Checking. The first start can take up to a minute...');
    await team.refreshAuth(v);
    if (!team.auth[v]?.installed) { io.say(`Still not found. Close this terminal, open a new one and run: trio login ${v}`); return; }
    if (ready(team, v)) { io.say(readyText(team, v)); return; }
  } else if (team.auth[v]?.noAnswer) {
    // Nobody knows yet if you are signed in. Look again before sending you to the browser for nothing.
    io.say(`${NAMES[v]} did not answer the last check. Checking again...`);
    await team.refreshAuth(v);
    if (ready(team, v)) { io.say(readyText(team, v)); return; }
  } else if (ready(team, v) && no(await io.ask(`${NAMES[v]} is already signed in. Sign in again? [Y/n] `))) return;
  const before = team.auth[v]?.problem;
  if (before) io.say(before);
  io.say(`\nOpening your browser to sign in to ${name(v)}. If it does not open, use the address shown below.`);
  team.resetAgent(v);
  await io.login(v, (team.cfg.commands[v] ?? [{ claude: 'claude', gpt: 'codex', gemini: 'agy' }[v]])[0]!);
  await team.refreshAuth(v);
  io.say(ready(team, v) ? readyText(team, v) : `${NAMES[v]} is not ready: ${team.auth[v]?.problem ?? 'sign-in was not finished'}. You can try again.`);
}

/** What signing out needs: the vendor's own logout command. It returns what went wrong, or nothing. */
export type LogOut = (v: Vendor, command: string[]) => Promise<string>;
export const signedIn = (team: Team): Vendor[] => VENDORS.filter((v) => team.auth[v]?.signedIn);
/** Signs one account out, and believes only a fresh look at it, not the command. Says in one line how it went. */
export async function signOut(team: Team, v: Vendor, logout: LogOut): Promise<{ ok: boolean; text: string }> {
  if (!team.auth[v]?.installed) return { ok: true, text: `${NAMES[v]} is not installed, so there is nothing to sign out.` };
  if (!team.auth[v]?.signedIn && !team.auth[v]?.noAnswer) return { ok: true, text: `${NAMES[v]} is already signed out.` };
  const program = { claude: 'claude', gpt: 'codex', gemini: 'agy' }[v];
  team.resetAgent(v);
  const said = await logout(v, team.cfg.commands[v] ?? [program]);
  await team.refreshAuth(v);
  const a = team.auth[v];
  if (a?.signedIn || a?.noAnswer) return { ok: false, text: `${NAMES[v]} is ${a.signedIn ? 'still signed in' : 'not answering, so trio cannot tell if it is signed out'}.${said ? ` It said: ${said.slice(0, 300)}` : ''} You can do it yourself: ${[program, ...LOGIN[v].out].join(' ')}` };
  return { ok: true, text: `${NAMES[v]} is signed out, also for the ${program} program itself on this computer. /login ${v} signs in again.` };
}
/** "trio logout": pick one account or all of them. */
export async function logOutMenu(team: Team, io: Pick<SignInIo, 'ask' | 'say'> & { logout: LogOut }, which?: Vendor | 'all'): Promise<boolean> {
  await team.refreshAuth();
  let go: Vendor[] = which === 'all' ? signedIn(team) : which ? [which] : [];
  if (!which || which === 'all') {
    const list = signedIn(team);
    if (!list.length) { io.say('No account is signed in.'); return true; }
    if (!which) {
      const all = list.length > 1 ? list.length + 1 : 0, stop = list.length + (all ? 2 : 1);
      io.say(`\nWhich account do you want to sign out?\n${list.map((v, i) => `  ${paint('textLink', String(i + 1), true)}  ${name(v)}`).join('\n')}${all ? `\n  ${paint('textLink', String(all), true)}  All of them` : ''}\n  ${paint('textLink', String(stop), true)}  Nobody, stay signed in`);
      const x = await io.ask(`Type a number, 1 to ${stop}: `), n = /^\d+$/.test(x ?? '') ? Number(x) : 0;
      go = n && n === all ? list : list[n - 1] ? [list[n - 1]!] : [];
      if (!go.length) { io.say('Nothing was changed.'); return true; }
    }
  }
  let ok = true;
  for (const v of go) { const r = await signOut(team, v, io.logout); io.say(r.text); ok &&= r.ok; }
  return ok;
}
