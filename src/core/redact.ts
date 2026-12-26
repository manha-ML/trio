const GONE = '[key removed]';
/** Things shaped like keys and passwords. Built from known formats, so it catches the usual ones and not every possible secret. */
const SECRETS: [RegExp, string][] = [
  [/\bsk-[A-Za-z0-9_-]{20,}/g, GONE], [/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}/g, GONE], [/\bgithub_pat_[A-Za-z0-9_]{30,}/g, GONE],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, GONE], [/\bya29\.[0-9A-Za-z_-]{20,}/g, GONE], [/\bGOCSPX-[0-9A-Za-z_-]{20,}/g, GONE], [/\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g, GONE], [/\bxapp-[A-Za-z0-9-]{20,}/g, GONE], [/\bA[KS]IA[0-9A-Z]{16}\b/g, GONE],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, GONE],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, GONE],
  [/\b(rzp|sk|pk|rk)_(live|test)_[A-Za-z0-9]{10,}/g, GONE], [/\bwhsec_[A-Za-z0-9+/=]{20,}/g, GONE],
  [/\bnpm_[A-Za-z0-9]{30,}/g, GONE], [/\bpypi-[A-Za-z0-9_-]{30,}/g, GONE], [/\bgl(pat|dt|rt|cbt|ptt)-[A-Za-z0-9_.-]{18,}/g, GONE], [/\bhf_[A-Za-z0-9]{30,}/g, GONE],
  [/\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, GONE], [/\bdo[opr]_v1_[a-f0-9]{40,}/g, GONE], [/\bshp(at|ca|pa|ss)_[a-fA-F0-9]{30,}/g, GONE], [/\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g, GONE],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/-]{24,}=*/g, `$1${GONE}`],
  // The password inside a database or git address, between the user name and the @.
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@"'`]*:)[^\s@/"'`$<{[]{3,}(?=@)/gi, `$1${GONE}`],
  // An env line, and a quoted password in a file. Only with a digit in it, so ordinary code is left alone.
  [/\b((?:[A-Z][A-Z0-9]*_)*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|ACCESS_KEY|PRIVATE_KEY)(?:_[A-Z0-9]+)*\s*[=:]\s*["']?)(?!\d+\b|process\.|import\.|\[key)(?=[^\s"'`,;]*\d)[^\s"'`,;${}<>()]{8,}/g, `$1${GONE}`],
  [/(\b(?:password|passwd|client_?secret|api_?key|access_?token|refresh_?token)["']?\s*[:=]\s*(["']))(?!\[key)(?=[^\s"'`]*\d)[^\s"'`${}<>()]{8,}(?=\2)/gi, `$1${GONE}`],
];
export const redact = (s: string): string => SECRETS.reduce((t, [re, to]) => t.replace(re, to), s);
/** For JSON.stringify. It works on each text by itself, so what is written is always valid JSON. */
export const keyless = (_key: string, v: unknown): unknown => (typeof v === 'string' ? redact(v) : v);
