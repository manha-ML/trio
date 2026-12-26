// Tiny stand-ins for the model servers, so the REAL vendor binaries can be tested without an account.
import { createServer } from 'node:http';
/** The newest thing the user said, and how many tool results came after it. */
function lastPrompt(items, isUser, parts, isResult, text) {
  let prompt = '', n = 0;
  for (const m of items) if (isUser(m)) for (const c of parts(m)) { if (isResult(c)) n++; else { const t = text(c); if (t && /one of three equal|Send the complete corrected|Fix what is right/.test(t)) { prompt = t; n = 0; } } }
  return [prompt, n];
}
const listen = (h) => new Promise((r) => { const s = createServer((q, w) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => h(q, w, b)); }); s.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() })); });

/** script: array of {tool,input} or {text}. Step n is chosen by how many tool results are already in the conversation. */
export async function mockAnthropic(script, seen = []) {
  return listen((q, w, b) => {
    if (!q.url.includes('/v1/messages')) { w.writeHead(404).end('{}'); return; }
    if (q.url.includes('count_tokens')) { w.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":10}'); return; }
    const req = JSON.parse(b); seen.push(req);
    const results = req.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((c) => c.type === 'tool_result');
    const main = (req.tools ?? []).length > 0;
    const step = typeof script === 'function' ? script(...lastPrompt(req.messages, (m) => m.role === 'user', (m) => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]), (c) => c.type === 'tool_result', (c) => c.text)) : main ? script[Math.min(results.length, script.length - 1)] : { text: 'title' };
    const ev = (t, d) => w.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...d })}\n\n`);
    w.writeHead(200, { 'content-type': 'text/event-stream' });
    ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: req.model, content: [], stop_reason: null, usage: { input_tokens: 5, output_tokens: 1 } } });
    if (step.tool) {
      ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: `toolu_${results.length}`, name: step.tool, input: {} } });
      ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(step.input) } });
    } else {
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: step.text } });
    }
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: step.tool ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 5 } });
    ev('message_stop', {}); w.end();
  });
}
export async function mockOpenAI(script, seen = []) {
  return listen((q, w, b) => {
    if (q.method !== 'POST' || !q.url.includes('/responses')) { w.writeHead(404).end('{}'); return; }
    let req; try { req = JSON.parse(b); } catch { w.writeHead(400).end('{}'); return; }
    seen.push(req);
    const results = (req.input ?? []).filter((i) => /call_output$/.test(i.type));
    const step = typeof script === 'function' ? script(...lastPrompt(req.input ?? [], (m) => m.role === 'user' || /call_output$/.test(m.type), (m) => (/call_output$/.test(m.type) ? [m] : Array.isArray(m.content) ? m.content : []), (c) => /call_output$/.test(c.type), (c) => c.text)) : script[Math.min(results.length, script.length - 1)];
    const ev = (d) => w.write(`event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`);
    w.writeHead(200, { 'content-type': 'text/event-stream' });
    ev({ type: 'response.created', response: { id: 'r1' } });
    const item = step.custom ? { type: 'custom_tool_call', id: 'ct1', call_id: `c${results.length}`, name: step.custom, input: step.input }
      : step.tool ? { type: 'function_call', id: 'fc1', call_id: `c${results.length}`, name: step.tool, arguments: JSON.stringify(step.input) }
      : { type: 'message', id: 'm1', role: 'assistant', content: [{ type: 'output_text', text: step.text }] };
    ev({ type: 'response.output_item.added', output_index: 0, item }); ev({ type: 'response.output_item.done', output_index: 0, item });
    ev({ type: 'response.completed', response: { id: 'r1', usage: { input_tokens: 5, input_tokens_details: null, output_tokens: 5, output_tokens_details: null, total_tokens: 10 } } });
    w.end();
  });
}
export async function mockGemini(script, seen = []) {
  return listen((q, w, b) => {
    if (!/generateContent|streamGenerateContent/i.test(q.url)) { w.writeHead(200, { 'content-type': 'application/json' }).end(/countTokens/.test(q.url) ? '{"totalTokens":5}' : '{}'); return; }
    const req = JSON.parse(b); const main = (req.tools ?? []).length > 0; if (main) seen.push(req);
    const results = req.contents.flatMap((c) => c.parts ?? []).filter((p) => p.functionResponse);
    const step = main && typeof script === 'function' ? script(...lastPrompt(req.contents, (m) => m.role === 'user', (m) => m.parts ?? [], (c) => Boolean(c.functionResponse), (c) => c.text)) : main ? script[Math.min(results.length, script.length - 1)] : { text: '{"reasoning":"x","next_speaker":"user","complexity_score":1}' };
    const body = { candidates: [{ index: 0, finishReason: 'STOP', content: { role: 'model', parts: [step.tool ? { functionCall: { id: `f${results.length}`, name: step.tool, args: step.input } } : { text: step.text }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5, totalTokenCount: 10 }, modelVersion: 'mock' };
    if (/stream/i.test(q.url)) { w.writeHead(200, { 'content-type': 'text/event-stream' }); w.end(`data: ${JSON.stringify(body)}\n\n`); }
    else { w.writeHead(200, { 'content-type': 'application/json' }); w.end(JSON.stringify(body)); }
  });
}
