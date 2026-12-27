// What you write while they work always arrives: with the AI that builds, before the work is accepted, or as the next job.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { j } from './helpers/fake-team.js';
import { DEFAULTS, make } from './helpers/shop.js';
const { submit } = await import('../dist/ui/commands.js');
const cfg = { ...structuredClone(DEFAULTS), project: undefined };
const ctx = (t) => { const notes = []; return { notes, team: t.team, store: { add() {}, waiting: undefined }, note: (l, x) => notes.push(x), say: (x) => notes.push(x) }; };
const gate = () => { let open; const shut = new Promise((ok) => { open = ok; }); return { open, shut }; };
const until = async (what, ms = 15000) => { for (const end = Date.now() + ms; !what(); await new Promise((r) => setTimeout(r, 10))) if (Date.now() > end) throw new Error(`never happened: ${what}`); };
const solo = (t, what = 'Build the types') => t.team.start(() => t.team.solo(what));
const done = (extra = {}) => j({ status: 'done', summary: 'built', verified: ['ran it'], left_out: [], question: null, ...extra });

test('a message to a busy AI reaches it before anyone reviews the work, and you see that it did', async () => {
  const g = gate(), first = gate(); let n = 0;
  const t = await make({ T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'types.js'), `// ${++n}\n`); if (n === 1) { first.open(); await g.shut; } return done(); } }, {}, { mode: 'auto' }), c = ctx(t), run = solo(t);
  await first.shut; await submit(c, 'use whole rupees'); assert.match(t.text(), /Got it\. \w+ \(T1\) gets it right after the current step, before the work is accepted\./);
  const box = t.team.mailbox(); assert.equal(box.length, 1); assert.match(box[0].state, /^\w+ gets it after this step$/); assert.doesNotMatch(t.text(), /has your message/, 'not before it is true');
  g.open(); await run;
  const order = t.log.map((x) => x.label), work = t.log.filter((x) => x.label === 'T1'); assert.equal(work.length, 2, order.join(' ')); assert.ok(order.lastIndexOf('T1') < order.indexOf('reviews T1'), order.join(' '));
  assert.match(work[1].prompt, /The user added while you were working[\s\S]*- use whole rupees/); assert.equal(work[1].session, `${work[0].vendor}-1`, 'the same conversation');
  assert.match(t.text(), /has your message: "use whole rupees"/); assert.deepEqual(t.team.mailbox(), []); assert.match(t.log.find((x) => x.label === 'reviews T1').prompt, /use whole rupees/);
});

test('a message during a review or the final check is built in, and the result is looked at again', async () => {
  const g = gate(), inside = gate(), t = await make({ 'reviews T1': async () => { inside.open(); await g.shut; }, 'joint fix': (v, o) => { writeFileSync(join(o.cwd, 'src', 'tax.js'), '//\n'); return done(); } }, {}, { mode: 'auto' }), c = ctx(t), run = solo(t);
  await inside.shut; await submit(c, 'also add tax'); g.open(); await run;
  const fix = t.log.find((x) => x.label === 'joint fix'); assert.match(fix.prompt, /The user wants:\n"""\nalso add tax\n"""/); assert.ok(t.log.some((x) => x.label === 'final review'), 'nobody had seen that change'); assert.match(t.text(), /has your message: "also add tax"/);
  const g2 = gate(), late = gate(); let reports = 0;
  const u = await make({ report: async () => { if (!reports++) { late.open(); await g2.shut; } }, 'joint fix': (v, o) => { writeFileSync(join(o.cwd, 'src', 'tax.js'), '//\n'); return done(); } }, {}, { mode: 'auto' }), d = ctx(u), again = solo(u, 'Build the types and commit it');
  await late.shut; await submit(d, 'also add tax'); g2.open(); await again;
  assert.match(u.text(), /Your message came during the final check, so it is built in now\./); assert.equal(u.log.filter((x) => x.label === 'joint fix').length, 1, 'once'); assert.equal(reports, 2); assert.match(u.repo.g('show', '--stat', '--format=', 'HEAD'), /src\/tax\.js/, 'and it is in the commit');
});

test('"commit and push" while they work is for the last question, not a job for the builder', async () => {
  const g = gate(), first = gate(), t = await make({ T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'types.js'), '//\n'); first.open(); await g.shut; return done(); } }, {}, { mode: 'auto' }), c = ctx(t), run = solo(t);
  await first.shut; await submit(c, 'commit and push'); g.open(); await run;
  assert.equal(t.log.filter((x) => x.label === 'T1').length, 1); assert.ok(!t.log.some((x) => x.label === 'joint fix')); assert.deepEqual(t.team.run.notes, ['commit and push']);
});

