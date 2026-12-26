import { LOGIN } from '../agents/login.js';
import { saveConfig } from '../core/config.js';
import { NAMES, VENDORS, type Vendor } from '../core/types.js';
import type { Team } from '../engine/team.js';
import { ACCENT, COLOR, paint } from './theme.js';

/** What signing in needs from the terminal, so a test can stand in for it. */
export interface SignInIo {
  /** The typed answer in small letters, or null when nobody can type any more. */
  ask: (q: string) => Promise<string | null>;
  say: (text: string) => void;
  install: (v: Vendor) => Promise<unknown>;
  login: (v: Vendor, cmd: string) => Promise<unknown>;
}

const name = (v: Vendor): string => paint(COLOR[v], NAMES[v]);
const ready = (team: Team, v: Vendor): boolean => Boolean(team.auth[v]?.signedIn && team.auth[v]?.subscription);
const readyText = (team: Team, v: Vendor): string => { const plan = team.auth[v]?.plan; return `${name(v)} is ready${plan ? `, ${plan} plan` : ''}.`; };
const no = (x: string | null): boolean => x === null || x === 'n' || x === 'no';

/**
 * Pick an account, sign in to it in the browser, then pick from the ones that are left. The last number always skips.
 * With "only", that one account and no menu. Every sign-in runs in the vendor's own program and page.
 */
export async function signIn(team: Team, io: SignInIo, only?: Vendor): Promise<void> {
  if (only) {
    if (!team.cfg.members[only].enabled) { team.cfg.members[only].enabled = true; io.say(`${NAMES[only]} was switched off. It is on again.`); }
    await team.refreshAuth(only);
    await one(team, io, only);
  } else await menu(team, io);
  team.cfg.onboarded = true; saveConfig(team.cfg);
}

async function menu(team: Team, io: SignInIo): Promise<void> {
  io.say('\nChecking your accounts...');
  await team.refreshAuth();
  const left = (): Vendor[] => VENDORS.filter((v) => team.cfg.members[v].enabled && !ready(team, v));
  const done = VENDORS.filter((v) => team.cfg.members[v].enabled && ready(team, v));
  for (const v of done) io.say(`  ${readyText(team, v)}`);
  let word = done.length ? 'next' : 'first';
  for (let list = left(); list.length; list = left()) {
    const skip = list.length + 1;
    io.say(`\nWhich account do you want to log in to ${word}?\n${list.map((v, i) => `  ${paint(ACCENT, String(i + 1))}  ${name(v)} (${LOGIN[v].plan})${team.auth[v]?.installed ? '' : ', not installed yet'}`).join('\n')}\n  ${paint(ACCENT, String(skip))}  Skip, log in later`);
    const x = await io.ask(`Type a number, 1 to ${skip}: `);
    if (x === null || x === String(skip)) { io.say('\nYou can log in later: type /login in trio.'); return; }
    const v = /^\d+$/.test(x) ? list[Number(x) - 1] : undefined;
    if (!v) { io.say(`Please type a number from 1 to ${skip}.`); continue; }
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
  } else if (ready(team, v) && no(await io.ask(`${NAMES[v]} is already signed in. Sign in again? [Y/n] `))) return;
  const before = team.auth[v]?.problem;
  if (before) io.say(before);
  io.say(`\nOpening your browser to sign in to ${name(v)}. If it does not open, use the address shown below.`);
  team.resetAgent(v);
  await io.login(v, (team.cfg.commands[v] ?? [{ claude: 'claude', gpt: 'codex', gemini: 'agy' }[v]])[0]!);
  await team.refreshAuth(v);
  io.say(ready(team, v) ? readyText(team, v) : `${NAMES[v]} is not ready: ${team.auth[v]?.problem ?? 'sign-in was not finished'}. You can try again.`);
}
