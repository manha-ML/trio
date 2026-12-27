import { compare, whole, type Change } from '../core/change.js';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { HOME, writeJson } from '../core/config.js';
import { base64, caption, pictures } from '../core/images.js';
import { killTree, onLines, run, start, TOO_LATE, which } from '../core/proc.js';
import type { ActionKind, AuthState, ModelInfo, QuotaLine } from '../core/types.js';
import { Agent, short, StoppedError, toError, type TurnOpts, type TurnResult } from './base.js';

type Json = Record<string, unknown>;
interface Msg extends Json { type: string }

/**
 * Drives your own installed `claude` in its documented non-interactive mode.
 * One process per turn; the conversation continues with --resume.
 * Permission questions arrive on stdout as control requests and are answered on stdin.
 */
export class ClaudeAgent extends Agent {
  readonly vendor = 'claude' as const;
  private limits = new Map<string, QuotaLine>();

  private baseArgs(): string[] {
    // Without this, Claude reads files and runs cat or grep without asking, so a .env would never reach trio's gate.
    const settings = join(HOME, 'claude-settings.json');
    writeJson(settings, { permissions: { ask: ['Bash', 'PowerShell', 'Read', 'Grep', 'Glob', 'Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch'] } });
    return [...this.command.slice(1), '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--permission-prompt-tool', 'stdio', '--permission-mode', 'manual',
      // No settings of yours, because "always allow" rules would skip trio's gate. And none of the project's: they can hold
      // commands (hooks) and servers that start by themselves, so a downloaded project could run anything on your computer.
      '--setting-sources=', '--settings', settings];
  }

