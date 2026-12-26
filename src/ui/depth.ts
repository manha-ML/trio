// Decides once how many colours this terminal can show.

/** 0 = no colours, 4 = only the terminal's own sixteen, 8 = 256 colours, 24 = full colour. */
export type Depth = 0 | 4 | 8 | 24;
interface Out { isTTY?: boolean; getColorDepth?: (env?: object) => number }

export function depthOf(env: Record<string, string | undefined>, out: Out): Depth {
  if (env.NO_COLOR) return 0;
  const force = env.FORCE_COLOR, fixed = ({ 0: 0, false: 0, 1: 4, 2: 8, 3: 24 } as Record<string, Depth>)[force ?? ''];
  if (fixed !== undefined) return fixed;
  if (force === undefined && !out.isTTY) return 0;
  const n = out.getColorDepth?.(env) ?? 1;
  return n >= 24 ? 24 : n >= 8 ? 8 : n >= 4 || force !== undefined ? 4 : 0;
}

export const DEPTH: Depth = depthOf(process.env, process.stdout);
