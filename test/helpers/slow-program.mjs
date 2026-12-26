// Stands in for "agy acp" and "codex app-server". It says nothing at all in its first starts, like a program on a very busy computer.
// Usage: slow-program.mjs <file that counts the starts> <silent starts> [method that never gets an answer in the first start that talks]
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const [, , count, silent, stuck] = process.argv;
appendFileSync(count, 'x'); const start = readFileSync(count, 'utf8').length;
const answer = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: {} }),
  'session/new': () => ({ sessionId: `s${start}` }), 'session/load': () => ({}), 'session/prompt': (p) => { say('session/update', { sessionId: p.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `hello from start ${start}` } } }); return { stopReason: 'end_turn' }; },
  'account/read': () => ({ account: { type: 'chatgpt', planType: 'plus' } }), 'thread/start': () => ({ thread: { id: `t${start}` } }),
  'turn/start': (p) => { setTimeout(() => { say('item/completed', { threadId: p.threadId, item: { id: 'i', type: 'agentMessage', text: `hello from start ${start}` } }); say('turn/completed', { threadId: p.threadId, turn: { status: 'completed', error: null } }); }, 20); return { turn: { id: 'u' } }; },
};
const say = (method, params) => console.log(JSON.stringify({ jsonrpc: '2.0', method, params }));
createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l); if (m.id === undefined || start <= Number(silent) || (stuck === m.method && start === Number(silent) + 1)) return;
  console.log(JSON.stringify(answer[m.method] ? { jsonrpc: '2.0', id: m.id, result: answer[m.method](m.params) } : { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `no ${m.method}` } }));
});
