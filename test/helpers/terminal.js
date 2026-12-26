// A made-up terminal for the real screen: type keys into it and read what it shows.
import { PassThrough, Writable } from 'node:stream';
export const plain = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, '');
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function open(element, { columns = 100, rows = 40, measure = false } = {}) {
  const { render } = await import('ink');
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode() { return this; }, ref() { return this; }, unref() { return this; } });
  let frame = '', peak = 0;
  const stdout = Object.assign(new Writable({ write(c, _e, ok) { const s = String(c); if (plain(s).trim()) { frame = s; peak = Math.max(peak, plain(s).replace(/\n$/, "").split("\n").length); } ok(); } }), { isTTY: true, columns, rows });
  const ink = render(element, { stdin, stdout, stderr: stdout, ...(measure ? { interactive: true } : { debug: true }), exitOnCtrlC: false, patchConsole: false });
  const t = {
    stdin, raw: () => frame,
    /** With "measure", a redraw writes only the moving part, without the chat above it. So this is how tall that part is. */
    height: () => plain(frame).replace(/\n$/, '').split('\n').length, text: () => plain(frame),
    /** The tallest one since you asked last, also when it was on screen for a moment only. */
    peak: () => { const p = peak; peak = 0; return p; },
    async key(...keys) { for (const k of keys) { stdin.write(k); await wait(40); } await wait(90); },
    async see(what, ms = 5000) { const end = Date.now() + ms; while (Date.now() < end) { if (what.test(t.text())) return; await wait(30); } throw new Error(`Never saw ${what} in:\n${t.text()}`); },
    close: () => ink.unmount(),
  };
  await wait(120);
  return t;
}
