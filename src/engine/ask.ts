import type { z } from 'zod';
import type { TurnOpts, TurnResult } from '../agents/base.js';

export interface Asker { turn(o: TurnOpts): Promise<TurnResult> }

/** Find the JSON answer in a reply: the last ```json block, otherwise the last complete {...}. */
export function extractJson(text: string): unknown {
  const blocks = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)\n\s*```/g)].map((m) => m[1]!);
  const tries = blocks.reverse();
  // Fences inside string values can cut a block short, so also try whole objects by matching braces.
  const starts = [...text.matchAll(/\{/g)].map((m) => m.index);
  for (const s of starts.slice(0, 50)) {
    let depth = 0, str = false, esc = false;
    for (let i = s; i < text.length; i++) {
      const c = text[i];
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = str; continue; }
      if (c === '"') str = !str;
      else if (!str && c === '{') depth++;
      else if (!str && c === '}' && --depth === 0) { tries.push(text.slice(s, i + 1)); break; }
    }
  }
  for (const t of tries) { try { const v = JSON.parse(t) as unknown; if (v && typeof v === 'object') return v; } catch { /* next */ } }
  throw new Error('no JSON object found in the answer');
}

/**
 * Ask for a structured answer. The same way for all three AIs: ask, check the shape in code, and give one chance to repair.
 * `extra` lets the caller add rules a schema cannot express.
 */
export async function askJson<S extends z.ZodType>(agent: Asker, o: TurnOpts, schema: S, extra?: (v: z.infer<S>) => string[]): Promise<{ value: z.infer<S>; turn: TurnResult; turns: number }> {
  let turn = await agent.turn(o), problem = '';
  for (let i = 1; ; i++) {
    try {
      const parsed = schema.safeParse(extractJson(turn.text));
      if (parsed.success) {
        const more = extra?.(parsed.data) ?? [];
        if (!more.length) return { value: parsed.data, turn, turns: i };
        problem = more.join('\n');
      } else problem = parsed.error.issues.slice(0, 8).map((e) => `${e.path.join('.') || 'answer'}: ${e.message}`).join('\n');
    } catch (e) { problem = (e as Error).message; }
    if (i >= 3) throw new Error(`${o.label}: the answer was still not usable after ${i} tries (${problem.split('\n')[0]})`);
    turn = await agent.turn({ ...o, session: turn.session, prompt: `Your answer could not be used:\n${problem}\n\nSend the complete corrected JSON object again in a \`\`\`json block, nothing else.` });
  }
}
