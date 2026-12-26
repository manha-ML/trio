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
  [/\b(vercel|netlify|wrangler|firebase|fly|flyctl|railway|heroku|serverless|sls|pulumi|terraform|kubectl|helm|aws|gcloud|az|doctl|eas)\b(?!\S*\s+(--version|--help))/i, 'touches cloud or deployed systems'],
  [/\bprisma\s+(migrate\s+(deploy|reset|dev)|db\s+(push|seed|execute))|\b(supabase|drizzle-kit|knex|sequelize|typeorm|alembic|flyway)\b.*\b(push|reset|migrat\w*|upgrade|downgrade|drop)/i, 'changes a database'],
  [/\b(drop|truncate)\s+(table|database|schema)\b|\bdelete\s+from\b|\b(dropdb|createdb)\b/i, 'changes a database'],
  [/\bdocker\b.*\b(prune|push|rm|rmi)\b|\bdocker[- ]compose\b.*\bdown\b.*-v/i, 'removes or publishes containers'],
  [/\b(mkfs|fdisk|diskutil|format)\b|\bdd\s.*\bof=|\b(shutdown|reboot|halt)\b|>\s*\/dev\/(sd|disk|nvme)/i, 'can damage the machine'],
  [/\b(crontab|launchctl|systemctl|schtasks|setx|reg\s+(add|delete)|defaults\s+write|set-executionpolicy)\b/i, 'changes system settings'],
  [/\bchmod\s+(-R\s+)?0?777\b|\bch(own|mod)\s+-R\b/i, 'changes file permissions widely'],
  [/(^|[\s"'=/\\])(\.ssh|\.aws|\.gnupg|\.kube|\.netrc|\.npmrc|id_rsa|id_ed25519|credentials\.json|auth\.json|\.credentials)\b|\.env(\.(?!example|sample|template)\w+)?(?=$|[\s"';|&)])/i, 'touches secrets'],
  [/\bsecurity\s+(find|dump|export)|\b(printenv|export\s+-p)\b|(^|[;&|]\s*)env\s*($|[|>])|\bcmdkey\b/i, 'can reveal secrets'],
  [/\bgit\s+config\s+--(global|system)\b|\b(npm|pnpm|yarn)\s+(i|install|add|remove|uninstall)\s+.*(-g\b|--global\b)/i, 'changes your machine, not only the project'],
  [/\bbase64\b.*\|\s*(ba|z)?sh|\beval\s/i, 'hides what it runs'],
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

const SAFE = /^(ls|dir|pwd|cat|type|head|tail|wc|nl|sort|uniq|cut|tree|file|stat|du|df|which|where|whoami|date|echo|printf|true|test|basename|dirname|realpath|jq|grep|egrep|rg|ag|fd|find|diff|cmp|get-content|get-childitem|select-string|cd|sed\s+-n|git\s+(status|diff|log|show|rev-parse|ls-files|ls-tree|blame|describe|grep|cat-file|shortlog|merge-base|branch(\s+(-a|-v|-vv|--list|--show-current))?\s*$|remote(\s+-v)?\s*$|stash\s+list)|(node|npm|pnpm|yarn|python3?|go|cargo|rustc|git|tsc)\s+(-v|--version|version)\s*$|npm\s+(ls|view|outdated)|go\s+(list|env))(\s|$)/i;

/** Options that make a looking command write a file, change a setting or start another program. */
const WRITES = /^sort\b.*\s["']?(-\w*o\b|-o\S|--output|\/o\b)|^date\s+["']?\d|^date\b.*\s["']?(-s\b|--set)|^find\b.*\s["']?-(fprint|fls|ok)|^git\b.*\s["']?--output(=|\s|$)|^fd\b.*\s["']?(-x\b|--exec)|^rg\b.*\s["']?--pre\b|^tree\b.*\s["']?-o\b|^go\s+env\b.*\s["']?-w\b|^sort\b.*\s["']?--compress-program|^uniq\b(\s+-\S+)*\s+[^-\s]\S*\s+[^-\s]|^git\b.*\s["']?(-O|--open-files-in-pager|--ext-diff|--textconv|--filters)|^rg\b.*\s["']?--hostname-bin|^ag\b.*\s["']?--pager|^file\b.*\s["']?(-\w*C\b|--compile)|^go\s+list\b.*\s["']?--?(toolexec|exec|modfile|overlay|mod=mod)|^yarn\b/i;
/** sed can write files and run programs from inside its script (w, e). Only plain printing, such as sed -n '10,20p' file, just looks. */
const SED_PRINT = /^sed\s+-n\s+(-[Eru]\s+)*(["']?)(\d+|\$|\/[^/]*\/)?(,\s*(\+?\d+|\$|\/[^/]*\/))?p\2(\s+[^-\s]\S*)*$/;
const looks = (part: string): boolean => SAFE.test(part) && !WRITES.test(part) && (!/^sed\b/i.test(part) || SED_PRINT.test(part));
/** The separate commands in a line. Quotes are not understood, which can only make trio ask more. */
export const parts = (cmd: string): string[] => cmd.split(/&&|\|\||[;|\n&]/).map((s) => s.trim()).filter(Boolean);
const quiet = (cmd: string): string => cmd.replace(/\d?>\s*(&\d|\/dev\/null|\$null|nul\b)/gi, '');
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

export function classify(raw: string): Risk {
  const cmd = unwrap(raw).trim(), forms = [...new Set([cmd, raw, plainNames(cmd)])];
  for (const [re, why] of RISKY) if (forms.some((f) => re.test(f))) return { level: 'risky', why };
  if (cmd.split(/[\s"'`=(){}<>,;|&:@]+/).some((w) => w && secretFile(w))) return { level: 'risky', why: 'touches secrets' };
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
