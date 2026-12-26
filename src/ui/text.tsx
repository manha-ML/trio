import { Box, Text } from 'ink';
import { useMemo, type ReactNode } from 'react';
import { count, type Change } from '../core/change.js';
import { NAMES, type Vendor } from '../core/types.js';
import { plain, spans, type Span } from './ansi.js';
import { language, tokens } from './code.js';
import { AI, SIGN, bg, fg, theme, type Tone } from './theme.js';

/** All text on the screen goes through here, so nothing falls back to the terminal's own colours. */
export function T({ tone = 'textMain', on, ...rest }: { tone?: Tone; on?: Tone; bold?: boolean; italic?: boolean; underline?: boolean; wrap?: 'wrap' | 'truncate-end'; children?: ReactNode }): ReactNode {
  return <Text {...fg(tone)} {...(on ? bg(on) : {})} {...rest} />;
}
/** Text that brings its own colours along, already turned into trio's. */
export const Spans = ({ line, tone = 'textMain' }: { line: Span[]; tone?: Tone }): ReactNode => <T tone={tone}>{line.length ? line.map(({ text, ...look }, i) => <Text key={i} {...fg(tone)} {...look}>{text}</Text>) : ' '}</T>;

/** Where you type. The usual sign is swapped colours, and without any colours that would be nothing at all. */
export function Cursor({ at }: { at: string | undefined }): ReactNode { return theme().depth ? <Text inverse>{at ?? ' '}</Text> : <T>{at === undefined ? SIGN.bar : `${SIGN.bar}${at}`}</T>; }

/** A chosen row. With 256 colours its text is always the main text colour. */
export const rowTone = (chosen: boolean, tone: Tone): Tone => (chosen && theme().depth === 8 ? 'textMain' : tone);
export function Row({ chosen, children }: { chosen: boolean; children: ReactNode }): ReactNode {
  return <Box {...(chosen ? bg('bgSelected') : {})}><Text wrap="truncate-end"><T tone="borderFocused">{chosen ? SIGN.bar : ' '} </T>{children}</Text></Box>;
}

const BUTTON = { main: 'buttonMain', approve: 'buttonApprove', deny: 'buttonDeny' } as const;
/** A filled button. "focus" is where the keyboard is: the hover colour and the bar of the focused border. */
export function Button({ kind, state, children }: { kind: keyof typeof BUTTON; state: 'normal' | 'focus' | 'pressed' | 'disabled'; children: ReactNode }): ReactNode {
  const off = state === 'disabled', fill = off ? 'buttonDisabled' as const : `${BUTTON[kind]}${({ normal: '', focus: 'Hover', pressed: 'Pressed' } as const)[state]}` as const;
  return <Text wrap="truncate-end"><T tone="borderFocused">{state === 'focus' || state === 'pressed' ? SIGN.bar : ' '} </T><T tone={off ? 'buttonDisabledText' : 'buttonText'} on={fill} bold={state !== 'normal' && !off}> {children} </T></Text>;
}

/** Code in its colours. "lang" is the word after ``` or a file name. */
export function Code({ text, lang }: { text: string; lang: string }): ReactNode {
  const list = useMemo(() => tokens(text, language(lang)), [text, lang]);
  return <>{list.map((t, i) => <T key={i} tone={t.tone} {...(t.tone === 'codeKeyword' ? { bold: true } : t.tone === 'codeComment' ? { italic: true } : {})}>{t.text}</T>)}</>;
}

/**
 * A change, line by line: tinted rows, a coloured + or -, and the code in its own colours on top. Text that is not a
 * change, such as the output of a command, is shown as it is.
 */
