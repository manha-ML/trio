import { compare, whole } from '../core/change.js';
import { tmpdir } from 'node:os';
import { base64, caption, pictures } from '../core/images.js';
import { run, TOO_LATE, which } from '../core/proc.js';
import { VERSION } from '../core/version.js';
import type { ActionKind, AuthState, ModelInfo, QuotaLine } from '../core/types.js';
import { Agent, orStopped, short, StoppedError, toError, type TurnOpts, type TurnResult } from './base.js';
import { Connection, NoAnswer, Rpc, RpcError } from './rpc.js';

type Json = Record<string, unknown>;
interface Opt { value: string; name: string; description?: string | null }
interface ConfigOption { id: string; name: string; type: string; category?: string | null; currentValue?: unknown; options?: (Opt | { options: Opt[] })[] }
interface OldModels { currentModelId: string; availableModels: { modelId: string; name: string; description?: string | null }[] }
interface Session { id: string; options: ConfigOption[]; modes: { id: string }[]; models: OldModels | null }
interface ToolCall { toolCallId: string; status?: string | null; title?: string | null; kind?: string | null; locations?: { path: string }[] | null; content?: Json[] | null; rawInput?: unknown }
const diffsOf = (c: ToolCall): { path: string; oldText?: string | null; newText: string }[] => (c.content ?? []).filter((x) => x.type === 'diff') as unknown as { path: string; oldText?: string | null; newText: string }[];
interface Live { o: TurnOpts; all: string; last: string; tools: Map<string, ToolCall> }

/**
 * Drives your own installed Antigravity CLI (`agy acp`), which replaced Gemini CLI for Google AI Pro and Ultra.
 * It speaks the Agent Client Protocol, an open standard, so permission questions reach trio like the other two.
 */
export class GeminiAgent extends Agent {
  readonly vendor = 'gemini' as const;
  private live = new Map<string, Live>();
  private sessions = new Map<string, Session>();
  private canResume = false;
  private canSee = false;

