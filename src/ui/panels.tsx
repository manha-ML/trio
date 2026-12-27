import { Box, Text } from 'ink';
import { useEffect, useState, type ReactNode } from 'react';
import { MIND } from '../core/tally.js';
import { MODE_HELP, NAMES, VENDORS, type Vendor } from '../core/types.js';
import type { Active } from '../engine/team.js';
import { plain } from './ansi.js';
import type { Ctx } from './commands.js';
import { Md, border } from './markdown.js';
import type { Item } from './store.js';
import { Hop, Trio } from './loader.js';
import { Changed, Diff, T } from './text.js';
import { AI, SIGN, cut, type Tone, many, spent, took } from './theme.js';

const LOGO = ['▀█▀ █▀█ █ █▀█', ' █  █▀▄ █ █▄█'];
const NOTICE = { info: ['textHint', SIGN.dot, 'textSecondary'], ok: ['statusSuccess', SIGN.ok, 'textMain'], warn: ['statusCaution', SIGN.caution, 'statusCaution'], error: ['statusError', SIGN.no, 'statusError'] } as const satisfies Record<string, readonly [Tone, string, Tone]>;

/** Everything that stays in the scrollback: one entry of the chat. */
export function Line({ item, root, version }: { item: Item; root: string; version: string }): ReactNode {
  switch (item.t) {
    case 'welcome': return <Box flexDirection="column" marginY={1} paddingLeft={1}>
      {LOGO.map((l, i) => <Text key={i}><T tone="textHeading" bold>{l}</T>{i === 0 ? <T tone="textHint">   v{version}</T> : <T tone="textSecondary">   Claude, GPT and Gemini as one team</T>}</Text>)}
      <T tone="textLink">{root}</T>
    </Box>;
    case 'phase': return <Box marginTop={1}><Text><T tone="textHeading" bold>{SIGN.now} {plain(item.title)}</T>{item.detail ? <T tone="textSecondary">  {plain(item.detail)}</T> : null}</Text></Box>;
    case 'notice': { const [tone, sign, text] = NOTICE[item.level]; return <Box><Box flexShrink={0}><T tone={tone}>{sign} </T></Box><T tone={text}>{plain(item.text)}</T></Box>; }
    case 'tool': return <Text wrap="truncate-end">  <T tone={AI[item.who]}>{SIGN.dot} {NAMES[item.who]}</T><T tone="textHint"> {item.label === 'chat' ? '' : `${item.label} `}{plain(item.text)}</T></Text>;
    case 'code': return <Changed who={item.who} label={item.label} changes={item.changes} />;
    case 'raw': return <Box flexDirection="column" marginTop={1}><Diff text={item.text} max={400} /></Box>;
    case 'msg':
      if (item.who === 'you') return <Box marginTop={1}><Box flexShrink={0}><T tone="borderFocused" bold>{SIGN.point} </T></Box><T bold>{plain(item.text)}</T></Box>;
      if (item.who === 'trio' && item.role === 'trio') return <Voice text={item.text} />;
      if (item.who === 'trio') return <Box marginTop={1} paddingLeft={2}><Md text={item.text} /></Box>;
      return <Message who={item.who} role={item.role} text={item.text} />;
  }
}
/** TRIO itself: its name in the colours of the three. */
export const Name = (): ReactNode => <Text bold><T tone="aiClaude" bold>T</T><T tone="aiGpt" bold>R</T><T tone="aiGemini" bold>I</T><T tone="textMain" bold>O</T></Text>;
function Voice({ text }: { text: string }): ReactNode {
  return <Box flexDirection="column" marginTop={1} borderStyle="single" borderTop={false} borderRight={false} borderBottom={false} {...border('borderFocused')} paddingLeft={1}><Name /><Md text={text} /></Box>;
}
/** What an AI says: its name and a thin bar in its own colour. The colour belongs to the AI, the role is a word. */
export function Message({ who, role, text }: { who: Vendor; role?: string | undefined; text: string }): ReactNode {
  return <Box flexDirection="column" marginTop={1} borderStyle="single" borderTop={false} borderRight={false} borderBottom={false} {...border(AI[who])} paddingLeft={1}>
    <Text><T tone={AI[who]} bold>{NAMES[who]}</T>{role && role !== 'chat' ? <T tone="textSecondary"> ({role})</T> : null}</Text>
    <Md text={text} />
  </Box>;
}

