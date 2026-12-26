import { Box, Static, Text, useApp, useInput, usePaste, useWindowSize } from 'ink';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { MODES, MODE_HELP, NAMES, type Mode, type Vendor } from '../core/types.js';
import { prettyCommand } from '../core/gate.js';
import { rememberKey } from '../core/risk.js';
import { seatName } from '../engine/allocate.js';
import type { Active } from '../engine/team.js';
import { COMMANDS, submit, type Ctx } from './commands.js';
import type { Item, Prompt, Store } from './store.js';

const COLOR: Record<Vendor, string> = { claude: '#E08A6B', gpt: '#3FBF93', gemini: '#6FA8FF' };
const MODE_COLOR: Record<Mode, string> = { plan: '#6FA8FF', ask: '#C9C9C9', edits: '#3FBF93', auto: '#E0B34F', yolo: '#FF6B6B' };
const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, Math.max(0, n - 1))}…` : s);
const clock = (ms: number): string => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Just enough markdown for a terminal: bold, code, headings, code blocks. */
function Md({ text }: { text: string }): ReactNode {
  let code = false;
  return <Box flexDirection="column">{text.replace(/\t/g, '  ').split('\n').map((l, i) => {
    if (/^\s*```/.test(l)) { code = !code; return null; }
    if (code) return <Text key={i} color="#A9B7C6">  {l}</Text>;
    const h = /^#{1,4}\s+(.*)/.exec(l);
    if (h) return <Text key={i} bold>{h[1]}</Text>;
    const parts = l.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return <Text key={i}>{parts.length === 1 && !l ? ' ' : parts.map((p, k) => p.startsWith('**') && p.length > 4 ? <Text key={k} bold>{p.slice(2, -2)}</Text> : p.startsWith('`') && p.length > 2 ? <Text key={k} color="#A9B7C6">{p.slice(1, -1)}</Text> : p)}</Text>;
  })}</Box>;
}
function Diff({ text, max }: { text: string; max: number }): ReactNode {
  const lines = text.replace(/\t/g, '  ').replace(/\n+$/, '').split('\n');
  return <Box flexDirection="column">
    {lines.slice(0, max).map((l, i) => <Text key={i} wrap="truncate-end" {...(/^\+(?!\+\+)/.test(l) ? { color: 'green' } : /^-(?!--)/.test(l) ? { color: 'red' } : { dimColor: true })}>{l || ' '}</Text>)}
    {lines.length > max && <Text dimColor>… {lines.length - max} more lines</Text>}
  </Box>;
}

function Line({ item, root }: { item: Item; root: string }): ReactNode {
  switch (item.t) {
    case 'welcome': return <Box flexDirection="column" marginBottom={1}>
      <Text><Text color={COLOR.claude}>●</Text><Text color={COLOR.gpt}>●</Text><Text color={COLOR.gemini}>●</Text> <Text bold>trio</Text> <Text dimColor>{root}</Text></Text>
      <Text dimColor>Say what you want. /team for the whole team, /help for everything.</Text>
    </Box>;
    case 'phase': return <Box marginTop={1}><Text bold>{item.title}</Text>{item.detail ? <Text dimColor>  {item.detail}</Text> : null}</Box>;
    case 'notice': return <Text color={{ info: '#9AA4AF', ok: 'green', warn: 'yellow', error: 'red' }[item.level]}>{{ info: '·', ok: '✓', warn: '!', error: '✗' }[item.level]} {item.text}</Text>;
    case 'tool': return <Text dimColor wrap="truncate-end">  <Text color={COLOR[item.who]}>{NAMES[item.who]}</Text> {item.label === 'chat' ? '' : `${item.label} `}{item.text}</Text>;
    case 'raw': return <Box flexDirection="column" marginTop={1}><Diff text={item.text} max={400} /></Box>;
    case 'msg': return item.who === 'you'
      ? <Box marginTop={1}><Text bold>› </Text><Text>{item.text}</Text></Box>
      : <Box flexDirection="column" marginTop={1}>
        {item.who !== 'trio' && <Text><Text bold color={COLOR[item.who]}>{NAMES[item.who]}</Text>{item.role && item.role !== 'chat' ? <Text dimColor>  {item.role}</Text> : null}</Text>}
        <Md text={item.text} />
      </Box>;
  }
}