  readonly line = new Connection(
    () => new Rpc(this.command[0]!, this.command.length > 1 ? this.command.slice(1) : ['acp'], tmpdir(), this.env, {
      onNotify: (m, p) => { if (m === 'session/update') this.update(p); },
      onRequest: (m, p) => this.request(m, p),
      onExit: () => { this.sessions.clear(); },
    }),
    (rpc, ms) => rpc.call<{ agentCapabilities?: { promptCapabilities?: { image?: boolean }; sessionCapabilities?: { resume?: unknown } } }>('initialize', { protocolVersion: 1, clientInfo: { name: 'trio', title: 'Trio', version: VERSION }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, ms)
      .then((r) => { this.canResume = Boolean(r.agentCapabilities?.sessionCapabilities?.resume); this.canSee = Boolean(r.agentCapabilities?.promptCapabilities?.image); }));
  /** A program that stopped answering is closed, unless it is still working on something else. */
  private lost(e: unknown): void { if (e instanceof NoAnswer && !this.live.size) this.dispose(); }

  private async open(rpc: Rpc, cwd: string, id?: string): Promise<Session> {
    const known = id ? this.sessions.get(id) : undefined;
    if (known) return known;
    const r = await rpc.call<{ sessionId?: string; configOptions?: ConfigOption[] | null; modes?: { availableModes: { id: string }[] } | null; models?: OldModels | null }>(
      id ? (this.canResume ? 'session/resume' : 'session/load') : 'session/new', { cwd, mcpServers: [], ...(id ? { sessionId: id } : {}) });
    const s: Session = { id: r.sessionId ?? id!, options: r.configOptions ?? [], modes: r.modes?.availableModes ?? [], models: r.models ?? null };
    this.sessions.set(s.id, s);
    return s;
  }

  /** Set model, thinking level or mode by meaning, not by a fixed option id that Google may rename. */
  private async set(rpc: Rpc, s: Session, category: string, want: string): Promise<boolean> {
    const o = s.options.find((x) => x.category === category || x.id === category);
    const norm = (x: string): string => x.toLowerCase().replace(/[^a-z0-9]/g, '');
    const alias: Record<string, string[]> = { xhigh: ['extra', 'extrahigh'], acceptedits: ['autoedit'] };
    const targets = [norm(want), ...(alias[norm(want)] ?? [])];
    const hit = o && flat(o).find((x) => targets.includes(norm(x.value)) || targets.includes(norm(x.name)));
    if (o && hit) {
      if (o.currentValue !== hit.value) {
        const r = await rpc.call<{ configOptions?: ConfigOption[] }>('session/set_config_option', { sessionId: s.id, configId: o.id, value: hit.value });
        if (r?.configOptions) s.options = r.configOptions; else o.currentValue = hit.value;
      }
      return true;
    }
    // Servers that predate config options have separate calls for model and mode.
    const old = category === 'model' ? s.models?.availableModels.find((m) => targets.includes(norm(m.modelId)) || targets.includes(norm(m.name))) : undefined;
    if (old) { await rpc.call('session/set_model', { sessionId: s.id, modelId: old.modelId }); return true; }
    const mode = category === 'mode' ? s.modes.find((m) => targets.includes(norm(m.id))) : undefined;
    if (mode) { await rpc.call('session/set_mode', { sessionId: s.id, modeId: mode.id }); return true; }
    return false;
  }

  async turn(o: TurnOpts): Promise<TurnResult> {
    if (o.signal?.aborted) throw new StoppedError();
    try {
      const rpc = await orStopped(this.line.get(), o.signal);
      const s = await orStopped(this.open(rpc, o.cwd, o.session), o.signal);
      o.onSession?.(s.id);
      // Always its strictest writing mode, so every action comes to trio's gate. trio's own mode decides.
      await this.set(rpc, s, 'mode', o.access === 'read' ? 'plan' : 'default');
      if (o.model && !(await this.set(rpc, s, 'model', o.model))) throw new Error(`Gemini does not offer the model "${o.model}" on your account. Use /model gemini to see the list.`);
      if (o.effort) await this.set(rpc, s, 'thought_level', o.effort);
      const l: Live = { o, all: '', last: '', tools: new Map() };
      this.live.set(s.id, l);
      let stop: () => void = () => undefined;
      const stopped = new Promise<never>((_, no) => { stop = () => { rpc.notify('session/cancel', { sessionId: s.id }); no(new StoppedError()); }; });
      o.signal?.addEventListener('abort', stop);
      try {
        const r = await Promise.race([rpc.call<{ stopReason: string }>('session/prompt', { sessionId: s.id, prompt: [{ type: 'text', text: o.prompt }, ...pictures(o.prompt).flatMap((x) => [{ type: 'text', text: caption(x) }, ...(this.canSee ? [{ type: 'image', mimeType: x.type, data: base64(x) }] : [])])] }, 0), stopped]);
        if (r.stopReason === 'cancelled') throw new StoppedError();
        if (r.stopReason !== 'end_turn') throw new Error(`Gemini stopped early: ${r.stopReason}`);
        const n = written(r as Json); if (n !== null) o.onTokens?.(n);
        if (l.last.trim()) o.onMessage?.(l.last.trim());
        return { text: l.last.trim() || l.all.trim(), session: s.id };
      } finally { this.live.delete(s.id); o.signal?.removeEventListener('abort', stop); }
    } catch (e) {
      if (e instanceof StoppedError) throw e;
      this.lost(e);
      throw toError((e as Error).message);
    }
  }

  private update(p: Json): void {
    const l = this.live.get(p.sessionId as string);
    const u = p.update as Json & { sessionUpdate: string };
    const s = this.sessions.get(p.sessionId as string);
    if (u.sessionUpdate === 'config_option_update' && s) s.options = u.configOptions as ConfigOption[];
    if (!l) return;
    if (u.sessionUpdate === 'usage_update') { const n = written(u); if (n !== null) l.o.onTokens?.(n); }
    if (u.sessionUpdate === 'agent_message_chunk') {
      const c = u.content as { type: string; text?: string };
      if (c.type === 'text' && c.text) { l.all += c.text; l.last += c.text; l.o.onText?.(c.text); }
    } else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      const t = u as unknown as ToolCall, old = l.tools.get(t.toolCallId);
      const merged = { ...old, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== null && v !== undefined)) } as ToolCall;
      l.tools.set(t.toolCallId, merged);
      if (!old) { if (l.last.trim()) l.o.onMessage?.(l.last.trim()); l.last = ''; }
      const title = short(merged.title ?? merged.kind ?? 'tool', 160), diffs = diffsOf(merged), edit = kindOf(merged.kind, diffs.length > 0) === 'edit';
      if (!old) l.o.onTool?.(title, edit);
      if (edit && merged.status === 'completed' && old?.status !== 'completed') l.o.onChange?.(diffs.flatMap((d) => (d.oldText ? compare(d.path, d.oldText, d.newText) : whole(d.path, d.newText, 'new'))), title);
    }
  }

  private async request(method: string, p: Json): Promise<unknown> {
    if (method !== 'session/request_permission') throw new RpcError(`trio does not handle ${method}`, -32601);
    const l = this.live.get(p.sessionId as string);
    const t = p.toolCall as ToolCall;
    const options = p.options as { optionId: string; kind: string }[];
    if (!l) return { outcome: { outcome: 'cancelled' } };
    const c = { ...l.tools.get(t.toolCallId), ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== null && v !== undefined)) } as ToolCall;
    const raw = (c.rawInput ?? {}) as Json;
    const diffs = diffsOf(c);
    const kind = kindOf(c.kind, diffs.length > 0);
    const commandKey = Object.keys(raw).find((k) => /^(command|commandline|cmd|script)$/i.test(k.replace(/_/g, '')));
    const command = commandKey ? String(raw[commandKey]) : (c.title ?? '');
    const paths = [...new Set([...diffs.map((d) => d.path), ...(c.locations ?? []).map((x) => x.path)])];
    const v = await this.gate.request({ vendor: 'gemini', label: l.o.label, access: l.o.access, cwd: l.o.cwd, kind, title: short(c.title ?? kind, 160), ...(kind === 'command' ? { command } : {}), paths,
      detail: diffs.length ? diffs.map((d) => `${d.path}\n${(d.oldText ?? '').split('\n').filter(Boolean).map((x) => `- ${x}`).join('\n')}\n${d.newText.split('\n').map((x) => `+ ${x}`).join('\n')}`).join('\n') : kind === 'command' ? command : '' }, l.o.signal);
    // Only ever "once": remembering is trio's job, so the vendor does not build up its own allow list.
    const pick = options.find((x) => x.kind === (v.allow ? 'allow_once' : 'reject_once')) ?? options.find((x) => x.kind.startsWith(v.allow ? 'allow' : 'reject'));
    return { outcome: pick ? { outcome: 'selected', optionId: pick.optionId } : { outcome: 'cancelled' } };
  }

  async models(): Promise<ModelInfo[]> {
    const rpc = await this.line.get();
    const s = await this.open(rpc, tmpdir()).catch((e: unknown) => { this.lost(e); throw e; });
    const o = s.options.find((x) => x.category === 'model' || x.id === 'model');
    const e = s.options.find((x) => x.category === 'thought_level');
    const efforts = e ? flat(e).map((x) => x.name.toLowerCase()) : [];
    if (!o && s.models) return s.models.availableModels.map((m) => ({ id: m.modelId, name: m.name, efforts: [], isDefault: m.modelId === s.models?.currentModelId, ...(m.description ? { note: m.description } : {}) }));
    return o ? flat(o).map((m) => ({ id: m.value, name: m.name, efforts, isDefault: m.value === o.currentValue, ...(m.description ? { note: m.description } : {}) })) : [];
  }
  async auth(): Promise<AuthState> {
    if (!which(this.command[0]!)) return { installed: false, signedIn: false, subscription: false };
    const [v, r] = await Promise.all([this.version(), run(this.command[0]!, ['login', '--status'], { cwd: tmpdir(), ms: 60_000, env: this.env })]);
    if (r.code === TOO_LATE) return { installed: true, version: v, signedIn: false, subscription: false, noAnswer: true };
    const text = `${r.out} ${r.err}`;
    const paid = /api.?key|vertex|agent platform/i.test(text);
    return { installed: true, version: v, signedIn: r.code === 0, subscription: r.code === 0 && !paid, ...(r.code === 0 && paid ? { problem: 'signed in with an API key, which bills per use' } : {}) };
  }
  async quota(): Promise<QuotaLine[]> {
    const r = await run(this.command[0]!, ['usage'], { cwd: tmpdir(), ms: 30_000, env: this.env });
    if (r.code !== 0) return [];
    return quotaIn(r.out);
  }
  override dispose(): void { this.line.close(); this.sessions.clear(); }
}