  async turn(o: TurnOpts): Promise<TurnResult> {
    if (o.signal?.aborted) throw new StoppedError();
    const args = this.baseArgs();
    if (o.model) args.push('--model', o.model);
    if (o.effort) args.push('--effort', o.effort);
    if (o.session) args.push('--resume', o.session);
    if (o.access === 'read') args.push('--strict-mcp-config', '--tools', 'Read,Grep,Glob,WebSearch,WebFetch');
    else args.push('--disallowedTools', 'AskUserQuestion,EnterPlanMode,ExitPlanMode,EnterWorktree');
    const p = start(this.command[0]!, args, { cwd: o.cwd, env: this.env });
    const send = (m: Json): void => { if (p.stdin.writable) p.stdin.write(JSON.stringify(m) + '\n'); };

    return new Promise<TurnResult>((resolve, reject) => {
      let session = o.session ?? '', stderr = '', settled = false, until: number | undefined;
      const settle = (fn: () => void): void => { if (settled) return; settled = true; o.signal?.removeEventListener('abort', stop); fn(); p.stdin.end(); setTimeout(() => killTree(p), 3000).unref(); };
      const stop = (): void => { send({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'interrupt' } }); settle(() => reject(new StoppedError())); };
      o.signal?.addEventListener('abort', stop);

      const edits = new Map<string, { name: string; input: Json }>();
      // Each answer tells its own count, growing until it is complete. Helpers that Claude starts itself count too.
      const now = new Map<string, number>(); let out = 0;
      onLines(p.stdout, (line) => {
        let m: Msg; try { m = JSON.parse(line) as Msg; } catch { return; }
        if (typeof m.session_id === 'string' && session !== m.session_id) { session = m.session_id; o.onSession?.(session); }
        if (m.type === 'control_request') void this.answer(m, o, send);
        else if (m.type === 'rate_limit_event') { const i = this.noteLimit(m.rate_limit_info as Json); if (i) until = i; }
        else if (m.type === 'stream_event') {
          const e = m.event as Json, who = String(m.parent_tool_use_id ?? ''), n = (e.usage as Record<string, number> | undefined)?.output_tokens;
          if (e.type === 'message_start') now.set(who, 0);
          else if (e.type === 'message_delta' && typeof n === 'number') { out += Math.max(0, n - (now.get(who) ?? 0)); now.set(who, n); o.onTokens?.(out); }
        } else if (m.type === 'assistant' && !m.parent_tool_use_id) {
          for (const b of ((m.message as Json).content ?? []) as Json[]) {
            if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) { o.onText?.(b.text); o.onMessage?.(b.text); }
            if (b.type === 'tool_use') { const name = b.name as string, input = b.input as Json, edit = kindOf(name) === 'edit'; if (edit) edits.set(b.id as string, { name, input }); o.onTool?.(describe(name, input), edit); }
          }
        } else if (m.type === 'user' && !m.parent_tool_use_id) {
          const content = (m.message as Json | undefined)?.content;
          for (const b of (Array.isArray(content) ? content : []) as Json[]) {
            const e = b.type === 'tool_result' ? edits.get(b.tool_use_id as string) : undefined; if (!e) continue;
            edits.delete(b.tool_use_id as string); if (!b.is_error) o.onChange?.(changesOf(e.input, m.tool_use_result), describe(e.name, e.input));
          }
        } else if (m.type === 'result') {
          const errors = Array.isArray(m.errors) ? m.errors.join('; ') : '';
          const text = typeof m.result === 'string' ? m.result : '';
          if (m.is_error || m.subtype !== 'success') settle(() => reject(toError(errors || text || `Claude stopped: ${String(m.subtype)}`, until)));
          else { const u = (m.usage ?? {}) as Record<string, number>; settle(() => resolve({ text, session, tokens: (u.input_tokens ?? 0) + (u.output_tokens ?? 0) })); }
        }
      });
      p.stderr.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-2000); });
      p.on('error', (e) => settle(() => reject(new Error(`Could not start claude: ${e.message}`))));
      p.on('close', (c) => settle(() => reject(toError(stderr.trim() || `claude exited with code ${c ?? '?'} before finishing`))));
      send({ type: 'control_request', request_id: randomUUID(), request: { subtype: 'initialize' } });
      send({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: o.prompt }, ...pictures(o.prompt).flatMap((x) => [{ type: 'text', text: caption(x) }, { type: 'image', source: { type: 'base64', media_type: x.type, data: base64(x) } }])] } });
    });
  }

  private async answer(m: Msg, o: TurnOpts, send: (m: Json) => void): Promise<void> {
    const req = m.request as Json;
    const reply = (response: Json): void => send({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response } });
    if (req.subtype !== 'can_use_tool') { send({ type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'not supported' } }); return; }
    const name = req.tool_name as string, input = (req.input ?? {}) as Json;
    const kind = kindOf(name);
    const pattern = String((name === 'Grep' ? input.glob : name === 'Glob' ? input.pattern : '') ?? '');
    const paths = [input.file_path ?? input.notebook_path ?? input.path, name === 'Grep' || isAbsolute(pattern) || pattern.includes('..') ? pattern : ''].filter((p): p is string => typeof p === 'string' && p !== '');
    const v = await this.gate.request({
      vendor: 'claude', label: o.label, access: o.access, cwd: o.cwd, kind, title: describe(name, input),
      ...(kind === 'command' ? { command: String(input.command ?? '') } : {}),
      ...(paths.length ? { paths } : {}), ...(name === 'Grep' && !input.glob && !input.type ? { sweep: true } : {}),
      detail: detail(input),
    }, o.signal);
    reply(v.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: v.message ?? 'Not allowed.' });
  }

  private noteLimit(i: Json | undefined): number | undefined {
    if (!i) return undefined;
    const names: Record<string, string> = { five_hour: '5-hour', seven_day: 'weekly', seven_day_opus: 'weekly Opus', seven_day_sonnet: 'weekly Sonnet' };
    const name = names[i.rateLimitType as string] ?? String(i.rateLimitType ?? 'plan');
    const resetsAt = typeof i.resetsAt === 'number' ? i.resetsAt * 1000 : undefined;
    this.limits.set(name, { name, ...(typeof i.utilization === 'number' ? { usedPercent: Math.round(i.utilization <= 1 ? i.utilization * 100 : i.utilization) } : { text: String(i.status) }), ...(resetsAt ? { resetsAt } : {}) });
    return i.status === 'rejected' ? resetsAt : undefined;
  }

  async models(): Promise<ModelInfo[]> {
    const p = start(this.command[0]!, this.baseArgs(), { cwd: tmpdir(), env: this.env });
    try {
      return await new Promise<ModelInfo[]>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('claude did not list its models in 30s')), 30_000);
        onLines(p.stdout, (l) => {
          const m = JSON.parse(l) as Msg;
          if (m.type !== 'control_response') return;
          clearTimeout(t);
          const list = (((m.response as Json).response as Json | undefined)?.models ?? []) as { value: string; displayName: string; description?: string; supportedEffortLevels?: string[] }[];
          resolve(list.map((x) => ({ id: x.value, name: x.displayName, efforts: x.supportedEffortLevels ?? [], isDefault: x.value === 'default', ...(x.description ? { note: x.description.replace(/\s*·\s*\$.*$/, '') } : {}) })));
        });
        p.on('close', () => { clearTimeout(t); reject(new Error('claude closed before listing models')); });
        p.stdin.write(JSON.stringify({ type: 'control_request', request_id: '1', request: { subtype: 'initialize' } }) + '\n');
      });
    } finally { killTree(p); }
  }

  async auth(): Promise<AuthState> {
    if (!which(this.command[0]!)) return { installed: false, signedIn: false, subscription: false };
    const [v, r] = await Promise.all([this.version(), run(this.command[0]!, ['auth', 'status'], { cwd: tmpdir(), ms: 60_000, env: this.env })]);
    if (r.code === TOO_LATE) return { installed: true, signedIn: false, subscription: false, version: v, noAnswer: true };
    let s: { loggedIn?: boolean; authMethod?: string; subscriptionType?: string } = {};
    try { s = JSON.parse(r.out) as typeof s; } catch {
      // npm 12 and later can leave an empty shell without the program. It cannot even say its version, so it counts as missing and is fetched again.
      const t = await run(this.command[0]!, ['--version'], { cwd: tmpdir(), ms: 60_000 });
      return { installed: t.code === 0 || t.code === TOO_LATE, signedIn: false, subscription: false, version: v, problem: short(r.err || r.out) };
    }
    const sub = s.loggedIn === true && /claude\.?ai|oauth/i.test(s.authMethod ?? '');
    return { installed: true, signedIn: s.loggedIn === true, subscription: sub, version: v, ...(s.subscriptionType ? { plan: s.subscriptionType } : {}), ...(s.loggedIn && !sub ? { problem: `signed in with ${s.authMethod}, which bills per use` } : {}) };
  }
  async quota(): Promise<QuotaLine[]> { return [...this.limits.values()]; }
}

