import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, utimesSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';

const mine = new Set<string>();
process.on('exit', () => { for (const f of mine) try { rmSync(f, { force: true }); } catch { /* the next window sees that we are gone */ } });

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };
/** Left behind by a crash: that program is gone, or nobody has touched the file for a while (another program can get the same number). */
function abandoned(file: string): boolean {
  try { return !alive(Number(readFileSync(file, 'utf8'))) || Date.now() - statSync(file).mtimeMs > 5 * 60_000; } catch { return true; }
}

/** Only one trio at a time gets this file. Returns how to give it back, or null when another trio has it. */
export function lock(file: string): (() => void) | null {
  if (mine.has(file)) return () => { /* the first caller gives it back */ };
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  for (let i = 0; i < 2; i++) {
    try {
      const fd = openSync(file, 'wx', 0o600); writeSync(fd, String(process.pid)); closeSync(fd);
      mine.add(file);
      const beat = setInterval(() => { try { const now = new Date(); utimesSync(file, now, now); } catch { /* gone */ } }, 30_000);
      beat.unref();
      return () => { clearInterval(beat); mine.delete(file); rmSync(file, { force: true }); };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      if (!abandoned(file)) return null;
      rmSync(file, { force: true });
    }
  }
  return null;
}
