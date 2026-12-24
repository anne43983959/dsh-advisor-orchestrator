import { randomUUID } from 'node:crypto';
import { LifecycleError } from './turn-lifecycle.js';

/** Binds one adapter/runtime generation to each supervisor slot; never shares Codex/Agy adapters across sessions. */
export class SessionCliSlots {
  constructor({ supervisor, createCodex = null, createAntigravity = null, idFactory = () => randomUUID(), onLifecycleEnd = null }) { this.supervisor = supervisor; this.createCodex = createCodex; this.createAntigravity = createAntigravity; this.idFactory = idFactory; this.onLifecycleEnd = typeof onLifecycleEnd === 'function' ? onLifecycleEnd : null; this.handles = new Map(); this.pending = new Map(); }
  _key(sid, provider) { return sid + '\0' + provider; }
  templateConfig(provider, sid) { const h = this.handles.get(this._key(sid, provider)); return h?.adapter?.config ?? null; }
  async _disposeAdapter(adapter) { if (!adapter) return; try { if (typeof adapter.disposeAsync === 'function') await adapter.disposeAsync(); else await adapter.dispose?.(); } catch { /* best effort for an adapter that never attached */ } }

  async _createHandle(sid, provider, turn) {
    const key = this._key(sid, provider);
    const create = provider === 'codex' ? this.createCodex : this.createAntigravity;
    if (typeof create !== 'function') throw new LifecycleError('PROVIDER_UNAVAILABLE', provider + ' adapter is unavailable');
    const runtimeId = provider + ':' + this.idFactory();
    const adapter = await create({ sessionId: sid, provider, turn, runtimeId });
    if (!adapter || typeof adapter.runTurn !== 'function') { await this._disposeAdapter(adapter); throw new LifecycleError('ADAPTER_INVALID', 'provider factory did not return a runtime adapter'); }
    const handle = { sid, provider, turn, runtimeId, adapter, slot: null, busyCount: 0, closing: false };
    const reap = async slot => {
      handle.closing = true; const cause = slot.cleanupTrigger === 'timeout' ? { code: 'TURN_END_TIMEOUT', message: 'DSH main turn ended; CLI exceeded cleanup wait and was force-reaped' } : null;
      try { if (typeof adapter.disposeAsync === 'function') await adapter.disposeAsync(cause); else await adapter.dispose?.(); }
      finally { if (this.handles.get(key) === handle) this.handles.delete(key); }
      // Notify only after disposal succeeded and the handle is gone: this is the actual end of the pooled CLI lifecycle, not merely the end of an Advisor invocation.
      try { this.onLifecycleEnd?.({ sessionId: sid, provider, turn: handle.turn, runtimeId: handle.runtimeId, reason: slot.reason ?? slot.cleanupTrigger ?? 'reaped', cleanupTrigger: slot.cleanupTrigger ?? null }); } catch {}
    };
    try {
      handle.slot = await this.supervisor.attach({ sessionId: sid, provider, turn, runtimeId, reap });
    } catch (error) {
      handle.closing = true;
      try { if (typeof adapter.disposeAsync === 'function') await adapter.disposeAsync(); else await adapter.dispose?.(); } catch { /* preserve the attach failure; a failed slot cannot be used */ }
      throw error;
    }
    this.handles.set(key, handle); return handle;
  }

  async _ensure(sid, provider, turn) {
    if (!['codex', 'antigravity'].includes(provider)) throw new LifecycleError('INVALID_PROVIDER', 'provider must be codex or antigravity');
    if (typeof sid !== 'string' || !sid) throw new LifecycleError('INVALID_SESSION', 'sessionId required');
    if (!Number.isInteger(turn) || turn < 1) throw new LifecycleError('INVALID_TURN', 'turn must be positive integer');
    const key = this._key(sid, provider);
    for (;;) {
      const pending = this.pending.get(key); if (pending) { await pending; continue; }
      const existing = this.handles.get(key);
      if (existing) {
        if (existing.turn === turn) {
          const slot = await this.supervisor.attach({ sessionId: sid, provider, turn, runtimeId: existing.runtimeId, reap: existing.slot.reap });
          return existing;
        }
        const current = this.supervisor.sessions.get(sid)?.slots.get(provider);
        if (current) { const idle = await this.supervisor.waitForIdle(sid, provider); if (!idle.ok) throw new LifecycleError('RUNTIME_REAP_FAILED', idle.error?.message || 'previous CLI instance was not proven gone'); continue; }
        if (this.handles.get(key) === existing) this.handles.delete(key); continue;
      }
      const current = this.supervisor.sessions.get(sid)?.slots.get(provider);
      if (current) { const idle = await this.supervisor.waitForIdle(sid, provider); if (!idle.ok) throw new LifecycleError('RUNTIME_REAP_FAILED', idle.error?.message || 'previous CLI instance was not proven gone'); continue; }
      const gate = this._createHandle(sid, provider, turn); this.pending.set(key, gate);
      try { return await gate; } finally { if (this.pending.get(key) === gate) this.pending.delete(key); }
    }
  }
  async ensureAdapter(sid, provider, turn) { return (await this._ensure(sid, provider, turn)).adapter; }
  async run(sid, provider, turn, invoke) {
    if (typeof invoke !== 'function') throw new LifecycleError('INVALID_INVOKE', 'invoke callback required');
    const handle = await this._ensure(sid, provider, turn);
    handle.busyCount += 1;
    try {
      if (handle.busyCount === 1) this.supervisor.setBusy(handle.slot, true);
      return await invoke(handle.adapter, handle.runtimeId);
    } finally {
      handle.busyCount = Math.max(0, handle.busyCount - 1);
      if (handle.busyCount === 0) { try { this.supervisor.setBusy(handle.slot, false); } catch (error) { if (error?.code !== 'STALE_RUNTIME_EVENT' && error?.code !== 'SLOT_STOPPING') throw error; } }
    }
  }
  handleFor(sid, provider) { return this.handles.get(this._key(sid, provider)) ?? null; }
  snapshot() { return { supervisor: this.supervisor.snapshot(), handles: [...this.handles.values()].map(h => ({ sessionId: h.sid, provider: h.provider, turn: h.turn, runtimeId: h.runtimeId, busyCount: h.busyCount, closing: h.closing, pid: h.adapter?.childPid ?? null })) }; }
}
