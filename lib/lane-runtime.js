import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AdvisorError } from './contract.js';
import { LANES, LANE_BY_ID, publicLane } from './lanes.js';
import { CodexOfficialAdapter } from './codex-adapter.js';
import { AntigravityOfficialAdapter } from './antigravity-adapter.js';
import { ClaudeCodeAdapter } from './claude-adapter.js';
import { loadVerifiedV2, persistV2 } from './migration-core.js';
import { composeTurnPrompt, composeClaudeTurnPrompt, advisorModeForPrompt, ADVISOR_CONSENSUS_VERSION } from './prompts.js';
import { VisibleTurnJournal, redactVisible } from './visible-journal.js';

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const redact = (s) => redactVisible(s?.message || s || '').slice(0, 800);

export class MultiLaneRuntime {
  constructor({ settings, stateDir, now = Date.now, adapterFactory = null, legacyStatus = null, onLifecycle = null, mainTurnFor = null, exitWaitMs = 5000, maxTranscriptChars = 200000 } = {}) {
    this.settings = settings; this.stateDir = stateDir; this.now = now; this.legacyStatus = legacyStatus;
    this.exitWaitMs = Number.isFinite(exitWaitMs) && exitWaitMs >= 0 ? exitWaitMs : 5000; this.maxTranscriptChars = Number.isInteger(maxTranscriptChars) && maxTranscriptChars > 0 ? maxTranscriptChars : 200000; this._saveTimer = null;
    this.active = new Map(); this.adapters = new Map(); this.adapterFactory = adapterFactory; this.exitFrozen = false; this.disposed = false;
    this.onLifecycle = onLifecycle; this.mainTurnFor = mainTurnFor; this.lastPersistError = null; this.reapErrors = []; this.pendingInvocations = new Set();
    this.store = loadVerifiedV2({ stateDir, now: now() }); this.table = this.store.table; this._lastSha = this.store.marker?.targetSha256 ?? null;
  }
  _emitLifecycle(event) { try { this.onLifecycle?.(event); } catch {} }
  _authorize(cli) {
    const s = this.settings;
    if (!s || typeof s.enabled !== 'function') return;
    const lane = s.state && s.state.lanes ? s.state.lanes[cli] : null;
    if (!s.enabled(cli)) {
      if (lane && lane.configApplyState === 'pending') throw new AdvisorError('CLI_CONFIG_NOT_APPLIED', cli + ' configuration is not applied; save/apply settings and retry');
      throw new AdvisorError('CLI_DISABLED', cli + ' is disabled or not configured');
    }
    if (lane && (lane.appliedRevision !== lane.desiredRevision || lane.configApplyState !== 'applied')) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED', cli + ' configuration is not applied; save/apply settings and retry');
    if (typeof s.verifyApplied === 'function') s.verifyApplied(cli);
  }
  _acquire(cli) {
    if (!this.settings || typeof this.settings.enabled !== 'function') return;
    const l = this.settings.state?.lanes?.[cli];
    if (!l) throw new AdvisorError('UNKNOWN_LANE', 'unknown CLI ' + cli);
    this._authorize(cli);
  }
  _toolchain(cli, ...parts) { return path.join(this.settings.pluginDir, 'local', 'toolchains', cli, 'current', ...parts); }
  _createAdapter(cli) {
    if (this.adapterFactory) return this.adapterFactory(cli, this.settings);
    if (cli === 'codex2') { const c = this.settings.configFor(cli); const exe = process.env.DSH_ADVISOR_CODEX2_CLI || process.env.DSH_ADVISOR_CODEX2_EXE || this._toolchain('codex2', 'codex.exe'); if (!fs.existsSync(exe)) throw new AdvisorError('CLI_NOT_INSTALLED', 'codex2 CLI is missing from the plugin-local toolchain'); return new CodexOfficialAdapter({ codexExecutable: exe, codexHome: c.home, reasoningEffort: 'xhigh', inheritEnv: false, env: { ADVISOR_CODEX2_API_KEY: c.apiKey } }); }
    if (cli === 'agy2') { const c = this.settings.configFor(cli); const exe = process.env.DSH_ADVISOR_AGY2_EXE || process.env.DSH_ADVISOR_AGY2_CLI || this._toolchain('agy2', 'agy.exe'); if (!fs.existsSync(exe)) throw new AdvisorError('CLI_NOT_INSTALLED', 'agy2 CLI is missing from the plugin-local toolchain'); const home = c.home; const antigravityBase = c.base_url.replace(/\/+$/, '').replace(/\/v1beta$/i, ''); const env = { USERPROFILE: home, HOME: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), TEMP: path.join(home, 'AppData', 'Local', 'Temp'), TMP: path.join(home, 'AppData', 'Local', 'Temp'), GEMINI_API_KEY: c.apiKey, GOOGLE_GEMINI_BASE_URL: antigravityBase, AGY_CLI_DISABLE_AUTO_UPDATE: 'true', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }; for (const d of [env.APPDATA, env.LOCALAPPDATA, env.TEMP, path.join(home, '.gemini', 'antigravity-cli')]) fs.mkdirSync(d, { recursive: true }); return new AntigravityOfficialAdapter({ antigravityExecutable: exe, model: null, writingModel: null, inheritEnv: false, env }); }
    if (cli === 'cc2') { const c = this.settings.configFor(cli); const exe = process.env.DSH_ADVISOR_CC2_CLI || process.env.DSH_ADVISOR_CC2_EXE || this._toolchain('cc2', process.platform === 'win32' ? 'claude.exe' : 'claude'); if (!fs.existsSync(exe)) throw new AdvisorError('CLI_NOT_INSTALLED', 'cc2 Claude Code CLI is missing from the plugin-local toolchain'); return new ClaudeCodeAdapter({ mode: 'custom-api3', command: exe, home: c.home, apiKey: c.apiKey, baseUrl: c.base_url, authMode: c.auth_mode || 'x-api-key', inheritEnv: false }); }
    if (cli === 'cc1') { const exe = process.env.DSH_ADVISOR_CC1_CLI || process.env.DSH_ADVISOR_CC1_EXE || 'claude'; return new ClaudeCodeAdapter({ mode: 'login', command: exe, inheritEnv: true, env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' } }); }
    throw new AdvisorError('INVALID_ARGUMENTS', 'only custom lanes codex2/agy2/cc2 and login cc1 use this runtime');
  }
  _adapter(cli) {
    if (this.adapterFactory) return this.adapterFactory(cli, this.settings);
    this._acquire(cli);
    return this._createAdapter(cli);
  }
  _session(sid) { let s = this.table.sessions.find(x => x && x.sessionId === sid); if (!s) { s = { sessionId: sid, cwd: null, createdAt: this.now(), updatedAt: this.now(), lanes: {} }; this.table.sessions.push(s); } return s; }
  _entryKind(cli, role) { const f = LANE_BY_ID[cli].family; return role === 'reply' ? f + '-reply' : (role === 'error' ? f + '-error' : f + '-info'); }
  _save() {
    if (this.disposed) return false;
    try { const sha = persistV2({ stateDir: this.stateDir, table: this.table, now: this.now(), expectedSha256: this._lastSha }); this._lastSha = sha; this.lastPersistError = null; return true; }
    catch (error) { if (error?.v2Replaced && error.targetSha256) this._lastSha = error.targetSha256; this.lastPersistError = { code: error?.code || 'STATE_WRITE_FAILED', message: String(error?.message || error).slice(0, 300) }; return false; }
  }
  _scheduleSave() {
    if (this.disposed || this._saveTimer) return;
    this._saveTimer = setTimeout(() => { this._saveTimer = null; if (!this.disposed) this._save(); }, 120);
    if (typeof this._saveTimer.unref === 'function') this._saveTimer.unref();
  }
  _clearSaveTimer() { if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; } }
  _saveNow() { this._clearSaveTimer(); return this._save(); }
  _recordFailure(cli, sid, { status = 'failed', code = 'LANE_FAILED', message = 'unknown error', nativeId = null, invocationId = null, startedAt = null } = {}) {
    try {
      const session = this._session(sid); const now = this.now(); const family = LANE_BY_ID[cli].family;
      const lane = session.lanes[cli] || { family, nativeId: null, model: null, entries: [], transcript: '' };
      const journal = new VisibleTurnJournal({ family, lane, maxChars: this.maxTranscriptChars });
      journal.closeRunningTools(status === 'cancelled' ? 'cancelled' : 'failed');
      lane.nativeId = lane.nativeId ?? nativeId ?? null;
      lane.status = status; lane.updatedAt = now;
      if (invocationId) journal.info('invocation ' + invocationId + (status === 'cancelled' ? ' cancelled' : ' failed'));
      journal.append(journal.kind(status === 'cancelled' ? 'warning' : 'error'), (status === 'cancelled' ? 'CANCELLED' : code) + ': ' + message);
      session.lanes[cli] = lane; session.updatedAt = now; return this._saveNow();
    } catch { return false; }
  }
  _composePrompt(cli, nativeId, existing, prompt) {
    const requestedMode = advisorModeForPrompt(prompt);
    const priorMode = existing?.promptMode === 'orc' ? 'orc' : 'advisor';
    const promptMode = requestedMode ?? (nativeId ? priorMode : 'advisor');
    const requiresConsensus = !nativeId || existing?.promptVersion !== ADVISOR_CONSENSUS_VERSION || existing?.promptMode !== promptMode;
    const actualPrompt = (cli === 'cc1' || cli === 'cc2')
      ? composeClaudeTurnPrompt({ threadId: nativeId, prompt, mode: promptMode, version: ADVISOR_CONSENSUS_VERSION, requiresConsensus })
      : composeTurnPrompt({ threadId: nativeId, prompt, mode: promptMode, requiresConsensus });
    return { actualPrompt, promptMode };
  }
  _returnSnapshot(r) { return { ok: r.status !== 'failed' && !r.persistError, invocation_id: r.invocationId, invocationId: r.invocationId, session_id: r.sid, sid: r.sid, cli: r.cli, family: LANE_BY_ID[r.cli].family, native_id: r.nativeId ?? null, thread_id: r.nativeId ?? null, status: r.status, command: r.command, final_output: r.output ?? null, output: r.output ?? null, usage: r.usage ?? null, persisted: r.status === 'running' ? null : !r.persistError, persist_error: r.persistError || null, ...(r.error ? { error: r.error } : {}), ...(r.status === 'running' ? {} : { finished_at: new Date(r.endedAt || this.now()).toISOString() }) }; }
  _start(cli, sid, { prompt, cwd, taskKind = 'advice', fresh = false, model = null, reasoningEffort = null, requireExisting = false } = {}) {
    if (this.disposed) throw new AdvisorError('EXIT_FROZEN', 'Advisor runtime is disposed');
    this._authorize(cli);
    if (this.exitFrozen) throw new AdvisorError('EXIT_FROZEN', 'application exit is frozen; new work is not admitted');
    if (this.active.has(cli) && this.active.get(cli).status === 'running') throw new AdvisorError('INVOCATION_RUNNING', cli + ' already has an active invocation');
    if (typeof prompt !== 'string' || !prompt.trim()) throw new AdvisorError('INVALID_ARGUMENTS', 'prompt must be non-empty');
    const existingSession = this.table.sessions.find(x => x && x.sessionId === sid);
    const existing = existingSession?.lanes?.[cli] || null;
    if (requireExisting && !(existing && existing.nativeId)) throw new AdvisorError('NO_ADVISOR_SESSION', 'there is no logical Advisor session to continue in this DSH session');
    const session = this._session(sid); if (cwd) session.cwd = cwd;
    const family = LANE_BY_ID[cli].family; const nativeId = fresh ? null : (existing?.nativeId ?? null);
    const { actualPrompt, promptMode } = this._composePrompt(cli, nativeId, existing, prompt);
    const now = this.now(); const invocationId = 'inv-' + crypto.randomUUID(); const mainTurn = typeof this.mainTurnFor === 'function' ? this.mainTurnFor(sid) : null;
    const lane = existing || { family, nativeId: null, model: null, entries: [], transcript: '' };
    const journal = new VisibleTurnJournal({ family, lane, maxChars: this.maxTranscriptChars, onChange: () => { session.updatedAt = this.now(); this._scheduleSave(); } });
    journal.operator(prompt); journal.info('invocation ' + invocationId + ' accepted');
    lane.status = 'running'; lane.updatedAt = now; session.lanes[cli] = lane; session.updatedAt = now;
    let adapter;
    try { adapter = this._adapter(cli); }
    catch (e) { this._recordFailure(cli, sid, { status: 'failed', code: e?.code || 'LANE_FAILED', message: redact(e), nativeId: existing?.nativeId ?? null, invocationId, startedAt: now }); throw e; }
    const r = { invocationId, sid, cli, family, command: cli === 'codex2' ? 'CONSULT' : (cli === 'agy2' ? 'ANTIGRAVITY_CONSULT' : 'CLAUDE_CONSULT'), status: 'running', nativeId, output: null, usage: null, error: null, startedAt: now, endedAt: null, controller: new AbortController(), adapter };
    if (advisorModeForPrompt(prompt) === 'orc') this._emitLifecycle({ type: 'escalation', sessionId: sid, provider: r.family, invocationId: r.invocationId, turn: mainTurn });
    this._emitLifecycle({ type: 'advisor-started', sessionId: sid, provider: r.family, invocationId: r.invocationId, turn: mainTurn });
    const onEvent = event => journal.handle(event);
    r.promise = (async () => {
      try {
        let res;
        if (cli === 'codex2') res = await adapter.runTurn({ threadId: nativeId, prompt: actualPrompt, cwd: session.cwd, onEvent, signal: r.controller.signal, ...(model ? { model } : {}), ...(reasoningEffort ? { reasoningEffort } : {}) });
        else if (cli === 'agy2') res = await adapter.runTurn({ conversationId: nativeId, prompt: actualPrompt, cwd: session.cwd, onEvent, signal: r.controller.signal, taskKind });
        else res = await adapter.runTurn({ sessionId: nativeId, prompt: actualPrompt, cwd: session.cwd, onEvent, signal: r.controller.signal });
        if (r.controller && r.controller.signal.aborted) throw Object.assign(new Error('Advisor turn was cancelled'), { code: 'CANCELLED' });
        const newId = res.threadId ?? res.conversationId ?? res.nativeId; r.nativeId = newId; r.output = res.output; r.usage = res.usage ?? null; r.status = 'succeeded'; r.endedAt = this.now();
        journal.complete(r.output, { usage: r.usage, model: res.model ?? lane.model ?? null, durationSeconds: res.durationSeconds ?? null });
        lane.nativeId = newId; lane.model = res.model ?? lane.model ?? null; lane.status = 'succeeded'; lane.updatedAt = r.endedAt; lane.promptVersion = ADVISOR_CONSENSUS_VERSION; lane.promptMode = promptMode; lane.firstTurnInjected = true;
        session.lanes[cli] = lane; session.updatedAt = r.endedAt;
        if (!this._saveNow()) r.persistError = this.lastPersistError || { code: 'STATE_WRITE_FAILED', message: 'failed to persist session state' };
        if (cli === 'cc1' && this.claudeQuota) { try { await this.claudeQuota.refresh(); } catch {} }
      } catch (e) {
        const cancelled = Boolean(r.controller && r.controller.signal.aborted);
        r.status = cancelled ? 'cancelled' : 'failed'; r.endedAt = this.now();
        r.error = { code: cancelled ? 'CANCELLED' : (e?.code || 'LANE_FAILED'), message: redact(e) };
        if (!this._recordFailure(cli, sid, { status: r.status, code: r.error.code, message: r.error.message, nativeId: r.nativeId, invocationId: r.invocationId, startedAt: r.startedAt })) r.persistError = this.lastPersistError || { code: 'STATE_WRITE_FAILED', message: 'failed to persist session state' };
      } finally {
        r.controller = null;
        try { if (typeof adapter.disposeAsync === 'function') await adapter.disposeAsync(); else adapter.dispose?.(); } catch (e) { r.reapError = redact(e); this.reapErrors.push({ cli, invocationId: r.invocationId, error: r.reapError }); if (this.reapErrors.length > 2000) this.reapErrors.shift(); }
        r.adapter = null;
        this._emitLifecycle({ type: 'advisor-finished', sessionId: sid, provider: r.family, invocationId: r.invocationId, status: r.status, finalOutput: r.status === 'succeeded' ? r.output : null });
      }
      return r;
    })();
    this.active.set(cli, r); this._invocations ??= new Map(); this._invocations.set(r.invocationId, r); if (this._invocations.size > 200) { for (const [id, rec] of this._invocations) { if (this._invocations.size <= 200) break; if (rec.status !== 'running') this._invocations.delete(id); } }
    this.pendingInvocations.add(r.promise); r.promise.finally(() => { this.pendingInvocations.delete(r.promise); }).catch(() => {}); return r;
  }
  consult(cli, sid, opts) { if (!['cc1', 'cc2'].includes(cli)) throw new AdvisorError('INVALID_ARGUMENTS', 'Claude consult requires cli cc1 or cc2'); const r = this._start(cli, sid, opts); return r.promise.then(() => this._returnSnapshot(r)); }
  antigravityConsult(cli, sid, opts) { if (cli !== 'agy2') throw new AdvisorError('INVALID_ARGUMENTS', 'this runtime handles agy2 only'); const r = this._start(cli, sid, opts); return r.promise.then(() => this._returnSnapshot(r)); }
  codexConsult(cli, sid, opts) { if (cli !== 'codex2') throw new AdvisorError('INVALID_ARGUMENTS', 'this runtime handles codex2 only'); const r = this._start(cli, sid, opts); return { ok: true, accepted: true, invocation_id: r.invocationId, invocationId: r.invocationId, session_id: sid, cli, status: 'running' }; }
  _owned(sid, id) { const r = this._invocations?.get(id); if (!r || r.sid !== sid) return null; return r; }
  get(sid, id) { const r = this._owned(sid, id); if (!r) throw new AdvisorError('INVOCATION_NOT_FOUND', 'Advisor invocation not found for this DSH session'); return this._returnSnapshot(r); }
  async wait(sid, id, timeoutMs = 30000) { const r = this._owned(sid, id); if (!r) throw new AdvisorError('INVOCATION_NOT_FOUND', 'Advisor invocation not found for this DSH session'); if (r.status === 'running') await Promise.race([r.promise, sleep(Math.max(0, timeoutMs))]); return this._returnSnapshot(r); }
  cancel(sid, id) { const r = this._owned(sid, id); if (!r) throw new AdvisorError('INVOCATION_NOT_FOUND', 'Advisor invocation not found for this DSH session'); if (r.status === 'running') { try { r.controller?.abort(); } catch {} return { ok: true, invocation_id: id, cli: r.cli, status: 'cancelling' }; } return { ok: true, invocation_id: id, cli: r.cli, status: r.status }; }
  has(sid, id) { return Boolean(this._owned(sid, id)); }
  freeze(frozen) { this.exitFrozen = Boolean(frozen); return { ok: true }; }
  abortSession(sid) { let count = 0; for (const r of this.active.values()) if (r && r.sid === sid && r.status === 'running') { try { r.controller?.abort(); count += 1; } catch {} } return count; }
  lanes(extra = {}) { return LANES.map(l => { const runtime = this.settings.runtimeStatus(l.id, extra[l.id] || {}); const legacy = l.id === 'codex1' || l.id === 'agy1' ? this.legacyStatus?.(l.id) || {} : {}; const enabled = this.settings.enabled(l.id); const status = l.id === 'codex1' || l.id === 'agy1' ? legacy.state || (enabled ? 'ready' : 'disabled') : runtime.state; return { ...publicLane(l), label: l.advisor, enabled, status, reason: legacy.reason || runtime.reason || null, quotaKey: l.quotaKey, has_quota: Boolean(l.quotaKey), capabilities: { quota: Boolean(l.quotaKey), stream: true, resume: true, interject: l.id === 'codex1', sync: l.family === 'antigravity' || l.family === 'claude' }, desiredRevision: runtime.desiredRevision, appliedRevision: runtime.appliedRevision, configApplyState: runtime.configApplyState, lastApplyError: runtime.lastApplyError }; }); }
  activeCounts() { const c = {}; for (const r of this.active.values()) if (r.status === 'running') c[r.cli] = (c[r.cli] || 0) + 1; return c; }
  async _waitBounded(promises) {
    let timer = null;
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve('timeout'), this.exitWaitMs); if (typeof timer.unref === 'function') timer.unref(); });
    try { return await Promise.race([Promise.allSettled(promises).then(() => 'settled'), timeout]); } finally { if (timer) clearTimeout(timer); }
  }
  _reapFailureErrors(tracked) {
    const seen = new Set(); const errors = [];
    for (const item of this.reapErrors) { const key = item.invocationId || (item.cli + ':' + item.error); if (seen.has(key)) continue; seen.add(key); errors.push(item.cli + ': ' + item.error); }
    for (const r of tracked) if (r.reapError) { const key = r.invocationId; if (seen.has(key)) continue; seen.add(key); errors.push(r.cli + ': ' + r.reapError); }
    return errors;
  }
  async shutdownForExit(reason = 'graceful-exit') {
    this.exitFrozen = true;
    const tracked = [...this.active.values()];
    for (const r of tracked) if (r.status === 'running') { try { r.controller?.abort(); } catch {} }
    const waited = await this._waitBounded([...this.pendingInvocations]);
    const remaining = tracked.filter(r => r.status === 'running');
    const errors = [
      ...(waited === 'timeout' ? ['reap timeout after ' + this.exitWaitMs + 'ms'] : []),
      ...remaining.map(r => r.cli + ': still running'),
      ...this._reapFailureErrors(tracked),
    ];
    return { ok: errors.length === 0, errors, active: this.activeCounts(), reason };
  }
  dispose() { this.disposed = true; this.exitFrozen = true; this._clearSaveTimer(); for (const r of this.active.values()) if (r.status === 'running') { try { r.controller?.abort(); } catch {} } for (const a of this.adapters.values()) { try { a.dispose?.(); } catch {} } this.adapters.clear(); }
  async disposeAsync() {
    this.disposed = true; this.exitFrozen = true; this._clearSaveTimer();
    const tracked = [...this.active.values()];
    for (const r of tracked) if (r.status === 'running') { try { r.controller?.abort(); } catch {} }
    const waited = await this._waitBounded([...this.pendingInvocations]);
    for (const a of this.adapters.values()) { try { await a.disposeAsync?.(); } catch {} } this.adapters.clear();
    const errors = [
      ...(waited === 'timeout' ? ['reap timeout after ' + this.exitWaitMs + 'ms'] : []),
      ...tracked.filter(r => r.status === 'running').map(r => r.cli + ': still running'),
      ...this._reapFailureErrors(tracked),
    ];
    return { ok: errors.length === 0, errors };
  }
}
