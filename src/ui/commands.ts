import { resolve } from 'node:path';
import { saveConfig, saveProject } from '../core/config.js';
import { describe, when, type ChatInfo } from '../core/history.js';
import { run } from '../core/proc.js';
import { MODES, MODE_HELP, NAMES, VENDORS, type Mode, type ModelInfo, type Vendor } from '../core/types.js';
import { seatName } from '../engine/allocate.js';
import { versions } from '../core/version.js';
import type { Team } from '../engine/team.js';
import type { Store } from './store.js';

export interface Ctx {
  team: Team; store: Store; yolo: boolean;
  leave: (r: { why: 'exit' } | { why: 'login'; vendor?: Vendor }) => void; clear: () => void;
  /** Answers to your own commands: shown, but not part of the saved chat. */
  say: (text: string) => void; note: (level: 'info' | 'ok' | 'warn' | 'error', text: string) => void;
  chats: { list: () => ChatInfo[]; open: (id: string) => void; fresh: () => void; find: (text: string) => { n: number; who: string; snippet: string; chat: ChatInfo }[]; where: string };
}
interface Command { name: string; args?: string; help: string; /** can run while the team works */ live?: boolean; run: (c: Ctx, a: string) => Promise<void> | void }

const vendorOf = (s: string | undefined): Vendor | undefined => {
  const x = (s ?? '').toLowerCase();
  return ({ claude: 'claude', anthropic: 'claude', gpt: 'gpt', chatgpt: 'gpt', codex: 'gpt', openai: 'gpt', gemini: 'gemini', google: 'gemini', agy: 'gemini', antigravity: 'gemini' } as Record<string, Vendor>)[x];
};
const keyed = (labels: string[]): { key: string; label: string }[] => labels.map((label, i) => ({ key: String(i + 1), label }));

