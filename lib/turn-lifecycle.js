/** Main-turn scoped CLI slot supervisor. Pure lifecycle state; process ownership is supplied by reap(slot). */
const PROVIDERS = ['codex', 'antigravity'];
export class LifecycleError extends Error { constructor(code, message) { super(message); this.name = 'LifecycleError'; this.code = code; } }

/**
 * One provider slot per DSH session, bound to exactly one main turn + generation.
 * Main-turn end is atomic with respect to new acquisition: ended turn numbers are
 * tombstoned so a late attach cannot resurrect a runtime after turn/end.
 */
export class TurnSlotSupervisor {
  constructor({ cleanupWaitMs = 30000, now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (t) => clearTimeout(t) } = {}) {
    if (!Number.isFinite(cleanupWaitMs) || cleanupWaitMs < 0) throw new Error('cleanupWaitMs must be >= 0');
    this.cleanupWaitMs = cleanupWaitMs; this.now = now; this.setTimer = setTimer; this.clearTimer = clearTimer;
    this.sessions = new Map(); this.endedTurns = new Map();
  }
  _session(sid) { let s = this.sessions.get(sid); if (!s) { s = { activeTurn: null, slots: new Map() }; this.sessions.set(sid, s); } return s; }
  _assertProvider(provider) { if (!PROVIDERS.includes(provider)) throw new LifecycleError('INVALID_PROVIDER', 'provider must be codex or antigravity'); }
  _markEnded(sessionId, turn) { const prev = this.endedTurns.get(sessionId); if (prev === undefined || turn > prev) this.endedTurns.set(sessionId, turn); if (this.endedTurns.size > 1000) this.endedTurns.delete(this.endedTurns.keys().next().value); }
  _deleteIfEmpty(sessionId, s) { if (s.slots.size === 0 && s.activeTurn === null && this.sessions.get(sessionId) === s) this.sessions.delete(sessionId); }

