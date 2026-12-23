import { randomUUID } from 'node:crypto';

const GATE_SOURCE = { kind: 'advisor-orchestrator-standby-gate', form: 'notice', summary: 'Advisor OPE 收尾闸门' };
const RUNNING_JOB = new Set(['running', 'stopping']);
const safe = value => String(value?.message || value || 'unknown error').slice(0, 500);

function reminderText(kind, invocationId = null, status = null) {
  if (kind === 'orc-not-started') return '【Advisor OPE 待命闸门】本会话已升格，本轮尚未取得 ORC 最终回复。请不要自行撰写最终答复；继续通过 codex_continue / antigravity_consult 将用户原文或执行证据交给 ORC，等待其最终回复后再原样转发。';
  if (kind === 'orc-reply-pending') return `【Advisor OPE 待命闸门】ORC 本轮最终回复已到达（invocation ${invocationId}）但尚未原样转发给用户。请用 codex_get/codex_wait 读取对应最终可见回复并原样转发；不要改写为第二套总结，也不要在未转发前结束主回合。`;
  return `【Advisor OPE 待命闸门】ORC 本轮以 ${status || 'failed'} 结束，没有可转发的最终回复（invocation ${invocationId}）。请如实向用户报告该状态与仍可靠的实际进展，不得宣称成功或代写 ORC 最终答复，然后再收尾。`;
}

