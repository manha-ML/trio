import { Box, Text } from 'ink';
import type { ReactNode } from 'react';
import { spans, styled } from './ansi.js';
import { Code, Diff, Spans, T } from './text.js';
import { fg, type Tone } from './theme.js';

/** Bold, `code`, *emphasis* and links inside one line. */
export function Inline({ text, tone = 'textMain' }: { text: string; tone?: Tone }): ReactNode {
  return <>{text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*]))/g).map((p, i) => {
    if (!p) return null;
    if (p.startsWith('**') && p.length > 4) return <T key={i} tone={tone} bold>{p.slice(2, -2)}</T>;
    if (p.startsWith('`') && p.length > 2) return <T key={i} tone="textLink">{p.slice(1, -1)}</T>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
    if (link) return <T key={i} tone="textLink"><T tone="textLink" underline>{link[1]}</T>{link[1] === link[2] ? '' : <T tone="textHint"> ({link[2]})</T>}</T>;
    return /^\*[^*]+\*$/.test(p) ? <T key={i} tone={tone} italic>{p.slice(1, -1)}</T> : <T key={i} tone={tone}>{p}</T>;
  })}</>;
}

/** Just enough markdown for a terminal: headings, lists, quotes, code blocks, tables as they are. */
export function Md({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [], looks = spans(text.replace(/\t/g, '  ')), lines = looks.map((x) => x.map((s) => s.text).join(''));
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!, fence = /^\s*```\s*([\w+#.-]*)/.exec(l);
    if (fence) {
      const from = i + 1;
      while (++i < lines.length && !/^\s*```/.test(lines[i]!)) { /* find the end */ }
      const code = lines.slice(from, i).join('\n'), own = looks.slice(from, i);
      out.push(<Box key={i} borderStyle="single" borderTop={false} borderRight={false} borderBottom={false} {...border('border')} paddingLeft={1} flexDirection="column">
        {/^(diff|patch)$/.test(fence[1]!) ? <Diff text={code} max={400} edit /> : own.some(styled) ? own.map((x, k) => <Spans key={k} line={x} />) : <Text>{code ? <Code text={code} lang={fence[1]!} /> : ' '}</Text>}
      </Box>);
      continue;
    }
    const head = /^(#{1,4})\s+(.*)/.exec(l), item = /^(\s*)([-*]|\d+[.)])\s+(.*)/.exec(l), quote = /^>\s?(.*)/.exec(l);
    if (styled(looks[i])) out.push(<Spans key={i} line={looks[i]!} />);
    else if (head) out.push(<T key={i} tone="textHeading" bold><Inline text={head[2]!} tone="textHeading" /></T>);
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) out.push(<T key={i} tone="border">{'─'.repeat(24)}</T>);
    else if (item) out.push(<Box key={i} paddingLeft={Math.min(item[1]!.length, 8)}><Box flexShrink={0}><T tone="textSecondary">{/\d/.test(item[2]!) ? item[2] : '•'} </T></Box><Text><Inline text={item[3]!} /></Text></Box>);
    else if (quote) out.push(<Text key={i}><T tone="border">│ </T><Inline text={quote[1]!} tone="textSecondary" /></Text>);
    else if (l.trim() || (i && lines[i - 1]!.trim())) out.push(<Text key={i}>{l.trim() ? <Inline text={l} /> : ' '}</Text>); // one empty line is enough
  }
  return <Box flexDirection="column">{out}</Box>;
}
/** A frame in one of trio's colours. */
export const border = (t: Tone): { borderColor?: string } => { const c = fg(t).color; return c ? { borderColor: c } : {}; };