  /** Start/reuse a runtime for exactly one (session, provider, mainTurn, generation). */
  async attach({ sessionId, provider, turn, runtimeId, reap }) {
    this._assertProvider(provider);
    if (typeof sessionId !== 'string' || !sessionId) throw new LifecycleError('INVALID_SESSION', 'sessionId required');
    if (!Number.isInteger(turn) || turn < 1) throw new LifecycleError('INVALID_TURN', 'turn must be positive integer');
    if (typeof runtimeId !== 'string' || !runtimeId) throw new LifecycleError('INVALID_RUNTIME', 'runtimeId required');
    if (typeof reap !== 'function') throw new LifecycleError('INVALID_REAP', 'reap callback required');
    const s = this.sessions.get(sessionId);
    if (s && s.activeTurn !== null && s.activeTurn !== turn) throw new LifecycleError('STALE_TURN', `turn ${turn} is not the active main turn`);
    const existing = s?.slots.get(provider);
    if (existing && existing.turn === turn && existing.runtimeId === runtimeId) {
      if (existing.state === 'FAILED') throw new LifecycleError('RUNTIME_REAP_FAILED', existing.error?.message || 'previous CLI runtime was not reaped');
      if (existing.cleanupRequestedAt !== null || existing.state === 'STOPPING' || existing.state === 'REAPED') throw new LifecycleError('SLOT_STOPPING', 'CLI slot is draining for main-turn end');
      return existing;
    }
    if (existing && existing.turn === turn && existing.runtimeId !== runtimeId && existing.cleanupRequestedAt === null) throw new LifecycleError('RUNTIME_CONFLICT', 'another CLI generation is already attached to this main turn');
    const ended = this.endedTurns.get(sessionId); if (ended !== undefined && turn <= ended) throw new LifecycleError('STALE_TURN', `main turn ${turn} already ended`);
    const session = s ?? this._session(sessionId);
    if (session.activeTurn === null) session.activeTurn = turn;
    if (existing) {
      await existing.done;
      if (existing.state === 'FAILED') throw new LifecycleError('RUNTIME_REAP_FAILED', existing.error?.message || 'previous CLI runtime was not reaped');
    }
    const endedAfterWait = this.endedTurns.get(sessionId); if (endedAfterWait !== undefined && turn <= endedAfterWait) throw new LifecycleError('STALE_TURN', `main turn ${turn} ended while waiting for previous slot cleanup`);
    if (session.activeTurn !== turn) throw new LifecycleError('STALE_TURN', 'main turn ended while waiting for previous slot cleanup');
    const current = session.slots.get(provider);
    if (current && current.turn === turn && current.runtimeId === runtimeId) return current;
    if (current && current.turn === turn && current.runtimeId !== runtimeId && current.cleanupRequestedAt === null) throw new LifecycleError('RUNTIME_CONFLICT', 'another CLI generation is already attached to this main turn');
    const slot = { sessionId, provider, turn, runtimeId, state: 'IDLE', active: false, reap, attachedAt: this.now(), cleanupRequestedAt: null, deadlineAt: null, timer: null, cleanupPromise: null, error: null };
    let resolveDone; slot.done = new Promise(r => { resolveDone = r; }); slot._resolveDone = resolveDone; session.slots.set(provider, slot); return slot;
  }
  _current(slot) { const cur = this.sessions.get(slot.sessionId)?.slots.get(slot.provider); if (cur !== slot) throw new LifecycleError('STALE_RUNTIME_EVENT', 'late event from a retired CLI generation'); return cur; }
  setBusy(slot, active) {
    const cur = this._current(slot);
    if (active) {
      if (cur.cleanupRequestedAt !== null || ['STOPPING', 'FAILED', 'REAPED'].includes(cur.state)) throw new LifecycleError('SLOT_STOPPING', 'CLI slot no longer accepts work');
      if (cur.active) return { changed: false, state: cur.state };
      cur.active = true; cur.state = 'BUSY'; return { changed: true, state: cur.state };
    }
    if (cur.state === 'STOPPING' || cur.state === 'FAILED' || cur.state === 'REAPED') return { changed: false, state: cur.state };
    cur.active = false; cur.state = 'IDLE';
    if (cur.cleanupRequestedAt !== null) void this._cleanup(cur, 'idle');
    return { changed: true, state: cur.state };
  }
  _beginCleanup(s, predicate, reason, force) {
    const started = [];
    for (const slot of s.slots.values()) {
      if (!predicate(slot) || slot.cleanupRequestedAt !== null) continue;
      slot.cleanupRequestedAt = this.now(); slot.reason = reason; slot.deadlineAt = slot.cleanupRequestedAt + this.cleanupWaitMs;
      if (force || !slot.active) { void this._cleanup(slot, force ? 'abort' : 'idle'); }
      else { slot.state = 'DRAINING'; slot.timer = this.setTimer(() => { slot.timer = null; void this._cleanup(slot, 'timeout'); }, this.cleanupWaitMs); if (typeof slot.timer?.unref === 'function') slot.timer.unref(); }
      started.push(slot.provider);
    }
    return started;
  }
  /** Main turn/end: atomically starts cleanup for both provider slots. Idle reaps now; busy reaps on idle or timeout. */
  endTurn(sessionId, turn, reason = 'turn-end', { force = false } = {}) {
    const s = this.sessions.get(sessionId);
    if (!s) { this._markEnded(sessionId, turn); return { accepted: false, reason: 'no-active-turn' }; }
    if (s.activeTurn !== null) {
      if (turn < s.activeTurn) return { accepted: false, reason: 'stale-turn' };
      const previousTurn = s.activeTurn; const selfHealed = turn > s.activeTurn; s.activeTurn = null; this._markEnded(sessionId, turn);
      const started = this._beginCleanup(s, slot => slot.turn <= turn, reason, force); this._deleteIfEmpty(sessionId, s);
      return selfHealed ? { accepted: true, started, selfHealed: true, previousTurn } : { accepted: true, started };
    }
    const hadIdle = [...s.slots.values()].some(slot => slot.turn <= turn && slot.cleanupRequestedAt === null); this._markEnded(sessionId, turn);
    if (!hadIdle) return { accepted: false, reason: 'no-active-turn' };
    const started = this._beginCleanup(s, slot => slot.turn <= turn, reason, force); this._deleteIfEmpty(sessionId, s); return { accepted: true, started, selfHealed: true };
  }
  async _cleanup(slot, trigger) {
    if (slot.cleanupPromise) return slot.cleanupPromise;
    slot.cleanupPromise = (async () => {
      if (slot.timer) { this.clearTimer(slot.timer); slot.timer = null; }
      slot.state = 'STOPPING'; slot.active = false; slot.cleanupTrigger = trigger;
      try {
        await slot.reap(slot);
        slot.state = 'REAPED';
        const s = this.sessions.get(slot.sessionId);
        if (s?.slots.get(slot.provider) === slot) { s.slots.delete(slot.provider); this._deleteIfEmpty(slot.sessionId, s); }
        return { ok: true };
      } catch (error) {
        slot.state = 'FAILED'; slot.error = error instanceof Error ? error : new Error(String(error));
        return { ok: false, error: slot.error };
      } finally { slot._resolveDone(); }
    })();
    return slot.cleanupPromise;
  }
  async waitForIdle(sessionId, provider) { const slot = this.sessions.get(sessionId)?.slots.get(provider); if (!slot) return { ok: true }; await slot.done; return slot.state === 'FAILED' ? { ok: false, error: slot.error } : { ok: true }; }
  async abortTurn(sessionId, turn, reason = 'abort') { return this.endTurn(sessionId, turn, reason, { force: true }); }
  async disposeAll(reason = 'host-dispose') {
    const waits = [];
    for (const [sid, s] of [...this.sessions.entries()]) {
      if (s.activeTurn !== null) this.endTurn(sid, s.activeTurn, reason, { force: true });
      for (const slot of [...s.slots.values()]) waits.push(slot.cleanupPromise ?? this._cleanup(slot, reason));
    }
    await Promise.all(waits); return this.snapshot();
  }
  snapshot() { return { now: this.now(), cleanup_wait_ms: this.cleanupWaitMs, sessions: [...this.sessions.entries()].map(([sessionId, s]) => ({ sessionId, activeTurn: s.activeTurn, slots: [...s.slots.values()].map(slot => ({ provider: slot.provider, turn: slot.turn, runtimeId: slot.runtimeId, state: slot.state, active: slot.active, attachedAt: slot.attachedAt, cleanupRequestedAt: slot.cleanupRequestedAt, deadlineAt: slot.deadlineAt, cleanupTrigger: slot.cleanupTrigger ?? null, reason: slot.reason ?? null, error: slot.error ? String(slot.error.message || slot.error) : null })) })) }; }
}
