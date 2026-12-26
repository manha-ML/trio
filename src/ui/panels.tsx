import { Box, Text, useAnimation } from 'ink';
import { useEffect, useState, type ReactNode } from 'react';
import { MODE_HELP, NAMES, VENDORS, type Vendor } from '../core/types.js';
import { seatName } from '../engine/allocate.js';
import type { Active } from '../engine/team.js';
import type { Ctx } from './commands.js';
import { Diff, Md } from './markdown.js';
import type { Item } from './store.js';
import { ACCENT, BAD, COLOR, GOOD, MODE_COLOR, SIGN, SPIN, WARN, blend, clock, cut } from './theme.js';

const LOGO = ['▀█▀ █▀█ █ █▀█', ' █  █▀▄ █ █▄█'];
/** The three team colours running into each other. */
const Rainbow = ({ text, width = text.length }: { text: string; width?: number }): ReactNode => <Text bold>{[...text].map((c, i) => <Text key={i} color={blend(i / Math.max(1, width - 1))}>{c}</Text>)}</Text>;
export const Spinner = ({ color }: { color?: string }): ReactNode => { const { frame } = useAnimation({ interval: 90 }); return <Text {...(color ? { color } : {})}>{SPIN[frame % SPIN.length]}</Text>; };
export const Pill = ({ text, color }: { text: string; color: string }): ReactNode => <Text bold color="#111111" backgroundColor={color}> {text} </Text>;

/** Everything that stays in the scrollback: one entry of the chat. */
export function Line({ item, root, version }: { item: Item; root: string; version: string }): ReactNode {
  switch (item.t) {
    case 'welcome': return <Box flexDirection="column" marginY={1} paddingLeft={1}>
      {LOGO.map((l, i) => <Box key={i}><Rainbow text={l} width={LOGO[0]!.length} /><Text dimColor>{i === 0 ? `   v${version}` : '   Claude, GPT and Gemini as one team'}</Text></Box>)}
      <Text dimColor>{root}</Text>
    </Box>;
    case 'phase': return <Box marginTop={1}><Text><Text bold color={ACCENT}>{SIGN.now} {item.title}</Text>{item.detail ? <Text dimColor>  {item.detail}</Text> : null}</Text></Box>;
    case 'notice': return <Box><Box flexShrink={0}><Text color={{ info: ACCENT, ok: GOOD, warn: WARN, error: BAD }[item.level]}>{{ info: SIGN.dot, ok: SIGN.ok, warn: '!', error: SIGN.no }[item.level]} </Text></Box><Text {...(item.level === 'info' ? { dimColor: true } : item.level === 'ok' ? {} : { color: item.level === 'warn' ? WARN : BAD })}>{item.text}</Text></Box>;
    case 'tool': return <Text dimColor wrap="truncate-end">  <Text color={COLOR[item.who]}>{SIGN.dot} {NAMES[item.who]}</Text> {item.label === 'chat' ? '' : `${item.label} `}{item.text}</Text>;
    case 'raw': return <Box flexDirection="column" marginTop={1}><Diff text={item.text} max={400} /></Box>;
    case 'msg': {
      if (item.who === 'you') return <Box marginTop={1}><Box flexShrink={0}><Text bold color={ACCENT}>{SIGN.point} </Text></Box><Text bold>{item.text}</Text></Box>;
      if (item.who === 'trio') return <Box marginTop={1} paddingLeft={2}><Md text={item.text} /></Box>;
      const color = COLOR[item.who];
      return <Box flexDirection="column" marginTop={1}>
        <Box><Pill text={NAMES[item.who]} color={color} />{item.role && item.role !== 'chat' ? <Text color={color}> {item.role}</Text> : null}</Box>
        <Box borderStyle="bold" borderTop={false} borderRight={false} borderBottom={false} borderColor={color} paddingLeft={1}><Md text={item.text} /></Box>
      </Box>;
    }
  }
}

