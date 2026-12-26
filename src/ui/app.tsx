import { Box, Static, Text, useApp, useInput, usePaste, useWindowSize } from 'ink';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { MODES, NAMES, VENDORS } from '../core/types.js';
import { prettyCommand } from '../core/gate.js';
import { VERSION } from '../core/version.js';
import { COMMANDS, submit, type Ctx } from './commands.js';
import { Diff } from './markdown.js';
import { Home, Keys, keysHeight, Line, Live, Pill, Status } from './panels.js';
import type { Prompt } from './store.js';
import { ACCENT, BAD, COLOR, SIGN, WARN, cut } from './theme.js';

type CardPrompt = Exclude<Prompt, { kind: 'text' }>;
/** Lines a question needs around its change or list of files: frame, question, answers and hint. A command is never shortened to fit, because you have to see what you allow. */
const cardFrame = (p: CardPrompt, width: number): number => 4 + (p.kind === 'approve' ? 6 + (p.risky ? 2 : 0) + Number(p.canRemember) + (p.req.kind === 'command' ? Math.floor(prettyCommand(p.req.command ?? '').length / (width - 6)) : 0) : 2 + Math.min(11, p.choices.length) + Math.ceil(p.q.length / (width - 4)));
const cardInside = (p: CardPrompt): number => { const t = p.kind === 'approve' ? p.req.detail : p.body; return t ? Math.min(12, t.split('\n').length + 1) : 0; };

/**
 * A question for you. It only accepts keys after a short quiet moment, so letters you were
 * already typing into the message box can never approve something by accident.
 */
function Card({ p, more, width, space, onReason }: { p: CardPrompt; more: number; width: number; /** lines for the whole card */ space: number; onReason: () => void }): ReactNode {
  const approve = p.kind === 'approve';
  const opts = approve
    ? [{ key: 'y', label: 'Yes' }, ...(p.canRemember ? [{ key: 'a', label: `Yes, and stop asking about ${p.always ?? 'this'} this session` }] : []), { key: 'n', label: 'No, and tell it what to do instead' }]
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
  const color = approve ? COLOR[p.req.vendor] : ACCENT;
  const room = Math.max(2, Math.min(24, space - cardFrame(p, width) - 1));
  const top = Math.max(0, Math.min(i - 5, shown.length - 11));
  const what: Record<string, string> = { command: 'wants to run a command', edit: 'wants to change a file', fetch: 'wants to use the internet', read: 'wants to read a file', other: 'wants to use a tool' };
  return <Box flexDirection="column" borderStyle="round" borderColor={approve && p.risky ? BAD : color} paddingX={1} marginTop={1} width={width}>
    {approve ? <>
      <Text><Pill text={NAMES[p.req.vendor]} color={color} /> <Text bold>{what[p.req.kind]}</Text>{p.req.label !== 'chat' ? <Text dimColor>  {p.req.label}</Text> : null}{more ? <Text dimColor>  ({more} more waiting)</Text> : null}</Text>
      {p.risky && <Box marginTop={1}><Text><Pill text="Careful" color={BAD} /> <Text color={BAD}>this {p.risky}.</Text></Text></Box>}
      <Box marginY={1} flexDirection="column">{p.req.kind === 'command' ? <Text><Text color={ACCENT}>$ </Text>{cut(prettyCommand(p.req.command ?? ''), 1500)}</Text> : <><Text>{p.req.title}</Text>{p.req.detail ? <Diff text={p.req.detail} max={Math.min(18, room)} /> : null}</>}</Box>
    </> : <>
      <Text bold>{p.q}</Text>
      {p.body ? <Box marginTop={1}><Diff text={p.body} max={room} /></Box> : null}
      {long && <Text dimColor>Type to search{filter ? `: ${filter}` : ''}</Text>}
      <Text> </Text>
    </>}
    {shown.slice(top, top + 11).map((o, k) => <Text key={o.key} wrap="truncate-end" {...(k + top === i ? { color: approve && p.risky && o.key !== 'n' ? BAD : ACCENT, bold: true } : {})}>{k + top === i ? SIGN.point : ' '} {long ? '' : <Text {...(k + top === i ? {} : { dimColor: true })}>{o.key}  </Text>}{o.label}</Text>)}
    {!shown.length && <Text dimColor>Nothing matches.</Text>}
    <Box marginTop={1}><Text dimColor wrap="truncate-end">↑↓ choose {SIGN.dot} Enter confirm{long ? ` ${SIGN.dot} ${shown.length} in the list` : ` ${SIGN.dot} or press the ${/^\d$/.test(opts[0]?.key ?? '') ? 'number' : 'letter'}`}</Text></Box>
  </Box>;
}

