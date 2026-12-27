import { Text, useAnimation } from 'ink';
import { useRef, type ReactNode } from 'react';
import { NAMES, VENDORS, type Vendor } from '../core/types.js';
import { T } from './text.js';
import { AI, FACE, HOP, cut, type Tone } from './theme.js';

/** One jump: up, down, and a short rest on the ground. */
const STEP = 130, JUMP = [0, 1, 2, 1, 0, 0] as const;
const dot = (frame: number, place = 0): string => HOP[JUMP[(((frame - place) % JUMP.length) + JUMP.length) % JUMP.length]!];

/** trio's own sign for "working": a dot that hops, in the colour of the AI that works. The same for all three. */
export function Hop({ who }: { who?: Vendor }): ReactNode {
  const { frame } = useAnimation({ interval: STEP });
  return <T tone={who ? AI[who] : 'statusRunning'} bold>{dot(frame, who ? VENDORS.indexOf(who) : 0)}</T>;
}

/** What the three are doing in each step, in a few words. Only true things: who works comes from the team itself. */
const DOING = ['thinking up ideas', 'reading each other\'s ideas', 'making one plan', 'checking the plan', 'agreeing on the plan', 'choosing who builds what', 'building', 'looking at it all together'];
/** One picture of the three: pieces of text with their colour. */
export type Piece = { text: string; tone: Tone; bold?: boolean };
const WIDE = 23, HOLD = 3;
/**
 * Three little faces that throw each other the work. Only those who really work catch it, the others sleep. Who works alone
 * plays with it alone. "party": a task is done, or you press a key. "still": trio waits for you, and they all look at you.
 */
export function faces(team: readonly Vendor[], working: readonly Vendor[], frame: number, mood: 'work' | 'party' | 'still'): Piece[] {
  const on = team.map((v) => working.includes(v)), who = on.flatMap((x, i) => (x ? [i] : [])), place = (i: number): number => 1 + i * 8, sky: (Piece | undefined)[] = [];
  let holds = -1;
  if (mood === 'work' && who.length === 1) {
    const i = who[0]!; sky[i < team.length - 1 || !i ? place(i) + 6 : place(i) - 2] = { text: dot(frame), tone: AI[team[i]!], bold: true };
  } else if (mood === 'work' && who.length) {
    // There and back: a short rest in the hands of everyone who works, and three steps through the air between two places.
    const way: { at?: number; x?: number; y?: 0 | 1 | 2; by?: number }[] = [];
    const lap = [...who, ...who.slice(1, -1).reverse()];
    lap.forEach((i, n) => {
      const next = lap[(n + 1) % lap.length]!, step = Math.sign(next - i);
      for (let k = 0; k < HOLD; k++) way.push({ at: i });
      for (let p = i; p !== next; p += step) for (const k of step > 0 ? [5, 6, 7] : [-1, -2, -3]) way.push({ x: place(p) + k, y: Math.abs(k) === 6 || k === -2 ? 2 : 1, by: i });
    });
    const now = way[frame % way.length]!;
    if (now.at !== undefined) holds = now.at; else sky[now.x!] = { text: HOP[now.y!]!, tone: AI[team[now.by!]!], bold: true };
  }
  const out: Piece[] = [], up = mood === 'party' && frame % 4 < 2;
  for (let x = 0; x < (team.length - 1) * 8 + 7;) {
    const i = (x - 1) / 8, v = Number.isInteger(i) ? team[i] : undefined;
    if (v) {
      const awake = on[i]! || mood !== 'work', face = mood === 'party' || holds === i ? FACE.glad : !awake ? FACE.sleep : mood === 'work' && (frame + i * 9) % 28 < 2 ? FACE.blink : FACE.open;
      out.push({ text: face, tone: awake ? AI[v] : 'textHint', bold: awake }); x += face.length; continue;
    }
    // Both arms go up when there is something to be glad about.
    const arm = up && (x % 8 === 0 ? team[x / 8] : x % 8 === 6 ? team[(x - 6) / 8] : undefined);
    out.push(arm ? { text: x % 8 === 0 ? '\\' : '/', tone: AI[arm], bold: true } : sky[x] ?? { text: ' ', tone: 'textHint' }); x++;
  }
  return out;
}
/** A soft light that runs over the words, so you see from the corner of your eye that something goes on. */
function Shine({ text, frame, on }: { text: string; frame: number; on: boolean }): ReactNode {
  const all = [...text], at = on ? (frame % Math.ceil((all.length + 24) / 2)) * 2 - 6 : -99, a = Math.max(0, at), b = Math.max(0, at + 6);
  return <><T tone="textSecondary">{all.slice(0, a).join('')}</T><T tone="textMain" bold>{all.slice(a, b).join('')}</T><T tone="textSecondary">{all.slice(b).join('')}</T></>;
}
/** The three at work, with what they do and since when. In a narrow window they are one hopping dot each. */
export function Trio({ team, working, mind = false, step, done, waiting, later = 0, spent = '', poked, width }: { team: Vendor[]; working: Vendor[]; /** TRIO itself is thinking */ mind?: boolean; /** place in DOING, or -1 */ step: number; /** finished tasks */ done: number; waiting: boolean; /** how much the others said meanwhile */ later?: number; /** time and tokens of all of them, such as "6m 20s" */ spent?: string; /** when you pressed a key last; asked anew for every picture */ poked: () => number; width: number }): ReactNode {
  const { frame } = useAnimation({ interval: STEP, isActive: !waiting }), last = useRef({ done, at: 0 });
  if (done !== last.current.done) last.current = { done, at: done > last.current.done ? Date.now() : 0 };
  const now = Date.now(), joy = !waiting && now - last.current.at < 1800, jump = joy || (!waiting && now - poked() < 350), wide = width >= 72, small = wide ? WIDE - (3 - team.length) * 8 : team.length;
  const three = wide ? faces(team, working, frame, waiting ? 'still' : jump ? 'party' : 'work').map((p, i) => <T key={i} tone={p.tone} bold={p.bold ?? false}>{p.text}</T>) : team.map((v, i) => {
    const on = working.includes(v), sign = waiting ? HOP[1] : jump ? HOP[1 + (frame % 2)]! : on ? dot(frame, i) : HOP[0];
    return <T key={v} tone={on || waiting || jump ? AI[v] : 'textHint'} bold>{sign}</T>;
  });
  const names = working.map((v) => NAMES[v]), who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
  const says = waiting ? `waiting for you${later ? `. The others go on: ${later} new after your answer` : ''}` : joy ? 'one more done!' : who ? `${who} ${names.length > 1 ? 'are' : 'is'} ${DOING[step] ?? 'thinking'}` : mind ? 'TRIO is thinking' : 'getting ready';
  const room = Math.max(8, width - small - 3), full = [spent, spent.replace(/ tokens$/, '')].find((x) => x && says.length + x.length + 3 <= room);
  return <Text wrap="truncate-end">{three}{wide ? null : ' '} <Shine text={cut(says, room)} frame={frame} on={!waiting} />{full ? <T tone="textHint"> ({full})</T> : null}</Text>;
}
