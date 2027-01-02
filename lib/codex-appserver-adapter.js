/** Official Codex app-server adapter: persistent JSON-RPC process, native threads, streaming events and active-turn steering. */
import { spawn, spawnSync } from 'node:child_process';
import { normalizeCodexConfig } from './codex-adapter.js';
import { resolveCodexExecutable, OFFICIAL_CODEX_MISSING } from './codex-executable.js';
import { AdvisorError } from './contract.js';

const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const CODEX_EFFORTS = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
function sanitizeDiagnostic(text) { return String(text || '').replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').slice(-2000); }
function killTree(child) { if (!child || child.exitCode !== null || child.signalCode !== null) return; if (process.platform === 'win32' && child.pid) { try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 }); } catch {} } try { child.kill('SIGTERM'); } catch {} }
const delay = ms => new Promise(resolve => { const timer = setTimeout(resolve, ms); if (typeof timer.unref === 'function') timer.unref(); });

function normalizeItem(item) {
  if (!item || typeof item !== 'object') return { type: '' };
  switch (item.type) {
    case 'reasoning': return { type: 'reasoning' };
    case 'agentMessage': return { type: 'agent_message', text: typeof item.text === 'string' ? item.text : '' };
    case 'commandExecution': return { type: 'command_execution', id: item.id, command: item.command, status: item.status === 'inProgress' ? 'in_progress' : item.status, aggregated_output: item.aggregatedOutput ?? null, exit_code: item.exitCode ?? null };
    case 'fileChange': return { type: 'file_change', id: item.id, status: item.status };
    case 'mcpToolCall': return { type: 'mcp_tool_call', id: item.id, server: item.server, tool: item.tool, status: item.status };
    case 'webSearch': return { type: 'web_search', id: item.id, query: typeof item.query === 'string' ? item.query : '' };
    default: return { type: String(item.type || '') };
  }
}
const VISIBLE = new Set(['command_execution', 'file_change', 'mcp_tool_call', 'web_search']);
const ZERO_USAGE = Object.freeze({ total_tokens: 0, input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 });
function addUsage(sum, last) {
  if (!last || typeof last !== 'object') return;
  sum.total_tokens += Number(last.totalTokens) || 0; sum.input_tokens += Number(last.inputTokens) || 0; sum.cached_input_tokens += Number(last.cachedInputTokens) || 0; sum.output_tokens += Number(last.outputTokens) || 0; sum.reasoning_output_tokens += Number(last.reasoningOutputTokens) || 0;
}

export class CodexAppServerAdapter {
  constructor(overrides = {}, runtimeOptions = {}) { this.config = normalizeCodexConfig(overrides); this._autoReap = runtimeOptions.autoReap !== false; this._server = null; this._starting = null; this._nextId = 1; this._pending = new Map(); this._active = new Map(); this._pendingByThread = new Map(); this._closing = false; this._eventCount = 0; }

  _spawnSpec(cwd) {
    const c = this.config; const cliArgs = ['app-server', '--stdio']; let command = c.command; let args;
    const executable = command === undefined ? resolveCodexExecutable(c) : null;
    if (command !== undefined) args = [...(c.baseArgs ?? []), ...cliArgs];
    else if (process.platform === 'win32' && executable && /\.(?:cmd|bat)$/i.test(executable)) { command = process.env.ComSpec || 'cmd.exe'; const line = `"${executable}" ${cliArgs.join(' ')}`; args = ['/d', '/s', '/c', line]; }
    else { if (!executable) throw new AdvisorError('CODEX_CLI_NOT_FOUND', OFFICIAL_CODEX_MISSING); command = executable; args = cliArgs; }
    const effectiveCwd = cwd || c.cwd; if (!effectiveCwd) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd'); return { command, args, options: { cwd: effectiveCwd, env: { ...process.env, ...(c.codexHome ? { CODEX_HOME: c.codexHome } : {}), ...c.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false, ...(command !== c.command && process.platform === 'win32' ? { windowsVerbatimArguments: true } : {}) } };
  }