/** Shown until you say something: who is ready, and what you can do. */
export function Home({ ctx, width, room }: { ctx: Ctx; width: number; room: number }): ReactNode {
  const { team } = ctx, wide = width >= 74, cards = 1 + (wide ? 5 : 3), tips = 1 + Math.ceil(92 / width);
  if (room < cards) return null;
  const card = (v: Vendor): ReactNode => {
    const m = team.cfg.members[v], a = team.auth[v], ok = team.available().includes(v);
    const jobs = [team.cfg.manager.vendor === v ? 'manager' : '', team.cfg.advisor?.vendor === v ? 'advisor' : ''].filter(Boolean).join(', ') || 'engineer';
    const wait = (what: string): ReactNode => <T tone="statusCaution">{SIGN.caution} {what}</T>;
    const state = !m.enabled ? <T tone="textDisabled">switched off</T> : !a ? <Text><Hop who={v} /><T tone="textSecondary"> checking</T></Text> : ok ? <Text><T tone="statusSuccess">{SIGN.ok} ready</T>{a.plan ? <T tone="textSecondary"> {SIGN.dot} {a.plan}</T> : null}</Text>
      : wait(team.restingUntil(v) ? 'resting' : a.noAnswer ? 'no answer, /status' : `/login ${v}`);
    return <Box key={v} flexDirection={wide ? 'column' : 'row'} {...(wide ? { borderStyle: 'round' as const, ...border('border'), flexGrow: 1, flexBasis: 0 } : {})} paddingX={1} columnGap={2}>
      <T tone={m.enabled ? AI[v] : 'textDisabled'} bold wrap="truncate-end">{ok ? SIGN.on : SIGN.off} {`${NAMES[v]} ${team.modelName(v, m.model)}`.padEnd(6)}</T>{state}<T tone="textHint">{jobs}</T>
    </Box>;
  };
  const tip = (key: string, what: string): ReactNode => <Text key={key}><T tone="textLink">{key}</T><T tone="textSecondary"> {what}</T></Text>;
  return <Box flexDirection="column" width={width} marginTop={1}>
    <Box flexDirection={wide ? 'row' : 'column'} columnGap={1}>{VENDORS.map(card)}</Box>
    {room >= cards + tips ? <Box columnGap={3} flexWrap="wrap" paddingLeft={1} marginTop={1}>{[tip('/team', 'whole team'), tip('/solo', 'one builds, one reviews'), tip('@gpt', 'ask one AI'), tip('/', 'all commands'), tip('?', 'keys')]}</Box> : null}
  </Box>;
}

export const keysHeight = (width: number): number => 2 + (width >= 84 ? 6 : 12);
/** The keys, shown with "?" and hidden again with the next key. */
export function Keys({ width }: { width: number }): ReactNode {
  const list = [['Enter', 'send'], ['Shift+Enter or \\ Enter', 'new line'], ['Shift+Tab', 'switch the mode'], ['Esc, Esc Esc', 'talk about a question, stop all'], ['↑ ↓', 'what you typed before'], ['Ctrl+C twice', 'quit, the work is saved'], ['/', 'commands'], ['@', 'talk to one AI'], ['!', 'run a command yourself'], ['Ctrl+S', 'send a waiting message now'], [process.platform === 'win32' ? 'Alt+V' : 'Ctrl+V', 'paste a picture, or drag the file in'], ['Ctrl+U, Ctrl+W', 'delete the line, a word']];
  return <Box flexDirection="column" width={width} borderStyle="round" {...border('border')} paddingX={1}>
    <Box flexWrap="wrap">{list.map(([k, what]) => <Box key={k} width={width >= 84 ? '50%' : '100%'}><Text wrap="truncate-end"><T tone="textLink">{k!.padEnd(24)}</T><T>{what}</T></Text></Box>)}</Box>
  </Box>;
}

