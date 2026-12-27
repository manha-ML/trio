import { fromPatch, whole } from '../core/change.js';
import { tmpdir } from 'node:os';
import { caption, pictures } from '../core/images.js';
import { run, which } from '../core/proc.js';
import { unwrap } from '../core/risk.js';
import type { AuthState, ModelInfo, QuotaLine } from '../core/types.js';
import { VERSION } from '../core/version.js';
import { Agent, orStopped, short, StoppedError, toError, type TurnOpts, type TurnResult } from './base.js';
import { Connection, NoAnswer, Rpc, RpcError } from './rpc.js';

type Json = Record<string, unknown>;
interface Item extends Json { type: string; id: string }
interface Live { o: TurnOpts; text: string; items: Map<string, Item>; turnId?: string; tokens: number; /** what the whole conversation had written before this turn */ before?: number; done: (e?: Error) => void; timerPaused?: boolean }
interface Window_ { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null }

const LOOK_ONLY = '(In this step only plain looking commands run, one simple command at a time: cat, Get-Content, ls, rg, git diff, git log. Anything else is refused, so do not try to run code or change files.)';

/**
 * Where GPT may write by itself. On Windows its sandbox sets permissions on every single file in such a folder, before every edit. With a full
 * temp folder one small edit took minutes. Only edits run in there on Windows, and they stay in the work copy, so the temp folder is left out.
 */
export const inCopy = (win = process.platform === 'win32'): object => ({ type: 'workspaceWrite', writableRoots: [], networkAccess: true, excludeTmpdirEnvVar: win, excludeSlashTmp: win });
/** Drives your own installed `codex` through app-server, the same interface OpenAI's editor extension uses. */
export class CodexAgent extends Agent {
  readonly vendor = 'gpt' as const;
  private live = new Map<string, Live>();
  private loaded = new Set<string>();

  readonly line = new Connection(
    // Subscription only is checked in auth(). Codex's own forced_login_method is not used: on a mismatch it signs the user out.
    () => new Rpc(this.command[0]!, [...this.command.slice(1), 'app-server'], tmpdir(), this.env, {
      onNotify: (m, p) => this.notify(m, p),
      onRequest: (m, p) => this.request(m, p),
      onExit: (why) => { this.loaded.clear(); for (const l of [...this.live.values()]) l.done(new Error(why)); },
    }),
    (rpc, ms) => rpc.call('initialize', { clientInfo: { name: 'trio', title: 'Trio', version: VERSION }, capabilities: null }, ms).then(() => rpc.notify('initialized')));
  /** A program that stopped answering is closed, unless it is still working on something else. */
  private lost(e: unknown): void { if (e instanceof NoAnswer && !this.live.size) this.dispose(); }

  async turn(o: TurnOpts): Promise<TurnResult> {
    if (o.signal?.aborted) throw new StoppedError();
    const rpc = await orStopped(this.line.get(), o.signal);
    const yolo = this.gate.mode === 'yolo' && o.access === 'write';
    // Look-only turns ask trio's gate too. With "never", Codex on Windows refused every command, even cat, so GPT planned and
    // reviewed blind. On Windows a command the gate allows runs outside Codex's sandbox, so there the gate is the only wall.
    const approvalPolicy = yolo ? 'never' : 'untrusted';
    const sandbox = yolo ? 'danger-full-access' : o.access === 'read' ? 'read-only' : 'workspace-write';
    const sandboxPolicy = yolo ? { type: 'dangerFullAccess' }
      : sandbox === 'read-only' ? { type: 'readOnly', networkAccess: false }
      : inCopy();
    const common = { cwd: o.cwd, approvalPolicy, sandbox, ...(o.model ? { model: o.model } : {}) };
    let threadId = o.session ?? '';
    try {
      if (!threadId) threadId = (await orStopped(rpc.call<{ thread: { id: string } }>('thread/start', common), o.signal)).thread.id;
      else if (!this.loaded.has(threadId)) await orStopped(rpc.call('thread/resume', { threadId, excludeTurns: true, ...common }), o.signal);
    } catch (e) { this.lost(e); throw e; }
    this.loaded.add(threadId); o.onSession?.(threadId);

    return new Promise<TurnResult>((resolve, reject) => {
      const stop = (): void => { const id = l.turnId; if (id) rpc.call('turn/interrupt', { threadId, turnId: id }, 5000).catch(() => undefined); l.done(new StoppedError()); };
      const l: Live = { o, text: '', items: new Map(), tokens: 0, done: (e) => {
        if (this.live.get(threadId) !== l) return;
        this.live.delete(threadId); o.signal?.removeEventListener('abort', stop);
        if (e) reject(e); else resolve({ text: l.text, session: threadId, tokens: l.tokens });
      } };
      this.live.set(threadId, l);
      o.signal?.addEventListener('abort', stop);
      rpc.call<{ turn: { id: string } }>('turn/start', { threadId, input: [{ type: 'text', text: o.access === 'read' ? `${o.prompt}\n\n${LOOK_ONLY}` : o.prompt, text_elements: [] }, ...pictures(o.prompt).flatMap((x) => [{ type: 'text', text: caption(x), text_elements: [] }, { type: 'localImage', path: x.path }])], cwd: o.cwd, approvalPolicy, sandboxPolicy, ...(o.model ? { model: o.model } : {}), ...(o.effort ? { effort: o.effort } : {}) })
        .then((r) => { l.turnId = r.turn.id; }, (e: Error) => l.done(toError(e.message)));
    });
  }