export function Diff({ text, max, files = [], edit = false }: { text: string; max: number; /** the changed files, when they are known */ files?: string[]; /** always a change, even without the usual headers */ edit?: boolean }): ReactNode {
  const { lines, change } = useMemo(() => { const all = spans(text.replace(/\t/g, '  ').replace(/\n+$/, '')); return { lines: all.map((look) => ({ look, l: look.map((s) => s.text).join('') })), change: edit || all.some((x) => /^(diff --git |@@ )/.test(x[0]?.text ?? '') || /^(diff --git |@@ )/.test(x.map((s) => s.text).join(''))) }; }, [text, edit]);
  let lang = files[0] ?? '';
  const row = ({ look, l }: { look: Span[]; l: string }, i: number): ReactNode => {
    const stat = /^( .+\|\s+\d+ )(\+*)(-*)$/.exec(l); // one file in "git diff --stat"
    if (stat) return <T key={i} tone="textMain" wrap="truncate-end">{stat[1]}<T tone="diffAdded">{stat[2]}</T><T tone="diffRemoved">{stat[3]}</T></T>;
    if (!change) return <Text key={i} wrap="truncate-end"><Spans line={look} /></Text>;
    // "--- " can also be a removed line that starts with "-- ". The two header lines always come together.
    const head = l.startsWith('diff --git ') || files.includes(l) || (l.startsWith('--- ') && lines[i + 1]?.l.startsWith('+++ ')) || (l.startsWith('+++ ') && lines[i - 1]?.l.startsWith('--- '));
    if (head) { if (!l.endsWith('/dev/null')) lang = l; return <T key={i} tone="diffFile" bold wrap="truncate-end">{l}</T>; }
    if (l.startsWith('@@')) return <T key={i} tone="diffHunk" wrap="truncate-end">{l}</T>;
    const sign = l[0];
    if (sign === '+' || sign === '-') return <Box key={i} {...bg(sign === '+' ? 'bgAdded' : 'bgRemoved')}><Text wrap="truncate-end"><T tone={sign === '+' ? 'diffAdded' : 'diffRemoved'} bold>{sign}</T><Code text={l.slice(1)} lang={lang} /></Text></Box>;
    if (/^(index |new file|deleted file|old mode|new mode|similarity|rename |copy |Binary |\\ )/.test(l)) return <T key={i} tone="textHint" wrap="truncate-end">{l}</T>;
    return <Text key={i} wrap="truncate-end">{l ? <Code text={l} lang={lang} /> : ' '}</Text>;
  };
  return <Box flexDirection="column">
    {lines.slice(0, max).map(row)}
    {lines.length > max && <T tone="textHint">… {lines.length - max} more lines</T>}
  </Box>;
}

/** The most lines of code one edit shows in the chat. */
const SHOWN = 12;
/** What an AI just changed in a file, while it works: the file, how much, and the first lines with their numbers. */
export function Changed({ who, label, changes }: { who: Vendor; label: string; changes: Change[] }): ReactNode {
  const file = changes[0]!, plus = count(changes, '+'), minus = count(changes, '-');
  const rows = changes.flatMap((c, k) => { let n = c.at ?? 0; return [...(k ? [null] : []), ...c.lines.map((l) => { const at = n; if (l[0] !== '-') n++; return { sign: l[0]!, text: plain(l.slice(1)).replace(/\t/g, '  '), at: c.at === undefined ? '' : String(at) }; })]; });
  const wide = Math.max(2, ...rows.map((r) => r?.at.length ?? 0)), left = rows.slice(SHOWN).filter(Boolean).length;
  return <Box flexDirection="column" marginTop={1}>
    <Text wrap="truncate-end">  <T tone={AI[who]}>{SIGN.dot} {NAMES[who]}</T><T tone="textHint"> {label === 'chat' ? '' : `${label} `}{file.file === 'new' ? 'writes' : file.file === 'gone' ? 'deletes' : 'changes'} </T><T tone="diffFile" bold>{plain(file.path)}</T>{plus ? <T tone="diffAdded"> +{plus}</T> : null}{minus ? <T tone="diffRemoved"> -{minus}</T> : null}{file.hidden ? <T tone="textHint"> (not shown, it may hold secrets)</T> : null}</Text>
    {rows.slice(0, SHOWN).map((r, i) => (r === null ? <T key={i} tone="textHint">{'    '}{'⋮'.padStart(wide)}</T>
      : <Box key={i} marginLeft={4} {...(r.sign === ' ' ? {} : bg(r.sign === '+' ? 'bgAdded' : 'bgRemoved'))}><Text wrap="truncate-end"><T tone="codeLineNumber">{r.at.padStart(wide)} </T><T tone={r.sign === '+' ? 'diffAdded' : r.sign === '-' ? 'diffRemoved' : 'textHint'} bold={r.sign !== ' '}>{r.sign} </T><Code text={r.text} lang={file.path} /></Text></Box>))}
    {left > 0 && <T tone="textHint">{'    '}… {left} more line{left === 1 ? '' : 's'}</T>}
  </Box>;
}