function useNow(on: boolean): number {
  const [now, set] = useState(Date.now());
  useEffect(() => { if (!on) return; const t = setInterval(() => set(Date.now()), 1000); return () => clearInterval(t); }, [on]);
  return on ? Math.max(now, Date.now()) : now;
}

/** What everyone is doing right now. */
function Live({ ctx, width }: { ctx: Ctx; width: number }): ReactNode {
  const { team } = ctx;
  const now = useNow(team.busy);
  const act = [...team.active.values()];
  if (!team.busy) return null;
  const run = team.run, building = run?.status === 'building' && run.plan;
  const row = (a: Active): ReactNode => <Text key={`${a.vendor}${a.label}${a.since}`} wrap="truncate-end"><Text color={COLOR[a.vendor]}>● {NAMES[a.vendor].padEnd(7)}</Text>{a.label.padEnd(12)} <Text dimColor>{clock(now - a.since)}  {a.last}</Text></Text>;
  const word: Record<string, string> = { waiting: 'waiting', working: 'building', checking: 'running checks', reviewing: 'in review', merged: 'done', failed: 'not finished', skipped: 'skipped' };
  return <Box flexDirection="column" marginTop={1}>
    {building ? run.tasks.map((s) => {
      const t = run.plan!.tasks.find((x) => x.id === s.id)!;
      const on = !['waiting', 'merged', 'failed', 'skipped'].includes(s.status);
      return <Text key={s.id} wrap="truncate-end" dimColor={!on}><Text color={s.status === 'merged' ? 'green' : s.status === 'failed' ? 'red' : on ? COLOR[s.owner] : 'gray'}>{s.status === 'merged' ? '✓' : s.status === 'failed' || s.status === 'skipped' ? '✗' : on ? '●' : '○'}</Text> {s.id.padEnd(4)}{cut(t.title, Math.max(16, Math.floor(width * 0.4)))}  <Text color={COLOR[s.owner]}>{NAMES[s.owner]}</Text> {word[s.status]}{s.round ? `, round ${s.round + 1}` : ''}</Text>;
    }) : null}
    {act.map(row)}
    {!act.length && !ctx.store.prompts.length && <Text dimColor>● working…</Text>}
  </Box>;
}

/**
 * A question for you. It only accepts keys after a short quiet moment, so letters you were
 * already typing into the message box can never approve something by accident.
 */
