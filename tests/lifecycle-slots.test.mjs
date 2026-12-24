import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CodexAppServerAdapter } from '../lib/codex-appserver-adapter.js';
import { TurnSlotSupervisor, LifecycleError } from '../lib/turn-lifecycle.js';
import { SessionCliSlots } from '../lib/session-cli-slots.js';
import { createRuntime } from '../lib/index.js';

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const waitUntil = async (predicate, timeoutMs = 1500) => { const end = Date.now() + timeoutMs; while (Date.now() < end) { if (await predicate()) return; await tick(5); } throw new Error('waitUntil timed out'); };
const deferred = () => { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; };
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dao-slot-test-'));

function adapterFactory(log, options = {}) {
  let seq = 0;
  return async ({ sessionId, provider, turn, runtimeId }) => {
    const n = ++seq; const rec = { n, sessionId, provider, turn, runtimeId, adapter: null, calls: [], steers: [], disposed: 0 };
    const adapter = {
      config: { model: 'mock-model', reasoningEffort: 'low', writingModel: 'mock-writing', ...(options.config ?? {}) },
      childPid: 1000 + n,
      async runTurn(input) { rec.calls.push(input); if (options.runTurn) return options.runTurn(rec, input); return { threadId: input.threadId ?? ('thread-' + rec.runtimeId), output: 'ok:' + rec.runtimeId, usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, total_tokens: 2, reasoning_output_tokens: 0 } }; },
      async steer(input) { rec.steers.push(input); return { turnId: 'turn-steer', status: 'accepted' }; },
      async disposeAsync() { rec.disposed += 1; if (options.disposeAsync) return options.disposeAsync(rec); },
    }; rec.adapter = adapter; log.push(rec);
    if (options.create) return options.create(rec, adapter);
    return adapter;
  };
}

test('slots: concurrent run/ensure for one session+provider+turn shares exactly one adapter and busy is reference-counted', async () => {
  const sup = new TurnSlotSupervisor({ cleanupWaitMs: 1000 }); const created = []; const starts = [];
  const factory = adapterFactory(created, { create: async rec => { await tick(15); return rec.adapter; }, runTurn: (rec, input) => new Promise((resolve, reject) => { const gate = deferred(); starts.push({ rec, input, gate }); input.signal.addEventListener('abort', () => gate.reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); gate.promise.then(resolve, reject); }) });
  const slots = new SessionCliSlots({ supervisor: sup, createCodex: factory, idFactory: () => 'gen' + (created.length + 1) });
  const p1 = slots.run('s1', 'codex', 7, (adapter, rid) => adapter.runTurn({ prompt: 'one', runtimeId: rid, signal: new AbortController().signal })); p1.catch(() => {});
  const ensured = slots.ensureAdapter('s1', 'codex', 7); const p2 = slots.run('s1', 'codex', 7, (adapter, rid) => adapter.runTurn({ prompt: 'two', runtimeId: rid, signal: new AbortController().signal })); p2.catch(() => {});
  await waitUntil(() => starts.length === 2); assert.equal(created.length, 1); const adapter = await ensured; assert.equal(adapter, created[0].adapter); const handle = slots.handleFor('s1', 'codex'); assert.equal(handle.busyCount, 2); assert.equal(sup.sessions.get('s1').slots.get('codex').state, 'BUSY');
  starts[0].gate.resolve({ threadId: 'thread-one', output: 'one', usage: {} }); await p1; assert.equal(handle.busyCount, 1); assert.equal(sup.sessions.get('s1').slots.get('codex').state, 'BUSY');
  const ended = sup.endTurn('s1', 7, 'completed'); assert.equal(ended.accepted, true); assert.equal(sup.sessions.get('s1').slots.get('codex').state, 'DRAINING'); assert.equal(created[0].disposed, 0);
  await assert.rejects(() => slots.run('s1', 'codex', 7, () => 'late'), error => error.code === 'SLOT_STOPPING');
  starts[1].gate.resolve({ threadId: 'thread-two', output: 'two', usage: {} }); await p2; await waitUntil(() => slots.handleFor('s1', 'codex') === null && sup.sessions.has('s1') === false); assert.equal(created[0].disposed, 1);
});