/** Pick AI, model and effort from the live list of what your account really offers. */
async function pickSeat(c: Ctx, what: string, args: string, fixed?: Vendor): Promise<{ vendor: Vendor; model?: string; effort?: string } | null> {
  const w = args.split(/\s+/).filter(Boolean);
  let vendor = fixed ?? vendorOf(w.shift());
  if (!vendor) {
    const ok = VENDORS.filter((v) => c.team.cfg.members[v].enabled);
    vendor = ok[Number(await c.store.choose(`Who should be the ${what}?`, keyed(ok.map((v) => NAMES[v] + (c.team.available().includes(v) ? '' : ' (not ready)'))))) - 1]!;
  }
  let list: ModelInfo[] = [];
  try { list = await c.team.models(vendor); } catch (e) { c.note('warn', `Could not read the model list from ${NAMES[vendor]}: ${(e as Error).message}`); }
  let model = w[0], effort = w[1];
  if (!model && list.length) {
    const real = list.filter((m) => m.id !== 'default');
    const i = Number(await c.store.choose(`Which ${NAMES[vendor]} model?`, keyed([`Let ${NAMES[vendor]} decide`, ...real.map((m) => `${m.name}${m.note ? `  ${m.note}` : ''}`)]))) - 1;
    model = i > 0 ? real[i - 1]!.id : undefined;
  } else if (model && list.length) {
    const hit = list.find((m) => m.id.toLowerCase() === model!.toLowerCase() || m.name.toLowerCase() === model!.toLowerCase());
    if (!hit) { c.note('error', `${NAMES[vendor]} has no model "${model}". It offers: ${list.map((m) => m.id).join(', ')}`); return null; }
    model = hit.id;
  }
  if (model && !list.length) c.note('warn', `Could not check that ${NAMES[vendor]} offers "${model}". If it does not, the first turn will say so.`);
  const efforts = (list.find((m) => m.id === model) ?? list.find((m) => m.isDefault) ?? list[0])?.efforts ?? [];
  if (!effort && efforts.length) {
    const i = Number(await c.store.choose('How hard should it think?', keyed(['Its default', ...efforts]))) - 1;
    effort = i > 0 ? efforts[i - 1] : undefined;
  } else if (effort && efforts.length && !efforts.includes(effort.toLowerCase())) { c.note('error', `That model offers these efforts: ${efforts.join(', ')}`); return null; }
  return { vendor, ...(model ? { model } : {}), ...(effort ? { effort: effort.toLowerCase() } : {}) };
}
const resets = (ms: number | undefined): string => (ms ? `, resets ${new Date(ms).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : '');

export const COMMANDS: Command[] = [
  { name: 'team', args: '<task>', help: 'whole team: ideas, review, plan, build', run: (c, a) => (a ? c.team.start(() => c.team.team(a)) : c.note('info', 'Write the task after /team.')) },
  { name: 'solo', args: '<task>', help: 'one AI builds, another reviews', run: (c, a) => (a ? c.team.start(() => c.team.solo(a)) : c.note('info', 'Write the task after /solo.')) },
  { name: 'ask', args: '<question>', help: 'get three separate opinions, nothing is changed', run: (c, a) => (a ? c.team.start(() => c.team.askAll(a)) : c.note('info', 'Write the question after /ask.')) },
  { name: 'manager', args: '[ai] [model] [effort]', help: 'choose who manages', live: true, run: async (c, a) => { const s = await pickSeat(c, 'manager', a); if (s) { c.team.cfg.manager = s; saveConfig(c.team.cfg); c.note('ok', `Manager: ${seatName(s)}`); } } },
  { name: 'advisor', args: '[ai|off] [model] [effort]', help: 'choose who advises, or off', live: true, run: async (c, a) => {
    if (/^(off|none)$/i.test(a.trim())) { c.team.cfg.advisor = null; saveConfig(c.team.cfg); c.note('ok', 'No advisor.'); return; }
    const s = await pickSeat(c, 'advisor', a); if (s) { c.team.cfg.advisor = s; saveConfig(c.team.cfg); c.note('ok', `Advisor: ${seatName(s)}`); } } },
  { name: 'model', args: '[ai] [model] [effort]', help: 'model and effort an AI uses when it builds or reviews', live: true, run: async (c, a) => {
    const s = await pickSeat(c, 'one to change', a); if (!s) return;
    c.team.cfg.members[s.vendor] = { enabled: c.team.cfg.members[s.vendor].enabled, ...(s.model ? { model: s.model } : {}), ...(s.effort ? { effort: s.effort } : {}) };
    saveConfig(c.team.cfg); c.note('ok', `${NAMES[s.vendor]} now builds with: ${[s.model ?? 'its default model', s.effort ?? 'default effort'].join(', ')}`); } },
  { name: 'mode', args: '[plan|ask|edits|auto]', help: 'what needs your approval (Shift+Tab switches)', live: true, run: async (c, a) => {
    let m = a.trim().toLowerCase() as Mode;
    const open = MODES.filter((x) => x !== 'yolo' || c.yolo);
    if (!m) m = open[Number(await c.store.choose('Which mode?', keyed(open.map((x) => `${x}: ${MODE_HELP[x]}`)))) - 1]!;
    if (!open.includes(m)) { c.note('error', m === 'yolo' ? 'Start trio with --yolo to unlock this mode.' : `Modes: ${open.join(', ')}`); return; }
    c.team.setMode(m); c.note('ok', `${m}: ${MODE_HELP[m]}`); } },
  { name: 'tasks', help: 'who is doing what', live: true, run: (c) => { const r = c.team.run; if (!r?.plan) { c.note('info', 'No plan yet.'); return; } c.say(c.team.planText(r) + `\n\n${r.tasks.map((t) => `- ${t.id}: ${t.status}${t.note ? ` (${t.note})` : ''}`).join('\n')}`); } },
  { name: 'assign', args: '<T1> <ai>', help: 'give a waiting task to another AI', live: true, run: (c, a) => { const [id, v] = a.split(/\s+/); const w = vendorOf(v); if (!id || !w) { c.note('info', 'Example: /assign T2 gemini'); return; } c.team.assign(id.toUpperCase(), w); } },
  { name: 'resume', help: 'continue the last team run', run: (c) => c.team.start(() => c.team.resume()) },
  { name: 'stop', help: 'stop everyone (or press Esc twice)', live: true, run: (c) => { c.store.cancelAll(); c.team.stop(); } },
  { name: 'diff', help: 'what the team changed', live: true, run: async (c) => c.store.add({ t: 'raw', text: await c.team.diff() }) },
  { name: 'merge', help: 'bring the result into your branch', run: (c) => c.team.start(() => c.team.merge()) },
  { name: 'undo', help: 'take the last merge back out of your branch', run: (c) => c.team.start(() => c.team.undo()) },
  { name: 'discard', help: 'throw the result away', run: async (c) => { if (await c.store.choose('Throw away everything the team did in this run? This cannot be undone.', [{ key: 'n', label: 'No, keep it' }, { key: 'y', label: 'Yes, throw it away' }]) === 'y') await c.team.start(() => c.team.discard()); } },
  { name: 'status', help: 'sign-in, models and plan limits', live: true, run: async (c) => {
    await c.team.refreshAuth();
    const lines = await Promise.all(VENDORS.map(async (v) => {
      const a = c.team.auth[v], m = c.team.cfg.members[v], rest = c.team.restingUntil(v);
      if (!m.enabled) return `- **${NAMES[v]}**: switched off`;
      if (!a?.installed) return `- **${NAMES[v]}**: not installed, run /login ${v}`;
      if (!a.signedIn) return `- **${NAMES[v]}**: signed out, run /login ${v}${a.problem ? ` (${a.problem})` : ''}`;
      const q = await c.team.agents[v].quota().catch(() => []);
      return `- **${NAMES[v]}** ${a.version ?? ''}: ${a.subscription ? `signed in${a.plan ? `, ${a.plan} plan` : ''}` : a.problem}${rest ? `, resting${resets(rest)}` : ''}\n  builds with ${m.model ?? 'its default model'}${m.effort ? ` · ${m.effort}` : ''}${q.length ? `\n  used: ${q.map((x) => `${x.name} ${x.usedPercent !== undefined ? `${x.usedPercent}%` : x.text ?? ''}${resets(x.resetsAt)}`.trim()).join(' | ')}` : ''}`;
    }));
    const p = c.team.project;
    c.say(`${lines.join('\n')}\n\nManager: ${seatName(c.team.cfg.manager)}\nAdvisor: ${c.team.cfg.advisor ? seatName(c.team.cfg.advisor) : 'off'}\nMode: ${c.team.gate.mode}, council: ${c.team.cfg.council}\nPrepare: ${p.setup ?? 'nothing'}\nChecks: ${p.checks.join(', ') || 'none'}\nSaved chats: ${c.chats.list().length} (/history)${c.team.gate.rules.length ? `\nAlways allowed this session: ${c.team.gate.rules.map((r) => r.replace(/^\w+:/, '')).join(', ')}` : ''}`); } },
  { name: 'version', help: 'versions of trio and the three AI programs', live: true, run: async (c) => c.say((await versions(c.team.cfg)).map((l) => `- ${l.replace(/\s+/, ' ')}`).join('\n')) },
  { name: 'scores', help: 'how each AI really did on past tasks', live: true, run: (c) => { const r = c.team.scores.rows(); c.say(r.length ? r.map((x) => `- **${NAMES[x.vendor]}** ${x.kind}: ${x.r.firstPass} of ${x.r.tasks} accepted first time, ${x.r.rework} rework rounds, ${x.r.failed} not accepted`).join('\n') : 'No finished tasks yet. Everyone starts equal.'); } },
  { name: 'login', args: '[ai]', help: 'pick an account to log in to, or name one', run: (c, a) => { if (c.team.busy) { c.note('warn', '/stop first, then sign in.'); return; } const v = vendorOf(a.trim()); c.leave({ why: 'login', ...(v ? { vendor: v } : {}) }); } },
  { name: 'use', args: '<ai> <on|off>', help: 'switch an AI on or off', run: async (c, a) => { const [n, s] = a.split(/\s+/); const v = vendorOf(n); if (!v || !/^(on|off)$/i.test(s ?? '')) { c.note('info', 'Example: /use gemini off'); return; } c.team.cfg.members[v].enabled = /on/i.test(s!); saveConfig(c.team.cfg); await c.team.refreshAuth(v); c.note('ok', `${NAMES[v]} is ${s!.toLowerCase()}.`); } },
  { name: 'council', args: '<full|light>', help: 'light skips the idea review and saves quota', live: true, run: (c, a) => { const m = a.trim(); if (m !== 'full' && m !== 'light') { c.note('info', `Now: ${c.team.cfg.council}. Choose /council full or /council light.`); return; } c.team.cfg.council = m; saveConfig(c.team.cfg); c.note('ok', `Council: ${m}`); } },
  { name: 'checks', args: '[cmd; cmd]', help: 'commands that prove the project works', live: true, run: (c, a) => { if (a.trim()) { c.team.project.checks = a.split(';').map((x) => x.trim()).filter(Boolean); c.team.project.confirmed = true; saveProject(c.team.root, c.team.project); } c.note('ok', `Prepare: ${c.team.project.setup ?? 'nothing'}. Checks: ${c.team.project.checks.join('; ') || 'none'}`); } },
  { name: 'allow', args: '<command>', help: 'stop asking about a command this session', live: true, run: (c, a) => { if (!a.trim()) { c.note('info', 'Example: /allow npm run'); return; } if (c.team.gate.allowAlways(a)) c.note('ok', `Always allowed this session: ${a.trim()}. Risky commands still ask.`); else c.note('warn', `"${a.trim()}" can start anything, so it keeps asking. Name the exact command, for example /allow npm run lint.`); } },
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
  { name: 'help', help: 'all commands', live: true, run: (c) => c.say(`Just type what you want; the manager decides if it needs one AI or all three.\n\n${COMMANDS.map((x) => `- **/${x.name}**${x.args ? ` ${x.args}` : ''}: ${x.help}`).join('\n')}\n- **@claude**, **@gpt**, **@gemini** <message>: talk to one AI directly, in your real folder\n- **!** <command>: run a shell command yourself\n\nKeys: Shift+Tab mode · Esc twice stop · Up/Down history · Tab complete · Ctrl+J new line · Ctrl+C twice quit\nWhile the team works, anything you type is passed on to them as a note.\nEvery chat is saved. Start with trio -c to continue the last one.`) },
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
    if (c.team.busy) {
      if (c.team.run && ['planning', 'planned', 'building'].includes(c.team.run.status)) c.team.addNote(text);
      else c.note('warn', 'Still working on the last message. Esc twice stops it.');
      return;
    }
    const at = /^@(\w+)\s*([\s\S]*)$/.exec(text), v = at ? vendorOf(at[1]) : undefined;
    if (v) { if (at![2]!.trim()) await c.team.start(() => c.team.chat(v, at![2]!)); else c.note('info', `Write your message after @${at![1]}.`); return; }
    await c.team.start(() => c.team.message(text));
  } catch (e) { if ((e as Error).name !== 'StoppedError') c.note('error', (e as Error).message); }
}
