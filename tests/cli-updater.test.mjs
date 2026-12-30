import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CliUpdater, compareVersions, extractVersion } from '../lib/cli-updater.js';
import { SettingsStore } from '../lib/settings-store.js';
import { handleCliSettingsRequest } from '../lib/index.js';

const temp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), 'adv-updater-' + tag + '-'));

test('version extraction and comparison handle SemVer-like CLI versions', () => {
  assert.equal(extractVersion('codex-cli 0.180.0-alpha.5.1'), '0.180.0-alpha.5.1');
  assert.equal(extractVersion('2.1.358 (Claude Code)'), '2.1.358');
  assert.equal(extractVersion('1.6.5'), '1.6.5');
  assert.equal(compareVersions('0.181.0', '0.180.0'), 1);
  assert.equal(compareVersions('0.180.0', '0.180.0-alpha.5.1'), 1);
  assert.equal(compareVersions('2.1.359', '2.1.358'), 1);
  assert.equal(compareVersions('1.6.5', '1.6.5'), 0);
  assert.equal(compareVersions('0.180.0-alpha.5.0', '0.180.0-alpha.5.1'), -1);
});

test('updater checks, persists secret-free state across instances, updates only newer CLIs and rechecks', async () => {
  const root = temp('flow');
  try {
    const installed = { codex2: '0.180.0-alpha.5.1', agy2: '1.6.5', cc2: '2.1.358' };
    const latest = { codex2: '0.181.0', agy2: '1.6.5', cc2: '2.1.359' };
    const applied = [];
    const options = {
      pluginDir: root, now: () => 1700000000000,
      readInstalledVersion: async (cli) => installed[cli],
      readLatestVersion: async (cli) => latest[cli],
      applyUpdate: async (cli) => { applied.push(cli); installed[cli] = latest[cli]; },
    };
    const first = new CliUpdater(options);
    const checked = await first.check({ trigger: 'manual' });
    assert.equal(checked.checkedAt, new Date(1700000000000).toISOString());
    assert.equal(checked.checkedBy, 'manual');
    assert.equal(checked.hasUpdates, true);
    assert.equal(checked.checking, false);
    assert.equal(checked.updating, false);
    assert.deepEqual(checked.items.map((item) => [item.cli, item.currentVersion, item.latestVersion, item.updateAvailable]), [
      ['codex2', '0.180.0-alpha.5.1', '0.181.0', true],
      ['agy2', '1.6.5', '1.6.5', false],
      ['cc2', '2.1.358', '2.1.359', true],
    ]);
    const stateFile = path.join(root, 'local/toolchains/update-state.json');
    const persisted = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(persisted.hasUpdates, true);
    assert.equal(persisted.checkedBy, 'manual');
    assert.equal(persisted.items.length, 3);

    const second = new CliUpdater(options);
    const restored = second.snapshot();
    assert.equal(restored.hasUpdates, true);
    assert.equal(restored.checkedAt, new Date(1700000000000).toISOString());
    assert.equal(restored.checking, false);

    const updated = await second.update();
    assert.deepEqual(applied, ['codex2', 'cc2']);
    assert.equal(updated.updating, false);
    assert.equal(updated.hasUpdates, false);
    assert.equal(updated.checkedBy, 'update');
    assert.deepEqual(updated.lastUpdate.results, [{ cli: 'codex2', ok: true }, { cli: 'cc2', ok: true }]);
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).hasUpdates, false);
    assert.equal(await second.check({ trigger: 'manual' }).then((snap) => snap.hasUpdates), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('updater startup hook runs a persisted check once per activation', async () => {
  const root = temp('startup');
  try {
    let probes = 0;
    const updater = new CliUpdater({
      pluginDir: root, now: () => 1700000001000,
      readInstalledVersion: async () => { probes++; return '1.0.0'; },
      readLatestVersion: async () => '1.0.0',
      applyUpdate: async () => {},
    });
    updater.scheduleStartupCheck();
    updater.scheduleStartupCheck();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(probes, 3);
    const state = JSON.parse(fs.readFileSync(path.join(root, 'local/toolchains/update-state.json'), 'utf8'));
    assert.equal(state.checkedBy, 'startup');
    assert.equal(state.hasUpdates, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('settings route exposes persisted updates and handles check/update actions with busy guard', async () => {
  const root = temp('route');
  try {
    const st = new SettingsStore({ pluginDir: root, dshHome: path.join(root, 'home'), profile: 'web', hostKey: 'testhost' });
    const calls = [];
    const snapshot = { version: 1, checkedAt: '2026-12-30T00:00:00.000Z', checkedBy: 'startup', hasUpdates: true, checking: false, updating: false, items: [{ cli: 'codex2', name: 'Codex CLI 2', currentVersion: '1.0.0', latestVersion: '1.1.0', updateAvailable: true }] };
    const fakeUpdater = { snapshot: () => snapshot, check: async () => { calls.push('check'); return snapshot; }, update: async () => { calls.push('update'); return { ...snapshot, hasUpdates: false }; } };
    const fakeService = { cliUpdater: fakeUpdater, multi: { lanes: () => [], activeCounts: () => ({}) } };
    const url = 'http://localhost/api/dsh-advisor-orchestrator/cli-settings';
    let response = await handleCliSettingsRequest(new Request(url, { method: 'GET' }), st, fakeService);
    let body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(Array.isArray(body.lanes), false);
    assert.equal(body.updates.hasUpdates, true);
    assert.equal(body.updates.items[0].currentVersion, '1.0.0');
    assert.equal(body.updates.items[0].latestVersion, '1.1.0');

    response = await handleCliSettingsRequest(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'check-cli-updates' }) }), st, fakeService);
    body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(calls.includes('check'), true);
    assert.equal(body.updates.hasUpdates, true);

    response = await handleCliSettingsRequest(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'update-clis' }) }), st, fakeService);
    body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(calls.includes('update'), true);

    fakeService.multi.activeCounts = () => ({ codex2: 1 });
    response = await handleCliSettingsRequest(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'update-clis' }) }), st, fakeService);
    body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.error.code, 'UPDATE_BUSY');
    assert.equal(calls.filter((call) => call === 'update').length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('updater coalesces concurrent updates, verifies installed versions and propagates command failures', async () => {
  const root = temp('reliability');
  try {
    const installed = { codex2: '1.0.0', agy2: '1.0.0', cc2: '1.0.0' };
    const latest = { codex2: '1.1.0', agy2: '1.0.0', cc2: '1.0.0' };
    let applies = 0;
    const options = { pluginDir: root, now: () => 1700000010000, readInstalledVersion: async (cli) => installed[cli], readLatestVersion: async (cli) => latest[cli], applyUpdate: async (cli) => { applies += 1; await new Promise(resolve => setTimeout(resolve, 20)); installed[cli] = latest[cli]; } };
    const updater = new CliUpdater(options);
    const checked = await updater.check({ trigger: 'manual' }); assert.equal(checked.hasUpdates, true);
    const [a, b] = await Promise.all([updater.update(), updater.update()]);
    assert.equal(applies, 1, 'concurrent update calls must share one operation');
    assert.equal(a.updating, false); assert.equal(b.updating, false); assert.equal(a.hasUpdates, false); assert.equal(b.hasUpdates, false);
    installed.codex2 = '1.0.0';
    const mismatchUpdater = new CliUpdater({ ...options, applyUpdate: async () => { applies += 1; }, now: () => 1700000020000 });
    await mismatchUpdater.check({ trigger: 'manual' });
    await assert.rejects(() => mismatchUpdater.update(), /(installed version mismatch|CLI 更新失败)/);
    assert.equal(installed.codex2, '1.0.0');
    const mismatchState = JSON.parse(fs.readFileSync(path.join(root, 'local/toolchains/update-state.json'), 'utf8'));
    const failure = mismatchState.lastUpdate.results.find(result => result.cli === 'codex2');
    assert.equal(failure.ok, false); assert.match(failure.error, /installed version mismatch/);
    const execUpdater = new CliUpdater({ pluginDir: root });
    await assert.rejects(() => execUpdater._exec([process.execPath, '-e', 'process.stdout.write("OUT");process.stderr.write("ERR");process.exit(3)']), /ERR/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('updater default binary replacement restores previous file on version mismatch and avoids delete-first failure path', async () => {
  const root = temp('rollback');
  try {
    const current = path.join(root, 'local/toolchains/codex2/current'); fs.mkdirSync(current, { recursive: true });
    const dst = path.join(current, 'codex.exe'); const source = path.join(root, 'source-codex.exe');
    fs.writeFileSync(dst, 'OLD-BINARY'); fs.writeFileSync(source, 'NEW-BINARY');
    const updater = new CliUpdater({ pluginDir: root });
    updater._sourcePath = () => source;
    updater._versionOf = async () => '0.9.0';
    await assert.rejects(() => updater._defaultApplyUpdate('codex2', { toVersion: '1.0.0' }), /version mismatch/);
    assert.equal(fs.readFileSync(dst, 'utf8'), 'OLD-BINARY');
    assert.equal(fs.readdirSync(current).some(name => name.includes('.previous-') || name.includes('.update-')), false);
    updater._versionOf = async () => '1.0.0';
    await updater._defaultApplyUpdate('codex2', { toVersion: '1.0.0' });
    assert.equal(fs.readFileSync(dst, 'utf8'), 'NEW-BINARY');
    assert.equal(fs.readdirSync(current).some(name => name.includes('.previous-') || name.includes('.update-')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('updater update during an in-flight check is coalesced and busy from the first call, and rechecks active invocations', async () => {
  const root = temp('busy-check');
  try {
    const installed = { codex2: '1.0.0', agy2: '1.0.0', cc2: '1.0.0' }; const latest = { codex2: '1.1.0', agy2: '1.0.0', cc2: '1.0.0' };
    let release; let firstRead = true; let applies = 0;
    const updater = new CliUpdater({
      pluginDir: root, now: () => 1700000200000,
      readInstalledVersion: async (cli) => { if (firstRead) { firstRead = false; await new Promise(resolve => { release = resolve; }); } return installed[cli]; },
      readLatestVersion: async (cli) => latest[cli],
      applyUpdate: async (cli) => { applies += 1; await new Promise(resolve => setTimeout(resolve, 10)); installed[cli] = latest[cli]; },
    });
    const checking = updater.check({ trigger: 'manual' });
    const a = updater.update(); const b = updater.update();
    assert.equal(updater.snapshot().updating, true, 'busy must be visible before the first await resolves');
    release();
    const [checked, updatedA, updatedB] = await Promise.all([checking, a, b]);
    assert.equal(applies, 1, 'two updates started during check must share one operation');
    assert.equal(updatedA.updating, false); assert.equal(updatedB.updating, false); assert.equal(updatedA.hasUpdates, false); assert.equal(updatedB.hasUpdates, false);
    let release2; let firstRead2 = true; let applies2 = 0; let active = false;
    const guarded = new CliUpdater({
      pluginDir: root, now: () => 1700000210000, hasActiveInvocations: () => active,
      readInstalledVersion: async (cli) => { if (firstRead2) { firstRead2 = false; await new Promise(resolve => { release2 = resolve; }); } return installed[cli]; },
      readLatestVersion: async (cli) => latest[cli],
      applyUpdate: async () => { applies2 += 1; },
    });
    installed.codex2 = '1.0.0';
    const check2 = guarded.check({ trigger: 'manual' }); const pendingUpdate = guarded.update(); active = true; release2();
    await check2; await assert.rejects(() => pendingUpdate, (e) => e.code === 'UPDATE_BUSY');
    assert.equal(applies2, 0); assert.equal(guarded.snapshot().updating, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('updater cc2 rollback retains the backup and reports rollback failure; first install removes mismatched binary', async () => {
  const root = temp('cc2-rollback');
  try {
    const current = path.join(root, 'local/toolchains/cc2/current');
    const candidateDir = path.join(current, 'node_modules/@anthropic-ai/claude-code/bin'); fs.mkdirSync(candidateDir, { recursive: true });
    const dst = path.join(current, 'claude.exe'); fs.writeFileSync(dst, 'OLD'); fs.writeFileSync(path.join(candidateDir, 'claude.exe'), 'NEW');
    const updater = new CliUpdater({ pluginDir: root });
    updater._exec = async (args) => { if (args[0] === 'npm') return ''; return '2.0.0'; };
    updater._versionOf = async () => '2.0.0';
    const originalCopy = fs.copyFileSync; let restoreAttempted = false;
    fs.copyFileSync = (src, target, ...rest) => { if (String(src).includes('.rollback-') && String(target) === dst) { restoreAttempted = true; throw new Error('restore copy failed'); } return originalCopy(src, target, ...rest); };
    try { await assert.rejects(() => updater._defaultApplyUpdate('cc2', { toVersion: '1.0.0' }), /rollback failed/); } finally { fs.copyFileSync = originalCopy; }
    assert.equal(restoreAttempted, true);
    const rollback = fs.readdirSync(current).find(name => name.startsWith('claude.exe.rollback-'));
    assert.ok(rollback, 'rollback copy must be retained when restore fails');
    assert.equal(fs.readFileSync(path.join(current, rollback), 'utf8'), 'OLD');
    const root2 = temp('first-install');
    try {
      const source = path.join(root2, 'source.exe'); fs.writeFileSync(source, 'NEW');
      const first = new CliUpdater({ pluginDir: root2 }); first._sourcePath = () => source; first._versionOf = async () => '0.9.0';
      await assert.rejects(() => first._defaultApplyUpdate('codex2', { toVersion: '1.0.0' }), /version mismatch/);
      assert.equal(fs.existsSync(path.join(root2, 'local/toolchains/codex2/current/codex.exe')), false);
    } finally { fs.rmSync(root2, { recursive: true, force: true }); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('updater busy rejection is retryable on the same instance once invocations finish', async () => {
  const root = temp('busy-retry');
  try {
    const installed = { codex2: '1.0.0', agy2: '1.0.0', cc2: '1.0.0' }; const latest = { codex2: '1.1.0', agy2: '1.0.0', cc2: '1.0.0' };
    let active = true; let applies = 0;
    const updater = new CliUpdater({ pluginDir: root, now: () => 1700000300000, hasActiveInvocations: () => active, readInstalledVersion: async (cli) => installed[cli], readLatestVersion: async (cli) => latest[cli], applyUpdate: async (cli) => { applies += 1; installed[cli] = latest[cli]; } });
    await updater.check({ trigger: 'manual' });
    await assert.rejects(() => updater.update(), (e) => e.code === 'UPDATE_BUSY');
    assert.equal(applies, 0); assert.equal(updater.snapshot().updating, false);
    active = false;
    const done = await updater.update();
    assert.equal(applies, 1); assert.equal(done.updating, false); assert.equal(done.hasUpdates, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
