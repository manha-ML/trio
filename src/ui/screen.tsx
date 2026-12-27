import { render } from 'ink';
import { History, when } from '../core/history.js';
import { news } from '../agents/programs.js';
import { tidy } from '../core/images.js';
import { killAll } from '../core/proc.js';
import { NAMES, VENDORS, type TrioEvent, type Vendor } from '../core/types.js';
import { VERSION } from '../core/version.js';
import type { Team } from '../engine/team.js';
import { App } from './app.js';
import { guide, type Ctx } from './commands.js';
import type { Store } from './store.js';

export interface ScreenOptions { team: Team; store: Store; root: string; yolo: boolean; continueLast: boolean; login: (v?: Vendor) => Promise<void> }

/** The interactive session: wires the team to the screen and to the saved chat, and runs until you quit. */
export async function screen({ team, store, root, yolo, continueLast, login }: ScreenOptions): Promise<void> {
  team.on('event', (e: TrioEvent) => store.hear(e));
  void team.refreshAuth().then(() => {
    void team.learnModels();
    const has = (v: Vendor): string | undefined => (team.cfg.members[v].enabled && !team.cfg.commands[v] && team.auth[v]?.installed ? team.auth[v]?.version : undefined);
    void news({ claude: has('claude'), gpt: has('gpt'), trio: VERSION }).then((text) => { if (text) store.add({ t: 'notice', level: 'info', text }, false); }, () => undefined);
    const ready = team.available();
    if (store.quiet) return; // the start screen shows who is ready
    if (ready.length < VENDORS.filter((v) => team.cfg.members[v].enabled).length) store.add({ t: 'notice', level: ready.length ? 'warn' : 'error', text: `Ready: ${ready.map((v) => NAMES[v]).join(', ') || 'nobody'}. Use /login for the others, or /status to see why.` }, false);
  });
  if (team.gate.mode === 'yolo') store.add({ t: 'notice', level: 'warn', text: 'Nothing will ask you before it happens. Use this only in a folder you can afford to lose.' }, false);

  // Every chat is saved, and is the team's shared memory.
  team.onItsOwn = true; team.guide = guide(); tidy();
  const last = History.list(root)[0];
  let chat = new History(root);
  store.saved = (e) => chat.add(e);
  team.memory = { since: (from, skip) => chat.since(from, skip), get length() { return chat.length; } };
  team.on('chats', () => chat.saveState(team.chatState()));
  const open = (id: string): void => {
    chat = new History(root, id);
    team.restoreChatState(chat.state);
    const tail = chat.entries.slice(-40);
    store.add({ t: 'notice', level: 'info', text: `Continuing the chat from ${when(chat.entries[0]?.at ?? new Date().toISOString())}.${chat.length > tail.length ? ` Showing the last ${tail.length} of ${chat.length} entries; "trio history" prints all of it.` : ''}` }, false);
    store.replay(tail);
  };
  if (continueLast && last) open(last.id);
  else if (last) store.add({ t: 'notice', level: 'info', text: `Last chat here: "${last.title}" (${when(last.lastAt)}). /history 1 continues it.` }, false);
  const typed: string[] = History.inputs(root);
  process.on('SIGTERM', () => { killAll(); process.exit(143); });

  for (;;) {
    let reason: Parameters<Ctx['leave']>[0] = { why: 'exit' };
    const ctx: Ctx = {
      team, store, yolo, leave: (r) => { reason = r; ink.unmount(); }, clear: () => { process.stdout.write('\x1b[2J\x1b[3J\x1b[H'); store.restart(); },
      say: (text) => store.add({ t: 'msg', who: 'trio', text }, false), note: (level, text) => store.add({ t: 'notice', level, text }, false),
      chats: { list: () => History.list(root), open, find: (t) => History.find(root, t), fresh: () => { chat = new History(root); }, where: History.dir(root) },
    };
    const ink = render(<App ctx={ctx} history={typed} />, { exitOnCtrlC: false, incrementalRendering: true, maxFps: 60 });
    await ink.waitUntilExit();
    store.unmount();
    if ((reason as { why: string }).why === 'exit') break;
    await login((reason as { vendor?: Vendor }).vendor);
    void team.learnModels();
  }
}
