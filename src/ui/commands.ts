import { resolve } from 'node:path';
import { logout } from '../agents/login.js';
import { DEFAULTS, saveConfig, saveProject } from '../core/config.js';
import { always } from '../core/gate.js';
import { describe, when, type ChatInfo } from '../core/history.js';
import { run } from '../core/proc.js';
import { MODES, MODE_HELP, NAMES, VENDORS, type Choice, type Mode, type ModelInfo, type Seat, type Vendor } from '../core/types.js';
import { versions } from '../core/version.js';
import { blame, type Team } from '../engine/team.js';
import { applyTheme } from './background.js';
import { signedIn, signOut } from './signin.js';
import { inWords, type Store } from './store.js';
import { REAL, updateAll } from './update.js';
import { allUsage, resets } from './usage.js';

export interface Ctx {
  team: Team; store: Store; yolo: boolean;
  leave: (r: { why: 'exit' } | { why: 'login'; vendor?: Vendor }) => void; clear: () => void;
  /** Answers to your own commands: shown, but not part of the saved chat. */
  say: (text: string) => void; note: (level: 'info' | 'ok' | 'warn' | 'error', text: string) => void;
  chats: { list: () => ChatInfo[]; open: (id: string) => void; fresh: () => void; find: (text: string) => { n: number; who: string; snippet: string; chat: ChatInfo }[]; where: string };
}
interface Command { name: string; args?: string; help: string; /** can run while the team works */ live?: boolean; /** what Tab can fill in next, after the words that are already there */ fill?: (before: string[], team: Team | undefined) => readonly string[]; run: (c: Ctx, a: string) => Promise<void> | void }

const vendorOf = (s: string | undefined): Vendor | undefined => {
  const x = (s ?? '').toLowerCase();
  return ({ claude: 'claude', anthropic: 'claude', gpt: 'gpt', chatgpt: 'gpt', codex: 'gpt', openai: 'gpt', gemini: 'gemini', google: 'gemini', agy: 'gemini', antigravity: 'gemini' } as Record<string, Vendor>)[x];
};
const ruleText = (key: string): string => (/^(cmd|exact):/.test(key) ? key.replace(/^\w+:/, '').replace(/\s+/g, ' ').slice(0, 120) : always(key));
/** A settings menu: returns the place of what you chose. Esc closes it without changing anything. */
const menu = async (c: Ctx, q: string, list: (string | Omit<Choice, 'key'>)[]): Promise<number> => Number(await c.store.menu(q, list.map((x, i) => ({ key: String(i + 1), ...(typeof x === 'string' ? { label: x } : x) })))) - 1;

/** Pick AI, model and effort from the live list of what your account really offers. "current" is what is set today, for that AI if one is given. */
async function pickSeat(c: Ctx, what: string, args: string, current: (v?: Vendor) => Seat | null, best?: Vendor): Promise<Seat | null> {
  const w = args.split(/\s+/).filter(Boolean), said = w.shift();
  let vendor = vendorOf(said);
  if (said && !vendor) { c.note('error', `"${said}" is not one of the three. Start with claude, gpt or gemini, for example: claude opus high`); return null; }
  if (!vendor) {
    const ok = VENDORS.filter((v) => c.team.cfg.members[v].enabled);
    vendor = ok[await menu(c, `Who should be the ${what}?`, ok.map((v) => ({ label: NAMES[v] + (c.team.available().includes(v) ? '' : ' (not ready)'), now: current()?.vendor === v, best: best === v && c.team.available().includes(v) })))]!;
  }
  const now = current(vendor);
  let list: ModelInfo[] = [];
  try { list = await c.team.models(vendor); } catch (e) { c.note('warn', `Could not read the model list from ${NAMES[vendor]}: ${(e as Error).message}`); }
  let model = w[0], effort = w[1];
  // Without a list there is nothing to choose from. What you set before must survive that.
  if (!model && !list.length && now) { c.note('info', `Nothing was changed. Still set: ${c.team.seat(now)}. Try again later, or type the model yourself: /${what === 'one to change' ? 'model' : what} ${vendor} <model>`); return null; }
  if (!model && list.length) {
    const real = list.filter((m) => m.id !== 'default'), today = c.team.modelName(vendor);
    const i = await menu(c, `Which ${NAMES[vendor]} model?`, [{ label: `Let the manager decide  the best one for each task${today ? `, otherwise ${today}` : ''}`, now: Boolean(now && !now.model), best: true }, ...real.map((m) => ({ label: `${m.name}${m.note ? `  ${m.note}` : ''}`, now: m.id === now?.model }))]);
    model = i > 0 ? real[i - 1]!.id : undefined;
  } else if (model && list.length) {
    const hit = list.find((m) => m.id.toLowerCase() === model!.toLowerCase() || m.name.toLowerCase() === model!.toLowerCase());
    if (!hit) { c.note('error', `${NAMES[vendor]} has no model "${model}". It offers: ${list.map((m) => m.id).join(', ')}`); return null; }
    model = hit.id;
  }
  if (model && !list.length) { c.note('warn', `Could not check that ${NAMES[vendor]} offers "${model}". If it does not, the first turn will say so.`); effort ??= now?.effort; }
  const efforts = (list.find((m) => m.id === model) ?? list.find((m) => m.isDefault) ?? list[0])?.efforts ?? [];
  if (!effort && efforts.length) {
    const i = await menu(c, 'How hard should it think?', [{ label: 'Its default', now: Boolean(now && !now.effort), best: true }, ...efforts.map((x) => ({ label: x, now: x === now?.effort }))]);
    effort = i > 0 ? efforts[i - 1] : undefined;
  } else if (effort && efforts.length && !efforts.includes(effort.toLowerCase())) { c.note('error', `That model offers these efforts: ${efforts.join(', ')}`); return null; }
  return { vendor, ...(model ? { model } : {}), ...(effort ? { effort: effort.toLowerCase() } : {}) };
}