const STEPS = ['Ideas', 'Review', 'Plan', 'Advice', 'Agree', 'Assign', 'Build', 'Final'];
/** Which of the seven steps a phase title belongs to, or -1. */
export const stepOf = (title: string): number => { const n = /^(\d)\./.exec(title); return n ? Number(n[1]) - 1 : /^Final/.test(title) ? 7 : /^Building/.test(title) ? 6 : /^Who builds/.test(title) ? 5 : -1; };
function Steps({ now, width }: { now: number; width: number }): ReactNode {
  const here = <T tone="statusRunning" bold>{SIGN.now} {STEPS[now]}</T>;
  if (width < 85) return <Text>{here}<T tone="textHint">  step {now + 1} of {STEPS.length}</T></Text>;
  return <Text wrap="truncate-end">{STEPS.map((s, i) => <Text key={s}>{i ? <T tone="border"> ─ </T> : null}{i < now ? <T tone="statusSuccess">{SIGN.ok} {s}</T> : i === now ? here : <T tone="textHint">{s}</T>}</Text>)}</Text>;
}
function Bar({ done, all, size }: { done: number; all: number; size: number }): ReactNode {
  const full = Math.round((done / Math.max(1, all)) * size);
  return <Text><T tone="statusRunning">{'█'.repeat(full)}</T><T tone="border">{'░'.repeat(size - full)}</T><T tone="textSecondary">  {done} of {all} tasks</T></Text>;
}

/** What each AI took since the work began. */
function Sums({ use, mind, width }: { use: { vendor: Vendor; ms: number; tokens: number }[]; /** TRIO's own thinking */ mind: { ms: number; tokens: number } | null; width: number }): ReactNode {
  return <Text wrap="truncate-end">{use.map((u, i) => <Text key={u.vendor}>{i ? <T tone="border">  {SIGN.dot}  </T> : null}<T tone={AI[u.vendor]}>{NAMES[u.vendor]}</T> <T tone="textHint">{width < 90 ? `${took(u.ms).replace(/ \d+s$/, '')}${u.tokens ? ` ${SIGN.down}${many(u.tokens)}` : ''}` : spent(u.ms, u.tokens, '')}</T></Text>)}{mind && width >= 100 ? <><T tone="border">  {SIGN.dot}  </T><Name /> <T tone="textHint">{spent(mind.ms, mind.tokens, '')}</T></> : null}</Text>;
}
/**
 * What everyone is doing right now: the step, the progress, and one line for each task and AI.
 * It never takes more lines than "room": what moves has to fit into the window, or the terminal flickers.
 */