test('while an AI only talks with you, the next message waits its turn and then runs by itself', async () => {
  const g = gate(), first = gate(); let n = 0;
  const t = await make({ chat: async () => { if (!n++) { first.open(); await g.shut; } return { text: `answer ${n}` }; } }), c = ctx(t), talk = submit(c, '@claude hello');
  await first.shut; await submit(c, '@gpt and you?'); await submit(c, 'what is this?'); assert.match(t.text(), /Got it\. It starts by itself as soon as this is done\.\n.*It is number 2 in line/); assert.deepEqual(t.team.mailbox().map((m) => m.text), ['@gpt and you?', 'what is this?']);
  g.open(); await talk; assert.deepEqual(t.log.map((x) => `${x.vendor} ${x.label}`), ['claude chat', 'gpt chat', 'claude manager']); assert.match(t.text(), /Now your message: "@gpt and you\?"/); assert.deepEqual(t.team.mailbox(), []); assert.equal(t.team.busy, false);
});

test('an old run gets nothing you write during something else, and /stop says what was not sent', async () => {
  const boom = await make({ T1: async () => { boom.team.stop(); return done(); } }, {}, { mode: 'auto' }); await solo(boom); assert.equal(boom.team.run.status, 'building');
  const g = gate(), first = gate(); boom.team.agents.claude.brain = async (v, o) => { first.open(); await Promise.race([g.shut, new Promise((_, no) => o.signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { name: 'StoppedError' }))))]); return { text: 'ok' }; };
  const c = ctx(boom), talk = submit(c, '@claude hi'); await first.shut; await submit(c, 'make it blue'); assert.deepEqual(boom.team.run.notes, [], 'that run is not what is going on');
  boom.team.stop(); g.open(); await talk; assert.match(boom.text(), /Not sent, because you stopped: "make it blue"\. The up arrow brings it back\./); assert.deepEqual(boom.team.mailbox(), []);
});

test('everyone who builds at that moment gets it, and what is done already is checked against it', async () => {
  const g = gate(); let on = 0; const both = gate(), hold = async (v, o) => { if (o.prompt.includes('The user added while you were working')) return done(); writeFileSync(join(o.cwd, 'src', `${o.label}.js`), '//\n'); if (++on === 2) both.open(); await g.shut; return done(); };
  const t = await make({ T2: hold, T3: hold }, {}, { mode: 'auto' }), c = ctx(t); t.team.onItsOwn = true; const run = t.team.start(() => t.team.team('Build a shop'));
  await both.shut; await submit(c, 'prices with tax'); assert.match(t.team.mailbox()[0].state, /^Claude and Gemini get it after this step$/); g.open(); await run;
  for (const id of ['T2', 'T3']) assert.equal(t.log.filter((x) => x.label === id && x.prompt.includes('prices with tax')).length, 1, id); assert.match(t.log.find((x) => x.label === 'final review').prompt, /prices with tax/); assert.ok(!t.log.some((x) => x.label === 'joint fix'), 'they had it already');
});

test('in auto mode a reviewer may run things in its copy, and nothing it leaves there gets into the work', async () => {
  const messy = async (v, o) => { writeFileSync(join(o.cwd, 'src', 'types.js'), '// mine now\n'); writeFileSync(join(o.cwd, 'left.txt'), 'x'); const { execFileSync } = await import('node:child_process'); for (const a of [['add', '-A'], ['-c', 'user.name=a', '-c', 'user.email=a@b', 'commit', '-qm', 'sneaky']]) execFileSync('git', a, { cwd: o.cwd }); writeFileSync(join(o.cwd, 'more.txt'), 'x'); };
  for (const [mode, access] of [['auto', 'write'], ['edits', 'read']]) {
    const t = await make({ 'reviews T1': messy }, {}, { mode }); await solo(t, 'Build the types and commit it'); const r = t.log.find((x) => x.label === 'reviews T1'); assert.equal(r.access, access, mode); assert.match(r.prompt, access === 'write' ? /You may run commands here/ : /in this step only look/);
    assert.deepEqual(t.repo.g('show', '--name-only', '--format=', 'HEAD').trim().split('\n'), ['src/types.js'], mode); assert.match(t.repo.g('show', 'HEAD:src/types.js'), /T1 by/); assert.equal(/changed files while reviewing/.test(t.text()), mode === 'edits');
  }
});

test('the up arrow brings a message back while nobody has it, and not later', async () => {
  const g = gate(), first = gate(); let n = 0; const t = await make({ T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'types.js'), `// ${++n}\n`); if (n === 1) { first.open(); await g.shut; } return done(); } }, {}, { mode: 'auto' }), c = ctx(t), run = solo(t);
  await first.shut; await submit(c, 'one'); await submit(c, 'make it blu'); assert.equal(t.team.takeBack(), 'make it blu'); assert.deepEqual(t.team.run.notes, ['one']); await submit(c, 'make it blue'); assert.deepEqual(t.team.mailbox().map((m) => m.text), ['one', 'make it blue']);
  g.open(); await run; assert.equal(t.team.takeBack(), null, 'it was read'); assert.deepEqual(t.team.run.notes, ['one', 'make it blue']); assert.match(t.log.filter((x) => x.label === 'T1')[1].prompt, /- one\n- make it blue/);
  const g2 = gate(), two = gate(), u = await make({ chat: async () => { two.open(); await g2.shut; return { text: 'ok' }; } }), talk = submit(ctx(u), '@claude hi'); await two.shut; await submit(ctx(u), '@gpt later'); assert.equal(u.team.takeBack(), '@gpt later'); assert.equal(u.team.takeBack(), null); g2.open(); await talk; assert.equal(u.log.length, 1);
});