test('slots: turn/end during adapter creation tombstones the turn and disposes the never-attached adapter', async () => {
  const sup = new TurnSlotSupervisor({ cleanupWaitMs: 1000 }); const created = []; const gate = deferred();
  const slots = new SessionCliSlots({ supervisor: sup, createCodex: adapterFactory(created, { create: async rec => { await gate.promise; return rec.adapter; } }), idFactory: () => 'late' });
  const pending = slots.run('s-race', 'codex', 3, adapter => adapter.runTurn({ prompt: 'race' })); pending.catch(() => {});
  await tick(5); assert.equal(created.length, 1); assert.equal(sup.endTurn('s-race', 3, 'completed').accepted, false); gate.resolve();
  await assert.rejects(pending, error => error.code === 'STALE_TURN'); assert.equal(created[0].disposed, 1); assert.equal(slots.handleFor('s-race', 'codex'), null); assert.equal(sup.snapshot().sessions.length, 0);
});

test('slots: create failure is retryable and non-function factories fail closed', async () => {
  const sup = new TurnSlotSupervisor(); let attempts = 0; const created = []; const real = adapterFactory(created);
  const slots = new SessionCliSlots({ supervisor: sup, createCodex: async spec => { attempts += 1; if (attempts === 1) throw new Error('boom'); return real(spec); }, idFactory: () => 'retry' });
  await assert.rejects(() => slots.run('s-retry', 'codex', 1, () => 'never'), /boom/); assert.equal(attempts, 1); assert.equal(slots.pending.size, 0);
  assert.equal(await slots.run('s-retry', 'codex', 1, adapter => adapter.runTurn({ prompt: 'retry' }).then(r => r.output)), 'ok:codex:retry'); assert.equal(created.length, 1);
  await sup.endTurn('s-retry', 1, 'completed'); await sup.waitForIdle('s-retry', 'codex');
  const unavailable = new SessionCliSlots({ supervisor: sup }); await assert.rejects(() => unavailable.run('s-none', 'antigravity', 1, () => 'x'), error => error.code === 'PROVIDER_UNAVAILABLE');
  let bad; const badSlots = new SessionCliSlots({ supervisor: sup, createCodex: async () => { bad = { disposed: 0, async disposeAsync() { this.disposed += 1; } }; return bad; } }); await assert.rejects(() => badSlots.run('s-bad', 'codex', 1, () => 'x'), error => error.code === 'ADAPTER_INVALID'); assert.equal(bad.disposed, 1);
});

test('slots: timeout reaps an active runtime, rejects late generation events, and disposeAll is bounded cleanup', async () => {
  const sup = new TurnSlotSupervisor({ cleanupWaitMs: 25 }); const created = []; let activeReject = null;
  const factory = adapterFactory(created, { runTurn: (rec, input) => new Promise((resolve, reject) => { activeReject = reject; input.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); rec.started = true; }), disposeAsync: rec => { activeReject?.(Object.assign(new Error('reaped'), { code: 'CANCELLED' })); } });
  const slots = new SessionCliSlots({ supervisor: sup, createCodex: factory, idFactory: () => 'timeout' });
  const running = slots.run('s-timeout', 'codex', 1, (adapter, rid) => adapter.runTurn({ prompt: 'slow', runtimeId: rid, signal: new AbortController().signal })); running.catch(() => {});
  await waitUntil(() => created[0]?.started); const oldHandle = slots.handleFor('s-timeout', 'codex'); sup.endTurn('s-timeout', 1, 'completed'); assert.equal(sup.sessions.get('s-timeout').slots.get('codex').state, 'DRAINING');
  await assert.rejects(running, error => error.code === 'CANCELLED'); await waitUntil(() => created[0].disposed === 1); assert.equal(sup.sessions.has('s-timeout'), false); assert.throws(() => sup.setBusy(oldHandle.slot, false), error => error.code === 'STALE_RUNTIME_EVENT');
  const second = slots.run('s-timeout', 'codex', 2, (adapter, rid) => adapter.runTurn({ prompt: 'cancel', runtimeId: rid, signal: new AbortController().signal })); second.catch(() => {});
  await waitUntil(() => created[1]?.started); const disposal = await sup.disposeAll('host-dispose'); assert.equal(created[1].disposed, 1); assert.equal(disposal.sessions.length, 0); await assert.rejects(second, error => error.code === 'CANCELLED');
});