  private notify(method: string, p: Json): void {
    const l = this.live.get(p.threadId as string);
    if (!l) return;
    const item = p.item as Item | undefined;
    if (method === 'item/agentMessage/delta') l.o.onText?.(String(p.delta ?? ''));
    else if (method === 'item/started' && item) {
      l.items.set(item.id, item);
      if (item.type === 'commandExecution') l.o.onTool?.(short(`Run ${unwrap(String(item.command))}`, 160));
      if (item.type === 'fileChange') l.o.onTool?.(edited(item), true);
      if (item.type === 'webSearch') l.o.onTool?.(short(`Search ${String(item.query ?? '')}`, 160));
      if (item.type === 'mcpToolCall') l.o.onTool?.(short(`${String(item.server)}.${String(item.tool)}`, 160));
    } else if (method === 'item/completed' && item?.type === 'fileChange') {
      if (item.status === 'completed') l.o.onChange?.(changes(item).flatMap((c) => { const kind = typeof c.kind === 'string' ? c.kind : c.kind?.type; return kind === 'add' && !/^@@ /m.test(c.diff) ? whole(c.path, c.diff, 'new') : kind === 'delete' && !/^@@ /m.test(c.diff) ? whole(c.path, c.diff, 'gone') : fromPatch(c.path, c.diff); }), edited(item));
    } else if (method === 'item/completed' && item?.type === 'agentMessage') { l.text = String(item.text ?? ''); if (l.text.trim()) l.o.onMessage?.(l.text); }
    else if (method === 'thread/tokenUsage/updated') {
      const u = p.tokenUsage as { last?: Record<string, number>; total?: Record<string, number> } | undefined, all = u?.total?.outputTokens, now = u?.last?.outputTokens;
      if (typeof u?.last?.totalTokens === 'number') l.tokens += u.last.totalTokens;
      if (typeof all === 'number' && typeof now === 'number') { l.before ??= all - now; l.o.onTokens?.(all - l.before); }
    }
    else if (method === 'turn/completed') {
      const t = p.turn as { status: string; error: { message: string; codexErrorInfo: unknown } | null };
      if (t.status === 'completed') l.done();
      else if (t.status === 'interrupted') l.done(new StoppedError());
      else l.done(toError(`${t.error?.message ?? 'GPT stopped without a reason'}${JSON.stringify(t.error?.codexErrorInfo ?? '').includes('sageLimit') ? ' (usage limit)' : ''}`));
    }
  }