function Card({ p, more, width, onReason }: { p: Exclude<Prompt, { kind: 'text' }>; more: number; width: number; onReason: () => void }): ReactNode {
  const approve = p.kind === 'approve';
  const opts = approve
    ? [{ key: 'y', label: 'Yes' }, ...(p.canRemember ? [{ key: 'a', label: `Yes, and stop asking about ${p.req.kind === 'command' ? `"${rememberKey(p.req.command ?? '')}"` : p.req.kind === 'edit' ? 'file edits' : 'this'} this session` }] : []), { key: 'n', label: 'No, and tell it what to do instead' }]
    : p.choices;
  const [i, setI] = useState(approve && p.risky ? opts.length - 1 : 0);
  const [filter, setFilter] = useState('');
  const quiet = useRef(Date.now() + 600);
  const long = opts.length > 9;
  const shown = long && filter ? opts.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase())) : opts;
  const pick = (k: string): void => {
    if (!approve) { p.done(k); return; }
    if (k === 'n') onReason(); else p.done({ allow: true, remember: k === 'a' });
  };
  useInput((input, key) => {
    const now = Date.now();
    if (now < quiet.current) { quiet.current = now + 600; return; }
    if (key.upArrow) setI((x) => (x + shown.length - 1) % Math.max(1, shown.length));
    else if (key.downArrow) setI((x) => (x + 1) % Math.max(1, shown.length));
    else if (key.return) { const o = shown[Math.min(i, shown.length - 1)]; if (o) pick(o.key); }
    else if (long && (key.backspace || key.delete)) { setFilter((f) => f.slice(0, -1)); setI(0); }
    else if (long && input && !key.ctrl && !key.meta) { setFilter((f) => f + input); setI(0); }
    else if (input && !key.ctrl && !key.meta) { const o = opts.find((x) => x.key === input.toLowerCase()); if (o) pick(o.key); }
  });
  // While a card is open, pasted text goes nowhere. Otherwise a pasted "y" would count as an answer.
  usePaste(() => { quiet.current = Date.now() + 600; });
  const color = approve ? COLOR[p.req.vendor] : '#C9C9C9';
  const top = Math.max(0, Math.min(i - 5, shown.length - 11));
  const what: Record<string, string> = { command: 'wants to run a command', edit: 'wants to change a file', fetch: 'wants to use the internet', read: 'wants to read a file', other: 'wants to use a tool' };
  return <Box flexDirection="column" borderStyle="round" borderColor={approve && p.risky ? 'red' : color} paddingX={1} marginTop={1} width={width}>
    {approve ? <>
      <Text><Text bold color={color}>{NAMES[p.req.vendor]}</Text> {what[p.req.kind]}{p.req.label !== 'chat' ? <Text dimColor>  {p.req.label}</Text> : null}{more ? <Text dimColor>  ({more} more waiting)</Text> : null}</Text>
      {p.risky && <Text color="red">Careful: this {p.risky}.</Text>}
      <Box marginY={1} flexDirection="column">{p.req.kind === 'command' ? <Text>{cut(prettyCommand(p.req.command ?? ''), 1500)}</Text> : <><Text>{p.req.title}</Text>{p.req.detail ? <Diff text={p.req.detail} max={18} /> : null}</>}</Box>
    </> : <>
      <Text bold>{p.q}</Text>
      {p.body ? <Box marginTop={1}><Diff text={p.body} max={24} /></Box> : null}
      {long && <Text dimColor>Type to search{filter ? `: ${filter}` : ''}</Text>}
      <Text> </Text>
    </>}
    {shown.slice(top, top + 11).map((o, k) => <Text key={o.key} wrap="truncate-end" {...(k + top === i ? { color: 'white', bold: true } : { dimColor: true })}>{k + top === i ? '›' : ' '} {long ? '' : `${o.key}  `}{o.label}</Text>)}
    {!shown.length && <Text dimColor>Nothing matches.</Text>}
  </Box>;
}