const ais = (before: string[]): readonly string[] => (before.length ? [] : VENDORS);
const seats = (before: string[], team: Team | undefined): readonly string[] => { const v = vendorOf(before[0]); return !before.length ? VENDORS : !v || !team ? [] : before.length === 1 ? team.modelIds(v) : before.length === 2 ? team.effortsOf(v, before[1]!) : []; };
const first = (...words: string[]) => (before: string[]): readonly string[] => (before.length ? [] : words);
/** TRIO thinks along by itself, or only when you ask it something. */
export const thinks = (t: Team): string => `TRIO thinks along: ${t.cfg.trio ? 'on (/use trio off saves that part of your plan)' : 'only when you ask with @trio (/use trio on)'}`;
export const COMMANDS: Command[] = [
  { name: 'team', args: '<task>', help: 'whole team: ideas, review, plan, build', run: (c, a) => (a ? c.team.start(() => c.team.team(a)) : c.note('info', 'Write the task after /team.')) },
  { name: 'solo', args: '<task>', help: 'one AI builds, another reviews', run: (c, a) => (a ? c.team.start(() => c.team.solo(a)) : c.note('info', 'Write the task after /solo.')) },
  { name: 'ask', args: '<question>', help: 'get three separate opinions, nothing is changed', run: (c, a) => (a ? c.team.start(() => c.team.askAll(a)) : c.note('info', 'Write the question after /ask.')) },
  { name: 'btw', args: '<question>', help: 'ask TRIO something on the side; the team goes on working and the chat stays as it is', live: true, run: async (c, a) => {
    const q = a.trim(); if (!q) { c.note('info', 'Example: /btw what does the cart use for prices?'); return; }
    c.store.add({ t: 'msg', who: 'trio', role: 'trio', text: await c.team.btw(q) }, false); } },
  { name: 'manager', args: '[ai] [model] [effort]', help: 'choose who manages', live: true, fill: seats, run: async (c, a) => { const s = await pickSeat(c, 'manager', a, (v) => (!v || c.team.cfg.manager.vendor === v ? c.team.cfg.manager : null), DEFAULTS.manager.vendor); if (s) { c.team.cfg.manager = s; saveConfig(c.team.cfg); c.note('ok', `Manager: ${c.team.seat(s)}`); } } },
  { name: 'advisor', args: '[ai|off] [model] [effort]', help: 'choose who advises, or off', live: true, fill: (b, t) => (b.length ? seats(b, t) : [...VENDORS, 'off']), run: async (c, a) => {
    if (/^(off|none)$/i.test(a.trim())) { c.team.cfg.advisor = null; saveConfig(c.team.cfg); c.note('ok', 'No advisor.'); return; }
    // Another company's model sees what the manager's own model would also miss.
    const s = await pickSeat(c, 'advisor', a, (v) => (!v || c.team.cfg.advisor?.vendor === v ? c.team.cfg.advisor : null), c.team.available().find((v) => v !== c.team.cfg.manager.vendor)); if (s) { c.team.cfg.advisor = s; saveConfig(c.team.cfg); c.note('ok', `Advisor: ${c.team.seat(s)}`); } } },
  { name: 'model', args: '[ai] [model] [effort]', help: 'model and effort an AI uses when it builds or reviews', live: true, fill: seats, run: async (c, a) => {
    const s = await pickSeat(c, 'one to change', a, (v) => { if (!v) return null; const { model, effort } = c.team.cfg.members[v]; return { vendor: v, ...(model ? { model } : {}), ...(effort ? { effort } : {}) }; }); if (!s) return;
    c.team.cfg.members[s.vendor] = { enabled: c.team.cfg.members[s.vendor].enabled, ...(s.model ? { model: s.model } : {}), ...(s.effort ? { effort: s.effort } : {}) };
    saveConfig(c.team.cfg); c.note('ok', `${NAMES[s.vendor]} now builds with: ${[c.team.modelName(s.vendor, s.model) || 'its default model', s.effort ?? 'default effort'].join(', ')}. Saved for next time.`); } },
  { name: 'mode', args: '[plan|ask|edits|auto]', help: 'what needs your approval (Shift+Tab switches)', live: true, fill: first('plan', 'ask', 'edits', 'auto'), run: async (c, a) => {
    let m = a.trim().toLowerCase() as Mode;
    const open = MODES.filter((x) => x !== 'yolo' || c.yolo);
    if (!m) m = open[await menu(c, 'Which mode?', open.map((x) => ({ label: `${x}: ${MODE_HELP[x]}`, now: x === c.team.gate.mode, best: x === DEFAULTS.mode })))]!;
    if (!open.includes(m)) { c.note('error', m === 'yolo' ? 'Start trio with --yolo to unlock this mode.' : `Modes: ${open.join(', ')}`); return; }
    c.team.setMode(m); c.note('ok', `${m}: ${MODE_HELP[m]}`); } },
  { name: 'theme', args: '[auto|dark|light]', help: 'colours for a dark or a light terminal', live: true, fill: first('auto', 'dark', 'light'), run: async (c, a) => {
    const all = ['auto', 'dark', 'light'] as const, about = { auto: 'ask the terminal', dark: 'for a dark background', light: 'for a white background' };
    const t = a.trim().toLowerCase() || all[await menu(c, 'Which colours?', all.map((x) => ({ label: `${x}: ${about[x]}`, now: x === c.team.cfg.theme, best: x === DEFAULTS.theme })))]!, m = all.find((x) => x === t);
    if (!m) { c.note('error', `Themes: ${all.join(', ')}`); return; }
    c.team.cfg.theme = m; saveConfig(c.team.cfg); const now = applyTheme(m);
    c.note('ok', `Theme: ${m}${m === 'auto' ? ` (${now})` : ''}. What is already on screen keeps its colours.`); } },
  { name: 'tasks', help: 'who is doing what', live: true, run: (c) => { const r = c.team.run; if (!r?.plan) { c.note('info', 'No plan yet.'); return; } c.say(c.team.planText(r) + `\n\n${r.tasks.map((t) => `- ${t.id}: ${t.status}${t.note ? ` (${t.note})` : ''}`).join('\n')}`); } },
  { name: 'assign', args: '<T1> <ai>', help: 'give a waiting task to another AI', live: true, fill: (b, t) => (!b.length ? t?.run?.tasks.filter((x) => x.status === 'waiting').map((x) => x.id) ?? [] : b.length === 1 ? VENDORS : []), run: (c, a) => { const [id, v] = a.split(/\s+/); const w = vendorOf(v); if (!id || !w) { c.note('info', 'Example: /assign T2 gemini'); return; } c.team.assign(id.toUpperCase(), w); } },
  { name: 'resume', args: '[number]', help: 'continue the last team run, or the one you name', run: (c, a) => c.team.start(() => c.team.resume(a)) },
  { name: 'stop', help: 'stop everyone (or press Esc twice)', live: true, run: (c) => { c.store.cancelAll(); c.team.stop(); } },
  { name: 'diff', help: 'what the team changed', live: true, run: async (c) => c.store.add({ t: 'raw', text: await c.team.diff() }) },
  { name: 'finish', args: '[number]', help: 'what to do with finished work that waits, also from an earlier run', fill: (b, t) => (b.length ? [] : t?.waiting().map((r) => r.id) ?? []), run: (c, a) => c.team.start(() => c.team.reopen(a)) },
  { name: 'merge', help: 'only bring the result into your branch, with a merge commit', run: (c) => c.team.start(() => c.team.merge()) },
  { name: 'undo', help: 'take the last work of the team back out', run: (c) => c.team.start(() => c.team.undo()) },
  { name: 'discard', help: 'throw the result away', run: async (c) => { if (await c.store.menu('Throw away everything the team did in this run? This cannot be undone.', [{ key: 'n', label: 'No, keep it', best: true }, { key: 'y', label: 'Yes, throw it away' }]) === 'y') await c.team.start(() => c.team.discard()); } },
  { name: 'status', help: 'sign-in, models and settings', live: true, run: async (c) => {
    await c.team.refreshAuth();
    const lines = VENDORS.map((v) => {
      const a = c.team.auth[v], m = c.team.cfg.members[v], rest = c.team.restingUntil(v), bad = c.team.problem(v);
      if (!m.enabled) return `- **${NAMES[v]}**: switched off`;
      if (!a?.installed) return `- **${NAMES[v]}**: not installed, run /login ${v}`;
      if (a.noAnswer) return `- **${NAMES[v]}**: its program gave no answer. Your computer may be very busy; /status tries again`;
      if (!a.signedIn) return `- **${NAMES[v]}**: signed out, run /login ${v}${a.problem ? ` (${a.problem})` : ''}`;
      return `- **${NAMES[v]}** ${a.version ?? ''}: ${a.subscription ? `signed in${a.plan ? `, ${a.plan} plan` : ''}` : a.problem}${rest ? `, resting${resets(rest)}` : ''}\n  builds with ${c.team.modelName(v, m.model) || 'its default model'}${m.effort ? ` · ${m.effort}` : ''}${bad && !rest && a.subscription ? `\n  ${bad}` : ''}`;
    });
    const p = c.team.project;
    c.say(`${lines.join('\n')}\n\nManager: ${c.team.seat(c.team.cfg.manager)}\nAdvisor: ${c.team.cfg.advisor ? c.team.seat(c.team.cfg.advisor) : 'off'}\n${thinks(c.team)}\nPlan limits: /usage\nMode: ${c.team.gate.mode}, council: ${c.team.cfg.council}\nPrepare: ${p.setup ?? 'nothing'}\nChecks: ${p.checks.join(', ') || 'none'}\nSaved chats: ${c.chats.list().length} (/history)${c.team.gate.rules.length ? `\nRuns without asking: ${c.team.gate.rules.map(ruleText).join(', ')} (/allow)` : ''}`); } },
  { name: 'version', help: 'versions of trio and the three AI programs', live: true, run: async (c) => c.say((await versions(c.team.cfg, Object.fromEntries(VENDORS.map((v) => [v, c.team.auth[v]?.version])))).map((l) => `- ${l.replace(/\s+/, ' ')}`).join('\n')) },
  { name: 'update', args: '[ai]', help: 'get the newest Claude, GPT and Gemini programs with their new models, and the newest trio', fill: ais, run: async (c, a) => {
    const v = vendorOf(a.trim()); if (a.trim() && !v) { c.note('info', 'Example: /update gpt, or /update for everything'); return; }
    // Nobody may start working with a program that is just being replaced.
    await c.team.start(async () => { c.note('info', `Looking for the newest version of ${v ? NAMES[v] : 'everything'}. This can take a few minutes...`); await updateAll(c.team, { ...REAL, say: c.note }, v); }); void c.team.learnModels(); } },
  { name: 'scores', help: 'how each AI really did on past tasks', live: true, run: (c) => { const r = c.team.scores.rows(); c.say(r.length ? r.map((x) => `- **${NAMES[x.vendor]}** ${x.kind}: ${x.r.firstPass} of ${x.r.tasks} accepted first time, ${x.r.rework} rework rounds, ${x.r.failed} not accepted`).join('\n') : 'No finished tasks yet. Everyone starts equal.'); } },
  { name: 'login', args: '[ai]', help: 'pick an account to log in to, or name one', fill: ais, run: (c, a) => { if (c.team.busy) { c.note('warn', '/stop first, then sign in.'); return; } const v = vendorOf(a.trim()); c.leave({ why: 'login', ...(v ? { vendor: v } : {}) }); } },
  { name: 'logout', args: '[ai|all]', help: 'sign out of one account, or of all of them', fill: (b) => (b.length ? [] : [...VENDORS, 'all']), run: async (c, a) => {
    const w = a.trim().toLowerCase(), v = vendorOf(w), there = signedIn(c.team);
    if (w && w !== 'all' && !v) { c.note('info', 'Example: /logout gemini, or /logout all'); return; }
    let go = v ? [v] : there;
    if (!v && !there.length) { c.note('info', 'No account is signed in.'); return; }
    if (!w) {
      const i = await menu(c, 'Which account do you want to sign out?', [{ label: 'Nobody, stay signed in' }, ...there.map((x) => NAMES[x]), ...(there.length > 1 ? ['All of them'] : [])]);
      if (!i) { c.note('info', 'Nothing was changed.'); return; }
      go = there[i - 1] ? [there[i - 1]!] : there;
    }
    // Nobody may start working with an account that is just being signed out.
    await c.team.start(async () => { for (const x of go) { const r = await signOut(c.team, x, logout); c.note(r.ok ? 'ok' : 'error', r.text); } }); } },
  { name: 'usage', args: '[ai]', help: 'how much of each plan is used, and when it resets', live: true, fill: ais, run: async (c, a) => {
    const v = vendorOf(a.trim()); if (a.trim() && !v) { c.note('info', 'Example: /usage gpt, or /usage for all three'); return; }
    await allUsage(c.team, c.say, v); } },
  { name: 'use', args: '<ai> <on|off>', help: 'switch an AI on or off', fill: (b) => (!b.length ? [...VENDORS, 'trio'] : b.length === 1 ? ['on', 'off'] : []), run: async (c, a) => { const [n, s] = a.split(/\s+/); const v = vendorOf(n);
    if (/^trio$/i.test(n ?? '') && /^(on|off)$/i.test(s ?? '')) { c.team.cfg.trio = /on/i.test(s!); saveConfig(c.team.cfg); c.note('ok', c.team.cfg.trio ? 'TRIO thinks along again.' : 'TRIO no longer thinks along by itself, which saves some of your plan. @trio still answers when you ask.'); return; } if (!v || !/^(on|off)$/i.test(s ?? '')) { c.note('info', 'Example: /use gemini off'); return; } c.team.cfg.members[v].enabled = /on/i.test(s!); saveConfig(c.team.cfg); await c.team.refreshAuth(v); c.note('ok', `${NAMES[v]} is ${s!.toLowerCase()}.`); } },
  { name: 'council', args: '<full|light>', help: 'light skips the idea review and saves quota', live: true, fill: first('full', 'light'), run: (c, a) => { const m = a.trim(); if (m !== 'full' && m !== 'light') { c.note('info', `Now: ${c.team.cfg.council}. Choose /council full or /council light.`); return; } c.team.cfg.council = m; saveConfig(c.team.cfg); c.note('ok', `Council: ${m}`); } },
  { name: 'checks', args: '[cmd; cmd]', help: 'commands that prove the project works', live: true, run: (c, a) => { if (a.trim()) { c.team.project.checks = a.split(';').map((x) => x.trim()).filter(Boolean); c.team.project.confirmed = true; saveProject(c.team.root, c.team.project); } c.note('ok', `Prepare: ${c.team.project.setup ?? 'nothing'}. Checks: ${c.team.project.checks.join('; ') || 'none'}`); } },
  { name: 'allow', args: '[command]', help: "what runs without asking: add a command, or take one back", live: true, run: async (c, a) => {
    const g = c.team.gate, cmd = a.trim();
    if (cmd) { if (g.allowAlways(cmd)) c.note('ok', `Always allowed in this project: ${cmd}. Risky commands still ask. /allow alone takes it back.`); else c.note('warn', `"${cmd}" can start anything, so it keeps asking. Name the exact command, for example /allow npm run lint.`); return; }
    const rules = g.rules; if (!rules.length) { c.note('info', 'Nothing yet. Example: /allow npm run'); return; }
    const k = await menu(c, 'These run without asking. Choose one to be asked about it again.', ['Keep them all', ...rules.map(ruleText)]) - 1;
    if (rules[k]) { g.forget(rules[k]); c.note('ok', `trio asks again about: ${ruleText(rules[k])}`); } } },
  { name: 'history', args: '[number | words]', help: 'saved chats: list, reopen one, or search', live: true, run: (c, a) => {
    const list = c.chats.list(), arg = a.trim();
    if (!list.length) { c.note('info', 'No saved chats for this project yet.'); return; }
    if (/^\d+$/.test(arg)) {
      const chat = list[Number(arg) - 1];
      if (!chat) { c.note('error', `There are ${list.length} saved chats. Choose 1 to ${list.length}.`); return; }
      if (c.team.busy) { c.note('warn', '/stop first, then reopen a chat.'); return; }
      c.chats.open(chat.id); return;
    }
    if (arg) {
      const hits = c.chats.find(arg);
      c.say(hits.length ? `${hits.map((h) => `- **${h.n}** · ${when(h.chat.lastAt)} · ${h.who}: …${h.snippet}…`).join('\n')}\n\nReopen one with /history and its number.` : `Nothing in the saved chats mentions "${arg}".`);
      return;
    }
    c.say(`${list.slice(0, 15).map((x, i) => `- ${describe(x, i + 1)}`).join('\n')}${list.length > 15 ? `\n- … ${list.length - 15} older` : ''}\n\n/history 2 reopens a chat, /history upi searches all of them.\nSaved in ${c.chats.where}`); } },
  { name: 'clear', help: 'clear the screen and start a new chat (the old one stays saved)', run: (c) => { c.team.forgetChats(); c.chats.fresh(); c.clear(); } },
  { name: 'help', help: 'all commands', live: true, run: (c) => c.say(`Just type what you want; the manager decides if it needs one AI or all three.\n\n${COMMANDS.map((x) => `- **/${x.name}**${x.args ? ` ${x.args}` : ''}: ${x.help}`).join('\n')}\n- **@claude**, **@gpt**, **@gemini** <message>: talk to one AI directly, in your real folder\n- **!** <command>: run a shell command yourself\n\nKeys: Shift+Tab mode · Esc talk about a question first, twice stop · Up/Down history · Tab complete · Ctrl+J new line · Ctrl+C twice quit\nWhile the team works, anything you type is passed on to them as a note.\nEvery chat is saved. Start with trio -c to continue the last one.`) },
  { name: 'exit', help: 'quit', live: true, run: (c) => c.leave({ why: 'exit' }) },
];