/** Shown until you say something: who is ready, and what you can do. */
export function Home({ ctx, width, room }: { ctx: Ctx; width: number; room: number }): ReactNode {
  const { team } = ctx, wide = width >= 74, cards = 1 + (wide ? 5 : 3), tips = 1 + Math.ceil(92 / width);
  if (room < cards) return null;
  const card = (v: Vendor): ReactNode => {
    const m = team.cfg.members[v], a = team.auth[v], ok = team.available().includes(v);
    const jobs = [team.cfg.manager.vendor === v ? 'manager' : '', team.cfg.advisor?.vendor === v ? 'advisor' : ''].filter(Boolean).join(', ') || 'engineer';
    const state = !m.enabled ? <Text dimColor>switched off</Text> : !a ? <Text dimColor><Spinner /> checking</Text> : ok ? <Text color={GOOD}>ready{a.plan ? <Text dimColor> {SIGN.dot} {a.plan}</Text> : null}</Text>
      : team.restingUntil(v) ? <Text color={WARN}>resting</Text> : <Text color={WARN}>/login {v}</Text>;
    return <Box key={v} flexDirection={wide ? 'column' : 'row'} {...(wide ? { borderStyle: 'round' as const, borderColor: ok ? COLOR[v] : 'gray', flexGrow: 1, flexBasis: 0 } : {})} paddingX={1} columnGap={2}>
      <Text><Text color={ok ? COLOR[v] : 'gray'}>{ok ? SIGN.on : SIGN.off}</Text> <Text bold>{NAMES[v].padEnd(6)}</Text></Text>{state}<Text dimColor>{jobs}</Text>
    </Box>;
  };
  const tip = (key: string, what: string): ReactNode => <Text key={key}><Text color={ACCENT}>{key}</Text><Text dimColor> {what}</Text></Text>;
  return <Box flexDirection="column" width={width} marginTop={1}>
    <Box flexDirection={wide ? 'row' : 'column'} columnGap={1}>{VENDORS.map(card)}</Box>
    {room >= cards + tips ? <Box columnGap={3} flexWrap="wrap" paddingLeft={1} marginTop={1}>{[tip('/team', 'whole team'), tip('/solo', 'one builds, one reviews'), tip('@gpt', 'ask one AI'), tip('/', 'all commands'), tip('?', 'keys')]}</Box> : null}
  </Box>;
}

export const keysHeight = (width: number): number => 2 + (width >= 84 ? 5 : 10);
/** The keys, shown with "?" and hidden again with the next key. */
export function Keys({ width }: { width: number }): ReactNode {
  const list = [['Enter', 'send'], ['Shift+Enter or \\ Enter', 'new line'], ['Shift+Tab', 'switch the mode'], ['Esc Esc', 'stop everyone'], ['↑ ↓', 'what you typed before'], ['Ctrl+C twice', 'quit, the work is saved'], ['/', 'commands'], ['@', 'talk to one AI'], ['!', 'run a command yourself'], ['Ctrl+U, Ctrl+W', 'delete the line, a word']];
  return <Box flexDirection="column" width={width} borderStyle="round" borderColor={ACCENT} paddingX={1}>
    <Box flexWrap="wrap">{list.map(([k, what]) => <Box key={k} width={width >= 84 ? '50%' : '100%'}><Text wrap="truncate-end"><Text color={ACCENT}>{k!.padEnd(24)}</Text>{what}</Text></Box>)}</Box>
  </Box>;
}

