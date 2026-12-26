/**
 * Reads a shell command and says: safe (only looks), risky (say why), or normal.
 * This is a seat belt, not a sandbox. Unknown things are "normal", which still asks you in ask and edits mode.
 */
export type Risk = { level: 'safe' } | { level: 'normal' } | { level: 'risky'; why: string };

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
const WRITES = /^sort\b.*\s["']?(-\w*o\b|-o\S|--output|\/o\b)|^date\s+["']?\d|^date\b.*\s["']?(-s\b|--set)|^find\b.*\s["']?-(fprint|fls|ok)|^git\b.*\s["']?--output(=|\s|$)|^fd\b.*\s["']?(-x\b|--exec)|^rg\b.*\s["']?--pre\b|^tree\b.*\s["']?-o\b|^go\s+env\b.*\s["']?-w\b/i;

/** Codex hands over things like: /bin/zsh -lc "npm test". Look at what is inside. */
export function unwrap(command: string): string {
  const m = /^\s*(?:"[^"]*[\\/])?(?:\S*[\\/])?(?:bash|zsh|sh|dash|pwsh|powershell|cmd)(?:\.exe)?"?\s+(?:-\w+\s+|\/\w\s+)*(['"]?)([\s\S]+)\1\s*$/i.exec(command);
  return m?.[2] && m[2] !== command ? m[2].replace(/'\\''/g, "'").replace(/\\"/g, '"') : command;
}

export function classify(raw: string): Risk {
  const cmd = unwrap(raw).trim(), forms = [...new Set([cmd, raw, plainNames(cmd)])];
  for (const [re, why] of RISKY) if (forms.some((f) => re.test(f))) return { level: 'risky', why };
  if (/[`>]|\$\(|<\(/.test(cmd.replace(/\d?>\s*(&\d|\/dev\/null|\$null|nul\b)/gi, ''))) return { level: 'normal' };
  // PowerShell runs what stands in ( ) or { }, so "ls (node x.js)" is more than looking. Fine: inside quotes, find's \( -name, *.{ts,js} and @{u}.
  const bare = cmd.replace(/"[^"\n]*"|'[^'\n]*'/g, '""').replace(/\\\(\s+-|@\{[\w.-]+\}|\{[^\s{}()]*(,|\.\.)[^\s{}()]*\}/g, '');
  if (/[({]/.test(bare)) return { level: 'normal' };
  const parts = cmd.split(/&&|\|\||[;|\n&]/).map((s) => s.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => SAFE.test(p) && !WRITES.test(p)) ? { level: 'safe' } : { level: 'normal' };
}

/** "npm run test -- --x" -> "npm run test", the unit you say "always allow" to. */
export function rememberKey(raw: string): string {
  const words = unwrap(raw).trim().split(/\s+/);
  const n = /^(npm|pnpm|yarn|bun|npx|git|cargo|go|python3?|node|uv|docker|make)(\.(exe|cmd))?$/i.test(words[0] ?? '') ? (/^run$/i.test(words[1] ?? '') ? 3 : 2) : 1;
  return words.slice(0, n).join(' ');
}
