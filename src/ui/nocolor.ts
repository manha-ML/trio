// Must be the first import of the program. The colour library reads the environment once, when it is loaded, and does
// not know NO_COLOR (no-color.org). FORCE_COLOR is taken away again, so the programs trio starts see your own settings.
if (process.env.NO_COLOR && process.env.FORCE_COLOR === undefined) {
  process.env.FORCE_COLOR = '0';
  await import('ink');
  delete process.env.FORCE_COLOR;
}
export {};
