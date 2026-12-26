import { Box, Text } from 'ink';
import type { ReactNode } from 'react';
import { ACCENT, BAD, CODE, GOOD } from './theme.js';

/** Bold, `code`, *emphasis* and links inside one line. */
export function Inline({ text }: { text: string }): ReactNode {
  return <>{text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*]))/g).map((p, i) => {
    if (!p) return null;
    if (p.startsWith('**') && p.length > 4) return <Text key={i} bold>{p.slice(2, -2)}</Text>;
    if (p.startsWith('`') && p.length > 2) return <Text key={i} color={CODE}>{p.slice(1, -1)}</Text>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(p);
    if (link) return <Text key={i}><Text underline>{link[1]}</Text>{link[1] === link[2] ? '' : <Text dimColor> ({link[2]})</Text>}</Text>;
    return /^\*[^*]+\*$/.test(p) ? <Text key={i} italic>{p.slice(1, -1)}</Text> : <Text key={i}>{p}</Text>;
  })}</>;
}

/** Added lines green, removed lines red, places blue. */
export function Diff({ text, max }: { text: string; max: number }): ReactNode {
  const lines = text.replace(/\t/g, '  ').replace(/\n+$/, '').split('\n');
  const look = (l: string): object => (/^\+(?!\+\+)/.test(l) ? { color: GOOD } : /^-(?!--)/.test(l) ? { color: BAD } : /^@@/.test(l) ? { color: ACCENT } : /^(diff |\+\+\+|---|index )/.test(l) ? { bold: true } : { dimColor: true });
  return <Box flexDirection="column">
    {lines.slice(0, max).map((l, i) => {
      const stat = /^( .+\|\s+\d+ )(\+*)(-*)$/.exec(l); // one file in "git diff --stat"
      return stat ? <Text key={i} wrap="truncate-end">{stat[1]}<Text color={GOOD}>{stat[2]}</Text><Text color={BAD}>{stat[3]}</Text></Text> : <Text key={i} wrap="truncate-end" {...look(l)}>{l || ' '}</Text>;
    })}
    {lines.length > max && <Text dimColor>… {lines.length - max} more lines</Text>}
  </Box>;
}

/** Just enough markdown for a terminal: headings, lists, quotes, code blocks, tables as they are. */
export function Md({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [], lines = text.replace(/\t/g, '  ').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!, fence = /^\s*```\s*(\w*)/.exec(l);
    if (fence) {
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i]!)) code.push(lines[i]!);
      out.push(<Box key={i} borderStyle="single" borderTop={false} borderRight={false} borderBottom={false} borderDimColor paddingLeft={1}>
        {fence[1] === 'diff' ? <Diff text={code.join('\n')} max={400} /> : <Text color={CODE}>{code.join('\n') || ' '}</Text>}
      </Box>);
      continue;
    }
    const head = /^(#{1,4})\s+(.*)/.exec(l), item = /^(\s*)([-*]|\d+[.)])\s+(.*)/.exec(l), quote = /^>\s?(.*)/.exec(l);
    if (head) out.push(<Text key={i} bold {...(head[1]!.length < 3 ? { color: ACCENT } : {})}><Inline text={head[2]!} /></Text>);
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) out.push(<Text key={i} dimColor>{'─'.repeat(24)}</Text>);
    else if (item) out.push(<Box key={i} paddingLeft={Math.min(item[1]!.length, 8)}><Box flexShrink={0}><Text color={ACCENT}>{/\d/.test(item[2]!) ? item[2] : '•'} </Text></Box><Text><Inline text={item[3]!} /></Text></Box>);
    else if (quote) out.push(<Text key={i} dimColor>│ <Inline text={quote[1]!} /></Text>);
    else if (l.trim() || (i && lines[i - 1]!.trim())) out.push(<Text key={i}>{l.trim() ? <Inline text={l} /> : ' '}</Text>); // one empty line is enough
  }
  return <Box flexDirection="column">{out}</Box>;
}
