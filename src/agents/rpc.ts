import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { killTree, onLines, start } from '../core/proc.js';

type Json = Record<string, unknown>;
interface Handlers {
  onNotify: (method: string, params: Json) => void;
  onRequest: (method: string, params: Json) => Promise<unknown>;
  onExit: (why: string) => void;
}
export class RpcError extends Error { constructor(message: string, public code: number, public data?: unknown) { super(message); } }

/** JSON-RPC 2.0 over stdio, one message per line. Codex app-server and the Agent Client Protocol both use it. */
export class Rpc {
  private p: ChildProcessWithoutNullStreams;
  private id = 0;
  private pending = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
  private errTail = '';
  dead = false;

  constructor(cmd: string, args: string[], cwd: string, env: Record<string, string>, private h: Handlers) {
    this.p = start(cmd, args, { cwd, env });
    onLines(this.p.stdout, (l) => { let m: Json; try { m = JSON.parse(l) as Json; } catch { return; } void this.receive(m); });
    this.p.stderr.on('data', (d: Buffer) => { this.errTail = (this.errTail + d.toString()).slice(-2000); });
    this.p.on('error', (e) => this.die(e.message));
    this.p.on('exit', (c) => this.die(`${cmd} exited (${c ?? 'killed'})${this.errTail ? `: ${this.errTail.trim().split('\n').slice(-3).join(' ')}` : ''}`));
  }
  private die(why: string): void {
    if (this.dead) return;
    this.dead = true;
    for (const w of this.pending.values()) w.no(new Error(why));
    this.pending.clear();
    this.h.onExit(why);
  }
  private send(m: Json): void { if (!this.dead) this.p.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); }

  private async receive(m: Json): Promise<void> {
    const params = (m.params ?? {}) as Json;
    if (typeof m.method === 'string') {
      if (m.id === undefined) { this.h.onNotify(m.method, params); return; }
      try { this.send({ id: m.id, result: await this.h.onRequest(m.method, params) }); }
      catch (e) { this.send({ id: m.id, error: { code: e instanceof RpcError ? e.code : -32603, message: (e as Error).message } }); }
      return;
    }
    const w = this.pending.get(m.id as number);
    if (!w) return;
    this.pending.delete(m.id as number);
    if (m.error) { const e = m.error as { message: string; code: number; data?: unknown }; w.no(new RpcError(e.message, e.code, e.data)); }
    else w.ok(m.result as never);
  }
  call<T>(method: string, params: Json, ms = 60_000): Promise<T> {
    if (this.dead) return Promise.reject(new Error('process is not running'));
    const id = ++this.id;
    return new Promise<T>((ok, no) => {
      const timer = ms > 0 ? setTimeout(() => { this.pending.delete(id); no(new Error(`${method} got no answer in ${ms / 1000}s`)); }, ms) : undefined;
      this.pending.set(id, { ok: (v) => { clearTimeout(timer); ok(v as T); }, no: (e) => { clearTimeout(timer); no(e); } });
      this.send({ id, method, params });
    });
  }
  notify(method: string, params?: Json): void { this.send(params ? { method, params } : { method }); }
  close(): void { killTree(this.p); this.die('closed'); }
}
