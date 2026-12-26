// Prints one screen with every colour in use, made from the real parts of trio. Build first, then:
//   node scripts/theme-sample.js [dark|light] [--256] [--no-color]
const args = process.argv.slice(2);
if (args.includes('--no-color')) process.env.NO_COLOR = '1';
else if (args.includes('--256')) process.env.FORCE_COLOR = '2';
await import('../dist/ui/load.js');
const { Box, Text, renderToString } = await import('ink');
const { createElement: h } = await import('react');
const { Message, Line } = await import('../dist/ui/panels.js');
const { Button, Changed, Code, Diff, Row, T } = await import('../dist/ui/text.js');
const { Hop } = await import('../dist/ui/loader.js');
const { SIGN, bg, setScheme, theme } = await import('../dist/ui/theme.js');
const { findTheme } = await import('../dist/ui/background.js');
await findTheme('auto');
const want = args.find((x) => x === 'dark' || x === 'light'); if (want) setScheme(want);

const width = Math.max(60, Math.min(process.stdout.columns || 90, 100));
const gap = h(Text, null, ' '), title = (text) => h(T, { tone: 'textHeading', bold: true }, text);
const line = (...parts) => h(Text, null, ...parts.map((p, i) => (typeof p === 'string' ? h(T, { key: i }, p) : h(Text, { key: i }, p))));
const status = (tone, sign, text) => h(Box, { marginRight: 3 }, h(T, { tone }, sign, ' ', text));
const buttons = (kind, label) => h(Box, null, ...['normal', 'focus', 'pressed', 'disabled'].map((state) => h(Box, { key: state, width: Math.floor((width - 4) / 4) }, h(Button, { kind, state }, label))));
const names = ['', '1', '2', '3', '4', '5', '6', '7'], git = names.map((n) => `\x1b[3${n || 0}m■\x1b[0m`).join(' ') + '  ' + names.map((n) => `\x1b[9${n || 0}m■\x1b[0m`).join(' ');

const { compare, whole } = await import('../dist/core/change.js');
const OLD = 'export function total(items) {\n  let sum = 0;\n  for (const i of items) sum += i.price;\n  return sum;\n}\n', NEW = 'export function total(items, tax = 0.18) {\n  let sum = 0;\n  for (const i of items) sum += i.price * i.count;\n  return Math.round(sum * (1 + tax));\n}\n';
const CODE = `import { price } from './shop.js';
/** Adds up the cart. */
@cached
export async function total(items: Item[], code = null) {
  const cheap = items.filter((x) => /^sale-/.test(x.name));
  if (cheap.length > 10) return { amount: 0.9 * price(items), ok: true };
  throw new Error("Nothing in the cart");
}`;
const DIFF = `diff --git a/src/cart.js b/src/cart.js
--- a/src/cart.js
+++ b/src/cart.js
@@ -1,3 +1,4 @@
 export function total(items) {
-  return items.length; // wrong
+  const all = items.map((x) => x.price * x.amount);
+  return all.reduce((a, b) => a + b, 0);
 }`;
const screen = h(Box, { flexDirection: 'column', width, paddingX: 1, ...bg('bgApp') },
  h(Line, { item: { id: 0, t: 'welcome' }, root: '~/projects/shop', version: ` sample: ${theme().scheme}, ${{ 0: 'no colours', 4: '16 colours', 8: '256 colours', 24: 'full colour' }[theme().depth]}` }),
  h(Message, { who: 'claude', role: 'manager', text: 'The cart needs **two changes**. See `src/cart.js` and [the guide](https://example.com/guide).' }),
  h(Message, { who: 'gpt', role: 'advisor', text: 'Agreed. Add a test for an empty cart first.' }),
  h(Message, { who: 'gemini', role: 'T1', text: '- built the total\n- all 12 tests pass\n> small steps' }),
  gap, title('Status'),
  h(Box, { flexWrap: 'wrap' }, status('statusSuccess', SIGN.ok, 'done'), h(Box, { marginRight: 3 }, h(Text, null, h(Hop), h(T, { tone: 'statusRunning' }, ' running'))), status('statusCaution', SIGN.caution, 'waiting for you'), status('statusWarning', SIGN.warning, 'risky'), status('statusError', SIGN.no, 'failed')),
  gap, title('Buttons: normal, focus or hover, pressed, disabled'), buttons('main', 'Build it'), buttons('approve', 'Approve'), buttons('deny', 'Stop'),
  gap, title('Menu'), h(Row, { chosen: true }, h(T, null, '/team   whole team')), h(Row, { chosen: false }, h(T, { tone: 'textLink' }, '/solo'), h(T, { tone: 'textSecondary' }, '   one builds, one reviews')),
  line(h(T, { tone: 'textSecondary' }, '  found: '), 'src/', h(T, { tone: 'codeMatchText', on: 'codeMatch' }, 'cart'), '.js', h(T, { tone: 'textDisabled' }, '   switched off')),
  gap, title('Code'),
  ...CODE.split('\n').map((l, i) => h(Text, { key: `c${i}`, wrap: 'truncate-end' }, h(T, { tone: i === 3 ? 'codeLineCurrent' : 'codeLineNumber' }, ` ${i + 1}  `), h(Code, { text: l, lang: 'ts' }))),
  line(h(T, { tone: 'codeLineNumber' }, ' 9  '), h(T, { tone: 'codeError', underline: true }, 'retrun'), h(T, { tone: 'codeOperator' }, ';')),
  gap, title('Code while it is being written'), h(Changed, { who: 'gpt', label: 'T2', changes: compare('src/cart.js', OLD, NEW, 11) }), h(Changed, { who: 'gemini', label: 'T3', changes: whole('src/tax.ts', CODE.repeat(3), 'new') }),
  gap, title('Change'), h(Diff, { text: DIFF, max: 20 }),
  gap, title("Another tool's 16 colours, as trio shows them"), h(Diff, { text: git, max: 1 }), h(Diff, { text: 'full colour purple \x1b[38;2;160;80;240m■\x1b[0m  256-colour purple \x1b[38;5;129m■\x1b[0m', max: 1 }), gap);
console.log(renderToString(screen, { columns: width }));
