/**
 * Reads a shell command and says: safe (only looks), risky (say why), or normal.
 * This is a seat belt, not a sandbox. Unknown things are "normal", which still asks you in ask and edits mode.
 */
export type Risk = { level: 'safe' } | { level: 'normal' } | { level: 'risky'; why: string };

/** Is this file one that usually holds keys, passwords or a login? The one list for the gate, for commands and for commits. */
export function secretFile(path: string): boolean {
  const p = path.replace(/\\/g, '/'), name = p.replace(/\/+$/, '').split('/').pop() ?? '';
  // .env.example, .env.sample and .env.template are meant to be shared.
  if (/^\.env(rc)?($|[.*?[_-])/i.test(name) || (/\.env$/i.test(name) && !/^(process|import\.meta|meta|deno|bun)\.env$/i.test(name))) return !/(example|sample|template|dist)(\.env)?$/i.test(name);
  if (/\.key$/i.test(name)) return p.includes('/') || /^(server|client|private|priv\w*|public|tls|ssl|ca|root|host|domain|.*[-_]key|key)\.key$/i.test(name);
  return /(^|\/)(\.ssh|\.aws|\.azure|\.gnupg|\.kube|[._]netrc|\.npmrc|\.pypirc|\.pgpass|\.my\.cnf|\.htpasswd|\.codex|\.git-credentials|\.credentials[^/]*|\.docker\/config\.json|gh\/hosts\.yml|gcloud\/[^/]*(credential|token)[^/]*|oauth_creds\.json|id_(rsa|dsa|ecdsa|ed25519)[^/]*|service[-_]?account[^/]*\.json|secrets?\.(json|ya?ml|toml|txt)|[^/]*\.tfstate(\.backup)?|[^/]+\.(pem|p12|pfx|jks|keystore|ppk|kdbx))(\/|$)/i.test(p);
}

/** Matches a program where a command starts, also after ; && | or xargs, with VAR=x or a folder in front. */
const at = (names: string, then = '(?=\\s|$)'): RegExp => new RegExp(`(?:^|[;&|({\\n]\\s*|\\b(?:sudo|exec|xargs|then|do|else|nohup|time|env)\\s+(?:-\\S+\\s+)*)(?:\\w+=\\S*\\s+)*(?:"[^"\\n]*[\\\\/]|[^\\s"]*[\\\\/])?(?:${names})${then}`, 'i');
const GIT = String.raw`\bgit(?:\s+(?:-[cC]\s+(?:"[^"]*"|'[^']*'|\S+)|--(?:git-dir|work-tree|namespace)\s+\S+|--?[\w-]+(?:=(?:"[^"]*"|\S+))?))*\s+`;
const RUNNER = String.raw`\b(?:npm|pnpm|yarn|bun|npx|bunx|deno|make|just|task|rake|rails|mix|composer|poetry|uv|turbo|nx|lerna|gradlew?|mvn|artisan|manage\.py)\b[^;&|\n]*?[\s](?:[\w./]*[:_-])?`;
const SCRIPT = String.raw`(?:(?:npx|bunx|uv\s+run|(?:npm|pnpm|yarn)\s+(?:exec|dlx))\s+(?:-\S+\s+)*)?(?:(?:bash|sh|zsh|node|tsx|ts-node|bun|deno|python3?|ruby|php|pwsh|powershell|source|\.)\s+(?:-\S+\s+)*)?(?:[^\s"]*[\\/])?[\w.-]*`;
const FILE_END = String.raw`[\w.-]*\.(?:sh|bash|ps1|cmd|bat|[cm]?[jt]s|py|rb|php)\b`;

const RISKY: [RegExp, string][] = [
  [/\brm\s+(-\w*\s+)*-\w*[rf]|\brm\s+--(recursive|force)/i, 'deletes files permanently'],
  [/\b(rmdir|rd)\s+\/s|\bdel\s+.*\/[sq]|\bremove-item\b.*-(recurse|force)|\bfind\b.*\s-(delete|exec)/i, 'deletes files permanently'],
  [/(^|[\s;&|])(sudo|doas|runas|su)\s/i, 'runs as administrator'],
  [/\bgit\s+(-\S+\s+\S+\s+)*push\b/i, 'publishes code to a remote'],
  [/\bgit\s+(-\S+\s+\S+\s+)*(reset\s+--hard|clean\s+-\w*f|checkout\s+(--\s|\.)|restore\s|branch\s+-D|rebase|filter-|worktree|stash\s+(drop|clear)|update-ref|reflog)/i, 'can destroy git work'],
  [/\b(npm|pnpm|yarn|bun|cargo|twine|gem)\s+(publish|unpublish|upload|push)\b/i, 'publishes a package'],
  [/\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[^|]*\|\s*(sudo\s+)?(ba|z|da)?sh\b|\|\s*(iex|invoke-expression)\b/i, 'runs a script straight from the internet'],
  [/\b(curl|wget)\b.*(\s-X\s*(POST|PUT|PATCH|DELETE)|\s(-d|--data\S*|-F|--form\S*|-T|--upload-file|--post-\S+)\b)/i, 'sends data to the internet'],
  [/(^|[\s;&|])(ssh|scp|sftp|rsync|nc|netcat|telnet|ftp)\s/i, 'connects to another machine'],
  [/\b(vercel|netlify|wrangler|firebase|fly|flyctl|railway|heroku|serverless|sls|pulumi|terraform|kubectl|helm|aws|gcloud|az|doctl|eas)\b(?![./\\](?!(?:exe|cmd)\b)\w)(?!\S*\s+(--version|--help))/i, 'touches cloud or deployed systems'],
  [/\bprisma\s+(migrate\s+(deploy|reset|dev)|db\s+(push|seed|execute))|\b(supabase|drizzle-kit|knex|sequelize|typeorm|alembic|flyway)\b.*\b(push|reset|migrat\w*|upgrade|downgrade|drop)/i, 'changes a database'],
  [/\b(drop|truncate)\s+(table|database|schema)\b|\bdelete\s+from\b|\b(dropdb|createdb)\b/i, 'changes a database'],
  [/\bdocker\b.*\b(prune|push|rm|rmi)\b|\bdocker[- ]compose\b.*\bdown\b.*-v/i, 'removes or publishes containers'],
  [/\b(mkfs|fdisk|diskutil|format-volume)\b|\bdd\s.*\bof=|(?<![-\w.=:])(shutdown|reboot|halt)(?![-\w.=:])|>\s*\/dev\/(sd|disk|nvme)/i, 'can damage the machine'],
  // "npm run format" and "git log --format" are not the program that empties a disk.
  [new RegExp(`${at('format(?:\\.com)?').source}|\\bformat\\s+["']?[a-z]:`, 'i'), 'can damage the machine'],
  [/\b(crontab|launchctl|systemctl|schtasks|setx|reg\s+(add|delete)|defaults\s+write|set-executionpolicy)\b/i, 'changes system settings'],
  [/\bchmod\s+(-R\s+)?0?777\b|\bch(own|mod)\s+-R\b/i, 'changes file permissions widely'],
  [/(^|[\s"'=/\\])(\.ssh|\.aws|\.gnupg|\.kube|\.netrc|\.npmrc|id_rsa|id_ed25519|credentials\.json|auth\.json|\.credentials)\b|\.env(\.(?!example|sample|template)\w+)?(?=$|[\s"';|&)])/i, 'touches secrets'],
  [/\bsecurity\s+(find|dump|export)|\b(printenv|export\s+-p)\b|(^|[;&|]\s*)env\s*($|[|>])|\bcmdkey\b/i, 'can reveal secrets'],
  [/\bgit\s+config\s+--(global|system)\b|\b(npm|pnpm|yarn)\s+(i|install|add|remove|uninstall)\s+.*(-g\b|--global\b)/i, 'changes your machine, not only the project'],
  [/\bbase64\b.*\|\s*(ba|z)?sh|(?<![-\w])eval\s/i, 'hides what it runs'],
  // Deleting asks even for one file, because a file that was never committed cannot come back.
  [at('rm|unlink|shred|srm|del|erase|rd|rmdir|remove-item|ri|clear-content'), 'deletes files'],
  [new RegExp(`${GIT}push\\b`, 'i'), 'publishes code to a remote'],
  [new RegExp(`${GIT}(?:checkout\\s+(?:\\S+\\s+)*(?:-f|--force|-B)\\b|switch\\s+(?:\\S+\\s+)*(?:-f|--force|--discard-changes|-C)\\b|branch\\s+(?:\\S+\\s+)*(?:-f|--force|-M)\\b|reset\\s+(?:\\S+\\s+)*--(?:hard|merge|keep)|gc\\b.*--prune)`), 'can destroy git work'],
  [new RegExp(`${GIT}remote\\s+(?:add|set-url|rm|remove|rename)\\b`, 'i'), 'changes where your code is sent'],
  [new RegExp(`\\bgit\\b[^;&|\\n]*\\s-c\\s*["']?alias\\.|${GIT}config\\s+.*\\balias\\.`, 'i'), 'hides what it runs'],
  // Only looking at GitHub is fine. Anything else there changes something other people see, or shows your sign-in.
  [at('gh|glab|hub', String.raw`\s+(?!(?:auth\s+status(?!.*\s(?:-\w*t|--show-token))|(?!auth\b)[\w-]+\s+(?:list|view|status|diff|checks|watch|download|clone)|api\b(?![^;&|\n]*\s(?:-X|--method|-f|-F|--field|--raw-field|--input)))\b|(?:search|status|browse|help|version|--version|--help)\b)`), 'changes things on GitHub or shows your sign-in'],
  [new RegExp(`${RUNNER}(?:deploy|release|publish|promote|rollback|gh-pages)(?:[:_-][\\w:.-]*)?(?=\\s|$|["'])`, 'i'), 'publishes or deploys'],
  [at(`${SCRIPT}(?:deploy|release|publish|rollback)${FILE_END}`, ''), 'publishes or deploys'],
  [new RegExp(`${RUNNER}(?:migrat\\w*|seed|loaddata|flush|db[:_-](?:push|reset|drop|seed|deploy|rollback|setup|create))(?:[:_-][\\w:.-]*)?(?=\\s|$|["'])`, 'i'), 'changes a database'],
  [at(`${SCRIPT}(?:migrat(?:e|ion|ions)|seed)${FILE_END}`, ''), 'changes a database'],
  [at('psql|mysql|mysqladmin|mysqldump|mariadb|mongosh?|mongorestore|mongodump|redis-cli|sqlite3?|sqlcmd|cqlsh|clickhouse-client|pg_restore|pg_dump(?:all)?', String.raw`(?=\s|$)(?!\s+(?:--version|--help|-V)\s*$)`), 'works directly on a database'],
  [/\bcurl\b.*\s(-[a-zA-Z]*(X\s*(POST|PUT|PATCH|DELETE)|[dFT]\b)|--json\b)/, 'sends data to the internet'],
  [/\bcurl\b.*\s--request[\s=]+["']?(post|put|patch|delete)\b/i, 'sends data to the internet'],
  [/\bcargo\s+yank\b/i, 'publishes a package'],
  [/(?<![-\w./\\])(mv|move|move-item|mi|ren|rename|rename-item)\s[^;&|\n]*(?<![^\s"'\/\\])\.git(?![^\s"'\/\\])|>\s*["']?([^\s"'|&;]*[\/\\])?\.git[\/\\]/i, 'can destroy git work'],
  [/\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[^\n]*(\$\(|`|\$\{?\w|%\w+%)/i, 'can send your data to the internet'],
  [/\$\{?(env:)?\w*(TOKEN|SECRET|PASSW|API_?KEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL)\w*|%\w*(TOKEN|SECRET|PASSW|API_?KEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL)\w*%|\/proc\/(self|\d+)\/environ|\bjq\b.*(\$ENV\b|\benv\b)/i, 'can reveal secrets'],
  // The same dangers in PowerShell and cmd.exe words. PowerShell takes options after the name and in short forms: rm foo -r -fo.
  [/(?<![-\w./\\])(remove-item|ri|rm|rmdir|rd|del|erase)\b[^;&|\n]*\s-(r\w*|f\w*)/i, 'deletes files permanently'],
  [/(?<![-\w./\\])(rmdir|rd|del|erase)(\s([^;&|\n]*\s)?)?(\/\w)*\/[sqf]\b/i, 'deletes files permanently'],
  [/\s-verb[\s:]+["']?runas\b/i, 'runs as administrator'],
  [/\b(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b.*\s-(me\w*[\s:]+["']?(post|put|patch|delete)\b|bo\w*|inf(i\w*)?\b|form\b)/i, 'sends data to the internet'],
  [/\b(stop-computer|restart-computer|clear-disk)\b/i, 'can damage the machine'],
  [/\b(set|new|remove|clear|rename)-item(property)?\b.*\b(hk(lm|cu|cr|u|cc):|hkey_|registry::)|\[(system\.)?environment\]::setenvironmentvariable\(.*\b(user|machine)\b/i, 'changes system settings'],
  [/\bicacls\b.*\s\/t\b|\btakeown\b.*\s\/r\b/i, 'changes file permissions widely'],
  [/\b(get-childitem|gci|dir|ls|get-item|gi|get-content|gc|cat|type|get-itemproperty|gp|set-location|sl|cd)\s+(-\w+\s+)*["']?(\S*::)?env:|\[(system\.)?environment\]::getenvironmentvariables|(^|[;&|\n]\s*)set\s*($|[|>&;\n])/i, 'can reveal secrets'],
  [/(?<![-\w./\\])(iex|invoke-expression)\s+(?!-s\b)|\b(powershell|pwsh)(\.exe)?["']?(\s+-(no\w*|sta|mta|(ex\w*|ep|v\w*|w\w*|i\w*|o\w*)\s+\S+))*\s+-e(c|n\w*)?\s/i, 'hides what it runs'],
];
/** Windows also spells programs git.exe and npm.cmd, sometimes at the end of a quoted path. */
const plainNames = (s: string): string => s.replace(/([\w-])\.(?:exe|cmd|bat)(?=["'\s]|$)["']?/gi, '$1');

const SAFE = /^(ls|dir|pwd|cat|type|head|tail|wc|nl|sort|uniq|cut|tree|file|stat|du|df|which|where|whoami|date|echo|write-host|write-output|printf|true|test|basename|dirname|realpath|jq|grep|egrep|rg|ag|fd|find|diff|cmp|get-content|get-childitem|get-item|test-path|resolve-path|split-path|join-path|get-location|get-command|get-date|get-filehash|select-string|select-object|sort-object|measure-object|format-table|format-list|out-string|command\s+-v|cd|sed\s+-n|git\s+(status|diff|log|show|rev-parse|ls-files|ls-tree|blame|describe|grep|cat-file|shortlog|merge-base|for-each-ref|show-ref|rev-list|name-rev|diff-tree|check-ignore|branch(\s+(-a|-v|-vv|--list|--show-current))?\s*$|remote(\s+-v)?\s*$|stash\s+list)|(node|npm|pnpm|yarn|python3?|go|cargo|rustc|git|tsc)\s+(-v|--version|version)\s*$|npm\s+(ls|view|outdated)|go\s+(list|env))(\s|$)/i;

/** Options that make a looking command write a file, change a setting or start another program. */
const WRITES = /^sort\b.*\s["']?(-\w*o\b|-o\S|--output|\/o\b)|^date\s+["']?\d|^date\b.*\s["']?(-s\b|--set)|^find\b.*\s["']?-(fprint|fls|ok)|^git\b.*\s["']?--output(=|\s|$)|^fd\b.*\s["']?(-x\b|--exec)|^rg\b.*\s["']?--pre\b|^tree\b.*\s["']?-o\b|^go\s+env\b.*\s["']?-w\b|^sort\b.*\s["']?--compress-program|^uniq\b(\s+-\S+)*\s+[^-\s]\S*\s+[^-\s]|^git\b.*\s["']?(-O|--open-files-in-pager|--ext-diff|--textconv|--filters)|^rg\b.*\s["']?--hostname-bin|^ag\b.*\s["']?--pager|^file\b.*\s["']?(-\w*C\b|--compile)|^go\s+list\b.*\s["']?--?(toolexec|exec|modfile|overlay|mod=mod)|^yarn\b/i;
/** sed can write files and run programs from inside its script (w, e). Only plain printing, such as sed -n '10,20p' file, just looks. */
const SED_PRINT = /^sed\s+-n\s+(-[Eru]\s+)*(["']?)(\d+|\$|\/[^/]*\/)?(,\s*(\+?\d+|\$|\/[^/]*\/))?p\2(\s+[^-\s]\S*)*$/;
const looks = (part: string): boolean => SAFE.test(part) && !WRITES.test(part) && (!/^sed\b/i.test(part) || SED_PRINT.test(part));
/** The separate commands in a line. Quotes are not understood, which can only make trio ask more. */
export const parts = (cmd: string): string[] => cmd.split(/&&|\|\||[;|\n&]/).map((s) => s.trim()).filter(Boolean);
export const quiet = (cmd: string): string => cmd.replace(/\d?>\s*(&\d|\/dev\/null|\$null|nul\b)/gi, '');
/** > ` $( <( and brackets can hold a second command or write a file. Fine: inside quotes, find's \( -name, *.{ts,js} and @{u}. */
function hidesMore(cmd: string): boolean {
  if (/[`>]|\$\(|<\(/.test(quiet(cmd))) return true;
  // PowerShell runs what stands in ( ) or { }, so "ls (node x.js)" is more than looking.
  return /[({]/.test(cmd.replace(/"[^"\n]*"|'[^'\n]*'/g, '""').replace(/\\\(\s+-|@\{[\w.-]+\}|\{[^\s{}()]*(,|\.\.)[^\s{}()]*\}/g, ''));
}

/** Codex hands over things like: /bin/zsh -lc "npm test". Look at what is inside. */
export function unwrap(command: string): string {
  const m = /^\s*(?:"[^"]*[\\/])?(?:\S*[\\/])?(?:bash|zsh|sh|dash|pwsh|powershell|cmd)(?:\.exe)?"?\s+(?:-\w+\s+|\/\w\s+)*(['"]?)([\s\S]+)\1\s*$/i.exec(command);
  return m?.[2] && m[2] !== command ? m[2].replace(/'\\''/g, "'").replace(/\\"/g, '"') : command;
}

/** These also count in a command that only looks: what it prints goes to an AI. */
const EVEN_LOOKING = new Set(['touches secrets', 'can reveal secrets', 'hides what it runs', 'runs a script straight from the internet', 'sends data to the internet', 'can send your data to the internet']);
/**
 * Puts "text" in the place of quoted words that come right after "before". Only from the start of the line on, with no
 * other quote in front, because otherwise it is not sure where a quote begins and a second command could hide in it.
 */
function blank(cmd: string, raw: string, before: string): string {
  if (!/["']/.test(cmd)) return cmd;
  // In cmd.exe single quotes do not hold a text together, and % puts in a variable.
  const quoted = /\bcmd\b/i.test(raw) ? '"[^"$`%]*"' : `"[^"$\`]*"|'[^']*'`, re = new RegExp(`^([^"']*?${before})(?<!\\\\)(?:${quoted})`, 'i');
  let out = cmd; for (let i = 0; i < 9; i++) { const next = out.replace(re, '$1text'); if (next === out) break; out = next; }
  return out;
}
const MESSAGE = String.raw`\bgit\b[^;&|\n"']*\scommit\b[^;&|\n"']*?\s(?:-[aqvsSne]*m|--message)[\s=]?`;
const PATTERN = String.raw`(?:^|[;&|\n])\s*(?:git\s+)?(?:[ef]?grep|rg|ag|select-string)\s(?:[^;&|\n"'>]*\s)?(?<!--[\w-]+\s)`;
const only = (part: string): boolean => looks(part) && !hidesMore(part) && !/^find\b.*\s-(delete|exec)/i.test(part);
/**
 * The command without the words that cannot do anything: what "npm install" installs, and the search words and file names
 * of a command that only looks. So "rg 'git push' docs" is not a push. What is piped into something else keeps its words,
 * because "echo ... | sh" runs them.
 */
function acting(cmd: string, raw: string): string[] {
  const bits = quiet(blank(cmd, raw, PATTERN)).split(/(&&|\|\||[;|\n&])/);
  for (let i = bits.length - 1, idle = true; i >= 0; i -= 2) {
    const part = bits[i]!.trim();
    idle = part === '' ? idle : only(part) && (bits[i + 1] !== '|' || idle);
    if (idle && part) bits[i] = ' ls ';
    else if (!hidesMore(part) && /^(npm|pnpm|yarn|bun)(\.cmd)?\s+(i|install|add|remove|uninstall|update)\s/i.test(part)) bits[i] = bits[i]!.replace(/\s(?!-)\S+/g, (w, at2: number) => (at2 < part.split(/\s+/, 2).join(' ').length ? w : ' x'));
  }
  return bits;
}
const inText = (text: string): string[] => { const forms = [...new Set([text, plainNames(text), unwrap(text)])]; return RISKY.filter(([re]) => forms.some((f) => re.test(f))).map(([, why]) => why); };
/** The separate commands in a line that do something, each with its own risks. */
export const pieces = (raw: string): { part: string; risks: string[] }[] => windows(raw).flatMap((x) => split(acting(message(x), x)));
const split = (bits: string[]): { part: string; risks: string[] }[] => bits.filter((_, i) => i % 2 === 0).map((x) => x.trim()).filter((x) => x && x !== 'ls').map((part) => ({ part, risks: inText(part) }));
/**
 * Commits, pushes and everything else that moves a branch or a tag. The work copies share one git store with your project, so
 * this can reach your own branches. trio does it itself after the review; before that it takes your yes.
 */
const HISTORY = [
  new RegExp(`${GIT}(?:push|send-pack|commit|commit-tree|merge(?!-(?:base|tree|file))|pull|rebase|cherry-pick|revert|am|update-ref|symbolic-ref\\s+(?:-\\S+\\s+)*\\S+\\s+\\S+|fast-import|filter-\\w+|replace|switch|checkout\\s+(?:\\S+\\s+)*(?:-[bB]|--orphan|--detach)\\b|checkout\\s+(?:-q\\s+)?(?!HEAD\\s)[\\w/@-]+\\s*$|fetch\\s+(?:\\S+\\s+)+\\+?[\\w./-]*:(?!//)[\\w./-]+|worktree\\s+(?!list\\b)\\S+|remote\\s+(?:add|set-\\S+|rm|remove|rename)|svn\\s+dcommit|p4\\s+submit)(?=\\s|$|["';&|)])`, 'i'),
  new RegExp(`${GIT}(?:branch\\s+(?!-[ar]+(?:\\s|$))|tag\\s+)(?!-(?:v+|l|n\\d*)(?:\\s|$)|--(?:list|all|remotes|show-current|contains|no-contains|merged|no-merged|points-at|sort|format|verbose|column)\\b|[|;&>)])\\S`, 'i'),
  at('gh|glab|hub', String.raw`\s+(?:(?:pr|mr)\s+(?:create|merge|update-branch)|repo\s+sync|sync|push|pull-request)\b`),
];
const forms = (part: string): string[] => [part, plainNames(part), unwrap(part), part.replace(/(["'])([\w-]*)\1|\\(?=\w)/g, '$2')];
const moving = (raw: string): string[] => pieces(raw).map((x) => x.part).filter((part) => forms(part).some((x) => HISTORY.some((re) => re.test(x))));
/** What only moves the branch of the folder it runs in: a commit, a new branch, bringing another branch in. Written plainly, with nothing hidden in it. */
const HERE = /^git(?:\.exe)?\s+(?:-c\s+user\.\w+=\S+\s+)*(?:(?:commit|merge|cherry-pick|revert|am)(?=\s|$)|pull(?!\S)(?!.*:)|rebase(?:\s+--(?:continue|abort|skip)|\s+\w[\w./-]*)?\s*$|(?:checkout\s+-b|switch\s+(?:-c|--create))\s+\w)/i;
const SAVES = [new RegExp(`^(?:\\w+=\\S*\\s+)*&?\\s*${GIT}(?:add|stage|commit|push|send-pack)(?=\\s|$|["';&|)])`, 'i'), at('gh|glab|hub', String.raw`\s+(?:(?:pr|mr|release)\s+create|repo\s+(?:create|sync)|sync|push|pull-request)\b`)];
/** The parts of a command that stage, commit or push. That is for the user to ask for. */
export const saving = (raw: string): string[] => pieces(raw).map((x) => x.part).filter((part) => forms(part).some((x) => SAVES.some((re) => re.test(x))));
export const movesBranches = (raw: string): boolean => moving(raw).length > 0;
/** The parts of a command that reach further than their own folder: a push, a pull request, a tag, another branch of yours. */
export const reaching = (raw: string): string[] => moving(raw).filter((part) => !HERE.test(part) || /[$`]/.test(part));
/** The command without its commit message, which is only text. */
const message = (raw: string): string => blank(unwrap(raw).trim(), raw, MESSAGE);
/** Every risk in a command, not only the first one. Looked for in the whole line, for pipes, and in each part, for "npm run deploy; ls". */
export function risks(raw: string): string[] {
  const list = windows(raw);
  return [...new Set(list.length ? list.flatMap(check) : ['is too long to check'])];
}
/**
 * Checking takes much longer the longer a line is, and a huge one would freeze the screen. So a long command, such as one
 * that writes a file, is read a few lines at a time. Nothing at all comes back when a line or the whole is too long for that.
 */
const LONG = 3000;
function windows(raw: string): string[] {
  if (raw.length <= LONG) return [raw];
  const inner = unwrap(raw), out: string[] = [];
  for (const text of inner === raw ? [raw] : [raw, inner]) {
    const lines = text.split('\n'); if (lines.some((l) => l.length > LONG)) return [];
    // The last two lines come back in the next piece, because a command can go on in the next line.
    for (let i = 0; i < lines.length;) { let n = i, size = 0; while (n < lines.length && size + lines[n]!.length <= LONG) size += lines[n++]!.length + 1; out.push(lines.slice(i, n).join('\n')); if (n >= lines.length) break; i = Math.max(i + 1, n - 2); }
  }
  return out.length > 40 ? [] : out;
}
function check(raw: string): string[] {
  const full = unwrap(raw).trim(), cmd = message(raw), bits = acting(cmd, raw), act = bits.join(''), around = (x: string): string => (raw.includes(full) ? raw.replace(full, () => x) : raw);
  const all = [cmd, around(cmd), plainNames(cmd)], whole = [act, around(act), plainNames(act)];
  const found = RISKY.filter(([re, why]) => (EVEN_LOOKING.has(why) ? all : whole).some((f) => re.test(f))).map(([, why]) => why);
  if (cmd.split(/[\s"'`=(){}<>,;|&:@]+/).some((w) => w && secretFile(w))) found.push('touches secrets');
  if (bits.length > 1) found.push(...split(bits).flatMap((x) => x.risks));
  return found;
}
export function classify(raw: string): Risk {
  const why = risks(raw)[0];
  if (why) return { level: 'risky', why };
  const cmd = quiet(unwrap(raw).trim());
  if (hidesMore(cmd)) return { level: 'normal' };
  const all = parts(cmd);
  return all.length > 0 && all.every(looks) ? { level: 'safe' } : { level: 'normal' };
}

/** "npm run test -- --x" -> "npm run test", the unit you say "always allow" to. */
export function rememberKey(raw: string): string {
  const words = unwrap(raw).trim().split(/\s+/);
  const n = RUNS.test(words[0] ?? '') ? (/^(run|exec|dlx|compose|-m)$/i.test(words[1] ?? '') ? 3 : 2) : 1;
  return words.slice(0, n).join(' ');
}
const RUNS = /^(npm|pnpm|yarn|bun|npx|bunx|deno|git|cargo|go|python3?|py|ruby|perl|php|node|tsx|uv|uvx|docker|podman|make)(\.(exe|cmd))?$/i;
/** These start whatever comes after them, so allowing them once would allow anything. */
const STARTS_ANYTHING = /^(env|xargs|time|timeout|nohup|nice|exec|command|start|start-process|call|eval|watch|parallel|bash|sh|zsh|dash|cmd|powershell|pwsh|source|\.|&|[\w]+=.*)(\.exe)?$/i;

/**
 * What "always" would have to cover: one entry for each part of the line that does more than look.
 * null when it can never be covered, because the code is written into the line itself or hidden in it.
 */
export function rememberable(raw: string): { key: string; words: string[] }[] | null {
  const cmd = quiet(unwrap(raw).trim());
  if (hidesMore(cmd)) return null;
  const out: { key: string; words: string[] }[] = [];
  for (const part of parts(cmd)) {
    if (looks(part)) continue;
    const words = part.split(/\s+/), key = rememberKey(part), used = key.split(' ');
    // node -e, python -c, npx -y, docker run -v: what comes after the option decides what happens.
    if (STARTS_ANYTHING.test(words[0]!) || used.some((w, i) => i > 0 && w.startsWith('-') && w !== '-m')) return null;
    if (/^run$|^exec$|^-m$/i.test(used.at(-1)!) && used.length > 1) return null;
    out.push({ key, words });
  }
  return out;
}