export async function submit(c: Ctx, line: string): Promise<void> {
  const text = line.trim();
  if (!text) return;
  try {
    if (text.startsWith('/')) {
      const [, name = '', args = ''] = /^\/(\S*)\s*([\s\S]*)$/.exec(text) ?? [];
      const cmd = COMMANDS.find((x) => x.name === name.toLowerCase()) ?? (name.toLowerCase() === 'quit' ? COMMANDS.at(-1) : undefined);
      if (!cmd) { c.note('error', `There is no /${name}. Type /help to see all commands.`); return; }
      if (c.team.busy && !cmd.live) { c.note('warn', `The team is working. /stop first, then /${cmd.name}.`); return; }
      await cmd.run(c, args); return;
    }
    if (text.startsWith('!')) { const r = await run(text.slice(1), [], { cwd: resolve(c.team.root), shell: true, ms: 10 * 60_000 }); c.store.add({ t: 'raw', text: `${r.out}${r.err}`.trimEnd() || `(finished with code ${r.code})` }); return; }
    const at = /^@(\w+)\s*([\s\S]*)$/.exec(text), v = at ? vendorOf(at[1]) : undefined, question = c.store.waiting;
    // TRIO itself, at any time. It uses the model of your advisor or manager, and never disturbs them at work.
    if (/^trio$/i.test(at?.[1] ?? '')) {
      const q = at![2]!.trim(); if (!q) { c.note('info', 'Example: @trio what is Gemini doing right now?'); return; }
      c.store.add({ t: 'msg', who: 'trio', role: 'trio', text: await c.team.btw(question ? `${q}\n\n(On screen a question waits for the user:\n${inWords(question)})` : q) }); return;
    }
    // You put a question aside: this is about it, and it goes on waiting for you.
    if (question) { await c.team.discuss(v ? at![2]! || 'What do you think?' : text, inWords(question), v); return; }
    if (v && !at![2]!.trim()) { c.note('info', `Write your message after @${at![1]}.`); return; }
    const go = (): Promise<void> => (v ? c.team.chat(v, at![2]!) : c.team.message(text));
    if (c.team.busy) { c.team.tell(text, go); return; }
    await c.team.start(go);
  } catch (e) { if ((e as Error).name !== 'StoppedError') c.note('error', blame(e as Error)); }
}
/** What you can type, in a few lines, so TRIO can tell you how something is done. */
export const guide = (): string => `${COMMANDS.map((x) => `/${x.name}${x.args ? ` ${x.args}` : ''}: ${x.help}`).join('\n')}\n@claude, @gpt, @gemini <message>: that AI answers or works right in the folder\n@trio <question>: ask TRIO\n!<command>: run a shell command\nShift+Tab: next mode. Esc twice: stop everyone.`;
