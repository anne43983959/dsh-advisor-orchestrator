import { AdvisorError } from './contract.js';

const VIEW_ID = /^[A-Za-z0-9._:-]{1,128}$/;

function assertIds(sessionId, viewId) {
  if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 256) throw new AdvisorError('INVALID_ARGUMENTS', 'sessionId is invalid');
  if (typeof viewId !== 'string' || !VIEW_ID.test(viewId)) throw new AdvisorError('INVALID_ARGUMENTS', 'viewId is invalid');
}

/**
 * Pure page/session lease state for the plugin-owned Advisor terminal.
 * A turn always has a running terminal object, but only a valid view lease makes it persistent.
 */
export class TerminalLeaseController {
  constructor({ now = () => Date.now(), leaseTtlMs = 15000 } = {}) {
    if (!Number.isFinite(leaseTtlMs) || leaseTtlMs < 100) throw new AdvisorError('INVALID_CONFIG', 'leaseTtlMs must be at least 100 ms');
    this._now = now;
    this.leaseTtlMs = leaseTtlMs;
    this._sessions = new Map();
  }

  _entry(sessionId) {
    let entry = this._sessions.get(sessionId);
    if (!entry) { entry = { leases: new Map(), terminal: null }; this._sessions.set(sessionId, entry); }
    return entry;
  }

  _prune(sessionId, now) {
    const entry = this._sessions.get(sessionId);
    if (!entry) return undefined;
    for (const [viewId, expiresAt] of entry.leases) if (expiresAt <= now) entry.leases.delete(viewId);
    if (!entry.terminal && entry.leases.size === 0) { this._sessions.delete(sessionId); return undefined; }
    if (entry.terminal && !entry.terminal.running && entry.leases.size === 0) { this._sessions.delete(sessionId); return undefined; }
    return entry;
  }

  acquire(sessionId, viewId, now = this._now()) {
    assertIds(sessionId, viewId);
    const entry = this._entry(sessionId);
    entry.leases.set(viewId, now + this.leaseTtlMs);
    if (!entry.terminal) entry.terminal = { running: false };
    return this.snapshot(sessionId, now);
  }

  release(sessionId, viewId, now = this._now()) {
    assertIds(sessionId, viewId);
    const entry = this._prune(sessionId, now);
    if (!entry) return this.snapshot(sessionId, now);
    entry.leases.delete(viewId);
    this._prune(sessionId, now);
    return this.snapshot(sessionId, now);
  }

  onTurnStart(sessionId, now = this._now()) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) throw new AdvisorError('INVALID_ARGUMENTS', 'sessionId is invalid');
    const entry = this._entry(sessionId);
    for (const [viewId, expiresAt] of entry.leases) if (expiresAt <= now) entry.leases.delete(viewId);
    if (!entry.terminal) entry.terminal = { running: false };
    entry.terminal.running = true;
    return this.snapshot(sessionId, now);
  }

  onTurnFinish(sessionId, now = this._now()) {
    const entry = this._prune(sessionId, now);
    if (!entry || !entry.terminal) return this.snapshot(sessionId, now);
    entry.terminal.running = false;
    this._prune(sessionId, now);
    return this.snapshot(sessionId, now);
  }

  sweep(now = this._now()) {
    const changed = [];
    for (const sessionId of [...this._sessions.keys()]) {
      const before = this._rawState(sessionId);
      this._prune(sessionId, now);
      const after = this._rawState(sessionId);
      if (before !== after) changed.push(sessionId);
    }
    return changed;
  }

  _rawState(sessionId) {
    const entry = this._sessions.get(sessionId);
    if (!entry || !entry.terminal) return 'absent';
    if (entry.terminal.running) return entry.leases.size > 0 ? 'persistent_running' : 'ephemeral_running';
    return entry.leases.size > 0 ? 'persistent_idle' : 'absent';
  }

  getState(sessionId, now = this._now()) {
    this._prune(sessionId, now);
    return this._rawState(sessionId);
  }

  snapshot(sessionId, now = this._now()) {
    this._prune(sessionId, now);
    const entry = this._sessions.get(sessionId);
    const state = this._rawState(sessionId);
    return { state, leaseCount: entry ? entry.leases.size : 0, persistent: state === 'persistent_running' || state === 'persistent_idle' };
  }

  clear(sessionId) { this._sessions.delete(sessionId); }
  dispose() { this._sessions.clear(); }
}
