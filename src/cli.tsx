#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { login, logout } from './agents/login.js';
import { install, type Problems } from './agents/programs.js';
import { loadConfig } from './core/config.js';
import { Git } from './core/git.js';
import { History, describe, transcript, when } from './core/history.js';
import { killAll } from './core/proc.js';
import { MODES, MODE_HELP, NAMES, VENDORS, type Host, type Mode, type TrioEvent, type Vendor } from './core/types.js';
import { VERSION, versions } from './core/version.js';
import { Team } from './engine/team.js';
import { plain as words, recolour } from './ui/ansi.js';
import { findTheme } from './ui/background.js';
import { logOutMenu, signIn } from './ui/signin.js';
import { Store } from './ui/store.js';
import { took } from './ui/theme.js';
import { REAL, updateAll } from './ui/update.js';
import { allUsage } from './ui/usage.js';

const HELP = `trio: Claude, GPT and Gemini as one coding team, on your own subscriptions

  trio                      open in this folder
  trio login [ai]           pick an account to log in to, or name one (claude, gpt, gemini)
  trio logout [ai | all]    sign out of one account, or of all of them
  trio update [ai]          newest Claude, GPT and Gemini programs with their new models, and newest trio
  trio usage [ai]           how much of each plan is used
  trio -c                   open and continue the last chat
  trio history [n | words]  list saved chats, print one, or search them
  trio status               show what is installed and signed in
  trio version              versions of trio and the three AI programs
  trio run "task"           whole team without the screen, prints as it goes
      --solo                one builder and one reviewer instead of the whole team
      --yes                 approve the plan and the project checks
      --merge               commit the result to your branch at the end, without a push
  Options: --mode ${MODES.filter((m) => m !== 'yolo').join('|')}   --yolo (nothing asks; only for throwaway folders)
`;