export function Live({ ctx, width, room }: { ctx: Ctx; width: number; room: number }): ReactNode {
  const { team, store } = ctx, [now, tick] = useState(Date.now());
  useEffect(() => { if (!team.busy) return; const t = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(t); }, [team.busy]);
  useEffect(() => { if (!team.busy) store.phase = ''; }, [team.busy, store]);
  if (!team.busy) return null;
  const run = team.run, act = [...team.active.values()], waiting = store.prompts.length > 0, step = stepOf(store.phase);
  const building = run?.status === 'building' && run.plan ? run : null;
  const name = Math.max(16, Math.min(36, width - 84));
  const doing = (a: Active): ReactNode => <><T tone="textHint">({spent(Math.max(now, Date.now()) - a.since, a.tokens, width < 90 ? '' : ' tokens')})</T><T tone="textSecondary">  {plain(a.last)}</T></>;
  const word: Record<string, string> = { waiting: 'waiting', working: 'building', checking: 'running checks', reviewing: 'in review', merged: 'done', failed: 'not finished', skipped: 'skipped' };
  const done = (building?.tasks ?? []).filter((t) => t.status === 'merged').length, several = (building?.tasks.length ?? 0) > 1, path = step >= 0 && run && !run.solo;
  // A question is in front: then this part keeps its size and nothing in it moves, so the question stands still while the others work.
  if (store.open) {
    const lines = [<Trio key="trio" team={team.available()} working={[]} step={step} done={done} waiting later={store.later} poked={() => 0} width={width} />, several ? <Bar key="bar" done={done} all={building!.tasks.length} size={Math.min(30, width - 20)} /> : null, path ? <Steps key="steps" now={step} width={width} /> : null].filter(Boolean).slice(0, Math.max(0, room - 1));
    return lines.length ? <Box flexDirection="column" marginTop={1} width={width}>{lines}</Box> : null;
  }
  const working = (s: { status: string }): boolean => ['working', 'checking', 'reviewing'].includes(s.status);
  const all = building?.tasks ?? [], steps = path, bar = all.length > 1, face = room > 3 || (room > 1 && !all.length && !act.length), use = team.spending(), sums = room > 6 && use.length > 1, box = team.mailbox(), mail = box.slice(0, room > 9 ? 3 : room > 4 ? 1 : 0), back = team.canTakeBack(), send = team.canSendNow(), keys = mail.length > 0 && room > 6 && (back || send), space = room - 1 - Number(Boolean(steps)) - Number(bar) - Number(face) - Number(sums) - mail.length - Number(keys);
  // A long list shows what is moving first, then what comes next.
  const rank = (s: { status: string }): number => (working(s) ? 0 : s.status === 'waiting' ? 1 : 2);
  const others = act.filter((a) => !all.some((s) => a.label.split(' ').includes(s.id))).slice(0, Math.max(0, space)), left = space - others.length;
  const kept = all.length > left ? new Set([...all].sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(0, left - 1))) : new Set(all);
  if (space < 0) return null;
  const tasks = all.filter((s) => kept.has(s)).map((s) => {
    const t = building!.plan!.tasks.find((x) => x.id === s.id)!, on = working(s);
    const a = act.find((x) => x.label.split(' ').includes(s.id));
    const who = s.status === 'reviewing' && s.reviewer ? s.reviewer : s.owner;
    return <Text key={s.id} wrap="truncate-end">
      {on ? <Hop who={who} /> : s.status === 'merged' ? <T tone="statusSuccess">{SIGN.ok}</T> : s.status === 'waiting' ? <T tone="textHint">{SIGN.off}</T> : <T tone="statusError">{SIGN.no}</T>}
      {' '}<T tone={on ? 'textMain' : 'textSecondary'} bold={on}>{s.id.padEnd(4)}{cut(plain(t.title), name).padEnd(name)}</T> <T tone={AI[who]}>{NAMES[who].padEnd(7)}</T><T tone="textSecondary">{word[s.status]!.padEnd(15)}</T>{a ? doing(a) : null}
    </Text>;
  });
  return <Box flexDirection="column" marginTop={1} width={width}>
    {face ? <Trio team={team.available()} working={VENDORS.filter((v) => act.some((a) => a.vendor === v && a.label !== MIND))} mind={act.some((a) => a.label === MIND)} step={step} done={all.filter((t) => t.status === 'merged').length} waiting={waiting} spent={spent(Date.now() - team.began, use.reduce((n, u) => n + u.tokens, team.thought()?.tokens ?? 0))} poked={() => store.poked} width={width} /> : null}
    {sums ? <Sums use={use} mind={team.thought()} width={width} /> : null}
    {steps ? <Steps now={step} width={width} /> : null}
    {bar ? <Bar done={all.filter((t) => t.status === 'merged').length} all={all.length} size={Math.min(30, width - 20)} /> : null}
    {tasks}
    {all.length > kept.size && left > 0 ? <T tone="textHint">  … {all.length - kept.size} more, /tasks shows all</T> : null}
    {others.map((a) => <Text key={`${a.vendor}${a.label}${a.since}`} wrap="truncate-end">{a.label === MIND ? <><Hop /> <Name />{'   '}<T>{'thinking'.padEnd(14)}</T></> : <><Hop who={a.vendor} /> <T tone={AI[a.vendor]}>{NAMES[a.vendor].padEnd(7)}</T><T>{cut(a.label, 14).padEnd(14)}</T></>} {doing(a)}</Text>)}
    {mail.map((m, i) => { const state = `${m.state}${i === mail.length - 1 && box.length > mail.length ? `, and ${box.length - mail.length} more` : ''}`; return <Text key={`mail${i}`} wrap="truncate-end"><T tone="textLink" bold>{SIGN.point} your message</T><T> "{cut(plain(m.text).replace(/\s+/g, ' '), Math.max(10, width - state.length - 21))}"</T><T tone="textHint">  {state}</T></Text>; })}
    {keys ? <Text wrap="truncate-end">  {back ? <><T tone="textLink">↑</T><T tone="textHint"> edit it{send ? ` ${SIGN.dot} ` : ''}</T></> : null}{send ? <><T tone="textLink">Ctrl+S</T><T tone="textHint"> send it now, {team.queued() ? 'which stops the answer that is being written' : 'which interrupts whoever builds'}</T></> : null}</Text> : null}
  </Box>;
}

