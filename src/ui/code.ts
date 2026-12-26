import type { Tone } from './theme.js';

export interface Token { text: string; tone: Tone }
type Family = 'c' | 'python' | 'ruby' | 'shell' | 'powershell' | 'sql' | 'json' | 'data' | 'css' | 'markup';

const FAMILY: Record<string, Family> = Object.fromEntries((Object.entries({
  c: 'js jsx mjs cjs ts tsx mts cts javascript typescript java kt kts kotlin go golang rs rust c h cc cpp cxx hpp cs csharp swift dart scala php groovy gradle proto jsonc json5',
  python: 'py python python3 pyi', ruby: 'rb ruby', shell: 'sh bash zsh shell console fish dockerfile makefile make', powershell: 'ps1 psm1 powershell pwsh',
  sql: 'sql psql mysql sqlite', json: 'json', data: 'yaml yml toml ini env conf cfg properties', css: 'css scss less', markup: 'html htm xml svg vue svelte',
}) as [Family, string][]).flatMap(([f, names]) => names.split(' ').map((n) => [n, f])));
/** From the word after ``` or from a file name. Unknown languages stay plain. */
export const language = (name: string): Family | null => FAMILY[(/([\w+#]+)["')]*$/.exec(name.trim())?.[1] ?? '').toLowerCase()] ?? null;

const words = (s: string): Set<string> => new Set(s.split(' '));
const KEYWORDS: Partial<Record<Family, Set<string>>> = {
  c: words('abstract actual as async await break case catch chan class companion const constructor continue crate data debugger declare default defer delete do dyn else enum expect export extends extern final finally fn for foreach from fun func function get go goto guard if impl implements import in infer init inline instanceof interface internal is keyof let loop match mod move mut namespace new object of open operator out override package private protected pub public range readonly ref return sealed select self set static struct super suspend switch template this throw throws trait try type typealias typedef typeof union unsafe until use using val var virtual void volatile when where while with yield'),
  python: words('and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return self try while with yield'),
  ruby: words('alias and begin break case class def do else elsif end ensure for if in module next not or redo require rescue retry return self super then undef unless until when while yield'),
  shell: words('if then else elif fi for in do done while until case esac function return export local set unset exit source select FROM RUN COPY ADD CMD ENTRYPOINT ENV ARG WORKDIR EXPOSE USER'),
  powershell: words('begin break catch class continue do else elseif end exit filter finally for foreach function if in param process return switch throw try until using while'),
  sql: words('add all alter and as asc begin between by cascade case check column commit constraint create cross default delete desc distinct drop else end exists foreign from full group having in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then transaction union unique update using values view when where with'),
};
/** Words that are just as often names, so they only count when something follows them the way it follows a keyword. */
const MAYBE = words('actual as chan companion crate data expect from get in init is match mod move object of open operator out range ref select self set template type union use using when where');
const FIXED = words('true false null undefined nil none None True False NaN Infinity NULL TRUE FALSE');
const TYPES = words('any bigint bool boolean byte bytes char complex128 dict double error f32 f64 float float32 float64 frozenset i8 i16 i32 i64 i128 int int8 int16 int32 int64 isize list long never number object rune short str string symbol tuple u8 u16 u32 u64 u128 uint uint8 uint16 uint32 uint64 unknown usize varchar text integer timestamp uuid');

const TEXT = String.raw`"(?:\\[\s\S]|[^"\\\n])*"?|(?<![\p{L}\p{N}])'(?:\\[\s\S]|[^'\\\n])*'?`;
const NUMBER = String.raw`(?<![\p{L}\p{N}_$])(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)n?`;
const COMMENT: Record<Family, string> = {
  c: String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, css: String.raw`\/\*[\s\S]*?(?:\*\/|$)`, sql: String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, json: '(?!)',
  python: '#[^\\n]*', ruby: '#[^\\n]*', shell: String.raw`(?<![^\s;])#[^\n]*`, data: String.raw`(?<![^\s])[#;][^\n]*`, powershell: String.raw`<#[\s\S]*?(?:#>|$)|#[^\n]*`, markup: String.raw`<!--[\s\S]*?(?:-->|$)`,
};
const LONG: Partial<Record<Family, string>> = { c: '`(?:\\\\[\\s\\S]|[^`\\\\])*`?', python: String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)` };
const made = new Map<Family, RegExp>();
function pattern(f: Family): RegExp {
  let r = made.get(f); if (r) return r;
  const parts = [`(?<comment>${COMMENT[f]})`];
  if (f === 'markup') parts.push(String.raw`(?<keyword><\/?[A-Za-z][\w:.-]*|\/?>)`, String.raw`(?<string>(?<==)(?:"[^"]*"?|'[^']*'?))`, String.raw`(?<property>(?<=\s)[\w:@.-]+(?==))`, String.raw`(?<word>[^\s<>="']+)`);
  else {
    parts.push(`(?<string>${LONG[f] ? `${LONG[f]}|` : ''}${TEXT})`);
    if (f === 'c') parts.push(String.raw`(?<regex>\/(?![*/ ])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\/\\\n[])+\/[dgimsuvy]*)`);
    if (f === 'c' || f === 'python' || f === 'css') parts.push(String.raw`(?<special>(?<![\p{L}\p{N}])@[\p{L}_][\w.-]*)`);
    if (f === 'data') parts.push(String.raw`(?<property>(?<=^[ \t]*(?:- +|export +)?)[\w.\/-]+(?=[ \t]*[:=](?:\s|$|\S)))`);
    if (f === 'css') parts.push(String.raw`(?<property>(?<![\w-])[\w-]+(?=\s*:\s))`);
    parts.push(`(?<number>${NUMBER})`, String.raw`(?<word>[\p{L}_$][\p{L}\p{N}_$]*)`);
  }
  r = new RegExp(`${parts.join('|')}|(?<space>\\s+)|(?<other>[\\s\\S])`, 'gmu'); made.set(f, r); return r;
}

function word(f: Family, w: string, before: string, after: string): Tone {
  if (f === 'markup') return 'codeVariable';
  if (f === 'sql') return KEYWORDS.sql!.has(w.toLowerCase()) ? 'codeKeyword' : TYPES.has(w.toLowerCase()) ? 'codeType' : after === '(' ? 'codeFunction' : 'codeVariable';
  if (before === '.') return after === '(' ? 'codeFunction' : 'codeProperty';
  if (FIXED.has(w)) return 'codeNumber';
  if (KEYWORDS[f]?.has(w) && !(MAYBE.has(w) && /[(.:,)=;\]]/.test(after || ';'))) return 'codeKeyword';
  if (after === ':' && /[{,\n]/.test(before || '\n') && f !== 'shell') return 'codeProperty';
  if (TYPES.has(w) && after !== '(' && f !== 'shell') return 'codeType';
  if (/^\p{Lu}(?=.*\p{Ll}|$)/u.test(w) && f !== 'shell' && f !== 'css') return 'codeType';
  return after === '(' ? 'codeFunction' : 'codeVariable';
}

/** Splits code into coloured pieces. Joined together they are exactly the input. No parser: it goes by the look of words and signs. */
export function tokens(code: string, f: Family | null): Token[] {
  if (!f) return code ? [{ text: code, tone: 'textMain' }] : [];
  const out: Token[] = [], re = pattern(f); let before = '';
  const add = (text: string, tone: Tone): void => { const last = out.at(-1); if (last && (last.tone === tone || !text.trim())) last.text += text; else out.push({ text, tone }); };
  re.lastIndex = 0;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    const g = m.groups!, t = m[0], next = /\S/.exec(code.slice(re.lastIndex, re.lastIndex + 40))?.[0] ?? '';
    if (g.space !== undefined) { add(t, 'codeOperator'); if (t.includes('\n') && before !== '{' && before !== ',') before = '\n'; continue; }
    if (g.comment !== undefined) { add(t, 'codeComment'); continue; }
    if (g.regex !== undefined && before && !/[=(,:[!&|?{};\n>]/.test(before)) { re.lastIndex = m.index + 1; add(t[0]!, 'codeOperator'); before = t[0]!; continue; } // a division
    if (g.string !== undefined) add(t, f === 'json' && next === ':' ? 'codeProperty' : 'codeString');
    else if (g.regex !== undefined || g.special !== undefined) add(t, 'codeSpecial');
    else if (g.keyword !== undefined) add(t, 'codeKeyword');
    else if (g.property !== undefined) add(t, 'codeProperty');
    else if (g.number !== undefined) add(t, 'codeNumber');
    else if (g.word !== undefined) { const tone = word(f, t, before, next); add(t, tone); before = tone === 'codeKeyword' ? '=' : 'a'; continue; }
    else { add(t, 'codeOperator'); before = t; continue; }
    before = 'a';
  }
  return out;
}
