import { isAbsolute, relative, resolve } from 'node:path';
import { inside, namedPaths } from './reach.js';
import { parts, pieces, risks, secretFile, unwrap } from './risk.js';

/**
 * Two questions about a risky command. "stops": does auto mode have to ask? Only before something is deleted that may not
 * come back (data in a database, a project on GitHub, git work, whole folders, cloud resources), before your keys and
 * logins, and when nobody can see what a command does. "serious": the stricter one, which decides how long "don't ask
 * again" may last in the other modes. Those modes ask about every risk in risk.ts.
 */
type Check = (part: string, cwd: string, copy: boolean) => boolean;

const words = (s: string): string[] => s.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
const bare = (w: string): string => (/^(["']).*\1$/.test(w) ? w.slice(1, -1) : w);
/** A search pattern as in *.log that also fits any name at all, or .git, is as good as "everything". */
function fitsAll(name: string): boolean {
  try { const re = new RegExp(`^${name.replace(/[.+^$|(){}\\]/g, '\\$&').replace(/\[!/g, '[^').replace(/\*+/g, '.*').replace(/\?/g, '.')}$`, 'i'); return ['.git', '.env', 'zq7', 'zq7.zq'].some((x) => re.test(x)); } catch { return true; }
}
/** One named thing inside the project folder: not the folder itself, not .git, no variable, nothing that means "everything". */
function named(word: string, cwd: string): boolean {
  const quoted = bare(word) !== word, w = process.platform === 'win32' ? bare(word).replace(/^\/([a-z])(?=\/)/i, '$1:') : bare(word); // Git Bash writes C:\x as /c/x
  if (w.includes(',')) return w.split(',').every((x) => named(x, cwd)); // PowerShell takes a list
  if (!w || /["'$%`~^!<>|&;]/.test(w) || (!quoted && /[(){}]/.test(w))) return false;
  const rel = relative(cwd, resolve(cwd, w)).replace(/\\/g, '/'), first = rel.split('/')[0]!;
  return rel !== '' && inside(cwd, resolve(cwd, w)) && !rel.split('/').some((x) => /^\.git[. ]*$/i.test(x)) && !(/[*?[]/.test(first) && fitsAll(first));
}
/** Options, then only named things. */
function onNamed(list: string[], cwd: string, dos = false): boolean {
  const things: string[] = [];
  for (const w of list) { if (dos && /^\/[a-z]$/i.test(w)) continue; if (/^--?[\w-]*$/.test(w)) continue; if (w.startsWith('-')) return false; things.push(w); }
  return things.length > 0 && things.every((t) => named(t, cwd));
}

/** A database that is a file. */
const DATA = /\.(db3?|sqlite3?|mdb|accdb|rdb|dump)(-\w+)?["']?$/i;
/** find that deletes only what fits a name, such as *.pyc, in this folder. */
function findAndDelete(rest: string[], cwd: string): boolean {
  let i = 0, name = false;
  while (rest[i] && !/^[-(!\\]/.test(rest[i]!)) { if (rest[i] !== '.' && rest[i] !== './' && !named(rest[i]!, cwd)) return false; i++; }
  if (i === 0) return false;
  for (; i < rest.length; i++) {
    const w = rest[i]!, value = rest[i + 1] ?? '';
    if (/^-i?name$/.test(w)) { if (fitsAll(bare(value)) || DATA.test(value)) return false; name = true; i++; } else if (/^-(type|maxdepth|mindepth|mtime|mmin|size)$/.test(w)) i++;
    else if (w === '-exec') { const tail = rest.slice(i + 1).join(' '); return name && /^rm( -[rfv]+)* ["']?\{\}["']? (\+|\\;?)$/.test(tail); }
    else if (!/^-(delete|prune|empty|print|depth)$/.test(w)) return false;
  }
  return name;
}
const deletes: Check = (part, cwd) => {
  const [name, ...rest] = words(part), program = name!.replace(/\.exe$/i, '').toLowerCase();
  if (program === 'find') return findAndDelete(rest, cwd);
  if (program === 'docker') return containers(part, cwd, false);
  if (rest.some((w) => DATA.test(w))) return false;
  return /^(rm|unlink|rmdir|rd|del|erase|remove-item|ri)$/.test(program) && onNamed(rest, cwd, /^(rmdir|rd|del|erase)$/.test(program));
};
/** Work that git can bring back, or that touches only the files you name. In a team's own copy, wiping the copy is fine too. */
const git: Check = (part, cwd, copy) => {
  const m = /^git(?:\.exe)?\s+(?:--no-pager\s+)?(rebase|reflog|restore|checkout|reset|clean|worktree)\b\s*(.*)$/s.exec(part), rest = words(m?.[2] ?? '');
  switch (m?.[1]) {
    case 'rebase': return !rest.some((w) => /^(-\w*x|--exec)/.test(w));
    case 'reflog': return !/^(expire|delete)$/.test(rest[0] ?? '');
    case 'worktree': return /^(list|add|prune)$/.test(rest[0] ?? '') || (rest[0] === 'remove' && !rest.some((w) => /^(-\w*f|--force)/.test(w))); // without --force git refuses when work would be lost
    case 'restore': { const index = rest.some((w) => /^(-S|--staged)$/.test(w)) && !rest.some((w) => /^(-\w*W|--worktree)/.test(w)), files = rest.filter((w) => !/^--source=[\w./~^@{}-]+$/.test(w)); return files.length > 0 && (index || onNamed(files, cwd) || (copy && files.every((w) => w === '.' || /^--?[\w-]+$/.test(w)))); }
    case 'checkout': { const at = rest.indexOf('--'); return at >= 0 && at <= 1 && !/^-/.test(rest[at - 1] ?? '') && onNamed(rest.slice(at + 1), cwd) || (copy && /^(-- )?\.$/.test(rest.join(' '))); }
    case 'reset': return copy && rest.every((w) => w === '--hard' || /^HEAD([~^]\d*)*$/.test(w));
    case 'clean': return copy && rest.every((w) => /^-[fdxq]+$/.test(w));
    default: return false;
  }
};

const SHORT = /^-([sSkvifgNjGI0-9]*)([XdHFowmbcAuT])?(.*)$/, FLAG = /^--(silent|show-error|fail|fail-with-body|include|verbose|insecure|compressed|no-progress-meter|get|head|http1\.1|no-buffer)$/, VALUE = /^--(request|data|data-raw|data-binary|data-urlencode|data-ascii|json|header|form|output|write-out|max-time|connect-timeout|retry|retry-delay|cookie|cookie-jar|user-agent)(=.*)?$/;
const PS_FLAG = /^-(usebasicparsing|skiphttperrorcheck|passthru)$/i, PS_VALUE = /^-(method|body|contenttype|headers|timeoutsec|outfile|infile)$/i;
function here(address: string): boolean {
  const a = bare(address).replace(/:\$(\{\w+\}|\w+)(?=\/|\?|$)/, ':1');
  if (/[$`%\\]/.test(a.replace(/^\w+:\/\//, '').split(/[/?#]/)[0]!)) return false;
  try { const u = new URL(/^\w+:\/\//.test(a) ? a : `http://${a}`); return /^https?:$/.test(u.protocol) && !u.username && !u.password && /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(u.hostname); } catch { return false; }
}
/** A request to a server on this computer, as when testing your own app. Options trio does not know could send it elsewhere. */
const toMyself: Check = (part) => {
  const [name, ...rest] = words(part), curl = /^curl(\.exe)?$/i.test(name!), ps = /^(iwr|irm|invoke-webrequest|invoke-restmethod)$/i.test(name!); let asked = 0;
  if (!curl && !ps) return false;
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i]!;
    if (ps ? PS_FLAG.test(w) : FLAG.test(w)) continue;
    if (ps ? PS_VALUE.test(w) : VALUE.test(w)) { if (!w.includes('=')) i++; continue; }
    if (ps ? /^-uri$/i.test(w) : w === '--url') continue;
    const s = curl && !w.startsWith('--') ? SHORT.exec(w) : null;
    if (s && w !== '-') { if (s[2] ? !s[3] : false) i++; else if (!s[2] && s[3]) return false; continue; }
    if (w.startsWith('-') || !here(w)) return false;
    asked++;
  }
  return asked > 0;
};
/** Moving a database to its next version or filling it with test data goes on. Going back, emptying it, or the live one does not. */
const migrates: Check = (part) => !part.replace(/\bprisma\s+db\s+push\b/i, 'prisma').replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^a-z]+/i)
  .some((w) => /^(drop|delet|trunc|remov|flush|reset|purge|destroy|wip|fresh|refresh|rollback|revert|undo|down|restor|eras|overwrit|loss|clea[rn]|updat|alter|execut)/i.test(w) || /^(prod|production|live|remote|force|deploy|push|redo)$/i.test(w));
/** Queries that only read or add. The first word has to be known, and nothing in the whole text may delete, change or leave the database. */
const READS_SQL = /^\s*(?:(?:select|show|describe|desc|explain|insert|with|pragma|values|create\s+(?:table|index|unique\s+index|view|schema|database))\b|\\(?:d|l|z|conninfo)\w*\+?(?:\s|$)|\.(?:schema|tables|indexes|indices|databases|fullschema)\b)/i;
const READS_MONGO = /^\s*(?:show\s+\w+\s*$|db(?:\.\w+)*\.(?:find|findOne|count|countDocuments|estimatedDocumentCount|aggregate|distinct|stats|version|getCollectionNames|getIndexes|insertOne|insertMany|createIndex|createCollection)\()/;
const CHANGES = /\b(?:drop|delete|truncate|update|alter|grant|revoke|replace|merge|rename|copy|call|exec|execute|do|set|program|attach|vacuum|outfile|dumpfile|load_\w+|writefile|lo_\w+|pg_(?:read|write|terminate|cancel|reload|rotate|ls|file)\w*|dblink\w*|xp_\w+)\b|\$(?:out|merge|where|function)\b|[;`<>]\s*\S*\.sql|;\s*\S|`|\$\(|\b(?:remove|drop|delete|update|replace|findOneAnd|findAndModify|bulkWrite|rename|run|admin|eval)\w*\s*\(/i;
const queries: Check = (part, cwd) => {
  const [name, ...rest] = words(part), program = name!.replace(/\.exe$/i, '').toLowerCase(), text: string[] = [];
  if (program === 'redis-cli') return /^(get|mget|keys|scan|ttl|type|exists|info|ping|dbsize|llen|lrange|hget|hgetall|smembers|scard|zrange|strlen)$/i.test(rest.filter((w, i) => !w.startsWith('-') && !/^-[hpna]$/.test(rest[i - 1] ?? ''))[0] ?? '');
  if (/^sqlite3?$/.test(program)) { const said = rest.filter((w) => !/^-(header|column|json|csv|box|table|readonly|batch|line)$/.test(w)); if (said.length !== 2 || !named(said[0]!, cwd)) return false; text.push(said[1]!); } else {
    if (!/^(psql|mysql|mariadb|mongosh?|sqlcmd|cqlsh|clickhouse-client)$/.test(program)) return false;
    for (let i = 0; i < rest.length; i++) {
      const w = rest[i]!;
      if (/^(-f|-i|-o|-r|-L|--file|--output|--input\S*|--log-file\S*|--load|--queries-file\S*|--tee\S*)(=|$)/.test(w) || /^[<>]/.test(w)) return false;
      if (/^(-\w*c|--command)$/.test(w) && program === 'psql' || /^(-e|--execute|--eval|--query|-q|-Q)$/.test(w) && program !== 'psql') { const q = rest[++i] ?? ''; if (bare(q) === q) return false; text.push(q); }
    }
  }
  return text.length > 0 && text.every((q) => (/^mongo/.test(program) ? READS_MONGO : READS_SQL).test(bare(q)) && !CHANGES.test(bare(q)));
};
/** Containers and images can be made again. What a volume holds, often a database, cannot. */
const containers: Check = (part) => /^docker(\.exe)?\s+(rm|rmi|(container|image|builder|network)\s+(rm|prune))\b/i.test(part) && !/\s(-\w*v\w*|--volumes?)\b/.test(part);
/** Looking at the cloud: the word that says what to do only looks, and nothing before it does more. */
const cloudLook = (part: string): boolean => {
  const list = words(part).slice(/^(npx|bunx)\s/i.test(part) ? 2 : 1), at = list.findIndex((w) => /^(ls|list|list-[\w-]+|describe|describe-[\w-]+|get|show|logs?|status|whoami|version|plan|validate|fmt|lint|template|diff|top|explain)$/i.test(w));
  return at >= 0 && at <= 3 && list.slice(0, at).every((w) => /^[a-z][\w-]*$/i.test(w) && !/^(ssh|exec|run|apply|create|add|delete|remove|rm|cp|mv|move|copy|sync|deploy|undeploy|update|upgrade|edit|patch|replace|scale|label|annotate|taint|drain|cordon|expose|attach|detach|set|unset|put|start|stop|restart|reboot|terminate|reset|restore|rollback|rollout|promote|resize|invoke|publish|upload|submit|build|push|link|enable|disable|register|deregister|destroy|import|state|login|logout|config|auth|iam|secrets?|secretsmanager|kms|ssm|env|vars?|variables?|tokens?|keys?)([-_]|$)/i.test(w)) && !/secret|token|passw|credential|\bkeys?\b|\benv\b|-o\s*\S*file|--?out\b/i.test(part);
};

/** Handing files to everybody is not everyday work, setting them to be runnable is. */
const shared: Check = (part) => /^ch(mod|own)\s/.test(part) && !/\b0?77[67]\b|\b\w*[ao]\w*\+\w*w/.test(part);
/** Looking, or trying out a site on this computer with the host's own tool. */
const cloud: Check = (part) => cloudLook(part) || /^(?:(?:npx|bunx|pnpm|yarn)\s+(?:exec\s+)?)?(?:vercel|wrangler|netlify|firebase)\s+(?:dev|emulators:start)(?:\s+(?!--remote\b)[\w./:=-]+)*$/i.test(part);

const EVERYDAY: Record<string, Check> = {
  'deletes files permanently': deletes, 'deletes files': deletes, 'can destroy git work': git, 'changes file permissions widely': shared,
  'sends data to the internet': toMyself, 'can send your data to the internet': toMyself, 'works directly on a database': queries, 'changes a database': migrates, 'touches cloud or deployed systems': cloud, 'removes or publishes containers': containers,
};

/** Words that take something away, also inside deleteRepository or remove-bucket. */
export const REMOVES = /(?<![a-z])(delet\w*|destroy\w*|remov\w*|rm|rmi|rb|purg\w*|drop\w*|terminat\w*|undeploy|uninstall|prune|wip(?:e|ing)\w*|reset\w*|flush\w*|truncat\w*|empty|teardown|down|unpublish|yank|archive|transfer)(?![a-z])/i;
/** Without the messages and titles in it: those are only words. */
const told = (part: string): string => part.replace(/(\s(?:-m|-t|-b|--message|--title|--body|--notes|--description|--subject)[\s=]+)("[^"]*"|'[^']*')/g, '$1x');
const keeps: Check = (part) => !REMOVES.test(told(part));
/** A normal push only adds. Force, mirror, delete and prune take away what is on the server. */
const pushes: Check = (part) => { const m = /\bpush\b([\s\S]*)$/i.exec(part); return Boolean(m) && !m![1]!.replace(/["'(){}]/g, ' ').split(/\s+/).some((w) => /^(-\w*[fd]\w*|--(force\S*|mirror|delete|prune)|[+:].*)$/.test(w)); };
const DELETES_THERE = /-X\s*["']?delete\b|--request[\s=]+["']?delete\b|--method[\s=]+["']?delete\b|\s-me\w*[\s:]+["']?delete\b/i;
/** Pull requests, releases, issues and the like. Not deleting, hiding or giving away a project, and not your sign-in. */
const github: Check = (part) => { const p = told(part); return !/^\S+\s+auth\b/i.test(p) && !DELETES_THERE.test(p) && !/\s--(visibility|force)\b/i.test(p) && (/^\S+\s+pr\s+merge\b/i.test(p) || !REMOVES.test(p)); };
const sends: Check = (part, cwd, copy) => toMyself(part, cwd, copy) || (!DELETES_THERE.test(part) && !(/github\.com/i.test(part) && REMOVES.test(part)));
const here777: Check = (part, cwd) => { const list = words(part).slice(1).filter((w) => !/^-/.test(w)).slice(1); return /^ch(mod|own)\s/.test(part) && list.length > 0 && list.every((w) => !/[$`~]/.test(w) && inside(cwd, resolve(cwd, bare(w)))); };

const runs: Check = () => true;
/** In auto mode. What is not in this list or in EVERYDAY stops it: damage to the machine, hidden code, scripts straight from the internet. */
const AUTO: Record<string, Check> = {
  ...EVERYDAY,
  'publishes code to a remote': pushes, 'publishes a package': keeps, 'publishes or deploys': keeps, 'changes where your code is sent': runs, 'changes things on GitHub or shows your sign-in': github,
  'touches cloud or deployed systems': (part, cwd, copy) => cloud(part, cwd, copy) || (keeps(part, cwd, copy) && !/\sauth\b/i.test(part)), 'connects to another machine': keeps, 'sends data to the internet': sends, 'can send your data to the internet': sends,
  'removes or publishes containers': (part, cwd, copy) => containers(part, cwd, copy) || /^docker(\.exe)?\s+(push\b|system\s+prune\b(?!.*--volumes))/i.test(part),
  'changes a database': (part, cwd, copy) => migrates(part.replace(/\b(deploy|push)\b/gi, ' '), cwd, copy),
  'changes file permissions widely': (part, cwd, copy) => shared(part, cwd, copy) || here777(part, cwd, copy),
  'runs as administrator': runs, 'changes system settings': keeps, 'changes your machine, not only the project': runs, 'can reveal secrets': runs,
};
/** These depend on the folder the command is in. */
const BY_FOLDER = new Set(['deletes files permanently', 'deletes files', 'can destroy git work', 'works directly on a database', 'changes file permissions widely']);
const SETTINGS_FILE = /(^|[\\/])(\.env[^\\/]*|[^\\/]*\.env|\.npmrc)$/i, LOGIN = /\.(ssh|aws|azure|gnupg|kube|netrc|codex|claude)\b|id_(rsa|ed25519)|credentials|auth\.json/i;
/** A secret file that auto mode still asks about: a key or a login, or the .env of another project. The .env of this one is part of the work. */
export const guarded = (path: string, own: string[]): boolean => secretFile(path) && !(SETTINGS_FILE.test(path) && own.some((d) => inside(d, isAbsolute(path) ? path : resolve(own[0]!, path))));

/** Why auto mode stops for this command, or null when it goes on. "own": the folder it works in, then the project's own folder. */
export function stops(raw: string, own: string[], copy = false): string | null {
  raw = raw.replace(/[\\`]\r?\n/g, ' '); // one command, written over several lines
  const all = risks(raw), cwd = own[0]!, secrets = 'touches secrets';
  if (all.includes(secrets) && (LOGIN.test(raw) || all.some((x) => /send|another machine/.test(x)) || namedPaths(raw, cwd).some((p) => guarded(p, own)) || raw.split(/[\s"'`=(){}<>,;|&:@]+/).some((w) => w && secretFile(w) && !SETTINGS_FILE.test(w)))) return secrets;
  return judge(raw, all.filter((x) => x !== secrets), cwd, copy, AUTO, (why) => BY_FOLDER.has(why));
}
/** Why a yes to this command should not last in this project, or null when it may. "copy": the folder is a team member's own copy. */
export function serious(raw: string, cwd: string, copy = false): string | null { return judge(raw, risks(raw), cwd, copy, EVERYDAY, () => true); }

function judge(raw: string, all: string[], cwd: string, copy: boolean, RULES: Record<string, Check>, byFolder: (why: string) => boolean): string | null {
  const hard = all.find((why) => !RULES[why]);
  if (hard) return hard;
  const list = pieces(raw); if (list.length > 100 && all.some(byFolder)) return all.find(byFolder)!; // each part may mean a look at the disk
  const strip = (p: string): string => p.replace(/^(?:then|do|else)\s+/i, '');
  // After a cd to a folder that is not plainly here, "dist" could be anyone's.
  const away = parts(unwrap(raw).trim()).some((p) => { const [name, ...to] = words(strip(p)); return /^(cd|chdir|pushd|set-location|sl)$/i.test(name!) && !(to.length === 1 && (named(to[0]!, cwd) || resolve(cwd, bare(to[0]!)) === resolve(cwd))); });
  // Each risk has to come from parts that are fine by themselves. One that only shows in the whole line is not understood.
  return all.find((why) => { const from = list.filter((x) => x.risks.includes(why)); return byFolder(why) ? away || !from.length || !from.every((x) => RULES[why]!(strip(x.part), cwd, copy)) : !(from.length ? from.map((x) => strip(x.part)) : [raw]).every((x) => RULES[why]!(x, cwd, copy)); }) ?? null;
}

/** These are never remembered, not even for the exact same words: what they do can be different every time, or it is your secrets or your machine. */
const NEVER = new Set(['touches secrets', 'can reveal secrets', 'hides what it runs', 'runs a script straight from the internet', 'runs as administrator', 'can damage the machine', 'changes system settings', 'can send your data to the internet']);
/** How long "don't ask again" may last for a risky command: always in this project, only until you close trio, or not at all. */
export function lasts(raw: string, cwd: string): 'project' | 'session' | null {
  return !serious(raw, cwd) ? 'project' : risks(raw).some((why) => NEVER.has(why)) ? null : 'session';
}