function kindOf(tool: string): ActionKind {
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'edit';
  if (/^(Bash|PowerShell)$/.test(tool)) return 'command';
  if (/^(WebFetch|WebSearch)$/.test(tool)) return 'fetch';
  if (/^(Read|Grep|Glob|LS|NotebookRead|TodoWrite|Task\w*)$/.test(tool)) return 'read';
  return 'other';
}
function describe(name: string, i: Json): string {
  const s = i.command ?? i.file_path ?? i.notebook_path ?? i.pattern ?? i.url ?? i.query ?? i.description ?? '';
  return short(`${name} ${String(s)}`, 160);
}
/** What Claude's program says came out of an edit, with line numbers. An older one says less, and then the edit itself is shown. */
function changesOf(i: Json, result: unknown): Change[] {
  const path = String(i.file_path ?? i.notebook_path ?? ''), r = (result && typeof result === 'object' ? result : {}) as { structuredPatch?: { newStart?: number; lines?: string[] }[] };
  if (Array.isArray(r.structuredPatch) && r.structuredPatch.length) return r.structuredPatch.map((h) => ({ path, lines: (h.lines ?? []).filter((l) => /^[-+ ]/.test(l)), ...(h.newStart ? { at: h.newStart } : {}) }));
  if (typeof i.content === 'string') return whole(path, i.content, 'new');
  return ((Array.isArray(i.edits) ? i.edits : [i]) as Json[]).filter((e) => typeof e.old_string === 'string').flatMap((e) => compare(path, String(e.old_string), String(e.new_string ?? ''), null));
}
function detail(i: Json): string {
  if (typeof i.old_string === 'string') return `${String(i.old_string).split('\n').map((l) => `- ${l}`).join('\n')}\n${String(i.new_string).split('\n').map((l) => `+ ${l}`).join('\n')}`;
  if (typeof i.content === 'string') return i.content.split('\n').map((l) => `+ ${l}`).join('\n');
  return typeof i.command === 'string' ? i.command : '';
}