  private async request(method: string, p: Json): Promise<unknown> {
    const l = this.live.get(p.threadId as string);
    if (method === 'item/commandExecution/requestApproval') {
      if (!l) return { decision: 'cancel' };
      const command = String(p.command ?? (l.items.get(p.itemId as string)?.command ?? ''));
      const net = p.networkApprovalContext as { host?: string } | null | undefined;
      const v = await this.gate.request({ vendor: 'gpt', label: l.o.label, access: l.o.access, cwd: l.o.cwd, kind: net ? 'fetch' : 'command', title: net ? `Connect to ${net.host ?? 'the network'}` : short(`${p.approvalId ? 'Run outside the sandbox:' : 'Run'} ${command}`, 160), command, detail: [command, p.reason].filter(Boolean).join('\n') }, l.o.signal);
      return { decision: v.allow ? 'accept' : 'decline' };
    }
    if (method === 'item/fileChange/requestApproval') {
      if (!l) return { decision: 'cancel' };
      const ch = changes(l.items.get(p.itemId as string));
      const paths = [...ch.map((c) => c.path), ...(typeof p.grantRoot === 'string' ? [p.grantRoot] : [])];
      const v = await this.gate.request({ vendor: 'gpt', label: l.o.label, access: l.o.access, cwd: l.o.cwd, kind: 'edit', title: short(`Edit ${paths.join(', ') || 'files'}`, 160), paths, detail: ch.map((c) => `${c.path}\n${c.diff}`).join('\n') }, l.o.signal);
      return { decision: v.allow ? 'accept' : 'decline' };
    }
    // Extra blanket permissions are never granted; each action is asked about on its own.
    if (method === 'item/permissions/requestApproval') return { permissions: {}, scope: 'turn' };
    if (method === 'item/tool/requestUserInput') return { answers: {} };
    if (method === 'mcpServer/elicitation/request') return { action: 'decline', content: null, _meta: null };
    throw new RpcError(`trio does not handle ${method}`, -32601);
  }

  async models(): Promise<ModelInfo[]> {
    const rpc = await this.line.get();
    const out: ModelInfo[] = [];
    let cursor: string | null = null;
    do {
      const r: { data: { model: string; displayName: string; description: string; isDefault: boolean; supportedReasoningEfforts: { reasoningEffort: string }[] }[]; nextCursor: string | null } = await rpc.call('model/list', cursor ? { cursor } : {});
      out.push(...r.data.map((m) => ({ id: m.model, name: m.displayName, note: m.description, isDefault: m.isDefault, efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort) })));
      cursor = r.nextCursor;
    } while (cursor);
    return out;
  }
  async auth(): Promise<AuthState> {
    if (!which(this.command[0]!)) return { installed: false, signedIn: false, subscription: false };
    const version = this.version();
    try {
      const rpc = await this.line.get();
      const a = (await rpc.call<{ account: { type: string; planType?: string } | null }>('account/read', { refreshToken: false })).account, v = await version;
      return { installed: true, version: v, signedIn: a !== null, subscription: a?.type === 'chatgpt', ...(a?.planType ? { plan: a.planType } : {}), ...(a && a.type !== 'chatgpt' ? { problem: `signed in with ${a.type}, which bills per use` } : {}) };
    } catch (e) { this.lost(e); return { installed: true, version: await version, ...(e instanceof NoAnswer ? { noAnswer: true } : {}), signedIn: false, subscription: false, problem: short((e as Error).message) }; }
  }
  async quota(): Promise<QuotaLine[]> {
    const rpc = await this.line.get();
    const r = await rpc.call<{ rateLimits: { primary: Window_ | null; secondary: Window_ | null } }>('account/rateLimits/read', {});
    return [r.rateLimits.primary, r.rateLimits.secondary].filter((w) => w !== null).map((w) => ({
      name: !w.windowDurationMins ? 'plan' : w.windowDurationMins >= 10_000 ? 'weekly' : `${Math.round(w.windowDurationMins / 60)}-hour`, usedPercent: Math.round(w.usedPercent), ...(w.resetsAt ? { resetsAt: w.resetsAt * 1000 } : {}) }));
  }
  /** Sign-in happens in another process; reconnect so the new login is picked up. */
  override dispose(): void { this.line.close(); this.loaded.clear(); }
}
type FileChange = { path: string; diff: string; kind?: string | { type: string } };
const changes = (i: Item | undefined): FileChange[] => (i?.changes as FileChange[] | undefined) ?? [];
const edited = (i: Item): string => short(`Edit ${changes(i).map((c) => c.path).join(', ')}`, 160);
