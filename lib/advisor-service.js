import { randomUUID } from 'node:crypto';
import { AdvisorError, FINITE_COMMANDS } from './contract.js';
import { composeTurnPrompt, advisorModeForPrompt, ADVISOR_CONSENSUS_VERSION } from './prompts.js';
import { TerminalLeaseController } from './terminal-leases.js';
import { JsonSessionStore } from './state-store.js';

const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_MAX_TRANSCRIPT_CHARS = 200000;
const DEFAULT_MAX_SNAPSHOT_CHARS = 160000;

function clampText(text, maxChars) { return text.length > maxChars ? text.slice(text.length - maxChars) : text; }
function redactVisible(text) { return String(text ?? '').replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').replace(/\b(Authorization\s*[:=]\s*Bearer\s+)[^\s'\"`]+/gi, '$1[redacted]'); }
function safeMessage(error) { return redactVisible(error?.message || error || 'unknown error').slice(0, 1000); }
function oneLineExcerpt(text, max = 180) { const clean = redactVisible(text).replace(/\s+/g, ' ').trim(); return clean.length > max ? clean.slice(0, max) + '…' : clean; }
function formatUsage(usage) {
  if (!usage || typeof usage !== 'object') return '用量不可用';
  const inTok = usage.input_tokens ?? '?'; const cached = usage.cached_input_tokens ?? '?'; const out = usage.output_tokens ?? '?';
  return `输入=${inTok} 缓存=${cached} 输出=${out}`;
}
function formatAntigravityUsage(usage) {
  if (!usage || typeof usage !== 'object') return '用量不可用';
  const input = usage.input_tokens ?? '?'; const output = usage.output_tokens ?? '?'; const thinking = usage.thinking_tokens ?? '?'; const cache = usage.cache_read_tokens ?? '?'; const total = usage.total_tokens ?? '?';
  return `输入=${input} 输出=${output} 思考=${thinking} 缓存读取=${cache} 总计=${total}`;
}
const VISIBLE_TOOL_KINDS = new Set(['command_execution', 'file_change', 'mcp_tool_call', 'web_search']);
const ENTRY_LABELS = Object.freeze({
  operator: 'Operator·输入', 'operator-interject': 'Operator·插话', 'advisor-consult': 'Advisor·咨询', 'advisor-continue': 'Advisor·续聊', 'advisor-info': 'Advisor·信息',
  'advisor-warning': 'Advisor·已取消', 'advisor-error': 'Advisor·失败', 'codex-info': 'Codex·信息', 'codex-thinking': 'Codex·思考',
  'codex-tool': 'Codex·工具调用', 'codex-reply': 'Codex·正式回复', 'codex-error': 'Codex·错误',
  'antigravity-consult': 'AGY·咨询', 'antigravity-continue': 'AGY·续聊', 'antigravity-info': 'AGY·信息',
  'antigravity-thinking': 'AGY·思考', 'antigravity-tool': 'AGY·工具调用', 'antigravity-reply': 'AGY·正式回复',
  'antigravity-warning': 'AGY·已取消', 'antigravity-error': 'AGY·失败',
});
const ENTRY_KINDS = new Set(Object.keys(ENTRY_LABELS));
function makeEntry(kind, text, extra = {}) {
  return { kind, label: ENTRY_LABELS[kind] || ENTRY_LABELS['codex-info'], text: String(text ?? '').replace(/\r\n/g, '\n').trimEnd(), ...extra };
}
function visibleInput(text) { return redactVisible(text).replace(/\r\n/g, '\n').trim(); }
function visibleKind(item) { return item && typeof item === 'object' && VISIBLE_TOOL_KINDS.has(item.type) ? item.type : null; }
function toolLabel(item) {
  const kind = visibleKind(item);
  if (kind === 'command_execution') return '执行命令';
  if (kind === 'file_change') return '修改文件';
  if (kind === 'mcp_tool_call') { const name = [item.server, item.tool].filter(x => typeof x === 'string' && x.length > 0).join('/'); return name ? `调用 ${oneLineExcerpt(name, 80)}` : '调用原生工具'; }
  if (kind === 'web_search') return '网络搜索';
  return null;
}
function formatToolStartedEntry(item) {
  const kind = visibleKind(item); if (!kind) return null;
  const label = toolLabel(item);
  if (kind === 'command_execution') { const cmd = typeof item.command === 'string' ? oneLineExcerpt(item.command, 180) : ''; return makeEntry('codex-tool', `开始${label}${cmd ? '：' + cmd : ''}`, { state: 'running' }); }
  if (kind === 'web_search') { const query = typeof item.query === 'string' ? oneLineExcerpt(item.query, 120) : ''; return makeEntry('codex-tool', `开始${label}${query ? '：' + query : ''}`, { state: 'running' }); }
  return makeEntry('codex-tool', `开始${label}`, { state: 'running' });
}
function formatToolCompletedEntries(item) {
  const kind = visibleKind(item); if (!kind) return [];
  const failed = item.status === 'failed';
  const status = failed ? '失败' : (item.status === 'completed' || item.status === 'succeeded' ? '完成' : '结束');
  const label = toolLabel(item); let line = `${label}${status}`;
  if (kind === 'command_execution') { const code = item.exit_code === null || item.exit_code === undefined ? '未知' : item.exit_code; line += ` · 退出码=${code}`; if (typeof code === 'number' && code !== 0) failed; }
  const entries = [makeEntry('codex-tool', line, { state: failed ? 'failed' : 'done' })];
  if (kind === 'command_execution' && typeof item.aggregated_output === 'string' && item.aggregated_output.trim().length > 0) {
    const output = redactVisible(item.aggregated_output.trim()); const tail = output.length > 2000 ? output.slice(-2000) : output;
    entries.push(makeEntry('codex-tool', `可见输出${output.length > 2000 ? '（尾部节选）' : ''}：\n${tail}`, { state: 'output' }));
  }
  return entries;
}

/** Normalize pre-dev.5 plain transcript caches into typed visible entries; hidden reasoning is never reconstructed. */
export function parseLegacyTranscript(transcript) {
  const entries = []; let buffer = [];
  const flush = () => { const text = buffer.join('\n').trim(); buffer = []; if (text) entries.push(makeEntry('codex-reply', text, { legacy: true })); };
  const push = (kind, text, extra = {}) => { flush(); entries.push(makeEntry(kind, text, { legacy: true, ...extra })); };
  for (const line of String(transcript ?? '').split(/\r?\n/)) {
    const trimmed = line.trim(); let match;
    if (!trimmed) { if (buffer.length > 0) buffer.push(''); continue; }
    if ((match = /^\[Advisor (?:ASK|咨询)\s*#([^\]]+)\]$/i.exec(trimmed))) { push('advisor-consult', `#${match[1]} 已受理`); continue; }
    if ((match = /^\[Advisor (?:CONTINUE|续聊)\s*#([^\]]+)\]$/i.exec(trimmed))) { push('advisor-continue', `#${match[1]} 已受理`); continue; }
    if ((match = /^\[(?:codex|Codex)\]\s*(?:native thread|原生线程)\s+(.+)$/i.exec(trimmed))) { push('codex-info', `原生线程 ${match[1]}`); continue; }
    if (/^\[(?:codex|Codex)\]\s*(?:turn started|回合开始.*)$/i.test(trimmed)) { push('codex-info', '回合开始，等待可见事件…', { historical: true }); continue; }
    if ((match = /^\[(?:codex|Codex)\]\s*(?:turn completed|回合完成)\s*\|\s*(.+)$/i.exec(trimmed))) { push('codex-info', `回合完成 | ${match[1].replace(/^input=/i, '输入=').replace(/ cached=/i, ' 缓存=').replace(/ output=/i, ' 输出=')}`); continue; }
    if (/^\[Advisor (?:cancelled|已取消)\]/i.test(trimmed)) { push('advisor-warning', '本轮已取消。'); continue; }
    if ((match = /^\[Advisor (?:failed|失败)\]\s*(.*)$/i.exec(trimmed))) { push('advisor-error', match[1] || '未知错误'); continue; }
    if ((match = /^\[(?:codex error|Codex 错误)\]\s*(.*)$/i.exec(trimmed))) { push('codex-error', match[1] || '未知错误'); continue; }
    if ((match = /^\[Codex 原生工具\]\s*(.*)$/i.exec(trimmed))) { const text = match[1]; push('codex-tool', text, { state: /^开始/.test(text) ? 'running' : (/^可见输出/.test(text) ? 'output' : (/失败/.test(text) ? 'failed' : 'done')) }); continue; }
    buffer.push(line.replace(/\s+$/, ''));
  }
  flush(); return entries;
}

export function isEscalationPrompt(prompt) { return advisorModeForPrompt(prompt) === 'orc'; }

export class AdvisorService {
  constructor({ adapter, antigravityAdapter = null, leaseTtlMs = 15000, now = () => Date.now(), idFactory = () => randomUUID(), stateStore, leaseController, maxTranscriptChars = DEFAULT_MAX_TRANSCRIPT_CHARS, maxSnapshotChars = DEFAULT_MAX_SNAPSHOT_CHARS, onTurnFinished = null, onReplyDelivered = null, journalFlushMs = 120, slots = null, mainTurnFor = null } = {}) {
    if (!adapter || typeof adapter.runTurn !== 'function') throw new AdvisorError('INVALID_CONFIG', 'AdvisorService requires a Codex adapter');
    if (antigravityAdapter !== null && antigravityAdapter !== undefined && typeof antigravityAdapter.runTurn !== 'function') throw new AdvisorError('INVALID_CONFIG', 'antigravityAdapter must expose runTurn');
    this.adapter = adapter;
    this.antigravityAdapter = antigravityAdapter ?? null;
    this.now = now;
    this.idFactory = idFactory;
    this.stateStore = stateStore ?? new JsonSessionStore(null);
    this.leases = leaseController ?? new TerminalLeaseController({ now, leaseTtlMs });
    this.maxTranscriptChars = maxTranscriptChars;
    this.maxSnapshotChars = maxSnapshotChars;
    this.onTurnFinished = typeof onTurnFinished === 'function' ? onTurnFinished : null;
    this.onReplyDelivered = typeof onReplyDelivered === 'function' ? onReplyDelivered : null;
    this.slots = slots; this.mainTurnFor = typeof mainTurnFor === 'function' ? mainTurnFor : () => 1; this.lastPersistError = null;
    this.lifecycleListeners = new Set();
    this.journalFlushMs = Number.isFinite(journalFlushMs) && journalFlushMs >= 0 ? journalFlushMs : 120;
    this._persistTimer = null; this._journalDirty = false;
    this.sessions = new Map();
    this.invocations = new Map();
    this._load();
  }

  subscribeLifecycle(listener) { if (typeof listener !== 'function') return () => {}; this.lifecycleListeners.add(listener); return () => this.lifecycleListeners.delete(listener); }
  _emitLifecycle(event) { for (const listener of [...this.lifecycleListeners]) { try { listener(event); } catch {} } }

  _load() {
    const data = this.stateStore.load();
    let hadRunningState = false;
    for (const raw of data.sessions) {
      if (raw && (raw.lastStatus === 'running' || raw.currentInvocationId || raw.antigravity?.running === true || raw.antigravity?.status === 'running')) hadRunningState = true;
      if (!raw || typeof raw.sessionId !== 'string' || raw.sessionId.length === 0 || this.sessions.has(raw.sessionId)) continue;
      const thread = typeof raw.codexThreadId === 'string' && THREAD_ID.test(raw.codexThreadId) ? raw.codexThreadId : null;
      const storedTranscript = typeof raw.transcript === 'string' ? raw.transcript : '';
      let entries = null;
      if (Array.isArray(raw.entries) && raw.entries.length > 0) {
        entries = raw.entries.filter(e => e && ENTRY_KINDS.has(e.kind) && typeof e.text === 'string').map(e => {
          const clean = makeEntry(e.kind, e.text); if (typeof e.state === 'string') clean.state = e.state; if (e.legacy === true) clean.legacy = true; if (e.historical === true) clean.historical = true; return clean;
        });
      } else if (storedTranscript.trim().length > 0) entries = parseLegacyTranscript(storedTranscript);
      const session = {
        sessionId: raw.sessionId, codexThreadId: thread, codexModel: typeof raw.codexModel === 'string' && raw.codexModel.length > 0 ? raw.codexModel : null, codexReasoningEffort: typeof raw.codexReasoningEffort === 'string' && raw.codexReasoningEffort.length > 0 ? raw.codexReasoningEffort : null, firstTurnInjected: thread !== null, codexPromptVersion: typeof raw.codexPromptVersion === 'string' ? raw.codexPromptVersion : null, codexPromptMode: raw.codexPromptMode === 'orc' || raw.codexPromptMode === 'advisor' ? raw.codexPromptMode : null, cwd: typeof raw.cwd === 'string' && raw.cwd.length > 0 ? raw.cwd : null,
        transcript: '', entries: [], currentInvocationId: null, lastInvocationId: null, lastStatus: raw.lastStatus === 'failed' || raw.lastStatus === 'cancelled' ? raw.lastStatus : 'idle', createdAt: Number(raw.createdAt) || this.now(), updatedAt: Number(raw.updatedAt) || this.now(),
        agySessionId: null, agyModel: null, agyPromptVersion: null, agyPromptMode: null, agyTranscript: '', agyEntries: [], agyStatus: 'idle', agyUsage: null, agyUpdatedAt: null, agyActive: null,
      };
      if (entries && entries.length > 0) { session.entries = entries; this._trimEntries(session); session.transcript = this._renderTranscript(session.entries); }
      else if (storedTranscript.length > 0) session.transcript = clampText(storedTranscript, this.maxTranscriptChars);
      const storedAgy = raw.antigravity && typeof raw.antigravity === 'object' ? raw.antigravity : null;
      if (storedAgy) {
        if (typeof storedAgy.conversationId === 'string' && THREAD_ID.test(storedAgy.conversationId)) session.agySessionId = storedAgy.conversationId;
        if (typeof storedAgy.model === 'string' && storedAgy.model.length > 0) session.agyModel = storedAgy.model; session.agyPromptVersion = typeof storedAgy.promptVersion === 'string' ? storedAgy.promptVersion : null; session.agyPromptMode = storedAgy.promptMode === 'orc' || storedAgy.promptMode === 'advisor' ? storedAgy.promptMode : null;
        session.agyStatus = storedAgy.status === 'failed' || storedAgy.status === 'cancelled' ? storedAgy.status : 'idle';
        if (Array.isArray(storedAgy.entries) && storedAgy.entries.length > 0) session.agyEntries = storedAgy.entries.filter(e => e && ENTRY_KINDS.has(e.kind) && typeof e.text === 'string').map(e => { const clean = makeEntry(e.kind, e.text); if (typeof e.state === 'string') clean.state = e.state; return clean; });
        else if (typeof storedAgy.transcript === 'string' && storedAgy.transcript.length > 0) session.agyTranscript = clampText(storedAgy.transcript, this.maxTranscriptChars);
        if (session.agyEntries.length > 0) { this._trimAgyEntries(session); session.agyTranscript = this._renderTranscript(session.agyEntries); }
        if (storedAgy.usage && typeof storedAgy.usage === 'object') session.agyUsage = storedAgy.usage;
        session.agyUpdatedAt = Number(storedAgy.updatedAt) || null;
      }
      this.sessions.set(raw.sessionId, session);
    }
    // A newly constructed service has no live CLI children from a prior process. Normalize stale running flags on disk.
    if (hadRunningState) this._persist();
  }

  /** Throttled local-session journal flush. UI readers rebuild output from this file, never from CLI process handles. */
  _persistSoon() {
    this._journalDirty = true;
    if (this._persistTimer) return;
    this._persistTimer = setTimeout(() => { this._persistTimer = null; if (this._journalDirty) this._persist(); }, this.journalFlushMs);
    if (typeof this._persistTimer.unref === 'function') this._persistTimer.unref();
  }

  flushJournal() { this._persist(); return this.displaySnapshot(); }

  reloadFromStore() { this.sessions.clear(); this._load(); }

  _persist() {
    this._journalDirty = false;
    if (this._persistTimer) { clearTimeout(this._persistTimer); this._persistTimer = null; }
    try {
      const result = this.stateStore.save({
        version: 1, savedAt: this.now(),
        sessions: [...this.sessions.values()].filter(s => s.codexThreadId || s.transcript.length > 0 || s.agySessionId || s.agyTranscript.length > 0).map(s => ({
          sessionId: s.sessionId, codexThreadId: s.codexThreadId, codexModel: s.codexModel ?? null, codexReasoningEffort: s.codexReasoningEffort ?? null, firstTurnInjected: s.firstTurnInjected, codexPromptVersion: s.codexPromptVersion ?? null, codexPromptMode: s.codexPromptMode ?? null, cwd: s.cwd ?? null, transcript: s.transcript, entries: s.entries, createdAt: s.createdAt, updatedAt: s.updatedAt,
          lastStatus: s.lastStatus, currentInvocationId: s.currentInvocationId, lastInvocationId: s.lastInvocationId,
          antigravity: s.agySessionId || s.agyTranscript.length > 0 || s.agyActive ? { conversationId: s.agySessionId, model: s.agyModel, promptVersion: s.agyPromptVersion ?? null, promptMode: s.agyPromptMode ?? null, transcript: s.agyTranscript, entries: s.agyEntries, usage: s.agyUsage, updatedAt: s.agyUpdatedAt, status: s.agyStatus, running: Boolean(s.agyActive), invocationId: s.agyActive?.id ?? null } : null,
        })),
      });
      if (result && result.saved === false) { this.lastPersistError = result.error || { code: 'STATE_WRITE_FAILED', message: 'failed to persist session state' }; return false; }
      this.lastPersistError = null; return true;
    } catch (error) { this.lastPersistError = { code: error?.code || 'STATE_WRITE_FAILED', message: safeMessage(error) }; return false; }
  }

  _ensureSession(sessionId) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) throw new AdvisorError('NO_AGENT_SESSION', 'a DSH Agent session is required');
    let session = this.sessions.get(sessionId);
    if (!session) {
      const now = this.now();
      session = { sessionId, codexThreadId: null, codexModel: null, codexReasoningEffort: null, firstTurnInjected: false, codexPromptVersion: null, codexPromptMode: null, cwd: null, transcript: '', entries: [], currentInvocationId: null, lastInvocationId: null, lastStatus: 'idle', createdAt: now, updatedAt: now, agySessionId: null, agyModel: null, agyPromptVersion: null, agyPromptMode: null, agyTranscript: '', agyEntries: [], agyStatus: 'idle', agyUsage: null, agyUpdatedAt: null, agyActive: null };
      this.sessions.set(sessionId, session);
    }
    return session;
  }

  _entryCost(entry) { return entry.label.length + entry.text.length + 4; }
  _trimEntries(session) {
    let total = session.entries.reduce((sum, entry) => sum + this._entryCost(entry), 0);
    while (session.entries.length > 1 && total > this.maxTranscriptChars) { const removed = session.entries.shift(); total -= this._entryCost(removed); }
    if (session.entries.length === 1 && total > this.maxTranscriptChars) { const only = session.entries[0]; only.text = clampText(only.text, Math.max(0, this.maxTranscriptChars - only.label.length - 4)); }
  }
  _renderTranscript(entries) { return entries.map(entry => `[${entry.label}] ${entry.text}\n`).join(''); }
  _record(session, kind, text, extra = {}) {
    const entry = makeEntry(kind, text, extra); if (!entry.text) return null;
    session.entries.push(entry); this._trimEntries(session); session.transcript = this._renderTranscript(session.entries); session.updatedAt = this.now(); this._persistSoon(); return entry;
  }
  _visibleEntries(session) {
    const out = []; let used = 0; const limit = this.maxSnapshotChars;
    for (let i = session.entries.length - 1; i >= 0; i--) {
      const entry = session.entries[i]; let text = entry.text; const overhead = entry.label.length + 4;
      if (used + overhead + text.length > limit) {
        const room = limit - used - overhead; if (out.length === 0 && room > 0) { out.unshift({ ...entry, text: clampText(text, room) }); }
        break;
      }
      out.unshift({ ...entry }); used += overhead + text.length;
    }
    return out;
  }

  _trimAgyEntries(session) {
    let total = session.agyEntries.reduce((sum, entry) => sum + this._entryCost(entry), 0);
    while (session.agyEntries.length > 1 && total > this.maxTranscriptChars) { const removed = session.agyEntries.shift(); total -= this._entryCost(removed); }
    if (session.agyEntries.length === 1 && total > this.maxTranscriptChars) { const only = session.agyEntries[0]; only.text = clampText(only.text, Math.max(0, this.maxTranscriptChars - only.label.length - 4)); }
  }
  _recordAgy(session, kind, text, extra = {}) {
    const entry = makeEntry(kind, text, extra); if (!entry.text) return null;
    session.agyEntries.push(entry); this._trimAgyEntries(session); session.agyTranscript = this._renderTranscript(session.agyEntries); session.agyUpdatedAt = this.now(); this._persistSoon(); return entry;
  }
  _appendAgyDelta(session, delta) {
    if (typeof delta !== 'string' || delta.length === 0) return;
    let last = session.agyEntries[session.agyEntries.length - 1];
    if (!last || last.kind !== 'antigravity-reply' || last.state !== 'streaming') { last = { kind: 'antigravity-reply', label: ENTRY_LABELS['antigravity-reply'], text: '', state: 'streaming' }; session.agyEntries.push(last); }
    last.text += delta; this._trimAgyEntries(session); session.agyTranscript = this._renderTranscript(session.agyEntries); session.agyUpdatedAt = this.now(); this._persistSoon();
  }
  _finishAgyReply(session, output) {
    let last = session.agyEntries[session.agyEntries.length - 1];
    if (last && last.kind === 'antigravity-reply') { last.text = String(output ?? '').replace(/\r\n/g, '\n').trimEnd(); last.state = 'done'; }
    else { last = makeEntry('antigravity-reply', output, { state: 'done' }); if (last.text) session.agyEntries.push(last); }
    this._trimAgyEntries(session); session.agyTranscript = this._renderTranscript(session.agyEntries); session.agyUpdatedAt = this.now();
  }
  _visibleAgyEntries(session) {
    const out = []; let used = 0; const limit = this.maxSnapshotChars;
    for (let i = session.agyEntries.length - 1; i >= 0; i--) {
      const entry = session.agyEntries[i]; const overhead = entry.label.length + 4; const text = entry.text;
      if (used + overhead + text.length > limit) { const room = limit - used - overhead; if (out.length === 0 && room > 0) out.unshift({ ...entry, text: clampText(text, room) }); break; }
      out.unshift({ ...entry }); used += overhead + text.length;
    }
    return out;
  }

  _ownedInvocation(parentSessionId, invocationId) {
    const record = this.invocations.get(invocationId);
    if (!record) throw new AdvisorError('INVOCATION_NOT_FOUND', 'invocation not found');
    if (record.parentSessionId !== parentSessionId) throw new AdvisorError('INVOCATION_NOT_OWNED', 'invocation belongs to another DSH session');
    return record;
  }

  _snapshot(record) {
    return {
      ok: record.status !== 'failed' && !record.persistError, invocation_id: record.id, session_id: record.parentSessionId, command: record.command, kind: record.kind, status: record.status, persisted: record.status === 'running' ? null : !record.persistError, persist_error: record.persistError || null,
      thread_id: record.threadId, model: record.model ?? null, reasoning_effort: record.reasoningEffort ?? null, final_output: record.finalOutput, error: record.error, usage: record.usage, started_at: record.startedAt, ended_at: record.endedAt, request_id: record.requestId,
    };
  }

  _start(parentSessionId, kind, prompt, requestId, cwd, options = {}) {
    this.leases.sweep(this.now());
    const session = this._ensureSession(parentSessionId);
    if (typeof cwd === 'string' && cwd.length > 0) session.cwd = cwd;
    const effectiveCwd = session.cwd || undefined;
    if (session.currentInvocationId !== null) throw new AdvisorError('ADVISOR_BUSY', 'this DSH session already has a running Advisor turn');
    if (kind === 'CONTINUE' && !session.codexThreadId) throw new AdvisorError('NO_ADVISOR_SESSION', 'there is no logical Advisor session to continue in this DSH session');
    const fresh = kind === 'ASK' && options.fresh === true;
    const nativeThread = fresh ? null : session.codexThreadId;
    const selectedModel = options.model ?? (fresh ? undefined : session.codexModel) ?? this.adapter.config?.model ?? null;
    const selectedEffort = options.reasoningEffort ?? (fresh ? undefined : session.codexReasoningEffort) ?? this.adapter.config?.reasoningEffort ?? null;
    const requestedMode = advisorModeForPrompt(prompt); const priorMode = session.codexPromptMode === 'orc' ? 'orc' : 'advisor'; const promptMode = requestedMode ?? (nativeThread ? priorMode : 'advisor'); const requiresConsensus = !nativeThread || session.codexPromptVersion !== ADVISOR_CONSENSUS_VERSION || session.codexPromptMode !== promptMode; const actualPrompt = composeTurnPrompt({ threadId: nativeThread, prompt, mode: promptMode, requiresConsensus });
    const id = `inv-${this.idFactory()}`;
    const now = this.now();
    const record = {
      id, parentSessionId, kind, command: kind === 'ASK' ? FINITE_COMMANDS.codex_consult : FINITE_COMMANDS.codex_continue, status: 'running', requestId: requestId ?? null, persistError: null,
      threadId: nativeThread, model: selectedModel, reasoningEffort: selectedEffort, finalOutput: null, error: null, usage: null, startedAt: now, endedAt: null, controller: new AbortController(), outputLogged: false, thinkingLogged: false, promise: null,
    };
    this.invocations.set(id, record); session.currentInvocationId = id; session.lastInvocationId = id; session.lastStatus = 'running';
    const mainTurn = this.mainTurnFor(parentSessionId); const term = this.leases.onTurnStart(parentSessionId, now);
    if (isEscalationPrompt(prompt)) this._emitLifecycle({ type: 'escalation', sessionId: parentSessionId, provider: 'codex', invocationId: id, turn: mainTurn });
    this._emitLifecycle({ type: 'advisor-started', sessionId: parentSessionId, provider: 'codex', invocationId: id, turn: mainTurn });
    const short = id.replace(/^inv-/, '').slice(0, 8);
    const actionKind = record.command === FINITE_COMMANDS.codex_consult ? 'advisor-consult' : 'advisor-continue';
    // The visible journal records the Operator's original task (redacted for display only); the internal role/language wrapper is not shown as an Operator message.
    this._record(session, 'operator', visibleInput(prompt));
    this._record(session, actionKind, `#${short} 已受理，等待 Codex`);
    const onEvent = (event) => {
      if (!event || typeof event !== 'object') return;
      const itemType = event.item && typeof event.item === 'object' ? event.item.type : null;
      if ((event.type === 'item.started' || event.type === 'item.updated' || event.type === 'item.completed') && itemType === 'reasoning') {
        // Only the official visible stage marker is shown. Reasoning text/deltas are intentionally never copied into the journal.
        if (!record.thinkingLogged) { record.thinkingLogged = true; this._record(session, 'codex-thinking', '思考阶段（仅显示阶段状态，不展示隐藏推理内容）'); }
        return;
      }
      if (event.type === 'thread.started' && typeof event.thread_id === 'string') {
        if (session.codexThreadId === null || record.threadId === null) {
          session.codexThreadId = event.thread_id; record.threadId = event.thread_id; session.firstTurnInjected = true;
          if (selectedModel !== null) session.codexModel = selectedModel;
          if (selectedEffort !== null) session.codexReasoningEffort = selectedEffort;
        }
        this._record(session, 'codex-info', `原生线程 ${event.thread_id}`);
      } else if (event.type === 'turn.started') {
        this._record(session, 'codex-info', '回合开始，等待可见事件…');
        if (!record.thinkingLogged) { record.thinkingLogged = true; this._record(session, 'codex-thinking', '正在思考并等待首个可见事件…（仅显示阶段状态，不展示隐藏推理内容）'); }
      } else if (event.type === 'item.started') {
        const progress = formatToolStartedEntry(event.item); if (progress) this._record(session, progress.kind, progress.text, progress.state ? { state: progress.state } : {});
      } else if (event.type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') {
        record.outputLogged = true;
        this._record(session, 'codex-reply', event.item.text);
      } else if (event.type === 'item.completed') {
        for (const entry of formatToolCompletedEntries(event.item)) this._record(session, entry.kind, entry.text, entry.state ? { state: entry.state } : {});
      } else if (event.type === 'turn.completed') {
        this._record(session, 'codex-info', `回合完成 | ${formatUsage(event.usage)}`);
      } else if (event.type === 'error') {
        this._record(session, 'codex-error', safeMessage(event.message));
      }
    };
    const work = (async () => {
      try {
        if (this.slots && !Number.isInteger(mainTurn)) throw new AdvisorError('MAIN_TURN_UNKNOWN', 'the current DSH main turn is unknown (for example after a mid-turn hot reload); refusing to start a pooled CLI runtime');
        const call = adapter => adapter.runTurn({ threadId: nativeThread, prompt: actualPrompt, cwd: effectiveCwd, onEvent, signal: record.controller.signal, ...(selectedModel ? { model: selectedModel } : {}), ...(selectedEffort ? { reasoningEffort: selectedEffort } : {}) });
        const result = this.slots ? await this.slots.run(parentSessionId, 'codex', mainTurn, adapter => { record.adapter = adapter; return call(adapter); }) : await call(this.adapter);
        if (record.threadId === null) { session.codexThreadId = result.threadId; record.threadId = result.threadId; }
        if (record.threadId !== result.threadId) throw new AdvisorError('CODEX_THREAD_MISMATCH', 'Codex returned a different native thread id');
        record.threadId = result.threadId; session.codexPromptVersion = ADVISOR_CONSENSUS_VERSION; session.codexPromptMode = promptMode; if (typeof result.model === 'string') { record.model = result.model; session.codexModel = result.model; } if (typeof result.reasoning_effort === 'string') { record.reasoningEffort = result.reasoning_effort; session.codexReasoningEffort = result.reasoning_effort; }
        record.status = 'succeeded'; record.finalOutput = result.output; record.usage = result.usage ?? null; record.endedAt = this.now(); session.lastStatus = 'idle';
        if (!record.outputLogged) this._record(session, 'codex-reply', result.output);
      } catch (error) {
        const code = error?.code || 'CODEX_FAILED';
        record.status = code === 'CANCELLED' ? 'cancelled' : 'failed';
        record.error = { code, message: safeMessage(error) }; record.endedAt = this.now(); session.lastStatus = record.status;
        if (record.status === 'cancelled') this._record(session, 'advisor-warning', '本轮已取消。');
        else this._record(session, 'advisor-error', record.error.message);
      } finally {
        session.currentInvocationId = null; this.leases.onTurnFinish(parentSessionId, this.now());
        const saved = this._persist(); record.persistError = saved ? null : (this.lastPersistError || { code: 'STATE_WRITE_FAILED', message: 'failed to persist session state' });
        try { this.onTurnFinished?.({ provider: 'codex', sessionId: parentSessionId, invocationId: id, status: record.status }); } catch {}
        this._emitLifecycle({ type: 'advisor-finished', sessionId: parentSessionId, provider: 'codex', invocationId: id, status: record.status, finalOutput: record.status === 'succeeded' ? record.finalOutput : null });
      }
      return this._snapshot(record);
    })();
    record.promise = work;
    return { ok: true, invocation_id: id, session_id: parentSessionId, status: 'accepted', command: record.command, terminal: term, thread_id: record.threadId, model: record.model, reasoning_effort: record.reasoningEffort };
  }

  consult(parentSessionId, args, cwd) {
    if (args.taskKind !== 'advice') throw new AdvisorError('INVALID_TASK_KIND', 'only the advice task profile is enabled');
    return this._start(parentSessionId, 'ASK', args.prompt, args.requestId, cwd, { fresh: args.fresh === true, model: args.model, reasoningEffort: args.reasoningEffort });
  }

  continueSession(parentSessionId, args, cwd) { return this._start(parentSessionId, 'CONTINUE', args.prompt, args.requestId, cwd); }

  async wait(parentSessionId, invocationId, timeoutMs) {
    const record = this._ownedInvocation(parentSessionId, invocationId);
    if (record.status === 'running') {
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); if (typeof timer.unref === 'function') timer.unref(); });
      try { await Promise.race([record.promise, timeout]); } finally { clearTimeout(timer); }
    }
    const snapshot = this._snapshot(record); this._notifyReplyDelivered(record, 'codex'); return snapshot;
  }

  get(parentSessionId, invocationId) { const record = this._ownedInvocation(parentSessionId, invocationId); const snapshot = this._snapshot(record); this._notifyReplyDelivered(record, 'codex'); return snapshot; }

  cancel(parentSessionId, invocationId) {
    const record = this._ownedInvocation(parentSessionId, invocationId);
    if (record.status === 'running') record.controller.abort();
    return { ok: true, invocation_id: invocationId, status: record.status === 'running' ? 'cancelling' : record.status };
  }

  async interject(parentSessionId, invocationId, prompt, requestId) {
    const record = this._ownedInvocation(parentSessionId, invocationId);
    if (record.status !== 'running' || record.endedAt !== null) throw new AdvisorError('INVOCATION_NOT_RUNNING', 'only the currently running Advisor invocation owned by this DSH session can be interjected');
    if (record.controller.signal.aborted) throw new AdvisorError('INVOCATION_NOT_RUNNING', 'the Advisor invocation is already cancelling');
    const steeredAdapter = record.adapter ?? this.adapter; if (typeof steeredAdapter.steer !== 'function') throw new AdvisorError('INTERJECTION_UNSUPPORTED', 'the configured Codex Advisor transport does not support active-turn steering');
    if (!record.threadId) throw new AdvisorError('NO_ACTIVE_TURN', 'the Codex native thread id is not available yet');
    const result = await steeredAdapter.steer({ threadId: record.threadId, prompt, requestId });
    const session = this._ensureSession(parentSessionId);
    if (record.status !== 'running') throw new AdvisorError('INVOCATION_NOT_RUNNING', 'the Advisor invocation completed before the interjection was accepted');
    this._record(session, 'operator-interject', visibleInput(prompt)); this._persist();
    return { ok: true, session_id: parentSessionId, invocation_id: invocationId, thread_id: record.threadId, turn_id: result?.turnId ?? null, status: result?.status ?? 'accepted' };
  }

  cancelCurrent(parentSessionId, lane = null) {
    const session = this.sessions.get(parentSessionId);
    const wantCodex = lane === null || lane === undefined || lane === 'codex1';
    const wantAgy = lane === null || lane === undefined || lane === 'agy1';
    if (wantCodex && session?.currentInvocationId) return this.cancel(parentSessionId, session.currentInvocationId);
    if (wantAgy && session?.agyActive && session.agyActive.status === 'running') { try { session.agyActive.controller.abort(); } catch {} return { ok: true, status: 'cancelling', provider: 'antigravity', conversation_id: session.agySessionId ?? null }; }
    return { ok: true, status: 'idle' };
  }

  status(parentSessionId) {
    const now = this.now(); this.leases.sweep(now);
    const session = this.sessions.get(parentSessionId);
    return {
      ok: true, session_id: parentSessionId,
      logical: session ? { codex_thread_id: session.codexThreadId, codex_model: session.codexModel ?? null, codex_reasoning_effort: session.codexReasoningEffort ?? null, first_turn_injected: session.firstTurnInjected, consensus_version: session.codexPromptVersion ?? null, prompt_mode: session.codexPromptMode ?? null, last_status: session.lastStatus, current_invocation_id: session.currentInvocationId, last_invocation_id: session.lastInvocationId, cwd: session.cwd ?? null, transcript_chars: session.transcript.length, updated_at: session.updatedAt } : null,
      terminal: this.leases.snapshot(parentSessionId, now),
    };
  }

  history(parentSessionId, maxChars) {
    const session = this.sessions.get(parentSessionId); const transcript = session?.transcript ?? '';
    return { ok: true, session_id: parentSessionId, transcript: clampText(transcript, maxChars), length: Math.min(transcript.length, maxChars), total_chars: transcript.length };
  }

  usage(parentSessionId, invocationId) {
    const id = invocationId ?? this.sessions.get(parentSessionId)?.lastInvocationId;
    if (!id) return { ok: true, session_id: parentSessionId, available: false, reason: 'no invocation in this DSH session' };
    const record = this._ownedInvocation(parentSessionId, id);
    return { ok: true, session_id: parentSessionId, invocation_id: id, status: record.status, usage: record.usage, available: record.usage !== null };
  }

  acquireLease(sessionId, viewId) {
    const now = this.now(); this.leases.sweep(now); this._ensureSession(sessionId); const terminal = this.leases.acquire(sessionId, viewId, now); return { ok: true, ...terminal };
  }

  releaseLease(sessionId, viewId) {
    const now = this.now(); this.leases.sweep(now); const terminal = this.leases.release(sessionId, viewId, now); this._cleanupPlaceholder(sessionId); return { ok: true, ...terminal };
  }

  _cleanupPlaceholder(sessionId) {
    const s = this.sessions.get(sessionId);
    if (s && !s.codexThreadId && s.transcript.length === 0 && s.currentInvocationId === null && !s.agySessionId && s.agyTranscript.length === 0 && !s.agyActive && this.leases.getState(sessionId, this.now()) === 'absent') this.sessions.delete(sessionId);
  }

  sweep() { this.leases.sweep(this.now()); for (const sessionId of [...this.sessions.keys()]) this._cleanupPlaceholder(sessionId); }

  /** Fires once per successful Codex/Antigravity invocation only when its visible reply is actually returned into the calling DSH tool context. */
  _notifyReplyDelivered(record, provider) {
    if (!record || record.replyDelivered === true || record.status !== 'succeeded') return false;
    const output = provider === 'agy' ? record.output : record.finalOutput;
    if (typeof output !== 'string' || output.trim().length === 0) return false;
    record.replyDelivered = true;
    try { this.onReplyDelivered?.({ provider, sessionId: record.parentSessionId, invocationId: record.id }); } catch {}
    return true;
  }

  /** Agent-invoked read-only Clash view. */
  async clashNodes() {
    if (!this.clash || typeof this.clash.getGroup !== 'function') return { ok: false, node: null, all: [], error: 'Clash controller is not configured' };
    try { const group = await this.clash.getGroup(); return { ok: true, node: group.node, all: group.all, type: group.type ?? null }; }
    catch (error) { return { ok: false, node: null, all: [], error: String(error?.message || error || 'Clash controller unavailable').slice(0, 240) }; }
  }

  /** Agent explicitly selects exactly one returned node. No policy check, automatic retry, rotation, or fallback. */
  async clashSelect(node) {
    if (!this.clash || typeof this.clash.getGroup !== 'function' || typeof this.clash.select !== 'function') return { ok: false, node_before: null, node_after: null, error: 'Clash controller is not configured' };
    try {
      const before = await this.clash.getGroup();
      if (!Array.isArray(before.all) || !before.all.includes(node)) return { ok: false, node_before: before.node, node_after: before.node, all: before.all, error: 'Requested node is not in the current Clash selector list' };
      await this.clash.select(node);
      const after = await this.clash.getGroup();
      return after.node === node ? { ok: true, switched: before.node !== node, node_before: before.node, node_after: after.node, all: after.all } : { ok: false, switched: before.node !== after.node, node_before: before.node, node_after: after.node, all: after.all, error: 'Clash selection readback did not match the requested node' };
    } catch (error) { return { ok: false, node_before: null, node_after: null, error: String(error?.message || error || 'Clash node operation failed').slice(0, 240) }; }
  }

  async ipCheckNow() {
    const monitor = this.ipCheck;
    if (!monitor || typeof monitor.check !== 'function') return { ok: false, country: null, isUS: false, source: null, error: 'IP check monitor is not configured' };
    try { return await monitor.check(true); } catch { return { ok: false, country: null, isUS: false, source: null, error: 'IP check failed' }; }
  }

  async quotaSnapshot(provider) {
    const monitor = this.quota;
    if (!monitor || typeof monitor.refresh !== 'function') return { ok: false, provider, status: 'unavailable', available: false, plan: null, five_hour: { remaining_percent: null, resets_at: null }, weekly: { remaining_percent: null, resets_at: null }, error: 'quota monitor is not configured' };
    let snapshot; try { snapshot = typeof monitor.refreshProviders === 'function' ? await monitor.refreshProviders({ reason: 'operator-query', providers: [provider === 'agy' ? 'agy' : 'codex'] }) : await monitor.refresh({ reason: 'operator-query' }); } catch (error) { return { ok: false, provider, status: 'unavailable', available: false, plan: null, five_hour: { remaining_percent: null, resets_at: null }, weekly: { remaining_percent: null, resets_at: null }, error: 'quota refresh failed' }; }
    const value = snapshot?.providers?.[provider] || null;
    if (!value) return { ok: false, provider, status: 'unavailable', available: false, plan: null, five_hour: { remaining_percent: null, resets_at: null }, weekly: { remaining_percent: null, resets_at: null }, error: 'provider quota snapshot is unavailable' };
    return { ok: value.status === 'ok', provider, status: value.status === 'ok' ? 'ok' : 'unavailable', available: value.status === 'ok', plan: value.plan ?? null, five_hour: value.five_hour || { remaining_percent: null, resets_at: null }, weekly: value.weekly || { remaining_percent: null, resets_at: null }, fetched_at: value.fetched_at ?? snapshot.fetched_at ?? null, ...(value.status === 'ok' ? {} : { error: value.error || 'quota unavailable' }) };
  }

  async antigravityConsult(parentSessionId, args, cwd) {
    if (!this.antigravityAdapter) throw new AdvisorError('ANTIGRAVITY_UNAVAILABLE', 'official Antigravity adapter is not configured');
    this.leases.sweep(this.now()); const session = this._ensureSession(parentSessionId);
    if (typeof cwd === 'string' && cwd.length > 0) session.cwd = cwd;
    if (!session.cwd) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd; refusing to run Antigravity in the Host process directory');
    if (session.agyActive) throw new AdvisorError('ANTIGRAVITY_BUSY', 'this DSH session already has a running Antigravity Advisor turn');
    const id = `agy-${this.idFactory()}`; const now = this.now();
    const taskKind = args.taskKind ?? 'advice';
    const mainTurn = this.mainTurnFor(parentSessionId); const template = this.slots ? (this.slots.templateConfig('antigravity', parentSessionId) ?? this.antigravityAdapter.config) : this.antigravityAdapter.config;
    const configuredModel = taskKind === 'writing' ? (template?.writingModel ?? 'gemini-helium-xhigh') : (template?.model ?? 'gemini-4-hydrogen-xhigh');
    const record = { id, status: 'running', controller: new AbortController(), conversationId: session.agySessionId, output: '', usage: null, model: configuredModel, taskKind, startedAt: now };
    session.agyActive = record; session.agyStatus = 'running'; session.agyModel = record.model; session.agyUpdatedAt = now;
    if (isEscalationPrompt(args.prompt)) this._emitLifecycle({ type: 'escalation', sessionId: parentSessionId, provider: 'antigravity', invocationId: id, turn: mainTurn });
    this._emitLifecycle({ type: 'advisor-started', sessionId: parentSessionId, provider: 'antigravity', invocationId: id, turn: mainTurn });
    this._recordAgy(session, 'operator', visibleInput(args.prompt));
    this._recordAgy(session, session.agySessionId ? 'antigravity-continue' : 'antigravity-consult', `#${id.replace(/^agy-/, '').slice(0, 8)} 已受理，等待 Antigravity Advisor`);
    const onEvent = event => {
      if (!event || typeof event !== 'object') return;
      if (event.event === 'init') {
        if (typeof event.conversation_id === 'string' && THREAD_ID.test(event.conversation_id)) { record.conversationId = event.conversation_id; session.agySessionId = event.conversation_id; }
        if (event.init && typeof event.init.model === 'string') { record.model = event.init.model; session.agyModel = event.init.model; }
        const mode = event.init && typeof event.init.permission_mode === 'string' ? event.init.permission_mode : '未知';
        this._recordAgy(session, 'antigravity-info', `原生会话 ${record.conversationId ?? '待确认'} · 模型 ${record.model} · 权限模式 ${mode}${record.taskKind === 'writing' ? ' · 任务=writing' : ''}`);
      } else if (event.event === 'step_update' && event.step_update && typeof event.step_update === 'object') {
        const update = event.step_update;
        if (typeof update.conversation_id === 'string' && THREAD_ID.test(update.conversation_id)) { record.conversationId = update.conversation_id; session.agySessionId = update.conversation_id; }
        if (update.step_type === 'agent_response' && typeof update.text_delta === 'string' && update.text_delta.length > 0) this._appendAgyDelta(session, update.text_delta);
      } else if (event.event === 'result' && event.result && typeof event.result === 'object') { record.usage = event.result.usage && typeof event.result.usage === 'object' ? event.result.usage : record.usage; }
    };
    let resultObj = null; let thrown = null;
    try {
      if (this.slots && !Number.isInteger(mainTurn)) throw new AdvisorError('MAIN_TURN_UNKNOWN', 'the current DSH main turn is unknown (for example after a mid-turn hot reload); refusing to start a pooled Antigravity runtime');
      const requestedMode = advisorModeForPrompt(args.prompt); const priorMode = session.agyPromptMode === 'orc' ? 'orc' : 'advisor'; const promptMode = requestedMode ?? (record.conversationId ? priorMode : 'advisor'); const requiresConsensus = !record.conversationId || session.agyPromptVersion !== ADVISOR_CONSENSUS_VERSION || session.agyPromptMode !== promptMode; const actualPrompt = composeTurnPrompt({ threadId: record.conversationId, prompt: args.prompt, mode: promptMode, requiresConsensus }); const call = adapter => adapter.runTurn({ conversationId: record.conversationId, model: record.model, prompt: actualPrompt, cwd: session.cwd, onEvent, signal: record.controller.signal });
      const result = this.slots ? await this.slots.run(parentSessionId, 'antigravity', mainTurn, call) : await call(this.antigravityAdapter);
      session.agySessionId = result.conversationId; session.agyPromptVersion = ADVISOR_CONSENSUS_VERSION; session.agyPromptMode = promptMode; session.agyModel = result.model ?? session.agyModel; session.agyStatus = 'idle'; session.agyUsage = result.usage ?? null; session.agyUpdatedAt = this.now(); record.status = 'succeeded'; record.output = result.output; record.usage = result.usage ?? null;
      this._finishAgyReply(session, result.output);
      const duration = typeof result.durationSeconds === 'number' ? ` · 用时=${result.durationSeconds.toFixed(2)}秒` : '';
      this._recordAgy(session, 'antigravity-info', `回合完成 | 模型=${session.agyModel || '未知'}${duration} · ${formatAntigravityUsage(result.usage)}`);
      this._notifyReplyDelivered(record, 'agy');
      resultObj = { ok: true, session_id: parentSessionId, invocation_id: id, conversation_id: result.conversationId, model: session.agyModel, status: 'succeeded', output: result.output, usage: result.usage ?? null, duration_seconds: result.durationSeconds ?? null };
    } catch (error) {
      const code = error?.code || 'ANTIGRAVITY_FAILED'; record.status = code === 'CANCELLED' ? 'cancelled' : 'failed'; session.agyStatus = record.status; session.agyUpdatedAt = this.now();
      if (record.status === 'cancelled') this._recordAgy(session, 'antigravity-warning', '本轮已取消。');
      else this._recordAgy(session, 'antigravity-error', safeMessage(error));
      thrown = error;
    } finally {
      session.agyActive = null;
      const saved = this._persist();
      const persistError = saved ? null : (this.lastPersistError || { code: 'STATE_WRITE_FAILED', message: 'failed to persist session state' });
      record.persistError = persistError;
      if (resultObj) { resultObj.ok = !persistError; resultObj.persisted = !persistError; resultObj.persist_error = persistError; }
      if (thrown && persistError) { try { thrown.persistError = persistError; } catch {} }
      try { this.onTurnFinished?.({ provider: 'agy', sessionId: parentSessionId, invocationId: id, status: record.status }); } catch {}
      this._emitLifecycle({ type: 'advisor-finished', sessionId: parentSessionId, provider: 'antigravity', invocationId: id, status: record.status, finalOutput: record.status === 'succeeded' ? record.output : null });
    }
    if (thrown) throw thrown;
    return resultObj;
  }

  /** Read-only display projection built only from the local durable session journal. No CLI handles, leases, or live invocation objects are consulted. */
  displaySnapshot(sessionIdFilter) {
    const data = this.stateStore.load(); const sessions = []; const now = this.now();
    for (const raw of data.sessions) {
      if (!raw || typeof raw.sessionId !== 'string' || !raw.sessionId) continue; if (sessionIdFilter && raw.sessionId !== sessionIdFilter) continue;
      let entries = []; let transcript = typeof raw.transcript === 'string' ? clampText(raw.transcript, this.maxTranscriptChars) : '';
      if (Array.isArray(raw.entries) && raw.entries.length > 0) { entries = raw.entries.filter(e => e && ENTRY_KINDS.has(e.kind) && typeof e.text === 'string').map(e => { const clean = makeEntry(e.kind, e.text); if (typeof e.state === 'string') clean.state = e.state; if (e.legacy === true) clean.legacy = true; if (e.historical === true) clean.historical = true; return clean; }); transcript = this._renderTranscript(entries); }
      else if (transcript.trim().length > 0) entries = parseLegacyTranscript(transcript);
      const codexRunning = raw.lastStatus === 'running' && typeof raw.currentInvocationId === 'string';
      const storedAgy = raw.antigravity && typeof raw.antigravity === 'object' ? raw.antigravity : null; let agySession = null;
      if (storedAgy) {
        const running = storedAgy.running === true || storedAgy.status === 'running'; let agyEntries = []; let agyTranscript = typeof storedAgy.transcript === 'string' ? clampText(storedAgy.transcript, this.maxTranscriptChars) : '';
        if (Array.isArray(storedAgy.entries) && storedAgy.entries.length > 0) { agyEntries = storedAgy.entries.filter(e => e && ENTRY_KINDS.has(e.kind) && typeof e.text === 'string').map(e => { const clean = makeEntry(e.kind, e.text); if (e.state === 'streaming') clean.text = String(e.text).replace(/\r\n/g, '\n'); if (typeof e.state === 'string') clean.state = e.state; return clean; }); agyTranscript = this._renderTranscript(agyEntries); }
        else if (agyTranscript.trim().length > 0) agyEntries = parseLegacyTranscript(agyTranscript);
        if (storedAgy.conversationId || agyEntries.length > 0 || running) agySession = { session_id: typeof storedAgy.conversationId === 'string' ? storedAgy.conversationId : null, conversation_id: typeof storedAgy.conversationId === 'string' ? storedAgy.conversationId : null, model: typeof storedAgy.model === 'string' ? storedAgy.model : null, status: running ? 'running' : (typeof storedAgy.status === 'string' ? storedAgy.status : 'idle'), running, transcript: agyTranscript, entries: agyEntries, usage: storedAgy.usage && typeof storedAgy.usage === 'object' ? storedAgy.usage : null, updated_at: Number(storedAgy.updatedAt) || null };
      }
      sessions.push({ session_id: raw.sessionId, label: raw.codexThreadId ? 'Codex Advisor' : 'Advisor (waiting for first consultation)', thread_id: raw.codexThreadId ?? null, actual_model: 'Codex native Harness configuration', cwd: typeof raw.cwd === 'string' ? raw.cwd : null, status: codexRunning ? 'running' : (typeof raw.lastStatus === 'string' ? raw.lastStatus : 'idle'), current_invocation_id: codexRunning ? raw.currentInvocationId : null, transcript, entries, transcript_chars: transcript.length, updated_at: Number(raw.updatedAt) || now, agy_session: agySession });
    }
    return { ok: true, now, source: 'local-session-journal', sessions };
  }

  activeInvocationCounts() {
    let codex = 0; let antigravity = 0;
    for (const session of this.sessions.values()) { if (session.currentInvocationId) codex += 1; if (session.agyActive && session.agyActive.status === 'running') antigravity += 1; }
    return { codex, antigravity, total: codex + antigravity, active: codex + antigravity > 0 };
  }

  stateSnapshot(sessionIdFilter) {
    const now = this.now(); this.leases.sweep(now);
    const ids = sessionIdFilter ? [sessionIdFilter] : [...this.sessions.keys()];
    const sessions = [];
    for (const id of ids) {
      const s = this.sessions.get(id); const terminal = this.leases.snapshot(id, now);
      if (!s && terminal.state === 'absent') continue;
      sessions.push({
        session_id: id, label: s?.codexThreadId ? 'Codex Advisor' : 'Advisor (waiting for first consultation)', thread_id: s?.codexThreadId ?? null,
        actual_model: 'Codex native Harness configuration', cwd: s?.cwd ?? null, status: s?.lastStatus ?? 'idle', current_invocation_id: s?.currentInvocationId ?? null, terminal,
        transcript: clampText(s?.transcript ?? '', this.maxSnapshotChars), entries: s ? this._visibleEntries(s) : [], transcript_chars: s?.transcript.length ?? 0, updated_at: s?.updatedAt ?? now,
        agy_session: s && (s.agySessionId || s.agyActive) ? { session_id: s.agySessionId ?? null, conversation_id: s.agySessionId ?? null, model: s.agyModel ?? null, status: s.agyActive ? 'running' : (s.agyStatus ?? 'idle'), running: Boolean(s.agyActive), transcript: clampText(s.agyTranscript ?? '', this.maxSnapshotChars), entries: this._visibleAgyEntries(s), usage: s.agyUsage ?? null, updated_at: s.agyUpdatedAt ?? null } : null,
      });
    }
    return { ok: true, now, lease_ttl_ms: this.leases.leaseTtlMs, sessions };
  }

  /** Called only from DSH main-turn boundary. Natural end waits for idle/timeout; abort forces owned work. */
  endMainTurn(sessionId, turn, reason = 'turn-end') {
    if (!this.slots) return { accepted: false, reason: 'lifecycle-not-configured' };
    for (const r of this.invocations.values()) if (r.parentSessionId === sessionId && r.status === 'running' && (reason === 'aborted' || reason === 'cancelled' || reason === 'error')) { try { r.controller.abort(); } catch {} }
    if (reason === 'aborted' || reason === 'cancelled' || reason === 'error') { try { this.sessions.get(sessionId)?.agyActive?.controller?.abort(); } catch {} try { this.multi?.abortSession?.(sessionId); } catch {} }
    if (reason === 'aborted' || reason === 'cancelled' || reason === 'error') return this.slots.supervisor.abortTurn(sessionId, turn, reason);
    return this.slots.supervisor.endTurn(sessionId, turn, reason);
  }

  /** Graceful-exit path: abort owned work first, then await verified supervisor reaping. */
  async shutdownForExit(reason = 'graceful-exit') {
    this._persist();
    for (const record of this.invocations.values()) if (record.status === 'running') { try { record.controller.abort(); } catch {} }
    for (const session of this.sessions.values()) if (session.agyActive) { try { session.agyActive.controller.abort(); } catch {} }
    if (this.slots) { const snapshot = await this.slots.supervisor.disposeAll(reason); const failed = snapshot.sessions.flatMap(s => s.slots.filter(slot => slot.state === 'FAILED').map(slot => ({ sessionId: s.sessionId, provider: slot.provider, error: slot.error }))); return { ok: failed.length === 0 && snapshot.sessions.length === 0, errors: failed.map(item => item.provider + ':' + item.error), snapshot }; }
    const errors = []; for (const [label, adapter] of [['codex', this.adapter], ['antigravity', this.antigravityAdapter]]) { if (!adapter) continue; try { if (typeof adapter.disposeAsync === 'function') await adapter.disposeAsync(); else adapter.dispose?.(); } catch (error) { errors.push(label + ': ' + String(error?.message || error)); } } return { ok: errors.length === 0, errors };
  }
  dispose() {
    this._persist();
    for (const record of this.invocations.values()) if (record.status === 'running') { try { record.controller.abort(); } catch {} }
    for (const session of this.sessions.values()) if (session.agyActive) { try { session.agyActive.controller.abort(); } catch {} }
    if (this.slots) { void this.slots.supervisor.disposeAll('host-dispose').catch(()=>{}); } else { try { this.adapter.dispose?.(); } catch {}
    try { this.antigravityAdapter?.dispose?.(); } catch {} }
    this.leases.dispose();
  }
}
