import { Box, Static, Text, useApp, useInput, usePaste, useWindowSize } from 'ink';
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { MODES, NAMES, VENDORS, type Choice } from '../core/types.js';
import { StoppedError } from '../agents/base.js';
import { prettyCommand } from '../core/gate.js';
import { attach, clipboard } from '../core/images.js';
import { VERSION } from '../core/version.js';
import { COMMANDS, submit, type Ctx } from './commands.js';
import { plain } from './ansi.js';
import { lateAnswer } from './background.js';
import { border } from './markdown.js';
import { Home, Keys, keysHeight, Line, Live, problems, Status } from './panels.js';
import type { Prompt } from './store.js';
import { Button, Cursor, Diff, Row, T, rowTone } from './text.js';
import { AI, SIGN, bg, cut, type Tone } from './theme.js';

type CardPrompt = Exclude<Prompt, { kind: 'text' }>;
/** Lines a question needs around its change or list of files: frame, question, answers and hint. A command is never shortened to fit, because you have to see what you allow. */
const cardFrame = (p: CardPrompt, width: number): number => 4 + (p.kind === 'approve' ? 6 + (p.risky ? 2 : 0) + Number(p.canRemember) + (p.req.kind === 'command' ? Math.floor(prettyCommand(p.req.command ?? '').length / (width - 6)) : 0) : 2 + p.choices.slice(0, 11).reduce((n, o) => n + (p.choices.length > 9 ? 1 : Math.ceil((o.label.length + aside(o).length + 8) / (width - 6))), 0) + Math.ceil(p.q.length / (width - 4)));
const cardInside = (p: CardPrompt): number => { const t = p.kind === 'approve' ? p.req.detail : p.body; return t ? Math.min(12, t.split('\n').length + 1) : 0; };

/**
 * A question for you. It only accepts keys after a short quiet moment, so letters you were
 * already typing into the message box can never approve something by accident.
 */
