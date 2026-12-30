/** CLI2 toolchain update checker/updater. Persistent state is secret-free and lives under plugin local/toolchains. */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { discoverOfficialCodexExecutable } from './codex-executable.js';

const execFileAsync = promisify(execFile);
const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CLI_UPDATE_NAMES = Object.freeze({ codex2: 'Codex CLI 2', agy2: 'Antigravity CLI 2', cc2: 'Claude Code CLI 2' });
const CLI_BINARIES = Object.freeze({ codex2: 'codex.exe', agy2: 'agy.exe', cc2: 'claude.exe' });
const STATE_VERSION = 1;
const NPM_LATEST_URL = 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest';

function cleanError(error) { return String(error?.message || error || 'unknown error').replace(/\s+/g, ' ').slice(0, 400); }
function validVersion(version) { return typeof version === 'string' && /^\d+\.\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?$/.test(version); }
export function extractVersion(output) { const m = /(\d+\.\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?)/.exec(String(output || '')); return m ? m[1] : null; }
function parseVersion(version) {
  const m = /^(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?/.exec(String(version || '').replace(/^v/i, ''));
  if (!m) return null;
  return { nums: m[1].split('.').map(Number), pre: m[2] ? m[2].split('.') : [] };
}
export function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return 0;
  const n = Math.max(x.nums.length, y.nums.length);
  for (let i = 0; i < n; i++) { const d = (x.nums[i] || 0) - (y.nums[i] || 0); if (d !== 0) return d > 0 ? 1 : -1; }
  if (x.pre.length === 0 && y.pre.length > 0) return 1;
  if (x.pre.length > 0 && y.pre.length === 0) return -1;
  const pn = Math.max(x.pre.length, y.pre.length);
  for (let i = 0; i < pn; i++) {
    if (i >= x.pre.length) return -1;
    if (i >= y.pre.length) return 1;
    const aPart = x.pre[i], bPart = y.pre[i];
    const aNum = /^\d+$/.test(aPart), bNum = /^\d+$/.test(bPart);
    if (aNum && bNum) { const d = Number(aPart) - Number(bPart); if (d !== 0) return d > 0 ? 1 : -1; }
    else if (aNum !== bNum) return aNum ? -1 : 1;
    else if (aPart !== bPart) return aPart > bPart ? 1 : -1;
  }
  return 0;
}
function atomicWrite(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp-' + process.pid + '-' + Date.now(); fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 }); fs.renameSync(tmp, file); try { fs.chmodSync(file, 0o600); } catch {} }
function copyFileReplacing(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const tmp = dst + '.update-' + process.pid + '-' + Date.now() + '.tmp';
  fs.copyFileSync(src, tmp);
  const backup = dst + '.previous-' + process.pid + '-' + Date.now();
  let hadBackup = false;
  try {
    if (fs.existsSync(dst)) { fs.renameSync(dst, backup); hadBackup = true; }
    fs.renameSync(tmp, dst);
    return hadBackup ? backup : null;
  } catch (error) {
    try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true }); } catch {}
    if (hadBackup) { try { if (!fs.existsSync(dst)) fs.renameSync(backup, dst); } catch {} }
    throw error;
  }
}
function restoreBackup(dst, backup) {
  if (!backup) return { ok: true };
  if (!fs.existsSync(backup)) return { ok: false, error: 'backup file is missing' };
  try { if (fs.existsSync(dst)) fs.rmSync(dst, { force: true }); fs.renameSync(backup, dst); return fs.existsSync(dst) ? { ok: true } : { ok: false, error: 'restored file not found' }; }
  catch (error) { return { ok: false, error: cleanError(error) }; }
}