/** Lines such as "Gemini Models<tab>Weekly Limit Remaining<tab>80%<tab>2027-01-02T17:26:50Z". What does not look like that is shown as it is. */
export function quotaIn(out: string): QuotaLine[] {
  return out.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8).map((x) => {
    const [group = '', what = '', much = '', until = ''] = x.split('\t').map((y) => y.trim()), kind = /^(.*?)\s*(?:limit\s*)?(remaining|used)$/i.exec(what), n = /^(\d+(?:\.\d+)?)%$/.exec(much), at = Date.parse(until);
    if (!kind || !n) return { name: '', text: short(x.replace(/\t+/g, '  '), 100) };
    return { name: `${group ? `${group}, ` : ''}${kind[1]!.toLowerCase() || 'plan'}`, usedPercent: Math.round(/remaining/i.test(kind[2]!) ? 100 - Number(n[1]) : Number(n[1])), ...(Number.isNaN(at) ? {} : { resetsAt: at }) };
  });
}
/** How many tokens Gemini wrote in this turn. Its programs tell it in different places: with the answer, or in their own corner of an update. */
export function written(x: Json): number | null {
  const out = (u: unknown): number | null => { const o = u as Record<string, unknown> | null | undefined, n = o?.outputTokens ?? o?.output_tokens; return typeof n === 'number' ? n : null; };
  const more = Object.values((x._meta ?? {}) as Json).flatMap((v) => (v && typeof v === 'object' ? [(v as Json).turnUsage, (v as Json).token_count] : []));
  return [x.usage, ...more].map(out).find((n) => n !== null) ?? null;
}
const flat = (o: ConfigOption): Opt[] => (o.options ?? []).flatMap((x) => ('options' in x ? x.options : [x]));
function kindOf(k: string | null | undefined, hasDiff: boolean): ActionKind {
  if (hasDiff || k === 'edit' || k === 'delete' || k === 'move') return 'edit';
  if (k === 'execute') return 'command';
  if (k === 'fetch') return 'fetch';
  return k === 'read' || k === 'search' || k === 'think' ? 'read' : 'other';
}