export class OpeStandbyGate {
  constructor({ ledger, host = null, maxReminderSteers = 2, logger = null } = {}) {
    if (!ledger) throw new TypeError('OpeStandbyGate requires a ledger');
    this.ledger = ledger; this.host = host; this.maxReminderSteers = Number.isInteger(maxReminderSteers) && maxReminderSteers >= 0 ? maxReminderSteers : 2; this.logger = logger;
    this.closed = false; this.waiters = new Set(); this.reminders = new Map(); this.wakeSeqs = new Map();
    this._unsubscribe = ledger.onChange(event => { if (event?.sessionId) this.wake(event.sessionId, 'ledger:' + event.reason); });
  }
  attachHost(host) { this.host = host; return this; }
  _log(message, error) { try { this.logger?.warn?.('[advisor-standby] ' + message + (error ? ': ' + safe(error) : '')); } catch {} }
  wake(sessionId) { if (typeof sessionId !== 'string' || !sessionId) return; this.wakeSeqs.set(sessionId, (this.wakeSeqs.get(sessionId) ?? 0) + 1); for (const waiter of [...this.waiters]) { if (waiter.sessionId === sessionId || waiter.sessionId === null) waiter.resolve(); } }
  _wait(sessionId, signal, seenSeq = null) {
    if (seenSeq !== null && (this.wakeSeqs.get(sessionId) ?? 0) !== seenSeq) return Promise.resolve();
    return new Promise(resolve => {
      let settled = false; let waiter = null; const done = () => { if (settled) return; settled = true; try { signal?.removeEventListener('abort', done); } catch {} if (waiter) this.waiters.delete(waiter); resolve(); };
      waiter = { sessionId, resolve: done }; this.waiters.add(waiter); if (signal?.aborted) { done(); return; } try { signal?.addEventListener('abort', done, { once: true }); } catch {}
    });
  }
  _inputPending(agent) { const inbox = agent?.inbox; if (!inbox) return false; return (inbox.nextStep?.length ?? 0) > 0 || (inbox.nextTurn?.length ?? 0) > 0 || inbox.hasPending === true; }
  _nextStepPending(agent) { return (agent?.inbox?.nextStep?.length ?? 0) > 0; }
  _steer(agent, text) { try { agent.steer({ id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: GATE_SOURCE }); return true; } catch (error) { this._log('steer failed', error); return false; } }
  async _inspectNative(sessionId, agent, treeJoin) {
    const uncertainties = []; const jobs = []; const subagents = []; const host = this.host || {};
    try { const registry = typeof host.getJobs === 'function' ? host.getJobs() : null; if (registry && typeof registry.list === 'function') { for (const job of registry.list(sessionId) || []) { if (job && job.owner === sessionId && RUNNING_JOB.has(job.status)) jobs.push({ id: job.id, kind: job.kind || 'job', label: job.label || '', status: job.status }); } } } catch (error) { uncertainties.push('jobs:' + safe(error)); }
    try { if (typeof host.getActivity === 'function') { const families = await host.getActivity(sessionId); for (const family of Array.isArray(families) ? families : []) { if (family?.kind !== 'subagent') continue; for (const item of family.items || []) subagents.push({ id: String(item?.id ?? ''), label: String(item?.label ?? '') }); } } } catch (error) { uncertainties.push('subagents:' + safe(error)); }
    if (uncertainties.length) this._log('native inspection uncertain for ' + sessionId, uncertainties.join(' | '));
    return { jobs, subagents, uncertainties, treePending: Boolean(treeJoin && !treeJoin.settled) };
  }
  _keyForReminder(sessionId, blockers) { const pending = blockers.filter(b => b.kind === 'orc-reply-pending' || b.kind === 'orc-outcome-pending').map(b => b.invocationId).sort(); return sessionId + ':' + (blockers.some(b => b.kind === 'orc-not-started') ? 'not-started' : pending.join(',')); }
  async _hold({ agent, turn, signal }) {
    const sessionId = agent?.session?.id ?? agent?.id; if (typeof sessionId !== 'string' || !sessionId) return undefined;
    let treeJoin = null; let treeSettled = false; let treeObserved = false;
    try { const sub = typeof this.host?.getSubagents === 'function' ? this.host.getSubagents() : null; if (sub && typeof sub.waitForTreeWork === 'function') { treeJoin = Promise.resolve().then(() => sub.waitForTreeWork(agent)).then(observed => { treeObserved = Boolean(observed); }, error => { this._log('waitForTreeWork failed for ' + sessionId, error); }).finally(() => { treeSettled = true; this.wake(sessionId, 'tree-join'); }); } } catch (error) { this._log('subagent join unavailable', error); }
    try {
      for (;;) {
        if (this.closed || signal?.aborted) return undefined;
        // A queued steering message is user/model input for the next step: release the stop hook so the loop can process it immediately.
        if (this._nextStepPending(agent)) return undefined;
        const seenSeq = this.wakeSeqs.get(sessionId) ?? 0;
        const blockers = this.ledger.blockers(sessionId, turn);
        const notStarted = blockers.some(b => b.kind === 'orc-not-started');
        const pending = blockers.filter(b => b.kind === 'orc-reply-pending' || b.kind === 'orc-outcome-pending');
        const activeAdvisors = blockers.some(b => b.kind === 'advisor-running');
        if (treeJoin && treeSettled) { treeJoin = null; if (treeObserved) { /* work was joined; re-inspect activity in the next turn of this loop */ } }
        const native = await this._inspectNative(sessionId, agent, treeJoin); if (this.closed || signal?.aborted) return undefined;
        const activeNative = native.jobs.length > 0 || native.subagents.length > 0 || native.treePending;
        if (!blockers.length && !activeNative && native.uncertainties.length === 0) return undefined;
        const reminderKind = notStarted ? 'orc-not-started' : (!activeAdvisors && !activeNative && native.uncertainties.length === 0 && pending.length ? pending[0].kind : null);
        if (reminderKind) {
          const key = this._keyForReminder(sessionId, blockers); const used = this.reminders.get(key) ?? 0;
          if (used < this.maxReminderSteers) { this.reminders.set(key, used + 1); if (this._steer(agent, reminderText(reminderKind, pending[0]?.invocationId, pending[0]?.status))) return undefined; }
        }
        // Event-driven wait: abort, ledger change, inbox/job/status wake, or native subagent completion. No polling timer.
        await this._wait(sessionId, signal, seenSeq);
      }
    } finally { /* waiter cleanup happens on resolve */ }
  }
  /** Only promoted sessions enter the asynchronous gate; all other agents return synchronously. */
  onTurnStopping({ agent, turn, signal } = {}) {
    if (this.closed) return undefined; const sessionId = agent?.session?.id ?? agent?.id; if (typeof sessionId !== 'string' || !this.ledger.isPromoted(sessionId)) return undefined;
    if (signal?.aborted) return undefined;
    return this._hold({ agent, turn, signal }).then(() => undefined, error => { this._log('gate wait failed; releasing to avoid rejecting serial dispatch', error); return undefined; });
  }
  onServiceLifecycle(event) { if (this.closed || !event || typeof event !== 'object') return; const sessionId = event.sessionId; if (typeof sessionId !== 'string') return; const provider = event.provider === 'agy' ? 'antigravity' : event.provider;
    if (event.type === 'escalation') { this.ledger.promote(sessionId, { turn: event.turn ?? null }); return; }
    if (event.type === 'advisor-started') { this.ledger.noteAdvisorStarted(sessionId, { provider, invocationId: event.invocationId, turn: event.turn ?? null }); return; }
    if (event.type === 'advisor-finished') { this.ledger.noteAdvisorFinished(sessionId, { provider, invocationId: event.invocationId, status: event.status, text: event.finalOutput ?? null }); }
  }
  noteTurnStart(sessionId, turn) { if (!this.closed) this.ledger.noteTurnStart(sessionId, turn); }
  noteAssistantMessage(sessionId, payload) { if (!this.closed) return this.ledger.noteAssistantMessage(sessionId, payload); return { cleared: [] }; }
  noteTurnEnded(sessionId, turn, reason) { if (!this.closed) this.ledger.noteTurnEnded(sessionId, turn, reason); }
  dispose() { if (this.closed) return; this.closed = true; try { this._unsubscribe?.(); } catch {} for (const waiter of [...this.waiters]) { try { waiter.resolve(); } catch {} } this.waiters.clear(); this.reminders.clear(); this.wakeSeqs.clear(); }
}