/** Who is not working although you want it to, and why. It stays on screen until that AI works again. */
export const problems = (team: Ctx['team']): Vendor[] => VENDORS.filter((v) => team.problem(v));
/** Two quiet lines under the input: how careful trio is, who is here, who leads. A third one only when an AI has a problem. */
export function Status({ ctx, width, hint, bad }: { ctx: Ctx; width: number; hint: string; bad: Vendor[] }): ReactNode {
  const { team } = ctx, mode = team.gate.mode, ok = team.available(), seat = (s: typeof team.cfg.manager): ReactNode => <T tone={AI[s.vendor]}>{team.seat(s)}</T>;
  return <Box flexDirection="column" width={width}>
    <Box justifyContent="space-between">
      <Text wrap="truncate-end">{mode === 'yolo' ? <T tone="statusWarning" bold> {SIGN.warning} {mode} </T> : <T on="bgSelected" bold> {mode} </T>} {hint ? <T tone="statusCaution">{SIGN.caution} {hint}</T> : <T tone="textHint">{MODE_HELP[mode]}</T>}</Text>
      <Box flexShrink={0} paddingLeft={2}><Text>{VENDORS.filter((v) => team.cfg.members[v].enabled).map((v) => <T key={v} tone={ok.includes(v) ? AI[v] : 'textDisabled'}>{ok.includes(v) ? bad.includes(v) ? <T tone="statusCaution">{SIGN.caution}</T> : SIGN.on : SIGN.off} {width >= 79 ? `${`${NAMES[v]} ${team.modelName(v, team.cfg.members[v].model)}`.trim()}  ` : ''}</T>)}</Text></Box>
    </Box>
    <Text wrap="truncate-end"><T tone="textHint">manager </T>{seat(team.cfg.manager)}<T tone="textHint">   advisor </T>{team.cfg.advisor ? seat(team.cfg.advisor) : <T tone="textHint">off</T>}<T tone="textHint">{team.run && team.busy ? `   ${team.run.turns} turns used` : ''}   Shift+Tab mode {SIGN.dot} ? keys</T></Text>
    {bad.length ? <Text wrap="truncate-end">{bad.map((v, i) => <T key={v} tone="statusCaution">{i ? '   ' : ' '}{SIGN.caution} <T tone={AI[v]}>{NAMES[v]}</T> {plain(team.problem(v)).replace(/\s+/g, ' ')}</T>)}</Text> : null}
  </Box>;
}