const STEPS = ['Ideas', 'Review', 'Plan', 'Advice', 'Agree', 'Build', 'Final'];
/** Which of the seven steps a phase title belongs to, or -1. */
export const stepOf = (title: string): number => { const n = /^(\d)\./.exec(title); return n ? Number(n[1]) - 1 : /^Final/.test(title) ? 6 : /^Building/.test(title) ? 5 : -1; };
function Steps({ now, width }: { now: number; width: number }): ReactNode {
  if (width < 74) return <Text><Text bold color={ACCENT}>{SIGN.now} {STEPS[now]}</Text><Text dimColor>  step {now + 1} of {STEPS.length}</Text></Text>;
  return <Text wrap="truncate-end">{STEPS.map((s, i) => <Text key={s}>{i ? <Text dimColor> ─ </Text> : null}{i < now ? <Text color={GOOD}>{SIGN.ok} {s}</Text> : i === now ? <Text bold color={ACCENT}>{SIGN.now} {s}</Text> : <Text dimColor>{s}</Text>}</Text>)}</Text>;
}
function Bar({ done, all, size }: { done: number; all: number; size: number }): ReactNode {
  const full = Math.round((done / Math.max(1, all)) * size);
  return <Text>{Array.from({ length: size }, (_, i) => (i < full ? <Text key={i} color={blend(i / size)}>█</Text> : <Text key={i} dimColor>░</Text>))}<Text dimColor>  {done} of {all} tasks</Text></Text>;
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
  const name = Math.max(16, Math.min(44, width - 46));
  const doing = (a: Active): ReactNode => <Text dimColor>{clock(Math.max(now, Date.now()) - a.since)}  {a.last}</Text>;
  const word: Record<string, string> = { waiting: 'waiting', working: 'building', checking: 'running checks', reviewing: 'in review', merged: 'done', failed: 'not finished', skipped: 'skipped' };
  const working = (s: { status: string }): boolean => ['working', 'checking', 'reviewing'].includes(s.status);
  const all = building?.tasks ?? [], steps = step >= 0 && run && !run.solo, bar = all.length > 1, space = room - 1 - Number(Boolean(steps)) - Number(bar);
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
      {on ? <Spinner color={COLOR[who]} /> : s.status === 'merged' ? <Text color={GOOD}>{SIGN.ok}</Text> : s.status === 'waiting' ? <Text dimColor>{SIGN.off}</Text> : <Text color={BAD}>{SIGN.no}</Text>}
      {' '}<Text bold={on} dimColor={!on}>{s.id.padEnd(4)}{cut(t.title, name).padEnd(name)}</Text> <Text color={COLOR[who]}>{NAMES[who].padEnd(7)}</Text><Text dimColor>{word[s.status]!.padEnd(15)}</Text>{a ? doing(a) : null}
    </Text>;
  });
  return <Box flexDirection="column" marginTop={1} width={width}>
    {steps ? <Steps now={step} width={width} /> : null}
    {bar ? <Bar done={all.filter((t) => t.status === 'merged').length} all={all.length} size={Math.min(30, width - 20)} /> : null}
    {tasks}
    {all.length > kept.size && left > 0 ? <Text dimColor>  … {all.length - kept.size} more, /tasks shows all</Text> : null}
    {others.map((a) => <Text key={`${a.vendor}${a.label}${a.since}`} wrap="truncate-end"><Spinner color={COLOR[a.vendor]} /> <Text color={COLOR[a.vendor]}>{NAMES[a.vendor].padEnd(7)}</Text>{cut(a.label, 14).padEnd(14)} {doing(a)}</Text>)}
    {!act.length && !waiting && !building && space > 0 ? <Text dimColor><Spinner /> working</Text> : null}
  </Box>;
}

/** Two quiet lines under the input: how careful trio is, who is here, who leads. */
export function Status({ ctx, width, hint }: { ctx: Ctx; width: number; hint: string }): ReactNode {
  const { team } = ctx, mode = team.gate.mode, ok = team.available(), seat = (s: typeof team.cfg.manager): ReactNode => <Text color={COLOR[s.vendor]}>{seatName(s)}</Text>;
  return <Box flexDirection="column" width={width}>
    <Box justifyContent="space-between">
      <Text wrap="truncate-end"><Pill text={mode} color={MODE_COLOR[mode]} /> {hint ? <Text color={WARN}>{hint}</Text> : <Text dimColor>{MODE_HELP[mode]}</Text>}</Text>
      <Box flexShrink={0} paddingLeft={2}><Text>{VENDORS.filter((v) => team.cfg.members[v].enabled).map((v) => (ok.includes(v) ? <Text key={v} color={COLOR[v]}>{SIGN.on} {width >= 90 ? `${NAMES[v]}  ` : ''}</Text> : <Text key={v} dimColor>{SIGN.off} {width >= 90 ? `${NAMES[v]}  ` : ''}</Text>))}</Text></Box>
    </Box>
    <Text wrap="truncate-end"><Text dimColor>manager </Text>{seat(team.cfg.manager)}<Text dimColor>   advisor </Text>{team.cfg.advisor ? seat(team.cfg.advisor) : <Text dimColor>off</Text>}{team.run && team.busy ? <Text dimColor>   {team.run.turns} turns used</Text> : null}<Text dimColor>   Shift+Tab mode {SIGN.dot} ? keys</Text></Text>
  </Box>;
}
