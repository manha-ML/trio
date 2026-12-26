import { Text, useAnimation } from 'ink';
import { useRef, type ReactNode } from 'react';
import { NAMES, VENDORS, type Vendor } from '../core/types.js';
import { T } from './text.js';
import { AI, HOP, cut } from './theme.js';

/** One jump: up, down, and a short rest on the ground. */
const STEP = 130, JUMP = [0, 1, 2, 1, 0, 0] as const;
const dot = (frame: number, place = 0): string => HOP[JUMP[(((frame - place) % JUMP.length) + JUMP.length) % JUMP.length]!];

/** trio's own sign for "working": a dot that hops, in the colour of the AI that works. The same for all three. */
export function Hop({ who }: { who?: Vendor }): ReactNode {
  const { frame } = useAnimation({ interval: STEP });
  return <T tone={who ? AI[who] : 'statusRunning'} bold>{dot(frame, who ? VENDORS.indexOf(who) : 0)}</T>;
}

/** What the three are doing in each step, in a few words. Only true things: who works comes from the team itself. */
const DOING = ['thinking up ideas', 'reading each other\'s ideas', 'making one plan', 'checking the plan', 'sharing the work', 'building', 'looking at it all together'];
/**
 * The three of them, one dot each. Those who work hop one after the other, the others rest. When trio waits for you they
 * stand still. They jump together when a task is finished, and with every key you press.
 */
export function Trio({ team, working, step, done, waiting, later = 0, spent = '', poked, width }: { team: Vendor[]; working: Vendor[]; /** place in DOING, or -1 */ step: number; /** finished tasks */ done: number; waiting: boolean; /** how much the others said meanwhile */ later?: number; /** time and tokens of all of them, such as "6m 20s" */ spent?: string; /** when you pressed a key last; asked anew for every picture */ poked: () => number; width: number }): ReactNode {
  const { frame } = useAnimation({ interval: STEP, isActive: !waiting }), last = useRef({ done, at: 0 });
  if (done !== last.current.done) last.current = { done, at: done > last.current.done ? Date.now() : 0 };
  const now = Date.now(), joy = !waiting && now - last.current.at < 1800, jump = joy || (!waiting && now - poked() < 350);
  const dots = team.map((v, i) => {
    const on = working.includes(v), sign = waiting ? HOP[1] : jump ? HOP[1 + (frame % 2)]! : on ? dot(frame, i) : HOP[0];
    return <T key={v} tone={on || waiting || jump ? AI[v] : 'textHint'} bold>{sign}</T>;
  });
  const names = working.map((v) => NAMES[v]), who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
  const says = waiting ? `waiting for you${later ? `. The others go on: ${later} new after your answer` : ''}` : joy ? 'one more done!' : who ? `${who} ${names.length > 1 ? 'are' : 'is'} ${DOING[step] ?? 'thinking'}` : 'getting ready';
  const room = Math.max(8, width - 6), full = [spent, spent.replace(/ tokens$/, '')].find((x) => x && says.length + x.length + 3 <= room);
  return <Text wrap="truncate-end">{dots} <T tone="textSecondary"> {cut(says, room)}</T>{full ? <T tone="textHint"> ({full})</T> : null}</Text>;
}