test('slots: reap failure keeps FAILED slot and blocks new generation for that provider only', async () => {
  const sup = new TurnSlotSupervisor({ cleanupWaitMs: 50 }); const created = []; let failDispose = true; const factory = adapterFactory(created, { disposeAsync: () => { if (failDispose) throw new Error('cannot kill'); } }); const slots = new SessionCliSlots({ supervisor: sup, createCodex: factory, createAntigravity: factory, idFactory: () => 'x' + (created.length + 1) });
  assert.equal(await slots.run('s-fail', 'codex', 1, adapter => adapter.runTurn({ prompt: 'a' }).then(r => r.output)), 'ok:codex:genx1'.replace('gen', ''));
  sup.endTurn('s-fail', 1, 'completed'); const idle = await sup.waitForIdle('s-fail', 'codex'); assert.equal(idle.ok, false); assert.equal(idle.error.message, 'cannot kill'); assert.equal(sup.sessions.get('s-fail').slots.get('codex').state, 'FAILED');
  const before = created.length; await assert.rejects(() => slots.run('s-fail', 'codex', 2, () => 'never'), error => error.code === 'RUNTIME_REAP_FAILED'); assert.equal(created.length, before); assert.equal(slots.handleFor('s-fail', 'codex'), null);
  assert.match(await slots.run('s-fail', 'antigravity', 2, adapter => adapter.runTurn({ prompt: 'other' }).then(r => r.output)), /^ok:antigravity:/); failDispose = false; await sup.abortTurn('s-fail', 2, 'aborted'); await waitUntil(() => sup.sessions.get('s-fail')?.slots.has('antigravity') === false); assert.equal(sup.sessions.get('s-fail').slots.get('codex').state, 'FAILED'); assert.equal(slots.handleFor('s-fail', 'antigravity'), null);
});

test('slots: dual providers and cross-session isolation keep unique generations and independent reaping', async () => {
  const sup = new TurnSlotSupervisor({ cleanupWaitMs: 100 }); const created = []; const slots = new SessionCliSlots({ supervisor: sup, createCodex: adapterFactory(created), createAntigravity: adapterFactory(created), idFactory: () => String(created.length + 1) });
  const [c, a, other] = await Promise.all([slots.ensureAdapter('s-a', 'codex', 1), slots.ensureAdapter('s-a', 'antigravity', 1), slots.ensureAdapter('s-b', 'codex', 1)]); assert.equal(new Set([c, a, other]).size, 3); assert.equal(slots.handleFor('s-a', 'codex').runtimeId.startsWith('codex:'), true); assert.equal(slots.handleFor('s-a', 'antigravity').runtimeId.startsWith('antigravity:'), true);
  sup.endTurn('s-a', 1, 'completed'); await sup.waitForIdle('s-a', 'codex'); await sup.waitForIdle('s-a', 'antigravity'); assert.equal(created.filter(r => r.sessionId === 's-a').every(r => r.disposed === 1), true); assert.equal(created.find(r => r.sessionId === 's-b').disposed, 0); assert.equal(slots.handleFor('s-b', 'codex') !== null, true);
  await sup.abortTurn('s-b', 1, 'aborted'); await sup.waitForIdle('s-b', 'codex');
});