const aborted = (o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(Object.assign(new Error('stopped'), { name: 'StoppedError' })), { once: true }));
test('Ctrl+S: whoever builds stops for your message and goes on in the same conversation', async () => {
  const first = gate(); let n = 0; const t = await make({ T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'types.js'), `// ${++n}\n`); if (n === 1) { first.open(); await aborted(o); } return done(); } }, {}, { mode: 'auto' }), c = ctx(t); t.team.cutMs = 10; const run = solo(t);
  await first.shut; assert.equal(t.team.sendNow(), false, 'nothing is waiting'); await submit(c, 'use paise'); assert.equal(t.team.sendNow(), true); await run;
  const [a, b, more] = t.log.filter((x) => x.label === 'T1'); assert.equal(more, undefined, 'and is not told twice'); assert.equal(b.vendor, a.vendor); assert.equal(b.session, `${a.vendor}-1`); assert.match(b.prompt, /^You were interrupted, because the user wants you to know this now\.[\s\S]*- use paise/); assert.match(t.text(), /stops for a moment to read it\.[\s\S]*has your message: "use paise"/); assert.equal(t.team.trouble.size, 0); assert.equal(t.team.run.tasks[0].status, 'merged');
  // Its program cannot go on with that conversation: then a new one gets everything.
  const two = gate(); let m = 0; const u = await make({ T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'types.js'), `// ${++m}\n`); if (m === 1) { two.open(); await aborted(o); } if (o.session) throw new Error('no such session'); return done(); } }, {}, { mode: 'auto' }); u.team.cutMs = 10; const again = solo(u);
  await two.shut; await submit(ctx(u), 'use paise'); u.team.sendNow(); await again; const last = u.log.filter((x) => x.label === 'T1').at(-1); assert.equal(last.session, undefined); assert.match(last.prompt, /Your copy still has your work so far\.[\s\S]*You own task T1[\s\S]*use paise/); assert.equal(u.team.run.tasks[0].owner, u.log.find((x) => x.label === 'T1').vendor, 'the same AI'); assert.equal(u.team.run.status, 'merged');
});
test('Ctrl+S while an AI only answers: that answer stops and your message runs, and the ones behind it too', async () => {
  const first = gate(); let n = 0; const t = await make({ chat: async (v, o) => { if (!n++) { first.open(); await aborted(o); } return { text: 'ok' }; } }), c = ctx(t), talk = submit(c, '@claude tell me everything'); await first.shut; await submit(c, '@gpt short please'); await submit(c, '@gemini and you'); assert.equal(t.team.sendNow(), true); await talk;
  assert.deepEqual(t.log.map((x) => x.vendor), ['claude', 'gpt', 'gemini']); assert.match(t.text(), /Stopped for your message\.\n/); assert.doesNotMatch(t.text(), /Not sent/); assert.equal(t.team.busy, false);
});

test('the keys are offered only while they do something', async () => {
  const first = gate(), read = gate(); let n = 0; const t = await make({ trio: async () => { await read.shut; return { text: JSON.stringify({ reply: 'Yes.', pass: false }) }; }, T1: async (v, o) => { writeFileSync(join(o.cwd, 'src', 'types.js'), `// ${++n}\n`); if (n === 1) { first.open(); await aborted(o); } return done(); } }, {}, { mode: 'auto' }), c = ctx(t); t.team.cutMs = 60; const run = solo(t);
  await first.shut; assert.deepEqual([t.team.canTakeBack(), t.team.canSendNow()], [false, false]); void submit(c, 'is it going well?'); await new Promise((r) => { setTimeout(r, 20); }); assert.deepEqual([t.team.mailbox()[0]?.state, t.team.canTakeBack(), t.team.canSendNow()], ['TRIO is reading it', false, false]); read.open(); await Promise.all(t.team.hearing);
  // "commit it" is for trio, so nobody is interrupted for it, but it can still come back.
  await submit(c, 'commit it'); assert.deepEqual([t.team.canTakeBack(), t.team.canSendNow()], [true, false]); assert.equal(t.team.sendNow(), true); assert.match(t.text(), /trio does that itself at the end, so nobody has to stop for it/); assert.equal(n, 1); assert.equal(t.team.takeBack(), 'commit it');
  // Taken back in the moment between the interruption and the next step: the work simply goes on.
  await submit(c, 'use paise'); t.team.sendNow(); assert.equal(t.team.takeBack(), 'use paise'); await run; const b = t.log.filter((x) => x.label === 'T1')[1]; assert.match(b.prompt, /^You were interrupted for a moment\. Nothing about your task changed\./); assert.doesNotMatch(b.prompt, /paise|The user added/); assert.equal(t.team.run.tasks[0].status, 'merged');
});