const SECRET_HISTORY = /password|secret|token|api.?key/i;
function Input({ ctx, history, prompt, width, keep }: { ctx: Ctx; history: string[]; prompt: { q: string; done: (s: string) => void } | null; width: number; keep: { current: string } }): ReactNode {
  // A half-written note survives when a question takes over the screen.
  const [s, setS] = useState(() => (prompt ? { v: '', c: 0 } : { v: keep.current, c: keep.current.length }));
  useEffect(() => { if (!prompt) keep.current = s.v; }, [s.v, prompt, keep]);
  const [h, setH] = useState(-1);
  const [m, setM] = useState(0);
  const draft = useRef('');
  const set = (v: string, c = v.length): void => { setS({ v, c }); setM(0); };
  const insert = (t: string): void => { setS((x) => ({ v: x.v.slice(0, x.c) + t + x.v.slice(x.c), c: x.c + t.length })); setM(0); };
  const menu = useMemo(() => (!prompt && /^\/\S*$/.test(s.v) ? COMMANDS.filter((c) => c.name.startsWith(s.v.slice(1).toLowerCase())).slice(0, 7) : []), [s.v, prompt]);
  usePaste((t) => insert(t.replace(/\r\n?/g, '\n')));
  useInput((input, key) => {
    if (key.tab && key.shift) return;
    // Over a slow line, text and Enter can arrive together as one piece.
    const burst = !key.return && /^[^\r\n]+\r$/.test(input) ? s.v.slice(0, s.c) + input.slice(0, -1) + s.v.slice(s.c) : null;
    if (burst !== null || (key.return && !key.meta && !key.shift)) {
      if (burst === null && s.v[s.c - 1] === '\\') { setS({ v: `${s.v.slice(0, s.c - 1)}\n${s.v.slice(s.c)}`, c: s.c }); return; }
      const pickd = burst === null ? menu[m] : undefined;
      const line = burst ?? (menu.length && pickd && s.v !== `/${pickd.name}` ? `/${pickd.name}` : s.v);
      if (pickd?.args?.startsWith('<') && line === `/${pickd.name}`) { set(`${line} `); return; }
      set(''); setH(-1); keep.current = prompt ? keep.current : '';
      if (prompt) { prompt.done(line); return; }
      if (line.trim()) { if (!SECRET_HISTORY.test(line)) history.unshift(line); ctx.store.add({ t: 'msg', who: 'you', text: line }, !/^[/!]/.test(line) || /^\/(team|solo|ask)\s/.test(line)); void submit(ctx, line); }
      return;
    }
    if (key.return || (key.ctrl && input === 'j') || input === '\n') { insert('\n'); return; }
    if (key.tab) { const x = menu[m]; if (x) set(`/${x.name} `); return; }
    if (key.upArrow || key.downArrow) {
      if (menu.length) { setM((x) => (x + (key.upArrow ? menu.length - 1 : 1)) % menu.length); return; }
      const n = Math.max(-1, Math.min(history.length - 1, h + (key.upArrow ? 1 : -1)));
      if (h === -1 && n === 0) draft.current = s.v;
      if (n !== h) { setH(n); set(n === -1 ? draft.current : history[n]!); }
      return;
    }
    if (key.leftArrow) { setS((x) => ({ ...x, c: Math.max(0, x.c - 1) })); return; }
    if (key.rightArrow) { setS((x) => ({ ...x, c: Math.min(x.v.length, x.c + 1) })); return; }
    if (key.home || (key.ctrl && input === 'a')) { setS((x) => ({ ...x, c: 0 })); return; }
    if (key.end || (key.ctrl && input === 'e')) { setS((x) => ({ ...x, c: x.v.length })); return; }
    if (key.ctrl && input === 'u') { set(s.v.slice(s.c), 0); return; }
    if (key.ctrl && input === 'k') { set(s.v.slice(0, s.c)); return; }
    if (key.ctrl && input === 'w') { const left = s.v.slice(0, s.c).replace(/\S+\s*$/, ''); set(left + s.v.slice(s.c), left.length); return; }
    // Mac terminals send "delete" for the backspace key.
    if (key.backspace || key.delete) { setS((x) => (x.c ? { v: x.v.slice(0, x.c - 1) + x.v.slice(x.c), c: x.c - 1 } : x)); setM(0); return; }
    if (input && !key.ctrl && !key.meta && !key.escape) insert(input.replace(/\r\n?/g, '\n'));
  });
  const at = s.v[s.c] ?? ' ';
  return <Box flexDirection="column">
    {prompt && <Text bold>{prompt.q}</Text>}
    <Box borderStyle="round" borderColor={prompt ? 'yellow' : 'gray'} paddingX={1} width={width}>
      <Text>{prompt ? '? ' : '› '}{s.v ? <>{s.v.slice(0, s.c)}<Text inverse>{at === '\n' ? ' ' : at}</Text>{at === '\n' ? '\n' : ''}{s.v.slice(s.c + 1)}</> : <><Text inverse> </Text><Text dimColor>{prompt ? 'type your answer, Enter to send' : ctx.team.busy ? 'add a note for the team, or /stop' : 'what should we build?'}</Text></>}</Text>
    </Box>
    {menu.map((c, i) => <Text key={c.name} wrap="truncate-end" {...(i === m ? { color: 'white' } : { dimColor: true })}>  /{`${c.name} ${c.args ?? ''}`.padEnd(32)} {c.help}</Text>)}
  </Box>;
}

