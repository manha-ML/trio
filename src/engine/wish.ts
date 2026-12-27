/** What you want to happen with the finished work, in your own words. Not set: you said nothing clear about it. */
export interface Wish { commit?: boolean; push?: boolean; /** also bring it into the main branch */ main?: boolean; /** you want to be asked or shown something first */ ask?: boolean }

/** Words that make it a request to the team, and not "the user clicks commit" or "the last commit". */
const ASKS = String.raw`(?:^|\b(?:and|then|please|also|finally|lastly|afterwards?|just|only|now|do|or|you\s+(?:should|must|can|will|may)|(?:you|sure|remember|want|need|have)\s+to)\s+|[&+/]\s*)(?:(?:run\s+)?git\s+)?`;
const NAME = String.raw`(?:origin/)?[\w.-]+/[\w./-]+`, MAIN = String.raw`(?:main|master|trunk)`;
const TARGET = String.raw`(?:(?:the|this|my|our)\s+)?(?:(?:same|current|remote|new)\s+)?(?:${MAIN}|origin|remote|upstream|github|gitlab|bitbucket|git|repo\w*|branch|develop\w*|dev|it|${NAME})\b`;
/** "on a new branch", "in github": places that can only mean git. */
const PLACE = String.raw`(?:(?:a|an|another|the|this|that|my|our|your|its|their)\s+)?(?:(?:new|separate|different|own|fresh|feature|same|current|remote|working|other)\s+){0,2}(?:branch|git\s?hub|gitlab|bitbucket)\b`;
const ENDS = String.raw`(?=\s*$|\s+(?:and|then|when|once|after|if|by|with|yourself|too|as\s+well)\b)`;
const WHAT = String.raw`(?:(?:it|them|this|that|these|all|everything)(?:\s+all)?|(?:all|both)\s+of\s+(?:it|them|this|that)|(?:(?:the|your|my|our|all|both|these|this)\s+){0,2}(?:(?:new|whole|full|final|finished|reviewed|feature)\s+)?(?:changes?|code|branch|commits?|work|results?|fix(?:es)?|files?)|(?:each|every)\s+(?:task|step|change|part|file|one)(?:\s+(?:on\s+its\s+own|separately))?)`;
/** Nothing else may be meant: "push it to the queue" has nothing to do with git. */
const REST = String.raw`(?=\s*$|\s+(?:when|once|after|if|and|yourself|too|as\s+well|directly|locally|with|at|by|using|for\s+me)\b|\s+in\s+(?:git|the\s+repo\S*|one|a\s+single)\b|\s+as\s+(?:one|a\s+single)\s+commit\b|\s+without\s+\w+ing\b|\s+(?:before|until|so\s+that)\b|\s+(?:now|please|automatically|immediately|right\s+away)${ENDS}|\s+(?:(?:straight|directly)\s+)?(?:on)?to\s+${TARGET}|\s+on\s+${TARGET}|\s+(?:on|to|onto|in|into|from|under)\s+${PLACE})`;
/** "push only feature/cart", "push origin main", "push main": the name of a branch right behind it. */
const NAMED = String.raw`\s+(?:only\s+)?(?:-u\s+)?(?:(?:the\s+)?branch\s+)?(?:(?!notif|messag|event|alert|data|item|update)(?:${NAME}|${MAIN})${ENDS}|(?:origin|upstream)\b)`;
const COMMIT = new RegExp(`${ASKS}(?:commit(?:\\s+${WHAT})?|(?:make|do|create)\\s+(?:a|one|the)\\s+(?:(?:clean|single|new|final|git)\\s+){0,2}commit)${REST}`, 'i'), PUSH = new RegExp(`${ASKS}push(?:(?:\\s+${WHAT})?${REST}|${NAMED})`, 'i');
const PAIR = `${ASKS}commit(?:\\s+${WHAT})?(?:\\s*(?:and\\s+then|and|then|&|\\+|/)\\s*|\\s+)(?:git\\s+)?push(?![\\w-])`;
const BOTH = new RegExp(`${PAIR}(?:(?:\\s+${WHAT})?${REST}|${NAMED})`, 'i');
/** "Commit and push the event to the subscribers": something else is meant, so it counts for nothing. */
const PAIRED = new RegExp(PAIR, 'i');
const JOIN = new RegExp(`\\bmerge\\b[^.;!\\n]{0,40}\\b(?:in)?to\\s+(?:the\\s+)?${MAIN}(?:\\s+branch)?${ENDS}|\\bfast[- ]?forward\\s+(?:the\\s+)?${MAIN}\\b`, 'i');
/** "Don't push", "never commit or push it", "without committing". */
const NO = (w: string): RegExp => new RegExp(String.raw`\b(?:do\s+not|don['’]?t|dont|never|not|no|nothing|without|avoid|skip|before|until|unless|instead\s+of)\b[^.;!\n]{0,24}\b${w}`, 'i');
const NOT = { commit: NO('commit'), push: NO('push'), main: NO('(?:merge|merging|fast[- ]?forward)') };
/** "Don't forget to push" and "not only commit but also push" forbid nothing. Every reader below goes through this first. */
const meant = (text: string): string => text
  // "Can you commit it?" is a request, not a question about git.
  .replace(/(?:^|(?<=[.;!?,\n]\s*))(?:(?:ok|okay|and|now|please)[\s,]+)?(?:can|could|would|will)\s+you\s+((?:(?!\bor\b)[^?.;!\n])*)\?/gi, 'please $1.')
  .replace(/\b(?:do\s+not|don['’]?t|dont|never)\s+(?:ever\s+)?(?:forget|hesitate|fail|neglect|omit|miss)(?:\s+to\b|\s*:|(?=\s+(?:the|a|that)\b))/gi, 'please')
  .replace(/\b(?:do\s+not|don['’]?t|dont)\s+(?:just|only|merely)\b/gi, 'please').replace(/\bnot\s+(?:only|just)\b/gi, ' ');
const REF = String.raw`([\w][\w./-]*[\w])`, QUOTE = '[`"\']', NEVER = String.raw`\b(?:do\s+not|don['’]?t|dont|never|not|without)\b`;
/** "Commit and push, but not to main": only that branch is ruled out, not the push. */
const KEEP = new RegExp(String.raw`${NEVER}[^.;!\n]{0,32}?\b(?:to|on|onto|into|in|touch\w*|chang\w*)\s+(?:the\s+)?(${MAIN}|develop(?:ment)?|dev|${NAME})(?=\s*$|[,:)]|\s+(?:branch|and|or|but|directly|yet|itself|until|before|without|please|again|for\s+now)\b)|\bleave\s+(?:the\s+)?(${MAIN})\b`, 'i');
/** The same inside a longer text, for any name: "never push it to X", "not on X but on Y", "do not commit, push or merge to X". */
const BARS = [String.raw`${NEVER}(?:\s+\w+)?\s+(?:commit|push|merge)\w*\b(?:(?!\bbut\b)[^.;:!\n]){0,40}?`, String.raw`${NEVER}(?:(?!\b(?:but|until|unless|instead|use|before|then)\b)[^.;,:!\n]){0,40}?`]
  .map((x) => new RegExp(String.raw`${x}\b(?:to|on|onto|into|touch\w*|chang\w*)\s+(?:the\s+)?(?:branch\s+)?(?:origin[\s/]+)?${QUOTE}?${REF}${QUOTE}?(?:\s+branch\b)?(?:\s*,?\s*but\b)?`, 'gi'))
  .concat(new RegExp(String.raw`\bleave\s+(?:the\s+)?${REF}(?:\s+branch)?\s+(?:alone|as|untouched)\b`, 'gi'));
const plainName = (n: string): string => n.replace(/^(?:refs\/heads\/|origin\/)/, '');
/** The branches your own words rule out, newest text last. Naming one later on, as where it should go, allows it again. */
export function barred(texts: string[], home = 'main'): Set<string> {
  const out = new Set<string>();
  for (const t of texts) {
    const now = new Set(BARS.flatMap((re) => [...meant(t).matchAll(re)].map((m) => plainName(m[1]!))));
    if (wish([t]).main === false || ['main', 'master', 'trunk'].some((x) => now.has(x))) now.add(home);
    const yes = branchIn(t, (n) => out.has(n)); if (yes && !now.has(yes)) out.delete(yes);
    for (const n of now) out.add(n);
  }
  return out;
}
/** Other things that are committed: a database transaction, a place in a queue. */
const OTHER = /\b(?:transactions?|rollback|savepoint|offsets?|kafka|sql|cursor)\b/i;
/** Questions about git, and things in the program you are building. */
const ELSE = /\b(?:how|why|what|button|click\w*|users?)\b|\?\s*$/i;
const FIRST = /\b(?:ask|show|tell|wait\s+for|check\s+with|let)\s+me\b|\bmy\s+(?:yes|ok|okay|approval|review|go)\b|\b(?:when|once|after|until|unless|if)\s+I\b/i;

/** Reads your own words, newest last. A later one wins over an earlier one. Only a clear request counts. */
export function wish(texts: string[]): Wish {
  const w: Wish = {};
  for (const text of texts) {
    const plain = meant(text).replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/(?<![\p{L}\d])(["'`])(?:(?!\1)[^\n])*\1(?![\p{L}\d])/gu, ' x ');
    let above = '';
    for (const line of plain.split('\n')) {
      // A text that was wrapped goes on in the next line, so "never" at the end of one line still counts for the next.
      const before = /^\s*[a-z]/.test(line) && !/[.;!?:]\s*$/.test(above) ? above.slice(-60) : ''; above = line;
      line.split(/[.;!]+(?=\s|$)|(?<=\?)/).forEach((sentence, at) => {
        if (OTHER.test(sentence)) return;
        if (FIRST.test(sentence) && /\b(?:commit|push|merge)/i.test(sentence)) w.ask = true;
        let no = false;
        for (const [i, part] of sentence.split(/[,:()]+(?=\s|$)|\bbut\b/i).entries()) {
          const s = part.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, ''); if (!s || ELSE.test(s)) continue;
          // "Do not commit, push or merge": the "not" goes on for the next words in the list.
          const all: string = `${at === 0 && i === 0 ? before : ''} ${no && /^(?:or\s+|and\s+)?(?:commit|push|merge)\b/i.test(s) ? 'do not ' : ''}${s}`;
          const keep = KEEP.exec(all), rest = all.replace(KEEP, ' '), said = s.replace(KEEP, ' ').trim();
          const not: Record<'commit' | 'push' | 'main', boolean> = { commit: NOT.commit.test(rest), push: NOT.push.test(rest), main: NOT.main.test(rest) }, both = BOTH.test(said);
          no = not.commit || not.push || not.main;
          if (!both && PAIRED.test(said) && !not.commit && !not.push) continue;
          if (not.commit) w.commit = false; else if (both || COMMIT.test(said)) w.commit = true;
          if (not.push) w.push = false; else if (both || PUSH.test(said)) { w.push = true; w.commit = true; }
          if (not.main || (keep && new RegExp(`^${MAIN}$`, 'i').test(keep[1] ?? keep[2] ?? ''))) w.main = false; else if (JOIN.test(said)) w.main = true;
        }
      });
    }
  }
  return w;
}
const FRESH = String.raw`(?:(?:a|another)\s+(?:\w+\s+)?|(?:new|separate|fresh)\s+(?:git\s+|feature\s+)?)branch\b(?!\s+(?:protection|names?|list|menu|office|page|picker)\b)`;
const NOFRESH = new RegExp(String.raw`\b(?:no|not|never|don['’]?t|dont|without)\s+(?:(?!but\b|instead\b|and\b|use\b)\w+\s+){0,3}${FRESH}`, 'gi');
/** A branch in git, and not one of your shops: the words behind it decide. "Create a new branch form" is about your product. */
const FORK = String.raw`(?:(?:(?:an?|another|the|your|its|my)\s+)?(?:(?:new|separate|fresh|different|own|feature|git|side|topic)\s+){1,3}|an?\s+|another\s+)branch\b`;
const THEN = String.raw`(?=\s*$|\s*[.,:;!?()"'${'`'}]|\s+(?:called|named|first|please|instead|again|too|yourself)\b|\s+(?:and|then|to)\s+(?:then\s+)?(?:commit|push|put|do|work|start|build|make|implement|switch|merge|add|use|fix|ship)\b|\s+(?:from|off)\s+(?:main|master|trunk|develop\w*|dev|here|this|it|origin|(?:the\s+)?(?:current|latest|last|main))\b|\s+for\s+(?:this|it|that|the\s+(?:work|feature|fix|changes?|task))\b|\s+with\s+(?:(?:the|my|your|these|this)\s+)?(?:changes?|work|code)\b|\s+[\w.]*[-_/][\w./-]*\w(?=\s*$|[,.]|\s+(?:and|then)\b))`;
const PRODUCT = String.raw`(?!\s+(?:protection|names?|list|menu|offices?|pages?|picker|forms?|selector|screens?|dashboard|reports?|managers?|cards?|buttons?|dialog|modal|tables?|views?|tabs?|fields?|records?|rows?|wizard|settings?|admin|users?|types?|model|entity|api|endpoint|module|section|codes?|ids?|details?|locations?|staff|stock)\b)`;
const THING = String.raw`(?:\s+(?:it|this|that|them|everything|all(?:\s+of\s+(?:it|this))?|(?:the|my|your|these|this|our)\s+(?:\w+\s+)?(?:work|changes?|code|fix|feature|task|results?)))?`;
const FORKS = [
  new RegExp(`${ASKS}(?:create|make|open|start|use)\\s+${FORK}${THEN}`, 'i'), new RegExp(`\\b(?:on|in|using)\\s+(?:(?:an?|the|your|its)\\s+)?(?:new|separate|fresh)\\s+(?:(?:git|feature)\\s+)?branch\\b${PRODUCT}`, 'i'),
  new RegExp(`\\bon\\s+${FORK}${THEN}`, 'i'), new RegExp(`\\b(?:commit|push|put|merge|work|do|save|ship|switch|bring|move)${THING}\\s+(?:only\\s+)?(?:on|in|to|onto|into|under|from)\\s+${FORK}${THEN}`, 'i')];
/** "On a new branch" without a name: then trio has to find one. */
export const newBranch = (text: string): boolean => meant(text).split(/[.;!?\n]+(?=\s|$)/).some((x) => { const y = x.replace(NOFRESH, ' '); return FORKS.some((re) => re.test(y)) || y.split(',').some((z) => FORKS[0]!.test(z.trim())); });
/** The other branch your words send the work to, or nothing. "Fields: name, branch: text" names none. */
export const toBranch = (texts: string[], here = ''): string | null => [...texts].reverse().map((t) => { const n = branchIn(t); return n && (n.includes('/') ? !/\b(?:fields?|columns?|props?|inputs?)\b/i.test(t) : /\b(?:commit|push|git|merge|checkout|switch)/i.test(t) || /\b(?:on|to|onto|in|use)\s+(?:(?:the|an?)\s+)?(?:new\s+)?(?:branch\b|["'`])/i.test(t)) ? n : null; }).find((n) => n && n !== here) ?? null;
const RULED = new RegExp(String.raw`${NEVER}(?:\s+(?!(?:and|then|but)\b)\w+){0,4}?\s+(?:to|on|onto|into)\s+(?:the\s+)?(?:branch\s+)?(?:origin[\s/]+)?${QUOTE}?${REF}`, 'gi');
/**
 * The safety net under all the reading above: do your words speak of another branch than "here"? When no name was understood
 * and this is true, trio asks, and does not take the branch you are on.
 */
export function elsewhere(texts: string[], here: string, exists: (name: string) => boolean = () => false): boolean {
  return texts.some((t) => meant(t).split(/[.;!?]+(?=\s|$)|\n/).some((line) => {
    if (!/\b(?:commit|push|merge|branch)/i.test(line)) return false;
    const x = line.replace(NOFRESH, ' ').replace(RULED, ' ');
    if (/\b(?:commit|push|merge|creat|mak|us|switch|check\s?out|work|open|start)\w*\b[^\n]*(?<!\b(?:this|current|same|main|master|trunk|the|my|our)\s+)(?<![\w/.-])branch\b(?!\s+(?:protection|offices?|pages?|list|menu|picker|managers?)\b)/i.test(x.replaceAll(`${here} branch`, ' '))) return true;
    if (!/\b(?:commit|push|merge)/i.test(x)) return false;
    if (/\b(?:on|to|onto|into|in|from)\s+(?:a|an|another|its|their|some|one)\s+(?:\w+\s+){0,2}branch\b/i.test(x)) return true;
    return [...x.matchAll(new RegExp(String.raw`\b(?:to|on|onto|into)\s+(?:the\s+)?(?:branch\s+)?(?:origin[\s/]+)?${QUOTE}?${REF}`, 'gi'))].map((m) => plainName(m[1]!)).some((n) => n !== here && (exists(n) || (n.includes('/') && !/\.\w{1,5}(?:\/|$)/.test(n))));
  }));
}
const DONT = /\b(?:do\s+not|don['’]?t|dont|never|not|no|without)\b/i, DATA = /\b(?:database|db|table)\b/i, ASKED = /\b(?:how|why|button|click\w*)\b|^\W*what\b|\?\s*$/i;
/** Requests that "wish" does not read as clear ones, but that need git: "commit the login fix", "save it in git", "resolve the merge conflicts". */
const LOCAL = [
  new RegExp(`${ASKS}commit(?![\\w-])(?!\\s+(?:messages?|history|hash|hooks?|logs?|ids?|graph|list|status|button)\\b)`, 'i'),
  new RegExp(`${ASKS}(?:save|check|put|store|keep|track|stage)\\b[^.;!?\\n]{0,40}\\b(?:in|into|to|with|under)\\s+(?:(?:the|my|our|a)\\s+)?(?:git|version\\s+control)\\b`, 'i'),
  new RegExp(`${ASKS}stage\\s+(?:it|them|everything|all(?:\\s+(?:files|changes))?|(?:the|my|these)\\s+(?:files?|changes?))(?=\\s*$|[,.]|\\s+(?:and|then)\\b)`, 'i'),
  new RegExp(`${ASKS}(?:rebase\\b|(?:cherry-?pick|revert|squash|amend)\\b[^.;!?\\n]{0,40}\\bcommits?\\b|merge\\b[^.;!?\\n]{0,60}\\b(?:in|on)?to\\s+(?:the\\s+)?(?:main|master|trunk|develop)\\b)`, 'i'),
  new RegExp(`\\b(?:commit|push|put|move|save|bring|merge)${THING}\\s+(?:on|in|to|onto|into)\\s+(?:the\\s+)?(?:branch\\s+)?[\\w.-]+/[\\w./-]+(?:\\s+branch)?(?=\\s*$|[,.]|\\s+(?:and|then)\\b)`, 'i'), /\bmerge\s+conflicts?\b/i, /^\W*(?:(?:please|now|then|just|ok)\s+)*(?:run\s+)?git\s+(?:add|stage|commit|merge|rebase|cherry-pick)\b/i];
/** The same for work that goes out: "put it on github", "make a PR", "ship it". Push notifications and publish buttons are not meant. */
const LAST = String.raw`(?=\s*$|\s*[,.:;!)]|\s+(?:and|then|now|please|when|once|after|if|for\s+me|too|again)\b|\s+to\s+(?:production|prod|staging|vercel|netlify|heroku|railway|fly|aws|azure|gcp|firebase|cloudflare|npm|the\s+(?:store|web|server|cloud))\b)`;
const SITE = String.raw`(?:it|this|that|them|everything|all(?:\s+of\s+it)?|(?:the|my|our|this)\s+(?:\w+\s+)?(?:app|site|website|project|work|code|changes?|repo\w*|files?))`, HOST = String.raw`(?:git\s?hub|gitlab|bitbucket)`;
const ONLINE = [
  new RegExp(`${ASKS}push(?![\\w-])(?!\\s+(?:notif|messag|event|alert|data|items?|updates?|button|api))[^.;!?\\n]{0,40}\\b(?:branch|commits?|tags?|origin|remote|${HOST}|repo\\w*|upstream|main|master)${LAST}`, 'i'),
  new RegExp(`${ASKS}(?:open|make|create|raise|send|submit|file)\\s+(?:me\\s+)?(?:(?:an?|the)\\s+)?(?:(?:new|draft)\\s+)?(?:pull[\\s-]?request|merge\\s+request|PR|MR)(?:${LAST}|(?=\\s+(?:for|with|to|against|on|from|titled|instead)\\b))`, 'i'),
  new RegExp(`${ASKS}(?:put|get|bring|upload|publish|send|share|post)\\s+${SITE}\\s+(?:up\\s+)?(?:on|to|onto|in|into)\\s+(?:(?:the|my|our)\\s+)?${HOST}\\b`, 'i'),
  new RegExp(`${ASKS}(?:create|make|open|set\\s+up)\\s+(?:me\\s+)?(?:an?|the|my)\\s+(?:(?:new|private|public)\\s+){0,2}(?:repo\\w*\\s+(?:for\\s+(?:it|this)\\s+)?(?:on|in)\\s+${HOST}|${HOST}\\s+repo\\w*)${LAST}`, 'i'),
  new RegExp(`${ASKS}(?:(?:put|get|bring|make|take)\\s+${SITE}|go)\\s+(?:online|live)${LAST}`, 'i'),
  new RegExp(`${ASKS}(?:deploy|ship|publish)(?:\\s+${SITE}|\\s+now)?${LAST}`, 'i'), new RegExp(`${ASKS}(?:release|publish)\\s+(?:(?:the|my|our)\\s+(?:app|project)|(?:an?|the)\\s+new\\s+version)${LAST}`, 'i')];
/** May an AI stage and commit, or push, because of these words? "Commit it" does not allow a push. When it is not clear, the answer is no: then nothing gets lost, and the user is told what to write. */
export function allowsGit(texts: string[], push = false): boolean {
  const w = wish(texts); if (push ? w.push === false : w.commit === false && !w.push) return false;
  if (w.push || (!push && (w.commit || w.main || texts.some(newBranch)))) return true;
  const plain = texts.flatMap((t) => meant(t).replace(/```[\s\S]*?(?:```|$)/g, ' ').split(/[.;!]+(?=\s|$)|(?<=\?)|\n/)).map((x) => x.trim()).filter((x) => x && !OTHER.test(x) && !ASKED.test(x) && !DONT.test(x) && !DATA.test(x));
  return plain.some((x) => ONLINE.some((re) => re.test(x)) || (!push && LOCAL.some((re) => re.test(x))));
}
/** Is this message about nothing else than committing, pushing or merging? */
export const onlyWish = (text: string): boolean => /\b(?:commit|push|merge)\b/i.test(text) && text.length < 90
  && !text.toLowerCase().replace(/\b(?:ok|okay|yes|please|now|just|do|and|then|also|go|ahead|commit|push|merge|it|them|this|that|the|all|everything|changes?|work|results?|code|branch|to|on|into|in|on|a|new|separate|branch|main|master|origin|remote|github|gitlab|for|me|both)\b/g, '').replace(/[\s.,!&+/]/g, '');

/** The branch a work order names, or null. A plain word only counts in quotes, after a colon, or when that branch exists. */
export function branchIn(text: string, exists: (name: string) => boolean = () => false): string | null {
  // "Never push to main" names main as well, but not as the place to go.
  text = meant(text); for (const re of BARS) text = text.replace(re, ' ');
  const sure = [new RegExp(`\\bgit\\s+(?:checkout\\s+-[bB]|switch\\s+(?:-[cC]|--create))\\s+${QUOTE}?${REF}`, 'gi'), new RegExp(`\\bbranch(?:\\s+(?:name|called|named|is))?\\s*[:=]\\s*${QUOTE}?${REF}`, 'gi'), new RegExp(`\\bbranch\\s+(?:called|named)\\s+${QUOTE}?${REF}`, 'gi'), new RegExp(`\\bbranch\\s+${QUOTE}${REF}${QUOTE}`, 'gi'), new RegExp(`${QUOTE}${REF}${QUOTE}\\s+branch\\b`, 'gi'),
    /\b(?:new|separate|fresh)\s+(?:git\s+|feature\s+)?branch\s+([\w][\w.]*[-_/][\w./-]*\w)/gi];
  const maybe = [new RegExp(`\\bbranch\\s+${REF}`, 'gi'), new RegExp(`\\bpush(?:ed)?\\s+(?:${WHAT}\\s+)?(?:only\\s+)?(?:straight\\s+|directly\\s+)?(?:(?:on)?to\\s+|on\\s+)?(?:the\\s+)?(?:origin\\s+)?${REF}`, 'gi'), new RegExp(`\\b${REF}\\s+branch\\b`, 'gi')];
  const clean = (m: RegExpMatchArray): string => plainName(m[1]!);
  for (const re of sure) for (const m of text.matchAll(re)) { const n = clean(m); if (!/^(?:from|the|a|an|and|or|to|on|in|same|current|new|none|any)$/i.test(n)) return n; }
  for (const re of maybe) for (const m of text.matchAll(re)) { const n = clean(m); if (exists(n) || (n.includes('/') && !/\.\w{1,5}$/.test(n))) return n; }
  return null;
}
/**
 * In auto mode the team runs git by itself, also before the review. What is left is what your own words are against, and your main
 * branch, unless you named it. "part" is one git command, "home" the name of your main branch, and the answer says why you are asked, or null.
 */
export function against(part: string, words: string[], home = 'main'): string | null {
  const names = `(?:main|master|trunk|${home.replace(/[^\w./-]/g, '').replace(/[.]/g, '\\.') || 'main'})`;
  const w = wish(words), said = (re: RegExp): boolean => words.some((x) => re.test(x)), out = /\b(?:push|send-pack|gh|glab|hub)\b/i.test(part);
  if (out && w.ask) return 'sends out work, and you want to be asked first';
  const no = barred(words, home), there = out && part.split(/[\s:/'"+]+/).concat(part.split(/[\s:'"+]+/).map(plainName)).find((x) => no.has(x) && !new RegExp(`^${names}$`, 'i').test(x));
  if (there) return `sends out work to "${there}", and you said not to`;
  if (out && w.push === false) return 'sends out work, and you said not to push';
  if (/\bpr\s+create\b|\bmr\s+create\b/i.test(part) && said(/\b(?:no|not|don['’]?t|never|without)\b[^.;!\n]{0,24}\b(?:pull\s+request|PR)\b/i)) return 'opens a pull request, and you said not to';
  const main = new RegExp(`[\\s:/'"+]${names}(?=\\s|$|["'])`, 'i').test(part) || /\b(?:pr|mr)\s+merge\b|\spush\b.*\s--(?:all|mirror)\b/i.test(part);
  return !main || w.main === true || (w.main !== false && said(new RegExp(`\\b(?:push|merge)\\b[^.;!\\n]{0,30}[\\s/]${names}(?![\\w/-])`, 'i'))) ? null : 'changes your main branch with work that is not reviewed yet';
}