function Card({ p, more, width, space, onReason, onPaste }: { p: CardPrompt; more: number; width: number; /** lines for the whole card */ space: number; onReason: () => void; /** text that was pasted onto the card */ onPaste: (text: string) => void }): ReactNode {
  const approve = p.kind === 'approve';
  const opts = approve
    ? [{ key: 'y', label: 'Yes, this once' }, ...(p.canRemember ? [{ key: 'a', label: `Yes, don't ask again ${p.scope === 'project' ? 'in this project' : 'until I close trio'}: ${p.always ?? 'this'}` }] : []), { key: 'n', label: 'No, and tell it what to do instead' }]
    : p.choices;
  // The cursor starts on what is set today, then on what trio recommends.
  const list: Choice[] = opts, [i, setI] = useState(() => Math.max(0, list.findIndex((o) => o.now), list.some((o) => o.now) ? 0 : list.findIndex((o) => o.best)));
  const [filter, setFilter] = useState(''), [pressed, setPressed] = useState('');
  const quiet = useRef(Date.now() + 600);
  const long = opts.length > 9;
  const shown = long && filter ? opts.filter((o) => o.label.toLowerCase().includes(filter.toLowerCase())) : opts;
  const pick = (k: string): void => {
    setPressed(k);
    if (!approve) { p.done(k); return; }
    if (k === 'n') onReason(); else p.done({ allow: true, remember: k === 'a' });
  };
  // Nothing is chosen after a paste, so the Enter that follows cannot be taken for an answer.
  const pasted = (t: string): void => { quiet.current = Date.now() + 600; setI(-1); onPaste(t); };
  useInput((input, key) => {
    if (lateAnswer(input)) return;
    const now = Date.now();
    // Some terminals do not say that text is pasted. Nobody types this much in one moment.
    if (!long && input.length > 2 && !key.ctrl && !key.meta) { pasted(input); return; }
    if (now < quiet.current) { quiet.current = now + 600; return; }
    if (key.upArrow) setI((x) => (Math.max(x, 0) + shown.length - 1) % Math.max(1, shown.length));
    else if (key.downArrow) setI((x) => (x + 1) % Math.max(1, shown.length));
    else if (key.return) { const o = shown[Math.min(i, shown.length - 1)]; if (o) pick(o.key); }
    else if (long && (key.backspace || key.delete)) { setFilter((f) => f.slice(0, -1)); setI(0); }
    else if (long && input && !key.ctrl && !key.meta) { setFilter((f) => f + input); setI(0); }
    else if (input && !key.ctrl && !key.meta) { const o = opts.find((x) => x.key === input.toLowerCase()); if (o) pick(o.key); }
  });
  // Pasted text never picks an answer, not even a pasted "y". It goes to the text field, where you see it and can still change it.
  usePaste((t) => pasted(t));
  const room = Math.max(2, Math.min(24, space - cardFrame(p, width) - 1));
  const top = Math.max(0, Math.min(i - 5, shown.length - 11));
  return <Box flexDirection="column" borderStyle="round" {...border(approve && p.risky ? 'statusWarning' : 'borderFocused')} {...bg('bgPanel')} paddingX={1} marginTop={1} width={width}>
    {approve ? <>
      <Text><T tone="statusCaution">{SIGN.caution} </T><T tone={AI[p.req.vendor]} bold>{NAMES[p.req.vendor]}</T><T bold> {WANTS[p.req.kind]}</T>{p.req.label !== 'chat' ? <T tone="textHint">  {p.req.label}</T> : null}{more ? <T tone="textHint">  ({more} more waiting)</T> : null}</Text>
      {p.risky && <Box marginTop={1}><T tone="statusWarning"><T tone="statusWarning" bold>{SIGN.warning} Careful</T> this {asWritten(p.risky)}.</T></Box>}
      <Box marginY={1} flexDirection="column">{p.req.kind === 'command' ? <Text><T tone="textHint">$ </T><T>{cut(asWritten(prettyCommand(p.req.command ?? '')), 1500)}</T></Text> : <><T tone={p.req.kind === 'edit' ? 'diffFile' : 'textMain'}>{asWritten(p.req.title)}</T>{p.req.detail ? <Diff text={p.req.detail} max={Math.min(18, room)} edit={p.req.kind === 'edit'} files={p.req.paths ?? [p.req.title]} /> : null}</>}</Box>
    </> : <>
      <T bold>{plain(p.q)}</T>
      {p.body ? <Box marginTop={1}><Diff text={p.body} max={room} /></Box> : null}
      {long && <T tone="textHint">Type to search{filter ? `: ${filter}` : ''}</T>}
      <Text> </Text>
    </>}
    {shown.slice(top, top + 11).map((o, k) => {
      const on = k + top === i;
      return approve ? <Button key={o.key} kind={o.key === 'n' ? 'deny' : 'approve'} state={pressed === o.key ? 'pressed' : on ? 'focus' : 'normal'}>{o.key}  {o.label}</Button>
        : <Row key={o.key} chosen={on}>{long ? null : <T tone={rowTone(on, 'textHint')}>{o.key}  </T>}<Found text={plain(o.label)} what={long ? filter : ''} /><T tone={rowTone(on, 'textHint')}>{aside(o)}</T></Row>;
    })}
    {!shown.length && <T tone="textHint">Nothing matches.</T>}
    <Box marginTop={1}><T tone="textHint" wrap="truncate-end">↑↓ choose {SIGN.dot} Enter confirm{long ? ` ${SIGN.dot} ${shown.length} in the list` : ` ${SIGN.dot} or press the ${/^\d$/.test(opts[0]?.key ?? '') ? 'number' : 'letter'}`}{` ${SIGN.dot} ${!approve && p.menu ? 'Esc close, change nothing' : 'Esc talk about it first'}`}</T></Box>
  </Box>;
}
const WANTS: Record<string, string> = { command: 'wants to run a command', edit: 'wants to change a file', fetch: 'wants to use the internet', read: 'wants to read a file', other: 'wants to use a tool' };
/** What stands behind an answer: that it is set today, or that trio recommends it. */
const aside = (o: Choice): string => [o.now ? 'in use' : '', o.best ? `recommended${typeof o.best === 'string' ? `: ${o.best}` : ''}` : ''].filter(Boolean).map((x) => `  (${x})`).join('');
/** In a question about permission nothing may be hidden, so an invisible escape character is written out. */
const asWritten = (s: string): string => s.replace(/\x1b/g, '\\x1b');
/** The part of a list entry that matches your search. */
function Found({ text, what }: { text: string; what: string }): ReactNode {
  const at = what ? text.toLowerCase().indexOf(what.toLowerCase()) : -1;
  return at < 0 ? <T>{text}</T> : <><T>{text.slice(0, at)}</T><T tone="codeMatchText" on="codeMatch">{text.slice(at, at + what.length)}</T><T>{text.slice(at + what.length)}</T></>;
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
interface Pick { text: string; args?: string; help: string; tone?: Tone; /** a word after the command: Tab fills it in, Enter still sends what you typed */ word?: boolean; /** needs more words, or is only a guess, so Enter fills it in and does not run it yet */ open?: boolean }
/** What can follow "/" or "@". The exact name comes first, then names that start with your letters, then commands that mention them. */
export function picks(typed: string, team?: Ctx['team']): Pick[] {
  const at = /^@(\w*)$/.exec(typed), slash = /^\/(\S*)$/.exec(typed);
  if (at) return [...VENDORS.map((v) => ({ text: `@${v}`, args: '<message>', help: `talk to ${NAMES[v]} directly, in your real folder`, tone: AI[v], open: true })), { text: '@trio', args: '<question>', help: 'ask TRIO, also while the team works', tone: 'textLink' as const, open: true }].filter((x) => x.text.startsWith(`@${at[1]!.toLowerCase()}`));
  const line = /^\/(\S+)\s+((?:\S+\s+)*)(\S*)$/.exec(typed), cmd = line && COMMANDS.find((c) => c.name === line[1]!.toLowerCase());
  if (line && cmd?.fill) {
    const before = line[2]!.split(/\s+/).filter(Boolean), part = line[3]!.toLowerCase(), fit = cmd.fill(before, team).filter((x) => x.toLowerCase().startsWith(part));
    return fit.length === 1 && fit[0]!.toLowerCase() === part ? [] : fit.map((x) => ({ text: ['/' + cmd.name, ...before, x].join(' '), help: '', word: true }));
  }
  if (!slash) return [];
  const w = slash[1]!.toLowerCase(), first = COMMANDS.filter((c) => c.name.startsWith(w) || (w === 'quit' && c.name === 'exit')).sort((a, b) => Number(b.name === w) - Number(a.name === w)), more = w.length > 2 ? COMMANDS.filter((c) => !first.includes(c) && (c.name.includes(w) || c.help.toLowerCase().includes(w))) : [];
  return [...first, ...more].map((c) => ({ text: `/${c.name}`, ...(c.args ? { args: c.args } : {}), help: c.help, open: Boolean(c.args?.startsWith('<')) || !first.includes(c) }));
}
const MENU = 8;
function Input({ ctx, history, prompt, waits, width, rows, keep, pastedAt, onKeys, above }: { ctx: Ctx; history: string[]; prompt: { q: string; done: (s: string) => void } | null; /** the question you put aside */ waits: string; width: number; rows: number; keep: { current: string }; pastedAt: { current: number } | null; onKeys: () => void; /** what stands over it, for the height it has now */ above: (lines: number) => ReactNode }): ReactNode {
  // The text, the cursor and the menu live in a ref: keys can come faster than the screen is drawn, and each one has to
  // see what the one before it did. A half-written note or answer survives when something else takes over the screen.
  const now = useRef({ v: keep.current, c: keep.current.length, /** place in what you typed before, -1 is a new line */ h: -1, /** chosen line of the menu, -1 is none */ m: 0 });
  const [, redraw] = useReducer((x: number) => x + 1, 0), draft = useRef('');
  const s = now.current;
  const menuFor = (v: string): Pick[] => (prompt ? [] : picks(v, ctx.team));
  const set = (v: string, c = v.length): void => { Object.assign(now.current, { v, c, m: menuFor(v)[0]?.word ? -1 : 0 }); keep.current = v; };
  const insert = (t: string): void => { const { v, c } = now.current; now.current.h = -1; set(v.slice(0, c) + t + v.slice(c), c + t.length); };
  const menu = useMemo(() => menuFor(s.v), [s.v, prompt, ctx.team.run]), m = Math.min(s.m, menu.length - 1);
  const send = (): void => {
    if (pastedAt && Date.now() - pastedAt.current < 600) return;
    const x = now.current, list = menuFor(x.v), pickd = list[x.m];
    if (x.v[x.c - 1] === '\\') { set(`${x.v.slice(0, x.c - 1)}\n${x.v.slice(x.c)}`, x.c); return; }
    const line = pickd?.text ?? x.v;
    if (pickd?.open) { set(`${line} `); return; }
    // Full paths of pictures become pictures, also in terminals that type a dragged file in letter by letter.
    if (!line.startsWith('!') && /\.(?:png|jpe?g|gif|webp)\b/i.test(line) && /[\\/]/.test(line)) {
      set(''); x.h = -1; redraw();
      void attach(line, ctx.team.root).then((r) => { r.problems.forEach((t) => ctx.note('warn', t)); deliver(r.text); }); return;
    }
    set(''); x.h = -1; deliver(line);
  };
  const deliver = (line: string): void => {
    // An answer to a question is something you said too, so it stays on screen and in the saved chat like any message.
    if (prompt) { if (line.trim()) ctx.store.add({ t: 'msg', who: 'you', text: line }); prompt.done(line); return; }
    if (!line.trim()) { if (waits) ctx.store.takeBack(); return; }
    if (!SECRET_HISTORY.test(line)) history.unshift(line);
    ctx.store.add({ t: 'msg', who: 'you', text: line }, !/^[/!]/.test(line) || /^\/(team|solo|ask)\s/.test(line)); void submit(ctx, line);
  };
  /** Fills in the chosen line of the menu, or the first one. False when there is nothing to fill in. */
  const complete = (): boolean => { const list = menuFor(now.current.v), x = list[Math.max(0, now.current.m)]; if (x) set(`${x.text} `); return Boolean(x); };
  const erase = (): void => { const { v, c } = now.current; now.current.h = -1; if (c) set(v.slice(0, c - 1) + v.slice(c), c - 1); };
  /** Ctrl and a letter. */
  const edit = (letter: string): void => {
    const x = now.current, { v, c } = x;
    if (letter === 'a') x.c = 0; else if (letter === 'e') x.c = v.length; else if (letter === 'j') insert('\n');
    else if (letter === 'u') set(v.slice(c), 0); else if (letter === 'k') set(v.slice(0, c));
    else if (letter === 'w') { const left = v.slice(0, c).replace(/\S+\s*$/, ''); set(left + v.slice(c), left.length); }
  };
  /** A picture from the clipboard. Reading it takes a second, and you can go on typing meanwhile. */
  const picture = (quiet = false): void => {
    if (!quiet) ctx.note('info', 'Looking for a picture in your clipboard...');
    void clipboard().then((name) => { if (name) { const { v, c } = now.current; insert(`${c && !/\s$/.test(v.slice(0, c)) ? ' ' : ''}${name} `); redraw(); } else if (!quiet) ctx.note('info', 'There is no picture in your clipboard. You can also drag a file into this window.'); }, (e: Error) => ctx.note('warn', e.message));
  };
  usePaste((t) => {
    // Some terminals send an empty paste when the clipboard holds only a picture.
    if (!t.trim()) { if (!t) picture(true); else insert(t); redraw(); return; }
    // A file you drag in comes as its path.
    if (!/\n/.test(t.trim()) && /\.(?:png|jpe?g|gif|webp)["']?\s*$/i.test(t) && /[\\/]/.test(t)) { void attach(t, ctx.team.root).then((r) => { r.problems.forEach((x) => ctx.note('warn', x)); insert(r.text === t ? t : `${r.text.trim()} `); redraw(); }); return; }
    insert(t.replace(/\r\n?/g, '\n')); redraw();
  });
  useInput((input, key) => {
    if ((key.tab && key.shift) || lateAnswer(input)) return;
    ctx.store.poked = Date.now();
    const x = now.current;
    if (input === '?' && !x.v && !prompt) { onKeys(); return; }
    // When the computer is busy, several keys arrive as one piece. Then each one still does its own job. A line end with
    // more text behind it means it was pasted into a terminal that does not say so, and stays text.
    const plainKey = !key.ctrl && !key.meta && !key.escape && !key.return && !key.tab && !key.backspace && !key.delete;
    if (plainKey && input.length > 1 && /[\x00-\x1f\x7f]/.test(input) && !/[\r\n][\s\S]/.test(input)) {
      for (const part of input.match(/[^\x00-\x1f\x7f]+|[\x00-\x1f\x7f]/g)!) {
        if (part === '\r') send(); else if (part === '\t') { if (!complete()) insert(part); } else if (part === '\x7f' || part === '\b') erase();
        else if (part < ' ') edit(String.fromCharCode(part.charCodeAt(0) + 96)); else insert(part);
      }
    } else if (key.return) { if (key.meta || key.shift) insert('\n'); else send(); }
    else if ((key.ctrl || key.meta) && input === 'v') picture();
    else if (key.ctrl && input === 's') { if (!ctx.team.sendNow()) ctx.note('info', 'No message is waiting. Ctrl+S sends one that is.'); }
    else if (key.ctrl && input && 'aejukw'.includes(input)) edit(input);
    else if (input === '\n') insert('\n');
    else if (key.tab) complete();
    else if (key.upArrow || key.downArrow) {
      const list = menuFor(x.v), back = key.upArrow && !x.v && !prompt && x.h === -1 ? ctx.team.takeBack() : null;
      if (back !== null) { set(back); redraw(); return; }
      // A line you brought back with the arrows: they go on through what you typed before, until you change it.
      if (list.length && !(list[0]!.word && x.h >= 0)) x.m = x.m < 0 ? (key.upArrow ? list.length - 1 : 0) : (x.m + (key.upArrow ? list.length - 1 : 1)) % list.length;
      else {
        const n = Math.max(-1, Math.min(history.length - 1, x.h + (key.upArrow ? 1 : -1)));
        if (x.h === -1 && n === 0) draft.current = x.v;
        if (n !== x.h) { x.h = n; set(n === -1 ? draft.current : history[n]!); }
      }
    } else if (key.leftArrow) x.c = Math.max(0, x.c - 1);
    else if (key.rightArrow) x.c = Math.min(x.v.length, x.c + 1);
    else if (key.home) x.c = 0;
    else if (key.end) x.c = x.v.length;
    // Mac terminals send "delete" for the backspace key.
    else if (key.backspace || key.delete) erase();
    else if (input && plainKey) insert(input.replace(/\r\n?/g, '\n'));
    redraw();
  });
  const top = Math.max(0, Math.min(m - MENU + 2, menu.length - MENU));
  const kind = /^@(claude|gpt|gemini)\b/i.exec(s.v)?.[1]?.toLowerCase() as keyof typeof AI | undefined;
  const show = visible(s.v, s.c, Math.max(10, width - 7), Math.max(3, Math.min(10, rows - 16))), long = show.all > show.rows.length, shell = s.v.startsWith('!') && !prompt;
  const height = 2 + show.rows.length + Number(long) + (prompt ? Math.ceil((prompt.q.length + 2) / width) : 0) + Math.min(MENU, menu.length) + Number(menu.length > 1) + Number(shell) + (waits ? 2 : 0);
  // Both are laid out in one go. Telling the height afterwards would draw one screen that is too tall, and the terminal jumps.
  const over = useMemo(() => above(height), [above, height]);
  return <>{over}<Box marginTop={1} flexDirection="column">
    {waits ? <><T tone="statusCaution" bold wrap="truncate-end">{SIGN.caution} {plain(waits).replace(/\s+/g, ' ')}</T><T tone="textHint" wrap="truncate-end">  This waits for you. Talk about it here, or press Enter on an empty line to answer it.</T></> : null}
    {prompt && <T tone="statusCaution" bold>{SIGN.caution} {prompt.q}</T>}
    <Box borderStyle="round" {...border('borderFocused')} {...bg('bgPanel')} paddingX={1} width={width} flexDirection="column">
      {show.rows.map((r, i) => <Text key={r.from} wrap="truncate-end">
        <T tone={kind && !prompt ? AI[kind] : 'borderFocused'} bold>{i || r.from ? ' ' : prompt ? '?' : shell ? '!' : SIGN.point} </T>
        {r.at ? <T>{r.text.slice(0, s.c - r.from)}<Cursor at={r.text[s.c - r.from]} />{r.text.slice(s.c - r.from + 1)}</T> : <T>{r.text}</T>}
        {s.v ? null : <T tone="textHint">{prompt ? 'type or paste your answer, Enter to send' : waits ? 'what do you want to know about it?' : ctx.team.busy ? 'write to the team at any time, ask @trio, or /stop' : 'what should we build?'}</T>}
      </Text>)}
    </Box>
    {menu.slice(top, top + MENU).map((c, k) => { const on = k + top === m; return <Row key={c.text} chosen={on}><T tone={rowTone(on, c.tone ?? 'textLink')} bold={on}>{c.text}</T><T tone={rowTone(on, 'textHint')}>{` ${width < 76 ? '' : `${c.args ?? ''} `}`.padEnd(Math.max(1, (width < 76 ? 14 : 38) - c.text.length))}</T><T tone={on ? 'textMain' : 'textSecondary'}>{c.help}</T></Row>; })}
    {menu.length > 1 && <T tone="textHint" wrap="truncate-end">  ↑↓ choose {SIGN.dot} {menu[0]?.word ? `Tab fill in ${SIGN.dot} Enter sends what you typed` : menu[m]?.open ? 'Enter fill in' : `Tab fill in ${SIGN.dot} Enter run`}{menu.length > MENU ? ` ${SIGN.dot} ${Math.max(0, m) + 1} of ${menu.length}` : ''}</T>}
    {long ? <T tone="textHint">  line {show.line + 1} of {show.all}</T> : null}
    {shell ? <T tone="textHint">  Enter runs this in your project folder, as you. No AI sees it.</T> : null}
  </Box></>;
}

export function App({ ctx, history }: { ctx: Ctx; history: string[] }): ReactNode {
  const { team, store } = ctx;
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const [reason, setReason] = useState<Prompt | null>(null);
  const { columns, rows } = useWindowSize();
  const app = useApp();
  const esc = useRef(0), quit = useRef(0);
  const width = Math.max(40, Math.min(columns || 80, 140)) - 1;
  const [hint, setHint] = useState(''), [keys, setKeys] = useState(false);
  const keep = useRef(''), drafts = useRef(new WeakMap<Prompt, { current: string }>());
  /** Each question keeps its own half-written answer, also while you look something up. */
  /** When text was pasted onto a card. The Enter that comes right behind it is not taken, so you see first where the text went. */
  const pastedAt = useRef(0);
  const draft = (q: Prompt): { current: string } => { const d = drafts.current.get(q) ?? { current: (q.kind === 'text' && q.start) || '' }; drafts.current.set(q, d); return d; };
  useEffect(() => { store.on('change', redraw); return () => { store.off('change', redraw); }; }, [store]);
  useEffect(() => { if (!hint) return; const t = setTimeout(() => setHint(''), 2000); return () => clearTimeout(t); }, [hint]);

  const p = store.open, waiting = store.waiting;
  useInput((input, key) => {
    if (key.tab && key.shift) { const open = MODES.filter((m) => m !== 'yolo' || ctx.yolo); team.setMode(open[(open.indexOf(team.gate.mode) + 1) % open.length]!); return; }
    if (keys && input !== '?') setKeys(false);
    // Only two Escs in a row stop everyone. One before and one after you typed something are two separate ones.
    if (!key.escape) esc.current = 0;
    // A menu you opened yourself: Esc only closes it, and does not count as the first Esc of two that stop everyone.
    if (key.escape && p?.kind === 'choose' && p.menu) { p.fail(new StoppedError()); return; }
    if (key.escape && reason) { setReason(null); return; }
    // The first Esc on a question puts it aside, so you can talk about it first.
    if (key.escape && p) store.putAside(p);
    if (key.escape && (team.busy || store.prompts.length)) {
      if (Date.now() - esc.current < 2000) { esc.current = 0; setReason(null); store.cancelAll(); team.stop(); } else { esc.current = Date.now(); setHint('Press Esc again to stop everyone'); }
    }
    if (key.ctrl && input === 'c') { if (Date.now() - quit.current < 2000) { ctx.leave({ why: 'exit' }); app.exit(); } else { quit.current = Date.now(); setHint(team.busy ? 'Press Ctrl+C again to quit. The run is saved, /resume continues it.' : 'Press Ctrl+C again to quit'); } }
  });

  const why = reason && p === reason && p.kind === 'approve' ? { q: `What should ${NAMES[p.req.vendor]} do instead? (Enter for a plain no)`, done: (s: string) => { setReason(null); p.done({ allow: false, ...(s.trim() ? { message: `The user said no: ${s}` } : {}) }); } } : null;
  const fresh = store.quiet && !team.busy && !store.prompts.length;
  // Everything below the chat is redrawn all the time, so it always has to be shorter than the window. The status takes 2 lines, or 3 when an AI has a problem.
  const bad = fresh ? [] : problems(team); // the start screen says it already
  const free = (rows || 24) - 3 - Number(bad.length > 0), card = p && p.kind !== 'text' && !why, live = card && free - 1 - cardFrame(p, width) - cardInside(p) >= 3 ? 3 : 0;
  const over = (room: number): ReactNode => <>{fresh && !keys ? <Home ctx={ctx} width={width} room={room} /> : null}<Live ctx={ctx} width={width} room={room} /></>;
  return <>
    <Static items={store.items}>{(item) => <Box key={item.id} width={width}><Line item={item} root={team.root} version={VERSION} /></Box>}</Static>
    {card ? over(live) : null}
    {card
      ? <Card key={store.prompts.length ? `${p.kind}${p.kind === 'approve' ? p.req.title : p.q}` : ''} p={p} more={store.prompts.length - 1} width={width} space={free - 1 - live} onReason={() => setReason(p)} onPaste={(t) => {
        const text = t.replace(/\r\n?/g, '\n');
        if (!text.trim()) return;
        if (p.kind === 'approve') { draft(p).current += text; pastedAt.current = Date.now(); setReason(p); }
        else { const own = p.choices.find((c) => c.text); if (own) { pastedAt.current = Date.now(); store.pasteAnswer(p, own.key, text); }
          else setHint('This question takes no text. Choose an answer, or press Esc first'); }
      }} />
      : <Input key={p?.kind === 'text' ? p.q : why ? 'why' : 'main'} ctx={ctx} history={history} prompt={p?.kind === 'text' ? p : why} waits={p || !waiting ? '' : waiting.kind === 'approve' ? `${NAMES[waiting.req.vendor]} ${WANTS[waiting.req.kind]}: ${waiting.req.command ?? waiting.req.title}` : waiting.q} width={width} rows={rows || 24} keep={p ? draft(p) : keep} pastedAt={p ? pastedAt : null} onKeys={() => setKeys((x) => !x)} above={(lines) => over(free - 1 - lines - (keys && !p ? keysHeight(width) : 0))} />}
    {keys && !p ? <Keys width={width} /> : null}
    <Status ctx={ctx} width={width} hint={hint} bad={bad} />
  </>;
}