export function App({ ctx, history }: { ctx: Ctx; history: string[] }): ReactNode {
  const { team, store } = ctx;
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const [reason, setReason] = useState<Prompt | null>(null);
  const { columns } = useWindowSize();
  const app = useApp();
  const esc = useRef(0), quit = useRef(0);
  const width = Math.max(40, Math.min(columns || 80, 140)) - 1;
  const [hint, setHint] = useState('');
  const keep = useRef('');
  useEffect(() => { store.on('change', redraw); return () => { store.off('change', redraw); }; }, [store]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(''), 2000); return () => clearTimeout(t); }, [hint]);

  useInput((input, key) => {
    if (key.tab && key.shift) { const open = MODES.filter((m) => m !== 'yolo' || ctx.yolo); team.setMode(open[(open.indexOf(team.gate.mode) + 1) % open.length]!); return; }
    if (key.escape && (team.busy || store.prompts.length)) {
      if (Date.now() - esc.current < 2000) { esc.current = 0; setReason(null); store.cancelAll(); team.stop(); } else { esc.current = Date.now(); setHint('Press Esc again to stop everyone'); }
    }
    if (key.ctrl && input === 'c') { if (Date.now() - quit.current < 2000) { ctx.leave({ why: 'exit' }); app.exit(); } else { quit.current = Date.now(); setHint(team.busy ? 'Press Ctrl+C again to quit. The run is saved, /resume continues it.' : 'Press Ctrl+C again to quit'); } }
  });

  const p = store.prompts[0];
  const why = reason && p === reason && p.kind === 'approve' ? { q: `What should ${NAMES[p.req.vendor]} do instead? (Enter for a plain no)`, done: (s: string) => { setReason(null); p.done({ allow: false, ...(s.trim() ? { message: `The user said no: ${s}` } : {}) }); } } : null;
  const mode = team.gate.mode, ok = team.available();
  return <>
    <Static items={store.items}>{(item) => <Box key={item.id} width={width}><Line item={item} root={team.root} /></Box>}</Static>
    <Live ctx={ctx} width={width} />
    {p && p.kind !== 'text' && !why
      ? <Card key={store.prompts.length ? `${p.kind}${p.kind === 'approve' ? p.req.title : p.q}` : ''} p={p} more={store.prompts.length - 1} width={width} onReason={() => setReason(p)} />
      : <Box marginTop={1} flexDirection="column"><Input key={p?.kind === 'text' ? p.q : why ? 'why' : 'main'} ctx={ctx} history={history} prompt={p?.kind === 'text' ? p : why} width={width} keep={keep} /></Box>}
    <Box width={width} justifyContent="space-between">
      <Text wrap="truncate-end"><Text color={MODE_COLOR[mode]} bold>{mode}</Text><Text dimColor>  {hint || MODE_HELP[mode]}</Text></Text>
      <Text dimColor wrap="truncate-start">{(['claude', 'gpt', 'gemini'] as const).filter((v) => team.cfg.members[v].enabled).map((v) => <Text key={v} {...(ok.includes(v) ? { color: COLOR[v] } : {})}>{ok.includes(v) ? '●' : '○'} </Text>)}</Text>
    </Box>
    <Text dimColor wrap="truncate-end">manager <Text color={COLOR[team.cfg.manager.vendor]}>{seatName(team.cfg.manager)}</Text>   advisor {team.cfg.advisor ? <Text color={COLOR[team.cfg.advisor.vendor]}>{seatName(team.cfg.advisor)}</Text> : 'off'}{team.run && team.busy ? `   ${team.run.turns} turns used` : ''}</Text>
  </>;
}
