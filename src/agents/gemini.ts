import { tmpdir } from 'node:os';
import { run, which } from '../core/proc.js';
import { VERSION } from '../core/version.js';
import type { ActionKind, AuthState, ModelInfo, QuotaLine } from '../core/types.js';
import { Agent, short, StoppedError, toError, type TurnOpts, type TurnResult } from './base.js';
import { Rpc, RpcError } from './rpc.js';

type Json = Record<string, unknown>;
interface Opt { value: string; name: string; description?: string | null }
interface ConfigOption { id: string; name: string; type: string; category?: string | null; currentValue?: unknown; options?: (Opt | { options: Opt[] })[] }
interface OldModels { currentModelId: string; availableModels: { modelId: string; name: string; description?: string | null }[] }
interface Session { id: string; options: ConfigOption[]; modes: { id: string }[]; models: OldModels | null }
interface ToolCall { toolCallId: string; title?: string | null; kind?: string | null; locations?: { path: string }[] | null; content?: Json[] | null; rawInput?: unknown }
interface Live { o: TurnOpts; all: string; last: string; tools: Map<string, ToolCall> }

/**
 * Drives your own installed Antigravity CLI (`agy acp`), which replaced Gemini CLI for Google AI Pro and Ultra.
 * It speaks the Agent Client Protocol, an open standard, so permission questions reach trio like the other two.
 */
export class GeminiAgent extends Agent {
  readonly vendor = 'gemini' as const;
  private rpc: Rpc | null = null;
  private ready: Promise<Rpc> | null = null;
  private live = new Map<string, Live>();
  private sessions = new Map<string, Session>();
  private canResume = false;

  private connect(): Promise<Rpc> {
    if (this.ready && this.rpc && !this.rpc.dead) return this.ready;
    const args = this.command.length > 1 ? this.command.slice(1) : ['acp'];
    const rpc = new Rpc(this.command[0]!, args, tmpdir(), this.env, {
      onNotify: (m, p) => { if (m === 'session/update') this.update(p); },
      onRequest: (m, p) => this.request(m, p),
      onExit: () => { this.sessions.clear(); },
    });
    this.rpc = rpc;
    this.ready = rpc.call<{ agentCapabilities?: { sessionCapabilities?: { resume?: unknown } } }>('initialize', { protocolVersion: 1, clientInfo: { name: 'trio', title: 'Trio', version: VERSION }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, 30_000)
      .then((r) => { this.canResume = Boolean(r.agentCapabilities?.sessionCapabilities?.resume); return rpc; });
    return this.ready;
  }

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
      const rpc = await this.connect();
      const s = await this.open(rpc, o.cwd, o.session);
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
        const r = await Promise.race([rpc.call<{ stopReason: string }>('session/prompt', { sessionId: s.id, prompt: [{ type: 'text', text: o.prompt }] }, 0), stopped]);
        if (r.stopReason === 'cancelled') throw new StoppedError();
        if (r.stopReason !== 'end_turn') throw new Error(`Gemini stopped early: ${r.stopReason}`);
        if (l.last.trim()) o.onMessage?.(l.last.trim());
        return { text: l.last.trim() || l.all.trim(), session: s.id };
      } finally { this.live.delete(s.id); o.signal?.removeEventListener('abort', stop); }
    } catch (e) {
      if (e instanceof StoppedError) throw e;
      throw toError((e as Error).message);
    }
  }

  private update(p: Json): void {
    const l = this.live.get(p.sessionId as string);
    const u = p.update as Json & { sessionUpdate: string };
    const s = this.sessions.get(p.sessionId as string);
    if (u.sessionUpdate === 'config_option_update' && s) s.options = u.configOptions as ConfigOption[];
    if (!l) return;
    if (u.sessionUpdate === 'agent_message_chunk') {
      const c = u.content as { type: string; text?: string };
      if (c.type === 'text' && c.text) { l.all += c.text; l.last += c.text; l.o.onText?.(c.text); }
    } else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      const t = u as unknown as ToolCall, old = l.tools.get(t.toolCallId);
      const merged = { ...old, ...Object.fromEntries(Object.entries(t).filter(([, v]) => v !== null && v !== undefined)) } as ToolCall;
      l.tools.set(t.toolCallId, merged);
      if (!old) { if (l.last.trim()) l.o.onMessage?.(l.last.trim()); l.last = ''; l.o.onTool?.(short(merged.title ?? merged.kind ?? 'tool', 160)); }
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
    const diffs = (c.content ?? []).filter((x) => x.type === 'diff') as { path: string; oldText?: string; newText: string }[];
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
    const rpc = await this.connect();
    const s = await this.open(rpc, tmpdir());
    const o = s.options.find((x) => x.category === 'model' || x.id === 'model');
    const e = s.options.find((x) => x.category === 'thought_level');
    const efforts = e ? flat(e).map((x) => x.name.toLowerCase()) : [];
    if (!o && s.models) return s.models.availableModels.map((m) => ({ id: m.modelId, name: m.name, efforts: [], isDefault: m.modelId === s.models?.currentModelId, ...(m.description ? { note: m.description } : {}) }));
    return o ? flat(o).map((m) => ({ id: m.value, name: m.name, efforts, isDefault: m.value === o.currentValue, ...(m.description ? { note: m.description } : {}) })) : [];
  }
  async auth(): Promise<AuthState> {
    if (!which(this.command[0]!)) return { installed: false, signedIn: false, subscription: false };
    const v = (await run(this.command[0]!, ['--version'], { cwd: tmpdir(), ms: 20_000 })).out.trim().split(/\s+/).pop() ?? '';
    const r = await run(this.command[0]!, ['login', '--status'], { cwd: tmpdir(), ms: 30_000, env: this.env });
    const text = `${r.out} ${r.err}`;
    const paid = /api.?key|vertex|agent platform/i.test(text);
    return { installed: true, version: v, signedIn: r.code === 0, subscription: r.code === 0 && !paid, ...(r.code === 0 && paid ? { problem: 'signed in with an API key, which bills per use' } : {}) };
  }
  async quota(): Promise<QuotaLine[]> {
    const r = await run(this.command[0]!, ['usage'], { cwd: tmpdir(), ms: 30_000, env: this.env });
    if (r.code !== 0) return [];
    return r.out.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 8).map((x) => ({ name: '', text: short(x, 100) }));
  }
  override dispose(): void { this.rpc?.close(); this.rpc = null; this.ready = null; this.sessions.clear(); }
}

const flat = (o: ConfigOption): Opt[] => (o.options ?? []).flatMap((x) => ('options' in x ? x.options : [x]));
function kindOf(k: string | null | undefined, hasDiff: boolean): ActionKind {
  if (hasDiff || k === 'edit' || k === 'delete' || k === 'move') return 'edit';
  if (k === 'execute') return 'command';
  if (k === 'fetch') return 'fetch';
  return k === 'read' || k === 'search' || k === 'think' ? 'read' : 'other';
}
