import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdvisorError } from './contract.js';
import { resolveCodexExecutable, OFFICIAL_CODEX_MISSING } from './codex-executable.js';

const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SANDBOX = new Set(['read-only', 'workspace-write', 'danger-full-access']);
const REASONING_EFFORT = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);


export function normalizeCodexConfig(overrides = {}) {
  const sandbox = String(overrides.sandbox ?? 'workspace-write');
  if (!SANDBOX.has(sandbox)) throw new AdvisorError('INVALID_CONFIG', 'sandbox must be read-only, workspace-write, or danger-full-access');
  if (overrides.command !== undefined && (typeof overrides.command !== 'string' || overrides.command.length === 0)) throw new AdvisorError('INVALID_CONFIG', 'command must be a non-empty string');
  if (overrides.baseArgs !== undefined && (!Array.isArray(overrides.baseArgs) || overrides.baseArgs.some(v => typeof v !== 'string'))) throw new AdvisorError('INVALID_CONFIG', 'baseArgs must be an array of strings');
  if (overrides.env !== undefined && (overrides.env === null || typeof overrides.env !== 'object' || Array.isArray(overrides.env))) throw new AdvisorError('INVALID_CONFIG', 'env must be an object');
  const reasoningEffort = String(overrides.reasoningEffort ?? process.env.DSH_ADVISOR_CODEX_EFFORT ?? 'xhigh');
  if (!REASONING_EFFORT.has(reasoningEffort)) throw new AdvisorError('INVALID_CONFIG', 'reasoningEffort is not supported by the configured Codex CLI');
  const model = overrides.model ?? process.env.DSH_ADVISOR_CODEX_MODEL;
  if (model !== undefined && (typeof model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(model))) throw new AdvisorError('INVALID_CONFIG', 'model is not a valid Codex model identifier');
  const maxOutputChars = overrides.maxOutputChars ?? 256000;
  if (!Number.isInteger(maxOutputChars) || maxOutputChars < 1024 || maxOutputChars > 4000000) throw new AdvisorError('INVALID_CONFIG', 'maxOutputChars is out of range');
  return {
    command: overrides.command,
    baseArgs: overrides.baseArgs ? [...overrides.baseArgs] : undefined,
    codexExecutable: overrides.codexExecutable ?? process.env.DSH_ADVISOR_CODEX_CLI ?? null,
    codexHome: overrides.codexHome ?? process.env.DSH_ADVISOR_CODEX_HOME ?? path.join(os.homedir(), '.codex'),
    sandbox, reasoningEffort, ...(model ? { model } : {}),
    cwd: overrides.cwd,
    env: { ...(overrides.env ?? {}) },
    inheritEnv: overrides.inheritEnv !== false,
    maxOutputChars,
  };
}

function sanitizeDiagnostic(text) {
  return String(text || '').replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').slice(-2000);
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function killTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    try { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 }); } catch {}
  }
  try { child.kill('SIGTERM'); } catch {}
}

/**
 * Adapter for the official Codex CLI. It launches a fixed official profile/template and
 * communicates only through stdin/stdout JSONL. It never reads or stores credentials.
 * The external Codex Harness owns its own native tool permissions; DSH sandbox does not apply to it.
 */
export class CodexOfficialAdapter {
  constructor(overrides = {}) { this.config = normalizeCodexConfig(overrides); this._activeChild = null; this._activeInterrupt = null; this._disposed = false; }

  _cliArgs(threadId, model = null, reasoningEffort = this.config.reasoningEffort) {
    // Official codex-cli 0.180 semantics (verified against the installed CLI):
    //   workspace-write: explicit --sandbox plus the MXC Windows backend; approval_policy=never keeps
    //   automatic review from approving out-of-workspace patch escalations, and the two exclude flags
    //   remove TEMP/TMP from the writable roots. `exec resume` only accepts -c overrides, so the same
    //   fixed permission settings are carried there too.
    //   other modes: explicit legacy --sandbox flag on the first turn.
    const modelArgs = model ? ['-m', model] : [];
    const effort = ['-c', `model_reasoning_effort="${reasoningEffort}"`];
    const workspaceConfig = this.config.sandbox === 'workspace-write'
      ? ['-c', 'windows.sandbox="mxc"', '-c', 'windows.allow_mxc=true', '-c', 'approval_policy=never', '-c', 'sandbox_workspace_write.exclude_tmpdir_env_var=true', '-c', 'sandbox_workspace_write.exclude_slash_tmp=true']
      : [];
    if (threadId === undefined || threadId === null) {
      if (this.config.sandbox === 'workspace-write') return ['exec', '--json', '--skip-git-repo-check', '--color', 'never', '--sandbox', 'workspace-write', ...workspaceConfig, ...modelArgs, ...effort, '-'];
      return ['exec', '--json', '--skip-git-repo-check', '--sandbox', this.config.sandbox, '--color', 'never', ...modelArgs, ...effort, '-'];
    }
    if (typeof threadId !== 'string' || !THREAD_ID.test(threadId)) throw new AdvisorError('INVALID_THREAD_ID', 'native Codex thread id is invalid');
    const permissionArgs = this.config.sandbox === 'workspace-write'
      ? ['-c', 'sandbox_mode=workspace-write', ...workspaceConfig]
      : ['-c', `sandbox_mode=${this.config.sandbox}`];
    return ['exec', 'resume', '--json', '--skip-git-repo-check', ...permissionArgs, ...modelArgs, ...effort, threadId, '-'];
  }

