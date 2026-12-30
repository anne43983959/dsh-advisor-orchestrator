import fs from 'node:fs';
import path from 'node:path';
/** Official-login quota adapter for cc1 only. No custom API lane is ever passed here. */
const finitePercent = value => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value * 10) / 10;
};
const isoFrom = value => {
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return new Date(value < 1e12 ? value * 1000 : value).toISOString();
  return null;
};
function sanitizeBucket(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { remaining_percent: null, resets_at: null };
  return { remaining_percent: finitePercent(raw.remaining_percent), resets_at: isoFrom(raw.resets_at) };
}
function cleanError(error, fallback = 'QUOTA_UNAVAILABLE') {
  const message = typeof error === 'string' ? error : (error && (error.code || error.message)) || fallback;
  return String(message).replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').replace(/\s+/g, ' ').trim().slice(0, 200) || fallback;
}
function sanitizeSnapshot(raw, now) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const ok = raw.ok === true && raw.status === 'ok';
  const snapshot = {
    ok,
    provider: 'claude-code',
    status: ok ? 'ok' : (typeof raw.status === 'string' && raw.status && raw.status !== 'ok' ? raw.status : 'unavailable'),
    fetched_at: isoFrom(raw.fetched_at) || new Date(now()).toISOString(),
  };
  if (!ok) {
    if (raw.error) snapshot.error = cleanError(raw.error);
    if (typeof raw.detail === 'string' && raw.detail) snapshot.detail = raw.detail.slice(0, 240);
    if (typeof raw.plan === 'string' && raw.plan) snapshot.plan = raw.plan;
    return snapshot;
  }
  if (typeof raw.plan === 'string' && raw.plan) snapshot.plan = raw.plan;
  snapshot.five_hour = sanitizeBucket(raw.five_hour);
  snapshot.weekly = sanitizeBucket(raw.weekly);
  return snapshot;
}

export class ClaudeQuotaMonitor {
  constructor({ stateFile = null, queryClaude = null, now = Date.now } = {}) {
    this.stateFile = stateFile; this.queryClaude = queryClaude; this.now = now; this.revision = 0; this.value = null; this.inFlight = null; this._load();
  }
  _readEnvelope() {
    if (!this.stateFile) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (raw && raw.version === 1 && raw.value && typeof raw.value === 'object') {
        return { value: sanitizeSnapshot(raw.value, this.now), revision: Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0 };
      }
      if (raw && typeof raw === 'object' && raw.provider === 'claude-code') return { value: sanitizeSnapshot(raw, this.now), revision: 0 };
    } catch {}
    return null;
  }
  _load() {
    const disk = this._readEnvelope();
    if (disk && disk.value) { this.value = disk.value; this.revision = disk.revision; }
  }
  /** Disk-only read used by sidebar polling; never writes state. */
  readPersistedSnapshot() {
    if (!this.stateFile) return this.value ? { ...this.value } : null;
    const disk = this._readEnvelope();
    return disk ? disk.value : null;
  }
  getCachedSnapshot() { return this.value || this.readPersistedSnapshot(); }
  _persist() {
    if (!this.stateFile || !this.value) return false;
    const tmp = this.stateFile + '.tmp-' + process.pid;
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, revision: this.revision, updated_at: new Date(this.now()).toISOString(), value: this.value }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, this.stateFile);
      return true;
    } catch { try { fs.rmSync(tmp, { force: true }); } catch {} return false; }
  }
  async refresh() {
    if (this.inFlight) return this.inFlight;
    this.inFlight = (async () => {
      const fetchedAt = new Date(this.now()).toISOString();
      let snapshot;
      if (this.queryClaude) {
        try {
          const result = await this.queryClaude();
          if (result && result.status === 'ok') {
            snapshot = sanitizeSnapshot({ ok: true, status: 'ok', ...(result.plan ? { plan: result.plan } : {}), five_hour: result.five_hour, weekly: result.weekly, fetched_at: fetchedAt }, this.now);
          } else {
            snapshot = { ok: false, provider: 'claude-code', status: 'unavailable', error: cleanError(result && (result.error || result.message) || 'LOGIN_REQUIRED'), ...(result && typeof result.plan === 'string' && result.plan ? { plan: result.plan } : {}), ...(result && typeof result.detail === 'string' && result.detail ? { detail: result.detail.slice(0, 240) } : {}), fetched_at: fetchedAt };
          }
        } catch (error) {
          snapshot = { ok: false, provider: 'claude-code', status: 'unavailable', error: cleanError(error), fetched_at: fetchedAt };
        }
      } else {
        snapshot = { ok: false, provider: 'claude-code', status: 'unavailable', error: 'LOGIN_REQUIRED', detail: 'Claude Code official login is not verified; quota entry retained and non-blocking', fetched_at: fetchedAt };
      }
      snapshot = sanitizeSnapshot(snapshot, this.now) || snapshot;
      this.value = snapshot; this.revision += 1; this._persist(); return snapshot;
    })().finally(() => { this.inFlight = null; });
    return this.inFlight;
  }
}
export function createClaudeQuotaMonitor(opts = {}) { return new ClaudeQuotaMonitor(opts); }