/** null when the input has ended, so a question can never be asked forever. */
async function ask(q: string): Promise<string | null> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.once('SIGINT', () => { killAll(); process.exit(130); });
  const ended = new Promise<null>((ok) => rl.once('close', () => ok(null)));
  try { return (await Promise.race([rl.question(q).catch(() => null), ended]))?.trim().toLowerCase() ?? null; }
  finally {
    rl.close(); process.stdin.pause();
    // The keyboard is only released a moment later. Without this wait the main screen gets no keys,
    // and a vendor's sign-in would have to share them with us.
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Shows that something slow is still going on, and lets Ctrl+C stop it with everything it started. */
async function waiting<T>(work: () => Promise<T>): Promise<T> {
  const since = Date.now(), stop = (): void => { killAll(); process.exit(130); }, tty = process.stdout.isTTY;
  const clock = tty ? setInterval(() => process.stdout.write(`\r  ${took(Date.now() - since)} `), 1000) : undefined;
  process.once('SIGINT', stop);
  try { return await work(); } finally { process.off('SIGINT', stop); clearInterval(clock); if (tty) process.stdout.write('\r\x1b[K'); }
}
const get = (list: Vendor[]): Promise<Problems> => waiting(() => install(list));
const wizard = (team: Team, only?: Vendor): Promise<boolean> => signIn(team, { ask, say: (t) => console.log(t), install: get, login }, only);

/** No screen: for scripts, and for a quick check that everything works. */
class PlainHost implements Host {
  constructor(private yes: boolean) {}
  async approve(): Promise<{ allow: boolean; message: string }> { return { allow: false, message: 'Nobody is here to approve this. Find another way, or leave it out and say so.' }; }
  async choose(q: string, c: { key: string; label: string }[], body?: string): Promise<string> {
    if (body) console.log(recolour(body));
    // Nobody is here to say yes to a commit, but the work itself is wanted.
    if (c.some((x) => x.key === 'f')) return 'f';
    if (c.some((x) => x.key === 'n' && /do nothing$/.test(x.label))) return 'n';
    if (q.includes('still not accepted')) return 's';
    if (this.yes) return c[0]!.key;
    throw new Error(`Needs your answer: ${q}\nAdd --yes to accept, or open trio.`);
  }
  async text(q: string): Promise<string> { throw new Error(`Needs your answer: ${q}\nOpen trio and use /resume.`); }
}
function plain(e: TrioEvent): void {
  if (e.t === 'phase') console.log(`\n== ${e.title}${e.detail ? ` (${e.detail})` : ''}`);
  else if (e.t === 'msg') console.log(`\n[${e.who === 'trio' ? 'TRIO' : `${NAMES[e.who as Vendor]}${e.role ? ` ${e.role}` : ''}`}]\n${recolour(e.text)}`);
  else if (e.t === 'notice') console.log(`${{ info: '-', ok: 'OK', warn: '!', error: 'ERROR' }[e.level]} ${recolour(e.text)}`);
}

async function main(): Promise<number> {
  const { values: o, positionals: pos } = parseArgs({ allowPositionals: true, options: { mode: { type: 'string' }, yolo: { type: 'boolean' }, yes: { type: 'boolean' }, merge: { type: 'boolean' }, solo: { type: 'boolean' }, continue: { type: 'boolean', short: 'c' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
  if (o.help) { console.log(HELP); return 0; }
  if (o.version) { console.log(`trio ${VERSION}`); return 0; }
  const cfg = loadConfig();
  if (o.mode && !(MODES as readonly string[]).includes(o.mode)) { console.error(`Modes: ${MODES.map((m) => `${m} (${MODE_HELP[m]})`).join(', ')}`); return 2; }
  if (o.mode === 'yolo' && !o.yolo) { console.error('Use --yolo for that.'); return 2; }
  const mode = (o.yolo ? 'yolo' : o.mode ?? cfg.mode) as Mode;
  const root = (await Git.find(process.cwd()))?.root ?? realpathSync(process.cwd());
  const [cmd, ...rest] = pos;

  if (cmd === 'version') { console.log((await versions(cfg)).join('\n')); return 0; }

  if (cmd === 'history') {
    const list = History.list(root), arg = rest.join(' ').trim();
    if (!list.length) { console.log('No saved chats for this project yet.'); return 0; }
    if (/^\d+$/.test(arg)) {
      const c = list[Number(arg) - 1];
      if (!c) { console.error(`There are ${list.length} saved chats. Choose 1 to ${list.length}.`); return 2; }
      await findTheme(cfg.theme); console.log(recolour(transcript(History.read(root, c.id).entries))); return 0;
    }
    if (arg) { const hits = History.find(root, arg, 40); console.log(hits.length ? hits.map((h) => `${h.n} · ${when(h.chat.lastAt)} · ${h.who}: …${words(h.snippet)}…`).join('\n') : `Nothing mentions "${arg}".`); return 0; }
    list.forEach((c, i) => console.log(describe(c, i + 1)));
    console.log(`\nSaved in ${History.dir(root)}`);
    return 0;
  }

  if (cmd === 'run') {
    const goal = rest.join(' ').trim();
    if (!goal) { console.error('Write the task: trio run "add a login page"'); return 2; }
    const team = new Team(cfg, root, new PlainHost(Boolean(o.yes || o.yolo)), mode); if (o.merge) team.atEnd = { push: false, main: false };
    let bad = false;
    await findTheme(cfg.theme);
    const saved = new History(root);
    saved.add({ t: 'msg', who: 'you', text: `${o.solo ? '/solo' : '/team'} ${goal}` });
    team.on('event', (e: TrioEvent) => { if (e.t === 'notice' && e.level === 'error') bad = true; saved.add(e); plain(e); });
    process.on('SIGINT', () => team.stop());
    await team.refreshAuth();
    await team.start(() => (o.solo ? team.solo(goal) : team.team(goal)));
    team.dispose();
    return bad ? 1 : 0;
  }

  const store = new Store();
  const team = new Team(cfg, root, store, mode);
  if (cmd === 'login') { const v = VENDORS.find((x) => x === rest[0]); if (rest[0] && !v) { console.error('Choose claude, gpt or gemini.'); return 2; } await findTheme(cfg.theme); const ok = await wizard(team, v); team.dispose(); return ok ? 0 : 1; }
  if (cmd === 'update') {
    const v = VENDORS.find((x) => x === rest[0]); if (rest[0] && !v) { console.error('Choose claude, gpt or gemini, or none of them for everything.'); return 2; }
    console.log('Looking for the newest versions. This can take a few minutes...');
    await team.refreshAuth(v);
    const ok = await waiting(() => updateAll(team, { ...REAL, say: (_, t) => console.log(`${process.stdout.isTTY ? '\r\x1b[K' : ''}${t}`) }, v));
    team.dispose(); return ok ? 0 : 1;
  }
  if (cmd === 'logout' || cmd === 'usage') {
    const v = VENDORS.find((x) => x === rest[0]), all = cmd === 'logout' && rest[0] === 'all';
    if (rest[0] && !v && !all) { console.error(`Choose claude, gpt${cmd === 'logout' ? ', gemini or all' : ' or gemini'}.`); return 2; }
    await findTheme(cfg.theme);
    let ok = true;
    if (cmd === 'logout') ok = await logOutMenu(team, { ask, say: (t) => console.log(t), logout }, all ? 'all' : v);
    else { await team.refreshAuth(v); await allUsage(team, (t) => console.log(recolour(t.replaceAll('**', ''))), v); }
    team.dispose(); return ok ? 0 : 1;
  }
  if (cmd === 'status') {
    await team.refreshAuth();
    for (const v of VENDORS) { const a = team.auth[v]; console.log(`${NAMES[v].padEnd(8)}${!cfg.members[v].enabled ? 'off' : !a?.installed ? 'not installed' : a.noAnswer ? 'no answer, try again' : !a.signedIn ? 'signed out' : a.subscription ? `ready${a.plan ? ` (${a.plan})` : ''}` : a.problem ?? 'not on a subscription'}${a?.version ? `  ${a.version}` : ''}`); }
    team.dispose(); return 0;
  }
  if (cmd) { console.error(`There is no command "${cmd}".\n\n${HELP}`); return 2; }
  if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error('trio needs a real terminal. Use: trio run "task"'); return 2; }

  // The screen loads while the terminal is asked for its background colour. A failure is reported below, where it is needed.
  const loading = import('./ui/load.js').then(() => import('./ui/screen.js'));
  loading.catch(() => undefined);
  await findTheme(cfg.theme);
  if (!cfg.onboarded) { console.log('\nWelcome to trio. First, log in to at least one of your own Claude, GPT or Gemini accounts. With all three you get the whole team.\ntrio never sees your passwords; each login happens on the official page in your browser.'); if (!(await wizard(team))) { team.dispose(); return 1; } }
  const { screen } = await loading;
  await screen({ team, store, root, yolo: Boolean(o.yolo), continueLast: Boolean(o.continue), login: async (v) => { await wizard(team, v); } });
  store.cancelAll(); team.dispose();
  return 0;
}

main().then((c) => { killAll(); process.exit(c); }, (e: Error) => { console.error(`trio stopped: ${e.message}`); killAll(); process.exit(1); });