test('runtime integration: createRuntime slots reuse one live adapter within a turn, clean on turn/end, and next turn resumes native thread with a fresh adapter', async () => {
  const dir = tmpDir(); const created = []; const factory = adapterFactory(created, { runTurn: async (rec, input) => ({ threadId: input.threadId ?? 'native-thread-A', output: 'reply:' + input.prompt.slice(-5), usage: { input_tokens: 2, cached_input_tokens: 0, output_tokens: 1, total_tokens: 3, reasoning_output_tokens: 0 } }) }); const sup = new TurnSlotSupervisor({ cleanupWaitMs: 500 }); let turn = 1;
  const runtime = createRuntime({ stateDir: dir, networkGuard: { ensureUS: async () => ({ ok: true }) }, quota: { refresh: async () => ({ ok: true }), getCachedSnapshot: () => null }, activity: { getStatus: async () => ({ ok: true }) }, turnTracker: { current: new Map([['s-main', 1]]) }, lifecycleSupervisor: sup, codexAdapterFactory: factory, antigravityAdapterFactory: factory });
  try {
    const first = runtime.service.consult('s-main', { taskKind: 'advice', prompt: 'TOKEN=first' }); const firstDone = await runtime.service.wait('s-main', first.invocation_id, 3000); assert.equal(firstDone.status, 'succeeded'); assert.equal(created.length, 1); assert.equal(created[0].disposed, 0); const pid1 = created[0].adapter.childPid;
    const second = runtime.service.continueSession('s-main', { prompt: 'TOKEN=second' }); const secondDone = await runtime.service.wait('s-main', second.invocation_id, 3000); assert.equal(secondDone.status, 'succeeded'); assert.equal(created.length, 1); assert.equal(created[0].calls.length, 2); assert.equal(created[0].calls[1].threadId, 'native-thread-A'); assert.equal(runtime.slots.handleFor('s-main', 'codex').adapter.childPid, pid1);
    const agy = await runtime.service.antigravityConsult('s-main', { prompt: 'TOKEN=agy', taskKind: 'advice' }, dir); assert.equal(agy.ok, true); assert.equal(created.length, 2); assert.equal(created.filter(r => r.provider === 'antigravity').length, 1); assert.equal(created[0].disposed, 0);
    const ended = runtime.service.endMainTurn('s-main', 1, 'completed'); assert.equal(ended.accepted, true); await waitUntil(() => created.every(r => r.disposed === 1)); assert.equal(runtime.slots.handleFor('s-main', 'codex'), null); assert.equal(runtime.slots.handleFor('s-main', 'antigravity'), null); assert.equal(sup.sessions.has('s-main'), false);
    runtime.turnTracker.current.set('s-main', 2); const third = runtime.service.consult('s-main', { taskKind: 'advice', prompt: 'TOKEN=third' }); const thirdDone = await runtime.service.wait('s-main', third.invocation_id, 3000); assert.equal(thirdDone.status, 'succeeded'); assert.equal(created.length, 3); assert.notEqual(created[2].adapter.childPid, pid1); assert.equal(created[2].provider, 'codex'); assert.equal(created[2].calls[0].threadId, 'native-thread-A'); assert.equal(created[2].calls[0].prompt.includes('third'), true);
  } finally { await sup.disposeAll('test-cleanup'); runtime.service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runtime integration: verified pooled-CLI reap at main-turn end forces one quota refresh per provider; shutdown cleanup stays silent', async () => {
  const dir = tmpDir(); const created = []; const quotaCalls = []; const factory = adapterFactory(created); const sup = new TurnSlotSupervisor({ cleanupWaitMs: 500 });
  const quota = { refresh: async input => { quotaCalls.push({ ...input, disposed: created.map(rec => rec.disposed) }); return { ok: true }; }, getCachedSnapshot: () => null };
  const runtime = createRuntime({ stateDir: dir, networkGuard: { ensureUS: async () => ({ ok: true }) }, quota, activity: { getStatus: async () => ({ ok: true }) }, turnTracker: { current: new Map([['s-reap', 1]]) }, lifecycleSupervisor: sup, codexAdapterFactory: factory, antigravityAdapterFactory: factory });
  try {
    const c = runtime.service.consult('s-reap', { taskKind: 'advice', prompt: 'quota after codex' }); assert.equal((await runtime.service.wait('s-reap', c.invocation_id, 3000)).status, 'succeeded');
    const a = await runtime.service.antigravityConsult('s-reap', { prompt: 'quota after agy', taskKind: 'advice' }, dir); assert.equal(a.status, 'succeeded');
    assert.equal(created.length, 2); assert.equal(created.every(rec => rec.disposed === 0), true);
    assert.deepEqual(quotaCalls.map(x => x.reason).sort(), ['agy-turn-end', 'codex-turn-end']); // invocation-end refresh remains intact while pooled CLI is still alive
    const beforeEnd = quotaCalls.length; runtime.service.endMainTurn('s-reap', 1, 'completed'); await waitUntil(() => created.every(rec => rec.disposed === 1) && quotaCalls.length >= beforeEnd + 2);
    const lifecycle = quotaCalls.slice(beforeEnd); assert.deepEqual(lifecycle.map(x => x.reason).sort(), ['antigravity-cli-turn-end', 'codex-cli-turn-end']); assert.deepEqual(lifecycle.map(x => x.disposed.every(n => n === 1)), [true, true]); assert.equal(new Set(lifecycle.map(x => x.triggerId)).size, 2); assert.equal(lifecycle.every(x => x.triggerId.startsWith('cli:')), true); assert.equal(sup.sessions.has('s-reap'), false);
    await tick(20); assert.equal(quotaCalls.length, beforeEnd + 2); // exactly once per reaped runtime, not replayed by polling
    runtime.turnTracker.current.set('s-reap', 2); const next = runtime.service.consult('s-reap', { taskKind: 'advice', prompt: 'quota on dispose' }); assert.equal((await runtime.service.wait('s-reap', next.invocation_id, 3000)).status, 'succeeded'); const beforeShutdown = quotaCalls.length; await sup.disposeAll('host-dispose'); await tick(20); assert.equal(created[2].disposed, 1); assert.equal(quotaCalls.length, beforeShutdown); // shutdown reaping must not launch quota CLIs
  } finally { await sup.disposeAll('test-cleanup'); runtime.service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runtime integration: active tool outlives natural turn/end until it finishes; aborted and timeout endings cancel and reap; interject uses pooled adapter', async () => {
  const dir = tmpDir(); const created = []; let mode = 'drain'; const gates = [];
  const factory = adapterFactory(created, { create: rec => { rec.calls = rec.calls; return rec.adapter; }, runTurn: (rec, input) => new Promise((resolve, reject) => { input.onEvent({ type: 'thread.started', thread_id: 'native-' + rec.runtimeId }); const gate = deferred(); gates.push(gate); input.signal.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { code: 'CANCELLED' })), { once: true }); gate.promise.then(resolve, reject); rec.started = true; }), disposeAsync: rec => { for (const gate of gates) gate.reject(Object.assign(new Error('reaped'), { code: 'CANCELLED' })); } });
  const sup = new TurnSlotSupervisor({ cleanupWaitMs: 30 }); const runtime = createRuntime({ stateDir: dir, networkGuard: { ensureUS: async () => ({ ok: true }) }, quota: { refresh: async () => ({ ok: true }), getCachedSnapshot: () => null }, activity: { getStatus: async () => ({ ok: true }) }, turnTracker: { current: new Map([['s-drain', 1], ['s-abort', 1], ['s-timeout', 1]]) }, lifecycleSupervisor: sup, codexAdapterFactory: factory, antigravityAdapterFactory: factory });
  try {
    const d = runtime.service.consult('s-drain', { taskKind: 'advice', prompt: 'TOKEN=drain' }); await waitUntil(() => created.some(r => r.sessionId === 's-drain' && r.started)); const recD = created.find(r => r.sessionId === 's-drain'); assert.equal(recD.calls[0].threadId, null); assert.equal(runtime.slots.handleFor('s-drain', 'codex').adapter, recD.adapter); runtime.service.endMainTurn('s-drain', 1, 'completed'); assert.equal(sup.sessions.get('s-drain').slots.get('codex').state, 'DRAINING'); assert.equal(recD.disposed, 0); gates[0].resolve({ threadId: 'native-' + recD.runtimeId, output: 'drained', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2, cached_input_tokens: 0, reasoning_output_tokens: 0 } }); const dd = await runtime.service.wait('s-drain', d.invocation_id, 3000); assert.equal(dd.status, 'succeeded'); await waitUntil(() => recD.disposed === 1); assert.equal(sup.sessions.has('s-drain'), false);
    mode = 'abort'; const a = runtime.service.consult('s-abort', { taskKind: 'advice', prompt: 'TOKEN=abort' }); await waitUntil(() => created.some(r => r.sessionId === 's-abort' && r.started)); await tick(10); const recA = created.find(r => r.sessionId === 's-abort'); assert.equal(recA.adapter, runtime.slots.handleFor('s-abort', 'codex').adapter); mode = 'abort'; await runtime.service.interject('s-abort', a.invocation_id, 'steer this', 'req-steer'); assert.equal(recA.steers.length, 1); assert.equal(recA.steers[0].prompt, 'steer this'); runtime.service.endMainTurn('s-abort', 1, 'aborted'); const aa = await runtime.service.wait('s-abort', a.invocation_id, 3000); assert.equal(aa.status, 'cancelled'); assert.equal(recA.disposed, 1); assert.equal(sup.sessions.has('s-abort'), false);
    mode = 'timeout'; const t = runtime.service.consult('s-timeout', { taskKind: 'advice', prompt: 'TOKEN=timeout' }); await waitUntil(() => created.some(r => r.sessionId === 's-timeout' && r.started)); const recT = created.find(r => r.sessionId === 's-timeout'); runtime.service.endMainTurn('s-timeout', 1, 'completed'); const tt = await runtime.service.wait('s-timeout', t.invocation_id, 3000); assert.equal(tt.status, 'cancelled'); assert.equal(recT.disposed, 1); await waitUntil(() => sup.sessions.has('s-timeout') === false);
  } finally { await sup.disposeAll('test-cleanup'); runtime.service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('real app-server pool: same main turn keeps one PID and native thread; turn/end reaps it; next turn restores the thread with a new PID', async () => {
  const dir = tmpDir(); const mockAppServerPath = fileURLToPath(new URL('./mock-codex-appserver.mjs', import.meta.url)); const made = [];
  const factory = async () => { const adapter = new CodexAppServerAdapter({ command: process.execPath, baseArgs: [mockAppServerPath], cwd: dir, env: { MOCK_APPSERVER_HOLD_MS: '70' } }, { autoReap: false }); made.push(adapter); return adapter; };
  const sup = new TurnSlotSupervisor({ cleanupWaitMs: 1000 }); const slots = new SessionCliSlots({ supervisor: sup, createCodex: factory }); let pid1; let pid2;
  try {
    const r1 = await slots.run('s-real', 'codex', 1, adapter => adapter.runTurn({ prompt: 'FIRST_PROMPT', cwd: dir })); assert.equal(r1.output, 'TURN1:FIRST_PROMPT'); assert.equal(made.length, 1); pid1 = made[0].childPid; assert.equal(Number.isInteger(pid1), true);
    const r2 = await slots.run('s-real', 'codex', 1, adapter => adapter.runTurn({ threadId: r1.threadId, prompt: 'SECOND_PROMPT', cwd: dir })); assert.equal(r2.output, 'TURN2:SECOND_PROMPT'); assert.equal(r2.threadId, r1.threadId); assert.equal(made.length, 1); assert.equal(made[0].childPid, pid1); assert.equal(made[0]._server.exitCode, null);
    const ended = sup.endTurn('s-real', 1, 'completed'); assert.equal(ended.accepted, true); const idle = await sup.waitForIdle('s-real', 'codex'); assert.equal(idle.ok, true); assert.equal(made[0]._server, null); assert.equal(slots.handleFor('s-real', 'codex'), null); let alive = true; try { process.kill(pid1, 0); } catch { alive = false; } assert.equal(alive, false);
    const r3 = await slots.run('s-real', 'codex', 2, adapter => adapter.runTurn({ threadId: r1.threadId, prompt: 'THIRD_PROMPT', cwd: dir })); assert.equal(r3.threadId, r1.threadId); assert.equal(r3.output, 'TURN1:THIRD_PROMPT'); assert.equal(made.length, 2); pid2 = made[1].childPid; assert.equal(Number.isInteger(pid2), true); assert.notEqual(pid2, pid1);
    sup.endTurn('s-real', 2, 'completed'); const idle2 = await sup.waitForIdle('s-real', 'codex'); assert.equal(idle2.ok, true); alive = true; try { process.kill(pid2, 0); } catch { alive = false; } assert.equal(alive, false);
  } finally { await sup.disposeAll('test-cleanup'); for (const adapter of made) { try { adapter.dispose(); } catch {} } fs.rmSync(dir, { recursive: true, force: true }); }
});