  _spawnSpec(cliArgs, cwd) {
    const c = this.config;
    let command = c.command;
    let args;
    const executable = command === undefined ? resolveCodexExecutable(c) : null;
    if (command !== undefined) {
      args = [...(c.baseArgs ?? []), ...cliArgs];
    } else {
      if (!executable) throw new AdvisorError('CODEX_CLI_NOT_FOUND', OFFICIAL_CODEX_MISSING);
      if (process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(executable)) {
        command = process.env.ComSpec || 'cmd.exe';
        const line = `"${executable}" ${cliArgs.join(' ')}`;
        args = ['/d', '/s', '/c', line];
      } else { command = executable; args = cliArgs; }
    }
    return {
      command, args,
      options: {
        cwd: (() => { const effective = cwd || c.cwd; if (!effective) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd'); return effective; })(),
        env: c.inheritEnv ? { ...process.env, ...(c.codexHome ? { CODEX_HOME: c.codexHome } : {}), ...c.env } : (()=>{ const e={}; for(const k of ['SystemRoot','WINDIR','PATH','PATHEXT','TEMP','TMP','COMSPEC','USERNAME','USERPROFILE','HOMEDRIVE','HOMEPATH','SystemDrive','APPDATA','LOCALAPPDATA','ProgramData','ProgramFiles','ProgramFiles(x86)','CommonProgramFiles','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','PROCESSOR_IDENTIFIER','OS','LANG','LC_ALL','PSModulePath']) if(process.env[k]!==undefined)e[k]=process.env[k]; return { ...e, ...(c.codexHome ? { CODEX_HOME: c.codexHome } : {}), ...c.env }; })(),
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false,
        ...(command !== c.command && process.platform === 'win32' ? { windowsVerbatimArguments: true } : {}),
      },
    };
  }

  runTurn({ threadId = null, prompt, cwd, onEvent = () => {}, signal, model = null, reasoningEffort = null } = {}) {
    if (this._disposed) return Promise.reject(new AdvisorError('CANCELLED', 'Advisor runtime was disposed'));
    if (typeof prompt !== 'string' || prompt.trim().length === 0) return Promise.reject(new AdvisorError('INVALID_ARGUMENTS', 'prompt must be non-empty text'));
    if (signal?.aborted) return Promise.reject(new AdvisorError('CANCELLED', 'Advisor turn was cancelled before start'));
    if (!this.config.cwd && (typeof cwd !== 'string' || !cwd.trim())) return Promise.reject(new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd; refusing to run Advisor in the Host process directory'));
    const selectedModel = model ?? this.config.model ?? null;
    if (selectedModel !== null && (typeof selectedModel !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(selectedModel))) return Promise.reject(new AdvisorError('INVALID_ARGUMENTS', 'model must be an official Codex model id'));
    const selectedEffort = reasoningEffort ?? this.config.reasoningEffort;
    if (!REASONING_EFFORT.has(selectedEffort)) return Promise.reject(new AdvisorError('INVALID_ARGUMENTS', 'reasoningEffort is not supported by the configured Codex CLI'));
    let cliArgs;
    try { cliArgs = this._cliArgs(threadId, selectedModel, selectedEffort); } catch (error) { return Promise.reject(error); }
    let spec;
    try { spec = this._spawnSpec(cliArgs, cwd); } catch (error) { return Promise.reject(new AdvisorError('CODEX_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error))); }
    return new Promise((resolve, reject) => {
      let child;
      try { child = spawn(spec.command, spec.args, spec.options); }
      catch (error) { reject(new AdvisorError('CODEX_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error))); return; }
      let settled = false; let aborted = false; let buffer = ''; let stderrText = '';
      let observedThreadId = null; let finalOutput = null; let usage = null; let terminal = false; let eventCount = 0; const errors = [];
      this._activeChild = child; this._activeInterrupt = () => { aborted = true; };
      const finish = (fn, value) => { if (settled) return; settled = true; cleanup(); fn(value); };
      const onAbort = () => { aborted = true; killTree(child); };
      const cleanup = () => { signal?.removeEventListener('abort', onAbort); if (this._activeChild === child) { this._activeChild = null; this._activeInterrupt = null; } };
      signal?.addEventListener('abort', onAbort, { once: true });
      const emit = (event) => { try { onEvent(event); } catch {} };
      const handleLine = (line) => {
        if (!line.trim()) return;
        let event;
        try { event = JSON.parse(line); } catch { emit({ type: 'stdout_nonjson', text: line.slice(0, 500) }); return; }
        if (!event || typeof event !== 'object') return; eventCount += 1; emit(event);
        if (event.type === 'thread.started' && typeof event.thread_id === 'string') {
          if (observedThreadId === null) observedThreadId = event.thread_id;
        } else if (event.type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') {
          finalOutput = event.item.text;
        } else if (event.type === 'turn.completed') {
          terminal = true; usage = event.usage && typeof event.usage === 'object' ? event.usage : null;
        } else if (event.type === 'error') { errors.push(String(event.message || 'Codex error')); }
      };
      child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', chunk => {
        buffer += chunk; let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, idx).replace(/\r$/, ''); buffer = buffer.slice(idx + 1); handleLine(line); }
        if (buffer.length > 1024 * 1024) { buffer = ''; errors.push('Codex stdout line exceeded limit'); }
      });
      child.stderr?.on('data', chunk => { stderrText = (stderrText + chunk).slice(-8000); });
      child.on('error', error => finish(reject, new AdvisorError('CODEX_SPAWN_FAILED', sanitizeDiagnostic(error?.message || error))));
      child.on('close', (code, sig) => {
        if (buffer.trim()) { handleLine(buffer.replace(/\r$/, '')); buffer = ''; }
        if (aborted || signal?.aborted) { finish(reject, new AdvisorError('CANCELLED', 'Advisor turn was cancelled')); return; }
        if (code !== 0) { finish(reject, new AdvisorError('CODEX_FAILED', `Codex exited with ${code === null ? (sig || 'signal') : 'code ' + code}${stderrText.trim() ? ': ' + sanitizeDiagnostic(stderrText.trim().split(/\r?\n/).slice(-2).join(' | ')) : ''}`)); return; }
        if (observedThreadId === null || !THREAD_ID.test(observedThreadId)) { finish(reject, new AdvisorError('CODEX_PROTOCOL_ERROR', 'Codex did not report a valid native thread id')); return; }
        if (threadId && observedThreadId !== threadId) { finish(reject, new AdvisorError('CODEX_THREAD_MISMATCH', 'resumed native thread id did not match the logical Advisor session')); return; }
        if (!terminal) { finish(reject, new AdvisorError(errors.length ? 'CODEX_FAILED' : 'CODEX_PROTOCOL_ERROR', errors[0] ? sanitizeDiagnostic(errors[0]) : 'Codex exited without turn.completed')); return; }
        if (errors.length > 0) { finish(reject, new AdvisorError('CODEX_FAILED', sanitizeDiagnostic(errors[0]))); return; }
        if (finalOutput === null || finalOutput.trim().length === 0) { finish(reject, new AdvisorError('CODEX_EMPTY_ANSWER', 'Codex completed without visible final answer text')); return; }
        if (finalOutput.length > this.config.maxOutputChars) { finish(reject, new AdvisorError('CODEX_OUTPUT_LIMIT', 'Codex final answer exceeded configured output limit')); return; }
        finish(resolve, { threadId: observedThreadId, output: finalOutput, usage, eventCount, model: selectedModel, reasoning_effort: selectedEffort });
      });
      child.stdin?.on('error', () => {});
      if (child.stdin) child.stdin.end(prompt, 'utf8');
    });
  }
  dispose() { try { this._activeInterrupt?.(); } catch {} const child = this._activeChild; if (child) killTree(child); }
  get childPid() { return this._activeChild?.pid ?? null; }
  async disposeAsync() { this._disposed = true; const child = this._activeChild; if (!child) return; try { this._activeInterrupt?.(); } catch {} let closed; if (child.exitCode === null && child.signalCode === null) closed = new Promise(resolve => child.once('close', resolve)); killTree(child); if (closed) await Promise.race([closed, delay(2500)]); if (child.exitCode === null && child.signalCode === null) throw new AdvisorError('RUNTIME_REAP_FAILED', 'Codex process tree did not close after termination'); }
}