export class CliUpdater {
  constructor({ pluginDir = PLUGIN_DIR, env = process.env, platform = process.platform, now = Date.now, fetchImpl = globalThis.fetch, readInstalledVersion = null, readLatestVersion = null, applyUpdate = null, hasActiveInvocations = null } = {}) {
    this.pluginDir = pluginDir; this.toolchainsDir = path.join(pluginDir, 'local', 'toolchains'); this.stateFile = path.join(this.toolchainsDir, 'update-state.json');
    this.env = env; this.platform = platform; this.now = now; this.fetchImpl = fetchImpl; this.hasActiveInvocations = typeof hasActiveInvocations === 'function' ? hasActiveInvocations : null;
    this._readInstalledVersion = readInstalledVersion || ((cli) => this._defaultInstalledVersion(cli));
    this._readLatestVersion = readLatestVersion || ((cli) => this._defaultLatestVersion(cli));
    this._applyUpdate = applyUpdate || ((cli, info) => this._defaultApplyUpdate(cli, info));
    this._checking = null; this._updating = false; this._updatePromise = null; this._startupScheduled = false;
    this.state = this._load();
  }
  _load() {
    try { const d = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')); if (d && d.version === STATE_VERSION && Array.isArray(d.items)) return d; } catch {}
    return { version: STATE_VERSION, checkedAt: null, checkedBy: null, items: [], hasUpdates: false, lastError: null };
  }
  _persist() { atomicWrite(this.stateFile, JSON.stringify(this.state, null, 2) + '\n'); }
  _binaryPath(cli) { return path.join(this.toolchainsDir, cli, 'current', CLI_BINARIES[cli]); }
  _sourcePath(cli) {
    if (cli === 'codex2') return discoverOfficialCodexExecutable({ env: this.env, platform: this.platform });
    if (cli === 'agy2') { const local = this.env.LOCALAPPDATA || path.join(this.env.USERPROFILE || '', 'AppData', 'Local'); return path.join(local, 'agy', 'bin', 'agy.exe'); }
    return null;
  }
  async _exec(args, options = {}) {
    try { const result = await execFileAsync(args[0], args.slice(1), { timeout: 30000, windowsHide: true, maxBuffer: 1024 * 1024, env: this.env, ...options }); return String(result.stdout || ''); }
    catch (error) { throw new Error(cleanError(error?.stderr || error?.message || error)); }
  }
  async _versionOf(binary) { const output = await this._exec([binary, '--version']); const version = extractVersion(output); if (!version) throw new Error('version output was not recognized'); return version; }
  async _defaultInstalledVersion(cli) { const binary = this._binaryPath(cli); if (!fs.existsSync(binary)) return null; return await this._versionOf(binary); }
  async _defaultLatestVersion(cli) {
    if (cli === 'cc2') {
      if (typeof this.fetchImpl !== 'function') throw new Error('fetch is unavailable');
      const timeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(15000) : undefined;
      const response = await this.fetchImpl(NPM_LATEST_URL, { headers: { accept: 'application/json' }, ...(timeout ? { signal: timeout } : {}) });
      if (!response.ok) throw new Error('npm registry HTTP ' + response.status);
      const data = await response.json(); if (!validVersion(data && data.version)) throw new Error('npm registry returned an invalid version'); return data.version;
    }
    const source = this._sourcePath(cli); if (!source || !fs.existsSync(source)) throw new Error('official source CLI was not found');
    return await this._versionOf(source);
  }
  async _defaultApplyUpdate(cli, { toVersion }) {
    if (cli === 'codex2' || cli === 'agy2') {
      const source = this._sourcePath(cli); if (!source || !fs.existsSync(source)) throw new Error('official source CLI was not found');
      const dst = this._binaryPath(cli); const hadTarget = fs.existsSync(dst); const backup = copyFileReplacing(source, dst);
      try {
        const got = await this._versionOf(dst);
        if (!toVersion || compareVersions(got, toVersion) !== 0) throw new Error('updated binary version mismatch: expected ' + toVersion + ', got ' + got);
        if (backup) { try { fs.rmSync(backup, { force: true }); } catch {} }
      } catch (error) {
        if (hadTarget) {
          const restored = restoreBackup(dst, backup);
          if (!restored.ok) throw new Error('update failed: ' + cleanError(error) + '; rollback failed, backup retained at ' + backup + ' (' + restored.error + ')');
        } else { try { if (fs.existsSync(dst)) fs.rmSync(dst, { force: true }); } catch {} }
        throw error;
      }
      return;
    }
    if (cli === 'cc2') {
      if (!validVersion(toVersion)) throw new Error('invalid Claude Code version');
      const current = path.join(this.toolchainsDir, 'cc2', 'current'); const dst = path.join(current, 'claude.exe');
      const rollback = dst + '.rollback-' + process.pid + '-' + Date.now();
      const hadTarget = fs.existsSync(dst);
      if (hadTarget) fs.copyFileSync(dst, rollback);
      try {
        await this._exec(['npm', 'install', '--no-audit', '--no-fund', '@anthropic-ai/claude-code@' + toVersion], { cwd: current, timeout: 180000, shell: this.platform === 'win32' });
        const candidates = [
          path.join(current, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
          path.join(current, 'node_modules', '@anthropic-ai', 'claude-code-win32-x64', 'claude.exe'),
          path.join(current, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude'),
        ];
        const bin = candidates.find((candidate) => fs.existsSync(candidate)); if (!bin) throw new Error('updated Claude Code executable was not found');
        const backup = copyFileReplacing(bin, dst); if (backup) { try { fs.rmSync(backup, { force: true }); } catch {} }
        const got = await this._versionOf(dst); if (compareVersions(got, toVersion) !== 0) throw new Error('updated Claude Code version mismatch: expected ' + toVersion + ', got ' + got);
        if (fs.existsSync(rollback)) { try { fs.rmSync(rollback, { force: true }); } catch {} }
      } catch (error) {
        if (hadTarget) {
          let rollbackError = null;
          try {
            fs.copyFileSync(rollback, dst);
            const restoredVersion = await this._versionOf(dst);
            if (!restoredVersion) throw new Error('restored executable version unavailable');
          } catch (e) { rollbackError = cleanError(e); }
          if (rollbackError) throw new Error('update failed: ' + cleanError(error) + '; rollback failed, backup retained at ' + rollback + ' (' + rollbackError + ')');
          try { fs.rmSync(rollback, { force: true }); } catch {}
        } else { try { if (fs.existsSync(dst)) fs.rmSync(dst, { force: true }); } catch {} }
        throw error;
      }
      return;
    }
    throw new Error('unknown CLI ' + cli);
  }
  snapshot() { return { ...this.state, checking: Boolean(this._checking), updating: this._updating, hasUpdates: Boolean(Array.isArray(this.state.items) && this.state.items.some((item) => item.updateAvailable)) }; }
  async _doCheck(trigger) {
    const items = [];
    for (const [cli, name] of Object.entries(CLI_UPDATE_NAMES)) {
      let currentVersion = null, latestVersion = null, error = null;
      try { currentVersion = await this._readInstalledVersion(cli); } catch (e) { error = cleanError(e); }
      try { latestVersion = await this._readLatestVersion(cli); } catch (e) { error = (error ? error + '; ' : '') + cleanError(e); }
      const updateAvailable = Boolean(latestVersion) && (currentVersion === null || compareVersions(latestVersion, currentVersion) > 0);
      items.push({ cli, name, currentVersion, latestVersion, updateAvailable, source: cli === 'cc2' ? 'npm @anthropic-ai/claude-code' : (cli === 'codex2' ? 'Codex 桌面应用内置 CLI' : '本机 Antigravity CLI 安装'), ...(error ? { error } : {}) });
    }
    const state = { version: STATE_VERSION, checkedAt: new Date(this.now()).toISOString(), checkedBy: trigger, items, hasUpdates: items.some((item) => item.updateAvailable), lastError: items.some((item) => item.error) ? '部分 CLI 检查失败' : null };
    this.state = state; this._persist(); return state;
  }
  async check({ trigger = 'manual' } = {}) {
    if (this._checking) { await this._checking; return this.snapshot(); }
    if (this._updating) return this.snapshot();
    this._checking = this._doCheck(trigger).finally(() => { this._checking = null; });
    await this._checking;
    return this.snapshot();
  }
  update() {
    if (this._updatePromise) return this._updatePromise;
    if (this._updating) return Promise.resolve(this.snapshot());
    this._updating = true;
    let resolveShared; let rejectShared;
    const shared = new Promise((resolve, reject) => { resolveShared = resolve; rejectShared = reject; });
    this._updatePromise = shared;
    (async () => {
      let failure = null;
      try {
        if (this._checking) { try { await this._checking; } catch {} }
        if (this.hasActiveInvocations) {
          let active = false; try { active = this.hasActiveInvocations() === true; } catch { active = true; }
          if (active) { const busy = new Error('a CLI invocation is running; retry update after it finishes'); busy.code = 'UPDATE_BUSY'; throw busy; }
        }
        const pending = (this.state.items || []).filter((item) => item.updateAvailable);
        const results = [];
        for (const item of pending) {
          try {
            await this._applyUpdate(item.cli, { fromVersion: item.currentVersion, toVersion: item.latestVersion });
            const installed = await this._readInstalledVersion(item.cli);
            if (!installed || !item.latestVersion || compareVersions(installed, item.latestVersion) !== 0) throw new Error('installed version mismatch: expected ' + item.latestVersion + ', got ' + (installed || 'missing'));
            results.push({ cli: item.cli, ok: true });
          } catch (e) { results.push({ cli: item.cli, ok: false, error: cleanError(e) }); }
        }
        await this._doCheck('update');
        this.state.lastUpdate = { at: new Date(this.now()).toISOString(), results };
        this._persist();
        const failures = results.filter((result) => !result.ok);
        if (failures.length) throw new Error('CLI 更新失败: ' + failures.map((result) => result.cli + ': ' + result.error).join('; '));
      } catch (error) { failure = error; }
      finally { this._updating = false; this._updatePromise = null; }
      if (failure) rejectShared(failure); else resolveShared(this.snapshot());
    })();
    return shared;
  }
  scheduleStartupCheck() {
    if (this._startupScheduled) return;
    this._startupScheduled = true;
    const timer = setTimeout(() => { this.check({ trigger: 'startup' }).catch(() => {}); }, 0);
    if (typeof timer.unref === 'function') timer.unref();
  }
}