const SECRET_HISTORY = /password|secret|token|api.?key/i;
/** The part of a long message around the cursor. Hard line ends and long lines both count as lines on screen. */
export function visible(v: string, c: number, cols: number, max: number): { rows: { text: string; from: number; at: boolean }[]; line: number; all: number } {
  const rows: { text: string; from: number; at: boolean }[] = []; let from = 0;
  for (const l of v.split('\n')) {
    for (let i = 0; i === 0 || i < l.length; i += cols) { const text = l.slice(i, i + cols), start = from + i, last = i + cols >= l.length; rows.push({ text, from: start, at: c >= start && (c < start + text.length || (last && c === start + text.length)) }); }
    from += l.length + 1;
  }
  const line = Math.max(0, rows.findIndex((r) => r.at)), top = Math.max(0, Math.min(line - Math.floor(max / 2), rows.length - max));
  return { rows: rows.slice(top, top + max), line, all: rows.length };
}
interface Pick { text: string; args?: string; help: string; color?: string; /** needs more words, or is only a guess, so Enter fills it in and does not run it yet */ open?: boolean }
/** What can follow "/" or "@". The exact name comes first, then names that start with your letters, then commands that mention them. */
export function picks(typed: string): Pick[] {
  const at = /^@(\w*)$/.exec(typed), slash = /^\/(\S*)$/.exec(typed);
  if (at) return VENDORS.filter((v) => v.startsWith(at[1]!.toLowerCase())).map((v) => ({ text: `@${v}`, args: '<message>', help: `talk to ${NAMES[v]} directly, in your real folder`, color: COLOR[v], open: true }));
  if (!slash) return [];
  const w = slash[1]!.toLowerCase(), first = COMMANDS.filter((c) => c.name.startsWith(w) || (w === 'quit' && c.name === 'exit')).sort((a, b) => Number(b.name === w) - Number(a.name === w)), more = w.length > 2 ? COMMANDS.filter((c) => !first.includes(c) && (c.name.includes(w) || c.help.toLowerCase().includes(w))) : [];
  return [...first, ...more].map((c) => ({ text: `/${c.name}`, ...(c.args ? { args: c.args } : {}), help: c.help, open: Boolean(c.args?.startsWith('<')) || !first.includes(c) }));
}
const MENU = 8;
function Input({ ctx, history, prompt, width, rows, keep, onKeys, onHeight }: { ctx: Ctx; history: string[]; prompt: { q: string; done: (s: string) => void } | null; width: number; rows: number; keep: { current: string }; onKeys: () => void; onHeight: (lines: number) => void }): ReactNode {
  // A half-written note survives when a question takes over the screen.
  const [s, setS] = useState(() => (prompt ? { v: '', c: 0 } : { v: keep.current, c: keep.current.length }));
  useEffect(() => { if (!prompt) keep.current = s.v; }, [s.v, prompt, keep]);
  const [h, setH] = useState(-1);
  const [m, setM] = useState(0);
  const draft = useRef('');
  const set = (v: string, c = v.length): void => { setS({ v, c }); setM(0); };
  const insert = (t: string): void => { setS((x) => ({ v: x.v.slice(0, x.c) + t + x.v.slice(x.c), c: x.c + t.length })); setM(0); };
  const menu = useMemo(() => (prompt ? [] : picks(s.v)), [s.v, prompt]);
  usePaste((t) => insert(t.replace(/\r\n?/g, '\n')));
  useInput((input, key) => {
    if (key.tab && key.shift) return;
    if (input === '?' && !s.v && !prompt) { onKeys(); return; }
    // Over a slow line, text and Enter can arrive together as one piece.
    const burst = !key.return && /^[^\r\n]+\r$/.test(input) ? s.v.slice(0, s.c) + input.slice(0, -1) + s.v.slice(s.c) : null;
    if (burst !== null || (key.return && !key.meta && !key.shift)) {
      if (burst === null && s.v[s.c - 1] === '\\') { setS({ v: `${s.v.slice(0, s.c - 1)}\n${s.v.slice(s.c)}`, c: s.c }); return; }
      const pickd = burst === null ? menu[m] : undefined;
      const line = burst ?? pickd?.text ?? s.v;
      if (pickd?.open && line === pickd.text) { set(`${line} `); return; }
      set(''); setH(-1); keep.current = prompt ? keep.current : '';
      if (prompt) { prompt.done(line); return; }
      if (line.trim()) { if (!SECRET_HISTORY.test(line)) history.unshift(line); ctx.store.add({ t: 'msg', who: 'you', text: line }, !/^[/!]/.test(line) || /^\/(team|solo|ask)\s/.test(line)); void submit(ctx, line); }
      return;
    }
    if (key.return || (key.ctrl && input === 'j') || input === '\n') { insert('\n'); return; }
    if (key.tab) { const x = menu[m]; if (x) set(`${x.text} `); return; }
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
  const top = Math.max(0, Math.min(m - MENU + 2, menu.length - MENU));
  const kind = /^@(claude|gpt|gemini)\b/i.exec(s.v)?.[1]?.toLowerCase() as keyof typeof COLOR | undefined;
  const edge = prompt ? WARN : kind ? COLOR[kind] : s.v.startsWith('!') ? BAD : s.v ? ACCENT : 'gray';
  const show = visible(s.v, s.c, Math.max(10, width - 7), Math.max(3, Math.min(10, rows - 16))), long = show.all > show.rows.length, shell = s.v.startsWith('!') && !prompt;
  const height = 2 + show.rows.length + Number(long) + (prompt ? Math.ceil(prompt.q.length / width) : 0) + Math.min(MENU, menu.length) + Number(menu.length > 1) + Number(shell);
  useEffect(() => onHeight(height), [height]);
  return <Box flexDirection="column">
    {prompt && <Text bold color={WARN}>{prompt.q}</Text>}
    <Box borderStyle="round" borderColor={edge} paddingX={1} width={width} flexDirection="column">
      {show.rows.map((r, i) => <Text key={r.from} wrap="truncate-end">
        <Text bold color={edge === 'gray' ? ACCENT : edge}>{i || r.from ? ' ' : prompt ? '?' : shell ? '!' : SIGN.point} </Text>
        {r.at ? <>{r.text.slice(0, s.c - r.from)}<Text inverse>{r.text[s.c - r.from] ?? ' '}</Text>{r.text.slice(s.c - r.from + 1)}</> : r.text}
        {s.v ? null : <Text dimColor>{prompt ? 'type your answer, Enter to send' : ctx.team.busy ? 'add a note for the team, or /stop' : 'what should we build?'}</Text>}
      </Text>)}
    </Box>
    {menu.slice(top, top + MENU).map((c, k) => { const on = k + top === m; return <Text key={c.text} wrap="truncate-end"><Text color={c.color ?? ACCENT} bold={on}>{on ? SIGN.point : ' '} {c.text}</Text><Text dimColor>{` ${width < 76 ? '' : `${c.args ?? ''} `}`.padEnd(Math.max(1, (width < 76 ? 14 : 38) - c.text.length))}</Text><Text dimColor={!on}>{c.help}</Text></Text>; })}
    {menu.length > 1 && <Text dimColor wrap="truncate-end">  ↑↓ choose {SIGN.dot} {menu[m]?.open ? 'Enter fill in' : `Tab fill in ${SIGN.dot} Enter run`}{menu.length > MENU ? ` ${SIGN.dot} ${m + 1} of ${menu.length}` : ''}</Text>}
    {long ? <Text dimColor>  line {show.line + 1} of {show.all}</Text> : null}
    {shell ? <Text dimColor>  Enter runs this in your project folder, as you. No AI sees it.</Text> : null}
  </Box>;
}

export function App({ ctx, history }: { ctx: Ctx; history: string[] }): ReactNode {
  const { team, store } = ctx;
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const [reason, setReason] = useState<Prompt | null>(null);
  const { columns, rows } = useWindowSize();
  const app = useApp();
  const esc = useRef(0), quit = useRef(0);
  const width = Math.max(40, Math.min(columns || 80, 140)) - 1;
  const [hint, setHint] = useState(''), [keys, setKeys] = useState(false), [box, setBox] = useState(3);
  const keep = useRef('');
  useEffect(() => { store.on('change', redraw); return () => { store.off('change', redraw); }; }, [store]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(''), 2000); return () => clearTimeout(t); }, [hint]);

  useInput((input, key) => {
    if (key.tab && key.shift) { const open = MODES.filter((m) => m !== 'yolo' || ctx.yolo); team.setMode(open[(open.indexOf(team.gate.mode) + 1) % open.length]!); return; }
    if (keys && input !== '?') setKeys(false);
    if (key.escape && (team.busy || store.prompts.length)) {
      if (Date.now() - esc.current < 2000) { esc.current = 0; setReason(null); store.cancelAll(); team.stop(); } else { esc.current = Date.now(); setHint('Press Esc again to stop everyone'); }
    }
    if (key.ctrl && input === 'c') { if (Date.now() - quit.current < 2000) { ctx.leave({ why: 'exit' }); app.exit(); } else { quit.current = Date.now(); setHint(team.busy ? 'Press Ctrl+C again to quit. The run is saved, /resume continues it.' : 'Press Ctrl+C again to quit'); } }
  });

  const p = store.prompts[0];
  const why = reason && p === reason && p.kind === 'approve' ? { q: `What should ${NAMES[p.req.vendor]} do instead? (Enter for a plain no)`, done: (s: string) => { setReason(null); p.done({ allow: false, ...(s.trim() ? { message: `The user said no: ${s}` } : {}) }); } } : null;
  const fresh = store.quiet && !team.busy && !store.prompts.length;
  // Everything below the chat is redrawn all the time, so it always has to be shorter than the window. The status takes 2 lines.
  const free = (rows || 24) - 3, card = p && p.kind !== 'text' && !why, live = card ? (free - 1 - cardFrame(p, width) - cardInside(p) >= 3 ? 3 : 0) : free - 1 - box - (keys && !p ? keysHeight(width) : 0);
  return <>
    <Static items={store.items}>{(item) => <Box key={item.id} width={width}><Line item={item} root={team.root} version={VERSION} /></Box>}</Static>
    {fresh && !keys ? <Home ctx={ctx} width={width} room={live} /> : null}
    <Live ctx={ctx} width={width} room={live} />
    {card
      ? <Card key={store.prompts.length ? `${p.kind}${p.kind === 'approve' ? p.req.title : p.q}` : ''} p={p} more={store.prompts.length - 1} width={width} space={free - 1 - live} onReason={() => setReason(p)} />
      : <Box marginTop={1} flexDirection="column"><Input key={p?.kind === 'text' ? p.q : why ? 'why' : 'main'} ctx={ctx} history={history} prompt={p?.kind === 'text' ? p : why} width={width} rows={rows || 24} keep={keep} onKeys={() => setKeys((x) => !x)} onHeight={setBox} /></Box>}
    {keys && !p ? <Keys width={width} /> : null}
    <Status ctx={ctx} width={width} hint={hint} />
  </>;
}
