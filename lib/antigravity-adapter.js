/** Official Antigravity CLI adapter. Runs only the installed CLI in print/stream-json mode; never reads or stores credentials. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdvisorError } from './contract.js';

const CONVERSATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_MAX_PROMPT_CHARS = 24000;

function defaultAntigravityExecutable() {
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const exe = path.join(local, 'agy', 'bin', 'agy.exe');
    if (fs.existsSync(exe)) return exe;
    return 'agy.exe';
  }
  return 'agy';
}

export function normalizeAntigravityConfig(overrides = {}) {
  if (overrides.command !== undefined && (typeof overrides.command !== 'string' || overrides.command.length === 0)) throw new AdvisorError('INVALID_CONFIG', 'command must be a non-empty string');
  if (overrides.baseArgs !== undefined && (!Array.isArray(overrides.baseArgs) || overrides.baseArgs.some(v => typeof v !== 'string'))) throw new AdvisorError('INVALID_CONFIG', 'baseArgs must be an array of strings');
  if (overrides.env !== undefined && (overrides.env === null || typeof overrides.env !== 'object' || Array.isArray(overrides.env))) throw new AdvisorError('INVALID_CONFIG', 'env must be an object');
  const model = overrides.model === null ? null : (overrides.model ?? process.env.DSH_ADVISOR_ANTIGRAVITY_MODEL ?? 'gemini-4-hydrogen-xhigh');
  const writingModel = overrides.writingModel === null ? null : (overrides.writingModel ?? process.env.DSH_ADVISOR_ANTIGRAVITY_WRITING_MODEL ?? 'gemini-helium-xhigh');
  for (const [field, value] of [['model', model], ['writingModel', writingModel]]) if (value !== null && (typeof value !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(value))) throw new AdvisorError('INVALID_CONFIG', `${field} must be an official Antigravity model id`);
  const maxOutputChars = overrides.maxOutputChars ?? 256000;
  if (!Number.isInteger(maxOutputChars) || maxOutputChars < 1024 || maxOutputChars > 4000000) throw new AdvisorError('INVALID_CONFIG', 'maxOutputChars is out of range');
  const maxPromptChars = overrides.maxPromptChars ?? DEFAULT_MAX_PROMPT_CHARS;
  if (!Number.isInteger(maxPromptChars) || maxPromptChars < 256 || maxPromptChars > 30000) throw new AdvisorError('INVALID_CONFIG', 'maxPromptChars is out of range');
  return {
    command: overrides.command,
    baseArgs: overrides.baseArgs ? [...overrides.baseArgs] : undefined,
    antigravityExecutable: overrides.antigravityExecutable ?? defaultAntigravityExecutable(),
    model, writingModel, cwd: overrides.cwd, env: { ...(overrides.env ?? {}) }, inheritEnv: overrides.inheritEnv !== false, maxOutputChars, maxPromptChars,
  };
}

function sanitizeDiagnostic(text) { return String(text || '').replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').slice(-2000); }
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid) { try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 }); } catch {} }
  try { child.kill('SIGTERM'); } catch {}
}

export class AntigravityOfficialAdapter {
  constructor(overrides = {}) { this.config = normalizeAntigravityConfig(overrides); this._activeChild = null; this._activeInterrupt = null; this._disposed = false; }
  _cliArgs(conversationId, prompt, model = this.config.model) {
    if (typeof prompt !== 'string' || prompt.trim().length === 0) throw new AdvisorError('INVALID_ARGUMENTS', 'prompt must be non-empty text');
    if (prompt.length > this.config.maxPromptChars) throw new AdvisorError('INVALID_ARGUMENTS', `prompt exceeds the Antigravity print-mode limit of ${this.config.maxPromptChars} characters`);
    if (conversationId !== null && conversationId !== undefined && (typeof conversationId !== 'string' || !CONVERSATION_ID.test(conversationId))) throw new AdvisorError('INVALID_CONVERSATION_ID', 'Antigravity conversation id is invalid');
    if (model !== null && (typeof model !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(model))) throw new AdvisorError('INVALID_CONFIG', 'model must be an official Antigravity model id');
    const args = [];
    if (conversationId) args.push('--conversation', conversationId);
    if (model !== null) args.push('--model', model);
    args.push('--output-format', 'stream-json', '--print=' + prompt);
    return args;
  }
  _spawnSpec(cliArgs, cwd) {
    const c = this.config; const command = c.command ?? c.antigravityExecutable;
    const args = [...(c.baseArgs ?? []), ...cliArgs];
    let env; if (c.inheritEnv) env = { ...process.env, ...c.env }; else { env = {}; for (const k of ['SystemRoot','WINDIR','PATH','PATHEXT','TEMP','TMP','COMSPEC']) if (process.env[k] !== undefined) env[k] = process.env[k]; env = { ...env, ...c.env }; } const effectiveCwd = cwd || c.cwd; if (!effectiveCwd) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd'); return { command, args, options: { cwd: effectiveCwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false } };
  }
  runTurn({ conversationId = null, prompt, cwd, model = this.config.model, onEvent = () => {}, signal } = {}) {
    if (this._disposed) return Promise.reject(new AdvisorError('CANCELLED', 'Antigravity runtime was disposed'));
    if (signal?.aborted) return Promise.reject(new AdvisorError('CANCELLED', 'Antigravity turn was cancelled before start'));
    if (!this.config.cwd && (typeof cwd !== 'string' || !cwd.trim())) return Promise.reject(new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd; refusing to run Advisor in the Host process directory'));
    let cliArgs; try { cliArgs = this._cliArgs(conversationId, prompt, model); } catch (error) { return Promise.reject(error); }
    let spec; try { spec = this._spawnSpec(cliArgs, cwd); } catch (error) { return Promise.reject(error instanceof AdvisorError ? error : new AdvisorError('ANTIGRAVITY_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error))); }
    return new Promise((resolve, reject) => {
      let child; try { child = spawn(spec.command, spec.args, spec.options); } catch (error) { reject(new AdvisorError('ANTIGRAVITY_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error))); return; }
      let settled = false; let aborted = false; let buffer = ''; let stderrText = ''; let observedId = null; let result = null; let streamed = ''; let eventCount = 0; let observedModel = model; let permissionMode = null; const errors = [];
      this._activeChild = child; this._activeInterrupt = () => { aborted = true; };
      const cleanup = () => { signal?.removeEventListener('abort', onAbort); if (this._activeChild === child) { this._activeChild = null; this._activeInterrupt = null; } };
      const finish = (fn, value) => { if (settled) return; settled = true; cleanup(); fn(value); };
      const onAbort = () => { aborted = true; killTree(child); };
      signal?.addEventListener('abort', onAbort, { once: true });
      const emit = event => { try { onEvent(event); } catch {} };
      const handleLine = line => {
        if (!line.trim()) return; let event;
        try { event = JSON.parse(line); } catch { emit({ event: 'stdout_nonjson', text: line.slice(0, 500) }); return; }
        if (!event || typeof event !== 'object') return; eventCount += 1; emit(event);
        if (event.event === 'init') { if (typeof event.conversation_id === 'string') observedId = event.conversation_id; if (event.init && typeof event.init.model === 'string') observedModel = event.init.model; if (event.init && typeof event.init.permission_mode === 'string') permissionMode = event.init.permission_mode; }
        else if (event.event === 'step_update' && event.step_update && typeof event.step_update === 'object') {
          const update = event.step_update; if (typeof update.conversation_id === 'string') observedId = update.conversation_id;
          if (update.step_type === 'agent_response' && typeof update.text_delta === 'string') streamed += update.text_delta;
        } else if (event.event === 'result' && event.result && typeof event.result === 'object') { result = event.result; if (typeof result.conversation_id === 'string') observedId = result.conversation_id; }
        else if (event.event === 'error') { errors.push(String(event.message || (event.error && event.error.message) || 'Antigravity error')); }
      };
      child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', chunk => { buffer += chunk; let idx; while ((idx = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, idx).replace(/\r$/, ''); buffer = buffer.slice(idx + 1); handleLine(line); } if (buffer.length > 1048576) { buffer = ''; errors.push('Antigravity stdout line exceeded limit'); } });
      child.stderr?.on('data', chunk => { stderrText = (stderrText + chunk).slice(-8000); });
      child.on('error', error => finish(reject, new AdvisorError('ANTIGRAVITY_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error))));
      child.on('close', (code, sig) => {
        if (buffer.trim()) { handleLine(buffer.replace(/\r$/, '')); buffer = ''; }
        if (aborted || signal?.aborted) { finish(reject, new AdvisorError('CANCELLED', 'Antigravity turn was cancelled')); return; }
        if (code !== 0) { finish(reject, new AdvisorError('ANTIGRAVITY_FAILED', `Antigravity exited with ${code === null ? (sig || 'signal') : 'code ' + code}${stderrText.trim() ? ': ' + sanitizeDiagnostic(stderrText.trim().split(/\r?\n/).slice(-2).join(' | ')) : ''}`)); return; }
        if (observedId === null || !CONVERSATION_ID.test(observedId)) { finish(reject, new AdvisorError('ANTIGRAVITY_PROTOCOL_ERROR', 'Antigravity did not report a valid conversation id')); return; }
        if (conversationId && observedId !== conversationId) { finish(reject, new AdvisorError('ANTIGRAVITY_CONVERSATION_MISMATCH', 'resumed Antigravity conversation id did not match')); return; }
        if (!result) { finish(reject, new AdvisorError('ANTIGRAVITY_PROTOCOL_ERROR', errors[0] ? sanitizeDiagnostic(errors[0]) : 'Antigravity exited without a result event')); return; }
        if (result.status !== 'SUCCESS') { finish(reject, new AdvisorError('ANTIGRAVITY_FAILED', sanitizeDiagnostic(errors[0] || result.error || ('Antigravity status ' + result.status)))); return; }
        const output = typeof result.response === 'string' && result.response.length > 0 ? result.response : streamed;
        if (!output || output.trim().length === 0) { finish(reject, new AdvisorError('ANTIGRAVITY_EMPTY_ANSWER', 'Antigravity completed without visible answer text')); return; }
        if (output.length > this.config.maxOutputChars) { finish(reject, new AdvisorError('ANTIGRAVITY_OUTPUT_LIMIT', 'Antigravity final answer exceeded configured output limit')); return; }
        finish(resolve, { conversationId: observedId, output, usage: result.usage && typeof result.usage === 'object' ? result.usage : null, model: observedModel, permissionMode, durationSeconds: typeof result.duration_seconds === 'number' ? result.duration_seconds : null, eventCount });
      });
      child.stdin?.on('error', () => {});
    });
  }
  dispose() { try { this._activeInterrupt?.(); } catch {} const child = this._activeChild; if (child) killTree(child); }
  get childPid() { return this._activeChild?.pid ?? null; }
  async disposeAsync() { this._disposed = true; const child = this._activeChild; if (!child) return; try { this._activeInterrupt?.(); } catch {} let closed; if (child.exitCode === null && child.signalCode === null) closed = new Promise(resolve => child.once('close', resolve)); killTree(child); if (closed) await Promise.race([closed, delay(2500)]); if (child.exitCode === null && child.signalCode === null) throw new AdvisorError('RUNTIME_REAP_FAILED', 'Antigravity process tree did not close after termination'); }
}