  _notify(method, params) { const child = this._server; if (!child || child.exitCode !== null || !child.stdin) return; try { child.stdin.write(JSON.stringify(params === undefined ? { jsonrpc: '2.0', method } : { jsonrpc: '2.0', method, params }) + '\n'); } catch {} }
  _request(method, params) { return new Promise((resolve, reject) => { const child = this._server; if (!child || child.exitCode !== null || !child.stdin) { reject(new AdvisorError('CODEX_FAILED', 'Codex app-server is not running')); return; } const id = this._nextId++; this._pending.set(id, { resolve, reject, method }); try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); } catch (error) { this._pending.delete(id); reject(new AdvisorError('CODEX_FAILED', sanitizeDiagnostic(error?.message || error))); } }); }

  async _ensureServer(cwd) {
    if (this._server && this._server.exitCode === null && !this._starting) return;
    if (this._starting) return this._starting;
    if (this._closing) throw new AdvisorError('CODEX_FAILED', 'Codex app-server adapter is closing');
    this._starting = (async () => {
      const spec = this._spawnSpec(cwd); let child;
      try { child = spawn(spec.command, spec.args, spec.options); } catch (error) { throw new AdvisorError('CODEX_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error)); }
      this._server = child; this._stderr = ''; let buffer = '';
      child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', chunk => { buffer += chunk; let idx; while ((idx = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, idx).replace(/\r$/, ''); buffer = buffer.slice(idx + 1); if (!line.trim()) continue; let message; try { message = JSON.parse(line); } catch { continue; } this._handleMessage(child, message); } if (buffer.length > 1024 * 1024) buffer = ''; });
      child.stderr?.on('data', chunk => { this._stderr = (this._stderr + chunk).slice(-8000); });
      child.on('error', error => this._handleServerClose(child, new AdvisorError('CODEX_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error))));
      child.on('close', (code, sig) => this._handleServerClose(child, new AdvisorError('CODEX_FAILED', `Codex app-server exited with ${code === null ? (sig || 'signal') : 'code ' + code}${this._stderr.trim() ? ': ' + sanitizeDiagnostic(this._stderr.trim().split(/\r?\n/).slice(-2).join(' | ')) : ''}`)));
      try { await this._request('initialize', { clientInfo: { name: 'dsh-advisor-orchestrator', title: 'DSH Advisor Orchestrator', version: '2.2.5' }, capabilities: { experimentalApi: true } }); this._notify('initialized'); }
      catch (error) { if (this._server === child) { this._server = null; killTree(child); } throw error instanceof AdvisorError ? error : new AdvisorError('CODEX_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error)); }
    })();
    try { await this._starting; } finally { this._starting = null; }
  }

  _handleServerClose(child, error) {
    if (child !== this._server) return; this._server = null;
    for (const pending of this._pending.values()) pending.reject(error); this._pending.clear();
    for (const ctx of [...this._active.values()]) this._finish(ctx, error);
  }

  _handleMessage(child, message) {
    if (!message || typeof message !== 'object' || child !== this._server) return;
    if (message.id !== undefined && message.method === undefined) {
      const pending = this._pending.get(message.id); if (!pending) return; this._pending.delete(message.id);
      if (message.error) pending.reject(new AdvisorError('CODEX_RPC_ERROR', `${pending.method}: ${sanitizeDiagnostic(message.error.message || JSON.stringify(message.error))} (code ${message.error.code ?? 'unknown'})`)); else pending.resolve(message.result); return;
    }
    if (message.method && message.id !== undefined) { this._handleServerRequest(child, message); return; }
    if (message.method) this._handleNotification(message.method, message.params && typeof message.params === 'object' ? message.params : {});
  }

  _handleServerRequest(child, message) {
    const method = message.method; let result; let error;
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') result = { decision: 'decline' };
    else error = { code: -32601, message: `DSH Advisor adapter does not service ${method}` };
    const reply = error ? { jsonrpc: '2.0', id: message.id, error } : { jsonrpc: '2.0', id: message.id, result };
    try { child.stdin.write(JSON.stringify(reply) + '\n'); } catch {}
  }

  _handleNotification(method, p) {
    const ctx = this._active.get(p.threadId); if (!ctx || ctx.settled) return; ctx.eventCount += 1;
    if (method === 'turn/started') { if (p.turn?.id) this._setTurnId(ctx, p.turn.id); if (!ctx.startedEmitted) { ctx.startedEmitted = true; this._emit(ctx, { type: 'turn.started' }); } return; }
    if (method === 'item/started' || method === 'item/completed') {
      const item = normalizeItem(p.item);
      if (item.type === 'reasoning' || VISIBLE.has(item.type)) this._emit(ctx, { type: method === 'item/started' ? 'item.started' : 'item.completed', item });
      if (method === 'item/completed' && item.type === 'agent_message') { if (item.text.trim().length > 0) { ctx.messages.push(item.text); ctx.lastMessage = item.text; this._emit(ctx, { type: 'item.completed', item }); } }
      return;
    }
    if (method === 'thread/tokenUsage/updated') { addUsage(ctx.usage, p.tokenUsage?.last); return; }
    if (method === 'error') { const message = p.error?.message || 'Codex error'; if (p.willRetry) ctx.retryErrors.push(message); else { ctx.errors.push(message); this._emit(ctx, { type: 'error', message }); } return; }
    if (method === 'turn/completed') { this._completeTurn(ctx, p.turn && typeof p.turn === 'object' ? p.turn : {}); }
  }

  _emit(ctx, event) { try { ctx.onEvent(event); } catch {} }
  _setTurnId(ctx, turnId) { if (ctx.turnId === null) { ctx.turnId = turnId; ctx.resolveTurnReady(turnId); } }

  _completeTurn(ctx, turn) {
    if (ctx.settled) return;
    if (ctx.aborted || turn.status === 'interrupted') { this._finish(ctx, new AdvisorError('CANCELLED', 'Advisor turn was cancelled')); return; }
    if (turn.status !== 'completed') { const detail = turn.error?.message || ctx.errors.at(-1) || 'Codex turn failed or was interrupted'; this._finish(ctx, new AdvisorError('CODEX_FAILED', sanitizeDiagnostic(detail))); return; }
    if (ctx.errors.length > 0) { this._finish(ctx, new AdvisorError('CODEX_FAILED', sanitizeDiagnostic(ctx.errors[0]))); return; }
    if (ctx.lastMessage === null || ctx.lastMessage.trim().length === 0) { this._finish(ctx, new AdvisorError('CODEX_EMPTY_ANSWER', 'Codex completed without visible final answer text')); return; }
    if (ctx.lastMessage.length > this.config.maxOutputChars) { this._finish(ctx, new AdvisorError('CODEX_OUTPUT_LIMIT', 'Codex final answer exceeded configured output limit')); return; }
    const usage = ctx.usage.total_tokens > 0 ? { ...ctx.usage } : null; this._emit(ctx, { type: 'turn.completed', usage });
    this._finish(ctx, null, { threadId: ctx.threadId, output: ctx.lastMessage, usage, eventCount: ctx.eventCount, messages: [...ctx.messages], turnId: ctx.turnId, model: ctx.selectedModel, reasoning_effort: ctx.selectedEffort });
  }

  _finish(ctx, error, result) {
    if (ctx.settled) return; ctx.settled = true; try { ctx.signal?.removeEventListener('abort', ctx.onAbort); } catch {} if (ctx.cancelTimer) clearTimeout(ctx.cancelTimer); if (this._active.get(ctx.threadId) === ctx) this._active.delete(ctx.threadId); if (this._pendingByThread.get(ctx.requestedThreadId) === ctx) this._pendingByThread.delete(ctx.requestedThreadId); if (error) ctx.reject(error); else ctx.resolve(result);
  }

  async _interrupt(ctx) {
    if (ctx.settled || ctx.interruptSent) return; ctx.interruptSent = true; ctx.aborted = true;
    try { await Promise.race([ctx.turnReady, delay(5000)]); if (ctx.turnId !== null && !ctx.settled) await this._request('turn/interrupt', { threadId: ctx.threadId, turnId: ctx.turnId }).catch(() => {}); } catch {}
    if (!ctx.settled) { ctx.cancelTimer = setTimeout(() => { if (!ctx.settled) this._finish(ctx, new AdvisorError('CANCELLED', 'Advisor turn was cancelled')); }, 2500); if (typeof ctx.cancelTimer.unref === 'function') ctx.cancelTimer.unref(); }
  }

  async runTurn({ threadId = null, prompt, cwd, onEvent = () => {}, signal, model = null, reasoningEffort = null } = {}) {
    if (typeof prompt !== 'string' || prompt.trim().length === 0) throw new AdvisorError('INVALID_ARGUMENTS', 'prompt must be non-empty text');
    if (signal?.aborted) throw new AdvisorError('CANCELLED', 'Advisor turn was cancelled before start');
    if (!this.config.cwd && (typeof cwd !== 'string' || !cwd.trim())) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd; refusing to run Advisor in the Host process directory');
    if (threadId !== null && (typeof threadId !== 'string' || !THREAD_ID.test(threadId))) throw new AdvisorError('INVALID_THREAD_ID', 'native Codex thread id is invalid');
    const selectedModel = model ?? this.config.model ?? null;
    if (selectedModel !== null && (typeof selectedModel !== 'string' || !MODEL_ID.test(selectedModel))) throw new AdvisorError('INVALID_ARGUMENTS', 'model must be an official Codex model id');
    const selectedEffort = reasoningEffort ?? this.config.reasoningEffort;
    if (!CODEX_EFFORTS.has(selectedEffort)) throw new AdvisorError('INVALID_ARGUMENTS', 'reasoningEffort is not supported by the configured Codex CLI');
    await this._ensureServer(cwd);
    const turnChild = this._server;
    try {
      return await new Promise((resolve, reject) => {
      let resolveTurnReady; const turnReady = new Promise(r => { resolveTurnReady = r; });
      const ctx = { threadId: threadId ?? null, requestedThreadId: threadId, turnId: null, messages: [], lastMessage: null, usage: { ...ZERO_USAGE }, errors: [], retryErrors: [], onEvent, signal, resolve, reject, turnReady, resolveTurnReady, startedEmitted: false, aborted: false, settled: false, interruptSent: false, eventCount: 0, cancelTimer: null, onAbort: null, selectedModel, selectedEffort }; if (threadId !== null) this._pendingByThread.set(threadId, ctx);
      ctx.onAbort = () => { this._interrupt(ctx).catch(() => {}); }; signal?.addEventListener('abort', ctx.onAbort, { once: true });
      (async () => {
        try {
          const settings = { cwd: cwd || this.config.cwd, sandbox: this.config.sandbox, approvalPolicy: 'never', ...(selectedModel ? { model: selectedModel } : {}), config: { model_reasoning_effort: selectedEffort, ...(this.config.sandbox === 'workspace-write' ? { sandbox_workspace_write: { exclude_tmpdir_env_var: true, exclude_slash_tmp: true } } : {}) } };
          const threadResult = threadId === null ? await this._request('thread/start', settings) : await this._request('thread/resume', { threadId, ...settings });
          const nativeId = threadResult?.thread?.id; if (typeof nativeId !== 'string' || !THREAD_ID.test(nativeId)) throw new AdvisorError('CODEX_PROTOCOL_ERROR', 'Codex app-server did not return a valid native thread id');
          if (threadId !== null && nativeId !== threadId) throw new AdvisorError('CODEX_THREAD_MISMATCH', 'resumed native thread id did not match the logical Advisor session');
          ctx.threadId = nativeId; if (ctx.settled) return; if (this._pendingByThread.get(threadId) === ctx) this._pendingByThread.delete(threadId); this._active.set(nativeId, ctx); this._emit(ctx, { type: 'thread.started', thread_id: nativeId });
          const turnResult = await this._request('turn/start', { threadId: nativeId, input: [{ type: 'text', text: prompt, text_elements: [] }] });
          const activeId = turnResult?.turn?.id; if (typeof activeId === 'string' && activeId.length > 0) this._setTurnId(ctx, activeId);
          if (ctx.settled) return; if (!ctx.startedEmitted) { ctx.startedEmitted = true; this._emit(ctx, { type: 'turn.started' }); }
        } catch (error) { if (!ctx.settled) this._finish(ctx, error instanceof AdvisorError ? error : new AdvisorError('CODEX_FAILED', sanitizeDiagnostic(error?.message || error))); }
      })();
      });
    } finally {
      if (this._autoReap) await this._reapTurnServer(turnChild);
    }
  }

  /** Finish only the process owned by the completed invocation; next invocation starts fresh. */
  async _reapTurnServer(child) {
    if (!child) return;
    if (this._server === child) this._server = null;
    const childError = new AdvisorError('CANCELLED', 'Advisor turn runtime is being recycled');
    for (const pending of this._pending.values()) pending.reject(childError);
    this._pending.clear();
    if (child.exitCode !== null || child.signalCode !== null) return;
    let onClose; const closed = new Promise(resolve => { onClose = resolve; child.once('close', onClose); });
    try { child.stdin?.end(); } catch {} killTree(child);
    await Promise.race([closed, delay(2000)]); try { child.removeListener('close', onClose); } catch {}
  }

  async steer({ threadId, prompt, requestId } = {}) {
    if (typeof threadId !== 'string' || !THREAD_ID.test(threadId)) throw new AdvisorError('INVALID_THREAD_ID', 'native Codex thread id is invalid');
    if (typeof prompt !== 'string' || prompt.trim().length === 0) throw new AdvisorError('INVALID_ARGUMENTS', 'prompt must be non-empty text');
    if (!this._server || this._server.exitCode !== null) throw new AdvisorError('NO_ACTIVE_TURN', 'this Codex thread has no active turn to steer');
    const waitMs = Number.isFinite(this.config.steerReadyWaitMs) ? this.config.steerReadyWaitMs : 10000; let ctx = this._active.get(threadId);
    if ((!ctx || ctx.turnId === null) && (ctx || this._pendingByThread.get(threadId))) { let timer; try { await Promise.race([(async () => { const readyDeadline = Date.now() + waitMs; while (Date.now() < readyDeadline) { const candidate = this._active.get(threadId); if (candidate?.turnId && !candidate.settled && !candidate.aborted) return; if (!candidate && !this._pendingByThread.get(threadId)) return; const pending = candidate || this._pendingByThread.get(threadId); if (pending.settled || pending.aborted) return; await delay(20); } })(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('turn not ready')), waitMs + 100); if (typeof timer.unref === 'function') timer.unref(); })]); } catch {} finally { clearTimeout(timer); } }
    ctx = this._active.get(threadId); if (!ctx || ctx.settled || ctx.aborted || ctx.turnId === null) throw new AdvisorError('NO_ACTIVE_TURN', 'this Codex thread has no active turn to steer');
    try { const result = await this._request('turn/steer', { threadId, expectedTurnId: ctx.turnId, input: [{ type: 'text', text: prompt, text_elements: [] }], ...(requestId ? { clientUserMessageId: requestId } : {}) }); ctx.eventCount += 1; return { status: 'accepted', threadId, turnId: typeof result?.turnId === 'string' ? result.turnId : ctx.turnId }; }
    catch (error) { throw new AdvisorError('INTERJECTION_REJECTED', sanitizeDiagnostic(error?.message || error)); }
  }

  get activeTurnCount() { return this._active.size; }
  async disposeAsync(cause = null) { const child = this._server; let closed; if (child && child.exitCode === null && child.signalCode === null) closed = new Promise(resolve => child.once('close', resolve)); this.dispose(cause); if (closed) await Promise.race([closed, delay(2500)]); if (child && child.exitCode === null && child.signalCode === null) throw new AdvisorError('RUNTIME_REAP_FAILED', 'Codex app-server process tree did not close after termination'); }
  get childPid() { return this._server?.pid ?? null; }
  dispose(cause = null) { this._closing = true; const child = this._server; this._server = null; const error = cause instanceof Error ? cause : new AdvisorError(cause?.code || 'CANCELLED', cause?.message || 'Advisor runtime disposed'); for (const pending of this._pending.values()) pending.reject(error); this._pending.clear(); for (const ctx of [...this._active.values()]) this._finish(ctx, error); if (child) { try { child.stdin?.end(); } catch {} killTree(child); } }
}
