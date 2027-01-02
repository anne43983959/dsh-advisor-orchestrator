import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SettingsStore, readCentralCredential } from '../lib/settings-store.js';
import { discoverOfficialProviders, parseOfficialProviders, providerFamilies, PROVIDER_FAMILY_KEYWORDS } from '../lib/official-providers.js';
import { migrateWrite, verifyMigration, planMigration, loadVerifiedV2, persistV2, V2_PENDING_FILE, V2_FILE, MARKER_FILE } from '../lib/migration-core.js';
import { MultiLaneRuntime } from '../lib/lane-runtime.js';
import { ClaudeQuotaMonitor } from '../lib/claude-quota.js';
import { bridgeLegacyToV2, createV2LegacyStore } from '../lib/legacy-bridge.js';
import { AdvisorService } from '../lib/advisor-service.js';
import { ClaudeCodeAdapter } from '../lib/claude-adapter.js';
import { CodexOfficialAdapter } from '../lib/codex-adapter.js';
import { CodexAppServerAdapter } from '../lib/codex-appserver-adapter.js';
import { AntigravityOfficialAdapter } from '../lib/antigravity-adapter.js';
import { JsonSessionStore } from '../lib/state-store.js';
import { buildDisplayLanes } from '../lib/display-lanes.js';
import { validateAdvisorArgs, FINITE_COMMANDS, TOOL_PARAMETERS } from '../lib/contract.js';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { apply, handleCliSettingsRequest, handleQuotaRequest, handleDisplayRequest, handleControlRequest, handleNetworkTargetRequest, NETWORK_TARGET_API, QUOTA_API, DISPLAY_API, API_PREFIX } from '../lib/index.js';

const temp = (tag) => fs.mkdtempSync(path.join(os.tmpdir(), 'adv-v8-' + tag + '-'));
const mkSettings = (root) => new SettingsStore({ pluginDir: root, dshHome: path.join(root, 'home'), profile: 'web', hostKey: 'testhost' });

function writeCentral(root, refs) {
  const home = path.join(root, 'home');
  fs.mkdirSync(home, { recursive: true });
  const lines = ['version: 1', 'records: {}', 'refs:'];
  for (const [key, value] of Object.entries(refs)) lines.push('  ' + key + ': ' + value);
  fs.writeFileSync(path.join(home, '.credentials.yaml'), lines.join('\n') + '\n', 'utf8');
}

const DEFAULT_PROVIDERS = [
  { id: 'test-chatgpt', displayName: 'Test ChatGPT', api: 'openai-responses', apiKeyEnv: 'UNIT_TEST_CHATGPT_REF', baseURL: 'https://api.unit.test/v1', entryId: 'llm-pi-ai-test-chatgpt', models: [{ id: 'gpt-6.3-astra' }] },
  { id: 'test-chatgpt-alt', displayName: 'Test ChatGPT Alt', api: 'openai-responses', apiKeyEnv: 'UNIT_TEST_CHATGPT_ALT_REF', baseURL: 'https://alt.unit.test/v1', entryId: 'llm-pi-ai-test-chatgpt-alt', models: [{ id: 'gpt-6.2-sol' }] },
  { id: 'test-chatgpt-nokey', displayName: 'Test ChatGPT No Key', api: 'openai-responses', apiKeyEnv: 'UNIT_TEST_MISSING_REF', baseURL: 'https://nokey.unit.test/v1', entryId: 'llm-pi-ai-test-chatgpt-nokey', models: [{ id: 'gpt-6.1-terra' }] },
  { id: 'test-gemini', displayName: 'Test Gemini', api: 'google-generative-ai', apiKeyEnv: 'UNIT_TEST_GEMINI_REF', baseURL: 'https://api.unit.test/v1beta', entryId: 'llm-pi-ai-test-gemini', models: [{ id: 'gemini-4-hydrogen' }] },
  { id: 'test-claude', displayName: 'Test Claude', api: 'anthropic-messages', apiKeyEnv: 'UNIT_TEST_CLAUDE_REF', baseURL: 'https://api.unit.test', entryId: 'llm-pi-ai-test-claude', models: [{ id: 'claude-fable-5-2' }] },
  { id: 'test-claude-alt', displayName: 'Test Claude Alt', api: 'anthropic-messages', apiKeyEnv: 'UNIT_TEST_CLAUDE_ALT_REF', baseURL: 'https://alt.unit.test', entryId: 'llm-pi-ai-test-claude-alt', models: [{ id: 'claude-opus-5' }] },
  { id: 'test-completions', displayName: 'Test Completions', api: 'openai-completions', apiKeyEnv: 'UNIT_TEST_COMPLETIONS_REF', baseURL: 'https://api.unit.test', entryId: 'llm-pi-ai-test-completions', models: [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }] },
];

const DEFAULT_REFS = {
  UNIT_TEST_CHATGPT_REF: 'unit-test-fake-chatgpt-credential',
  UNIT_TEST_CHATGPT_ALT_REF: 'unit-test-fake-chatgpt-alt-credential',
  UNIT_TEST_GEMINI_REF: 'unit-test-fake-gemini-credential',
  UNIT_TEST_CLAUDE_REF: 'unit-test-fake-claude-credential',
  UNIT_TEST_CLAUDE_ALT_REF: 'unit-test-fake-claude-alt-credential',
  UNIT_TEST_COMPLETIONS_REF: 'unit-test-fake-completions-credential',
};

function providerYaml(p, prefix = '') {
  const models = Array.isArray(p.models) && p.models.length ? p.models : [{ id: 'ignored-model-id' }];
  const lines = [
    '- id: ' + p.entryId,
    '  name: "@deepseek-ai/dsh-llm-pi-ai/provider"',
    '  config:',
    '    provider: ' + p.id,
    '    displayName: ' + p.displayName,
    '    apiKeyEnv: ' + p.apiKeyEnv,
    '    api: ' + p.api,
    '    baseURL: ' + p.baseURL,
    '    models:',
  ];
  for (const m of models) {
    lines.push('      - id: ' + m.id);
    if (m.name) lines.push('        name: ' + m.name);
    if (m.displayName) lines.push('        displayName: ' + m.displayName);
  }
  lines.push('    reasoning: medium');
  return lines.map(line => prefix + line).join('\n');
}

function writeOfficialProviders(root, providers = DEFAULT_PROVIDERS) {
  const dir = path.join(root, 'home', 'profiles', 'web');
  fs.mkdirSync(dir, { recursive: true });
  const text = ['- insert:', ...providers.map((p) => providerYaml(p, '    ')), ...providers.map((p) => providerYaml(p))].join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'cordis.patch.yml'), text, 'utf8');
}

function writeFixture(root, { refs = DEFAULT_REFS, providers = DEFAULT_PROVIDERS } = {}) {
  writeCentral(root, refs);
  writeOfficialProviders(root, providers);
}

function allText(dir) {
  let out = '';
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) out += allText(target);
    else out += '\n' + fs.readFileSync(target, 'utf8');
  }
  return out;
}

test('contract exposes 19 tools and validates selectors/defaults', () => {
  assert.equal(Object.keys(FINITE_COMMANDS).length, 19);
  assert.equal(Object.keys(TOOL_PARAMETERS).length, 19);
  assert.equal(validateAdvisorArgs('codex_consult', { task_kind: 'advice', prompt: 'x' }).cli, undefined);
  assert.equal(validateAdvisorArgs('codex_consult', { cli: 'codex2', task_kind: 'advice', prompt: 'x' }).cli, 'codex2');
  assert.equal(validateAdvisorArgs('codex_continue', { prompt: 'x' }).cli, undefined);
  assert.equal(validateAdvisorArgs('antigravity_consult', { prompt: 'x' }).cli, undefined);
  assert.equal(validateAdvisorArgs('antigravity_consult', { cli: 'agy2', prompt: 'x' }).cli, 'agy2');
  assert.throws(() => validateAdvisorArgs('claude_consult', { prompt: 'x' }), /cli is required/);
  assert.equal(validateAdvisorArgs('claude_consult', { cli: 'cc2', prompt: 'x' }).cli, 'cc2');
  assert.throws(() => validateAdvisorArgs('antigravity_consult', { cli: 'agy3', prompt: 'x' }), /cli must be/);
  assert.deepEqual(validateAdvisorArgs('adv_lanes', {}), {});
  assert.throws(() => validateAdvisorArgs('adv_lanes', { cli: 'codex1' }), /unsupported argument/);
});

test('provider discovery enumerates official pi-ai provider aliases, deduplicates patch entries and stays secret-free', () => {
  const root = temp('discover');
  try {
    writeFixture(root);
    const discovered = discoverOfficialProviders({ dshHome: path.join(root, 'home'), profile: 'web' });
    assert.equal(discovered.length, DEFAULT_PROVIDERS.length);
    assert.deepEqual([...new Set(discovered.map((p) => p.id))].sort(), DEFAULT_PROVIDERS.map((p) => p.id).sort());
    assert.equal(discovered.find((p) => p.id === 'test-chatgpt').displayName, 'Test ChatGPT');
    assert.equal(discovered.find((p) => p.id === 'test-chatgpt').apiKeyEnv, 'UNIT_TEST_CHATGPT_REF');
    assert.equal(discovered.find((p) => p.id === 'test-gemini').api, 'google-generative-ai');
    assert.equal(discovered.find((p) => p.id === 'test-completions').api, 'openai-completions');
    assert.deepEqual(discovered.find((p) => p.id === 'test-chatgpt').models, [{ id: 'gpt-6.3-astra' }]);
    assert.deepEqual(discovered.find((p) => p.id === 'test-gemini').models, [{ id: 'gemini-4-hydrogen' }]);
    const st = mkSettings(root);
    const pub = st.publicState();
    assert.equal(pub.providers.length, DEFAULT_PROVIDERS.length);
    assert.equal(pub.providers.find((p) => p.id === 'test-chatgpt').display_name, 'Test ChatGPT');
    assert.equal(pub.providers.find((p) => p.id === 'test-chatgpt').api, 'openai-responses');
    assert.deepEqual(pub.providers.find((p) => p.id === 'test-chatgpt').families, ['codex']);
    assert.deepEqual(pub.providers.find((p) => p.id === 'test-gemini').families, ['antigravity']);
    assert.deepEqual(pub.providers.find((p) => p.id === 'test-claude').families, ['claude']);
    assert.deepEqual(pub.providers.find((p) => p.id === 'test-completions').families, []);
    assert(!JSON.stringify(pub.providers).includes('baseURL'));
    assert(!JSON.stringify(pub).includes('api.unit.test'));
    assert(!JSON.stringify(pub).includes('UNIT_TEST_CHATGPT_REF'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('provider family keyword matching is case-insensitive and ignores digit-only model names', () => {
  assert.deepEqual(PROVIDER_FAMILY_KEYWORDS.codex, ['ChatGPT', 'GPT', 'OpenAI', 'Codex', 'Astra', 'Sol', 'Luna', 'Terra']);
  assert.deepEqual(PROVIDER_FAMILY_KEYWORDS.antigravity, ['Gemini', 'Google', 'Antigravity', 'AGY', 'Carbon', 'Neon', 'Hydrogen', 'Helium']);
  assert.deepEqual(PROVIDER_FAMILY_KEYWORDS.claude, ['Claude', 'Anthropic', 'Claude Code', 'Fable', 'Haiku', 'Opus', 'Sonnet']);
  for (const keywords of Object.values(PROVIDER_FAMILY_KEYWORDS)) for (const keyword of keywords) assert.equal(/[0-9]/.test(keyword), false);
  assert.deepEqual(providerFamilies({ models: [{ id: 'gpt-6.3-astra' }] }), ['codex']);
  assert.deepEqual(providerFamilies({ models: [{ id: 'X-LUNA-1' }] }), ['codex']);
  assert.deepEqual(providerFamilies({ models: [{ name: 'Model by OpenAI' }] }), ['codex']);
  assert.deepEqual(providerFamilies({ models: [{ displayName: 'Codex auto review' }] }), ['codex']);
  assert.deepEqual(providerFamilies({ models: [{ id: 'gemini-4-hydrogen' }] }), ['antigravity']);
  assert.deepEqual(providerFamilies({ models: [{ id: 'x-agy-model' }] }), ['antigravity']);
  assert.deepEqual(providerFamilies({ models: [{ name: 'Google Antigravity' }] }), ['antigravity']);
  assert.deepEqual(providerFamilies({ models: [{ id: 'claude-fable-5-2' }] }), ['claude']);
  assert.deepEqual(providerFamilies({ models: [{ name: 'Anthropic Claude Code' }] }), ['claude']);
  assert.deepEqual(providerFamilies({ models: [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }] }), []);
  assert.deepEqual(providerFamilies({ models: [{ id: '6.3-5-2' }] }), []);
  assert.deepEqual(providerFamilies({}), []);
});

test('settings store selects only official provider aliases; no independent API URL, model, writing model, auth mode or credential field', () => {
  const root = temp('settings');
  try {
    writeFixture(root);
    const credentialsFile = path.join(root, 'home', '.credentials.yaml');
    const centralBefore = fs.readFileSync(credentialsFile, 'utf8');
    const st = mkSettings(root);
    assert.throws(() => st.saveApi('cc2', { provider_id: 'test-claude', apiKey: 'raw-secret-must-not-pass' }), (e) => e.code === 'RAW_SECRET_REJECTED');
    for (const field of ['base_url', 'model', 'writing_model', 'auth_mode', 'key_ref']) {
      assert.throws(() => st.saveApi('cc2', { provider_id: 'test-claude', [field]: 'independent-setting' }), (e) => e.code === 'INVALID_ARGUMENTS');
    }
    assert.throws(() => st.saveApi('cc2', {}), (e) => e.code === 'PROVIDER_REQUIRED');
    assert.throws(() => st.saveApi('cc2', { provider_id: 'no-such-provider' }), (e) => e.code === 'API_PROVIDER_NOT_FOUND');
    assert.throws(() => st.saveApi('codex2', { provider_id: 'test-chatgpt-nokey' }), (e) => e.code === 'CREDENTIAL_REF_MISSING');

    let pub = st.saveApi('cc2', { provider_id: 'test-claude' });
    assert.equal(pub.revision, 1);
    assert.equal(pub.lanes.cc2.desiredRevision, 1);
    assert.equal(pub.lanes.cc2.appliedRevision, 0);
    assert.equal(pub.custom.cc2.provider_id, 'test-claude');
    assert.equal(pub.custom.cc2.provider.id, 'test-claude');
    assert.equal(pub.custom.cc2.provider.api, 'anthropic-messages');
    assert.equal(pub.custom.cc2.configured, true);
    assert(!JSON.stringify(pub).includes('unit-test-fake-claude-credential'));
    assert(!JSON.stringify(pub).includes('api.unit.test'));
    const stateText = fs.readFileSync(path.join(root, 'local/hosts/testhost/cli-settings.json'), 'utf8');
    assert.match(stateText, /"provider_id": "test-claude"/);
    assert(!/base_url|writing_model|key_ref|"model"\s*:/.test(stateText));
    assert(!stateText.includes('api.unit.test'));
    assert(!stateText.includes('unit-test-fake-claude-credential'));
    assert.equal(fs.existsSync(path.join(root, 'local/secrets')), false);
    assert.throws(() => st.apply('cc2', 0), (e) => e.code === 'REVISION_CONFLICT');

    pub = st.apply('cc2', 1);
    assert.equal(pub.lanes.cc2.appliedRevision, 1);
    assert.equal(pub.lanes.cc2.configApplyState, 'applied');
    const applied = JSON.parse(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/cc2/advisor-applied.json'), 'utf8'));
    assert.equal(applied.providerId, 'test-claude');
    assert.equal(applied.keyRef, 'UNIT_TEST_CLAUDE_REF');
    assert.equal(applied.auth_mode, 'x-api-key');
    assert.equal(applied.revision, 1);
    assert.equal(applied.model, undefined);
    assert.equal(applied.writing_model, undefined);
    assert.equal(fs.existsSync(path.join(root, 'local/hosts/testhost/homes/cc2/settings.json')), false);
    assert(!allText(path.join(root, 'local')).includes('unit-test-fake-claude-credential'));

    st.saveApi('cc2', { provider_id: 'test-claude-alt' });
    assert.equal(st.state.lanes.cc2.configApplyState, 'pending');
    assert.equal(st.state.lanes.cc2.appliedRevision, 1);
    assert.equal(st.state.lanes.cc2.secretVersion, 2);
    assert.equal(st.apply('cc2', 2).lanes.cc2.appliedRevision, 2);
    const st2 = mkSettings(root);
    assert.equal(st2.state.custom.cc2.provider_id, 'test-claude-alt');
    assert.equal(st2.getApiKey('cc2'), 'unit-test-fake-claude-alt-credential');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/cc2/advisor-applied.json'), 'utf8')).providerId, 'test-claude-alt');
    assert(!allText(path.join(root, 'local')).includes('unit-test-fake-claude-alt-credential'));
    assert.equal(fs.readFileSync(credentialsFile, 'utf8'), centralBefore);

    st.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    const codexConfig = fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/codex2/config.toml'), 'utf8');
    assert.match(codexConfig, /model_provider = "advisor_api1"/);
    assert.match(codexConfig, /wire_api = "responses"/);
    assert.match(codexConfig, /env_key = "ADVISOR_CODEX2_API_KEY"/);
    assert(!/^model\s*=/m.test(codexConfig));
    const codexApplied = JSON.parse(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/codex2/advisor-applied.json'), 'utf8'));
    assert.equal(codexApplied.providerId, 'test-chatgpt');
    assert.equal(codexApplied.model, undefined);

    st.saveApi('agy2', { provider_id: 'test-gemini' }, { requireApply: true });
    const agySettings = JSON.parse(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/agy2/.gemini/antigravity-cli/settings.json'), 'utf8'));
    assert.deepEqual(agySettings, { modelProvider: 'gemini' });

    st.clearApiProvider('cc2');
    assert.equal(st.getApiKey('cc2'), null);
    assert.equal(st.state.custom.cc2, undefined);
    assert.equal(st.state.lanes.cc2.configApplyState, 'failed');
    assert.equal(st.state.lanes.cc2.lastApplyError, 'provider_cleared');
    assert.equal(fs.readFileSync(credentialsFile, 'utf8'), centralBefore);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('settings store allows cross-protocol official providers and leaves protocol errors to CLI runtime', () => {
  const root = temp('settings-cross-protocol');
  try {
    writeFixture(root);
    const st = mkSettings(root);
    const saved = st.saveApi('codex2', { provider_id: 'test-gemini' }, { requireApply: true });
    assert.equal(saved.custom.codex2.provider_id, 'test-gemini');
    assert.equal(saved.custom.codex2.provider.api, 'google-generative-ai');
    assert.equal(saved.custom.codex2.configured, true);
    assert.equal(saved.lanes.codex2.configApplyState, 'applied');
    assert.equal(saved.lanes.codex2.appliedRevision, saved.lanes.codex2.desiredRevision);
    const config = fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/codex2/config.toml'), 'utf8');
    assert.match(config, /base_url = "https:\/\/api\.unit\.test\/v1beta"/);
    assert.match(config, /wire_api = "responses"/);
    const applied = JSON.parse(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/codex2/advisor-applied.json'), 'utf8'));
    assert.equal(applied.providerId, 'test-gemini');
    assert.equal(applied.providerApi, 'google-generative-ai');
    assert.equal(st.configFor('codex2').provider_api, 'google-generative-ai');
    assert.equal(st.enabled('codex2'), true);
    st.verifyApplied('codex2');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});


test('network target returns sanitized current-provider origin for API lanes and follows provider switches', async () => {
  const root = temp('network-target');
  try {
    writeFixture(root);
    const st = mkSettings(root);
    st.saveApi('codex2', { provider_id: 'test-chatgpt' });
    st.saveApi('agy2', { provider_id: 'test-gemini' });
    st.saveApi('cc2', { provider_id: 'test-claude-alt' });
    assert.equal(st.networkTarget('codex1'), null);
    assert.equal(st.networkTarget('codex2'), 'https://api.unit.test');
    assert.equal(st.networkTarget('agy2'), 'https://api.unit.test');
    assert.equal(st.networkTarget('cc2'), 'https://alt.unit.test');
    st.saveApi('codex2', { provider_id: 'test-chatgpt-alt' });
    assert.equal(st.networkTarget('codex2'), 'https://alt.unit.test');
    const read = async cli => await handleNetworkTargetRequest(new Request('http://localhost' + NETWORK_TARGET_API + '?cli=' + cli), st);
    let res = await read('codex2'); let body = await res.json(); assert.equal(res.status, 200); assert.equal(body.ok, true); assert.equal(body.cli, 'codex2'); assert.equal(body.target, 'https://alt.unit.test'); assert.equal(JSON.stringify(body).includes('/v1'), false);
    res = await read('agy2'); body = await res.json(); assert.equal(body.target, 'https://api.unit.test');
    res = await read('cc2'); body = await res.json(); assert.equal(body.target, 'https://alt.unit.test');
    res = await handleNetworkTargetRequest(new Request('http://localhost' + NETWORK_TARGET_API + '?cli=codex1'), st); assert.equal(res.status, 400);
    res = await handleNetworkTargetRequest(new Request('http://localhost' + NETWORK_TARGET_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cli: 'codex2' }) }), st); assert.equal(res.status, 405);
    const injected = new SettingsStore({ pluginDir: root, dshHome: path.join(root, 'home'), profile: 'web', hostKey: 'testhost', providers: [{ id: 'probe-provider', displayName: 'Probe Provider', api: 'openai-responses', baseURL: 'https://probe-user:probe-pass@secure.unit.test/v1/chat?token=probe-query', apiKeyEnv: 'UNIT_TEST_CHATGPT_REF' }] });
    injected.state.custom.codex2 = { provider_id: 'probe-provider' };
    assert.equal(injected.networkTarget('codex2'), 'https://secure.unit.test');
    const clean = await (await handleNetworkTargetRequest(new Request('http://localhost' + NETWORK_TARGET_API + '?cli=codex2'), injected)).json();
    assert.equal(clean.target, 'https://secure.unit.test'); assert.equal(JSON.stringify(clean).includes('probe-user'), false); assert.equal(JSON.stringify(clean).includes('probe-pass'), false); assert.equal(JSON.stringify(clean).includes('probe-query'), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('save-and-apply route selects an official provider, rejects raw keys and switches apply immediately', async () => {
  const root = temp('route');
  try {
    writeFixture(root);
    const st = mkSettings(root);
    const url = 'http://localhost/api/dsh-advisor-orchestrator/cli-settings';
    let response = await handleCliSettingsRequest(new Request(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'save-api-and-apply', cli: 'codex2', provider_id: 'test-chatgpt' }),
    }), st);
    let body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.lanes.codex2.configApplyState, 'applied');
    assert.equal(body.lanes.codex2.appliedRevision, 1);
    assert.equal(body.custom.codex2.provider_id, 'test-chatgpt');
    assert.ok(body.providers.some((p) => p.id === 'test-chatgpt'));
    assert.ok(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/codex2/config.toml'), 'utf8').includes('wire_api = "responses"'));
    const fakeService = { multi: { lanes: () => [{ cli: 'codex2', status: 'ready', enabled: true, reason: null }] } };
    const getResponse = await handleCliSettingsRequest(new Request(url, { method: 'GET' }), st, fakeService);
    const getBody = await getResponse.json();
    assert.equal(getResponse.status, 200);
    assert.equal(Array.isArray(getBody.lanes), false);
    assert.equal(getBody.lanes.codex2.configApplyState, 'applied');
    assert.equal(getBody.runtime_lanes.length, 1);
    assert.equal(getBody.runtime_lanes[0].status, 'ready');
    assert(!allText(path.join(root, 'local')).includes('unit-test-fake-chatgpt-credential'));

    response = await handleCliSettingsRequest(new Request(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'save-api-and-apply', cli: 'codex2', provider_id: 'test-chatgpt', apiKey: 'raw' }),
    }), st);
    body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.error.code, 'RAW_SECRET_REJECTED');

    response = await handleCliSettingsRequest(new Request(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'save-api-and-apply', cli: 'codex2', provider_id: 'test-chatgpt', model: 'independent-model' }),
    }), st);
    body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.error.code, 'INVALID_ARGUMENTS');

    response = await handleCliSettingsRequest(new Request(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'clear-api-provider', cli: 'codex2' }),
    }), st);
    body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.custom.codex2, null);

    response = await handleCliSettingsRequest(new Request(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set-login-enabled', cli: 'cc1', enabled: true }),
    }), st);
    body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.lanes.cc1.configApplyState, 'applied');
    assert.equal(body.lanes.cc1.appliedRevision, body.lanes.cc1.desiredRevision);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('origin validation rejects userinfo http nonlocal and secret query', () => {
  const root = temp('url');
  try {
    const providers = [{ ...DEFAULT_PROVIDERS[0], baseURL: 'http://example.test/v1' }];
    writeFixture(root, { providers });
    const st = mkSettings(root);
    assert.throws(() => st.saveApi('codex2', { provider_id: 'test-chatgpt' }), (e) => e.code === 'API_PROVIDER_INVALID');
    const localProviders = [{ ...DEFAULT_PROVIDERS[0], baseURL: 'http://127.0.0.1:1234/v1' }];
    writeOfficialProviders(root, localProviders);
    const st2 = mkSettings(root);
    st2.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    assert.ok(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/codex2/config.toml'), 'utf8').includes('base_url = "http://127.0.0.1:1234/v1"'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function fixture() {
  return {
    version: 1, savedAt: 1700000000000,
    sessions: [{
      sessionId: 'sid-both', cwd: 'C:/work', createdAt: 1, updatedAt: 2,
      codexThreadId: '11111111-1111-4111-8111-111111111111', codexModel: 'gpt-x', codexReasoningEffort: 'high',
      firstTurnInjected: true, codexPromptVersion: 'v1', codexPromptMode: 'advisor', transcript: 'codex visible',
      entries: [{ kind: 'codex-reply', text: 'codex visible' }], lastStatus: 'idle', currentInvocationId: null,
      antigravity: {
        conversationId: '22222222-2222-4222-8222-222222222222', model: 'gemini-x', promptVersion: 'p', promptMode: 'advisor',
        transcript: 'gemini visible', entries: [{ kind: 'antigravity-reply', text: 'gemini visible' }],
        usage: { input_tokens: 1 }, updatedAt: 3, status: 'idle', running: false,
      },
    }, { sessionId: 'sid-history', createdAt: 4, updatedAt: 5, codexThreadId: null, transcript: 'old codex only', entries: [] },
    { sessionId: 'sid-other', createdAt: 6, updatedAt: 7, codexThreadId: null, transcript: '', entries: [], lastStatus: 'idle' }],
  };
}

test('migration offline preserves both active ADV IDs losslessly and verifies marker', () => {
  const sd = temp('migration');
  try {
    fs.writeFileSync(path.join(sd, 'sessions.json'), JSON.stringify(fixture(), null, 2));
    const src = fs.readFileSync(path.join(sd, 'sessions.json'));
    const p = planMigration({ stateDir: sd });
    assert.equal(p.built.counts.codex1, 2);
    assert.equal(p.built.counts.agy1, 1);
    const r = migrateWrite({ stateDir: sd, now: 1700000001000 });
    assert.equal(r.alreadyMigrated, false);
    assert.ok(fs.existsSync(r.backup));
    assert.deepEqual(fs.readFileSync(path.join(sd, 'sessions.json')), src);
    const m = verifyMigration({ stateDir: sd, now: 1700000002000 });
    assert.equal(m.state, 'verified');
    assert.equal(m.mappings.find((x) => x.sessionId === 'sid-both' && x.lane === 'codex1').nativeId, '11111111-1111-4111-8111-111111111111');
    assert.equal(m.mappings.find((x) => x.sessionId === 'sid-both' && x.lane === 'agy1').nativeId, '22222222-2222-4222-8222-222222222222');
    const t = JSON.parse(fs.readFileSync(path.join(sd, 'sessions.v2.json'), 'utf8'));
    const both = t.sessions.find((x) => x.sessionId === 'sid-both');
    assert.equal(both.lanes.codex1.nativeId, '11111111-1111-4111-8111-111111111111');
    assert.equal(both.lanes.agy1.usage.input_tokens, 1);
    for (const l of ['codex2', 'agy2', 'cc1', 'cc2']) assert.equal(both.lanes[l], undefined);
    assert.equal(t.sessions.find((x) => x.sessionId === 'sid-history').lanes.codex1.nativeId, null);
    assert.equal(t.sessions.find((x) => x.sessionId === 'sid-other').lanes.codex1, undefined);
    assert.equal(loadVerifiedV2({ stateDir: sd }).marker.state, 'verified');
    assert.equal(migrateWrite({ stateDir: sd, now: 1700000003000 }).alreadyMigrated, true);
  } finally {
    fs.rmSync(sd, { recursive: true, force: true });
  }
});

test('migration refuses running flags and divergence after rollback writes', () => {
  const sd = temp('migration2');
  try {
    const f = fixture();
    f.sessions[0].lastStatus = 'running';
    fs.writeFileSync(path.join(sd, 'sessions.json'), JSON.stringify(f));
    assert.throws(() => migrateWrite({ stateDir: sd }), (e) => e.code === 'MIGRATION_NOT_IDLE');
    f.sessions[0].lastStatus = 'idle';
    fs.writeFileSync(path.join(sd, 'sessions.json'), JSON.stringify(f));
    migrateWrite({ stateDir: sd });
    verifyMigration({ stateDir: sd });
    f.sessions[1].updatedAt = 999;
    fs.writeFileSync(path.join(sd, 'sessions.json'), JSON.stringify(f));
    assert.throws(() => loadVerifiedV2({ stateDir: sd }), (e) => e.code === 'MIGRATION_DIVERGED');
    fs.writeFileSync(path.join(sd, 'sessions.json'), JSON.stringify(fixture()));
    fs.appendFileSync(path.join(sd, 'sessions.v2.json'), ' ');
    assert.throws(() => loadVerifiedV2({ stateDir: sd }), (e) => e.code === 'MIGRATION_UNVERIFIED');
  } finally {
    fs.rmSync(sd, { recursive: true, force: true });
  }
});

function fakeFactory(calls) {
  return (cli) => ({
    dispose() {}, async disposeAsync() {},
    async runTurn(opts) {
      calls.push({ cli, opts });
      if (cli === 'codex2') return { threadId: opts.threadId || '33333333-3333-4333-8333-333333333333', output: 'codex2 answer', usage: { input_tokens: 2 } };
      if (cli === 'agy2') return { conversationId: opts.conversationId || '44444444-4444-4444-8444-444444444444', output: 'agy2 answer', usage: { input_tokens: 3 } };
      return { nativeId: opts.sessionId || '55555555-5555-4555-8555-555555555555', output: cli + ' answer', usage: { input_tokens: 4 } };
    },
  });
}

test('multi-lane runtime uses selected official providers, passes Codex model overrides only when requested and persists v2 mappings', async () => {
  const root = temp('runtime');
  const sd = temp('state');
  try {
    writeFixture(root);
    const st = mkSettings(root);
    st.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    st.saveApi('agy2', { provider_id: 'test-gemini' }, { requireApply: true });
    st.saveApi('cc2', { provider_id: 'test-claude' }, { requireApply: true });
    st.setLoginEnabled('cc1', true);
    const calls = [];
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: fakeFactory(calls) });
    let q = 0;
    rt.claudeQuota = new ClaudeQuotaMonitor({ queryClaude: async () => {
      q++;
      return { status: 'ok', plan: 'test', five_hour: { remaining_percent: 80 }, weekly: { remaining_percent: 60 } };
    } });
    let r = await rt.consult('cc2', 's1', { prompt: 'hello cc2' });
    assert.equal(r.ok, true);
    assert.equal(r.cli, 'cc2');
    assert.equal(r.native_id, '55555555-5555-4555-8555-555555555555');
    assert.equal(r.session_id, 's1');
    assert.equal(calls[0].opts.model, undefined);
    r = await rt.consult('cc2', 's1', { prompt: 'again' });
    assert.equal(calls[1].opts.sessionId, '55555555-5555-4555-8555-555555555555');
    assert.equal(r.ok, true);

    const a = rt.codexConsult('codex2', 's1', { prompt: 'codex work', model: 'gpt-x', reasoningEffort: 'high' });
    assert.equal(a.status, 'running');
    assert.throws(() => rt.codexConsult('codex2', 's1', { prompt: 'second same lane' }), (e) => e.code === 'INVOCATION_RUNNING');
    const done = await rt.wait('s1', a.invocation_id, 5000);
    assert.equal(done.ok, true);
    assert.equal(done.final_output, 'codex2 answer');
    const codexCall = calls.findLast((c) => c.cli === 'codex2');
    assert.equal(codexCall.opts.model, 'gpt-x');
    assert.equal(codexCall.opts.reasoningEffort, 'high');
    assert.equal(codexCall.opts.threadId, null);
    const again = rt.codexConsult('codex2', 's1', { prompt: 'next' });
    await rt.wait('s1', again.invocation_id, 5000);
    const codexAgain = calls.findLast((c) => c.cli === 'codex2');
    assert.equal(codexAgain.opts.threadId, '33333333-3333-4333-8333-333333333333');
    assert.equal(codexAgain.opts.model, undefined);
    assert.equal(codexAgain.opts.reasoningEffort, undefined);

    const g = await rt.antigravityConsult('agy2', 's1', { prompt: 'gemini work' });
    assert.equal(g.ok, true);
    assert.equal(g.native_id, '44444444-4444-4444-8444-444444444444');
    assert.equal(calls.findLast((c) => c.cli === 'agy2').opts.model, undefined);
    const c = await rt.consult('cc1', 's1', { prompt: 'claude login' });
    assert.equal(c.ok, true);
    assert.equal(q, 1);
    assert.equal(rt.claudeQuota.getCachedSnapshot().ok, true);
    assert.throws(() => rt.cancel('s1', 'inv-00000000-0000-4000-8000-000000000000'), (e) => e.code === 'INVOCATION_NOT_FOUND');
    assert.equal(rt.lanes().length, 6);
    assert.equal(rt.lanes().find((x) => x.cli === 'codex2').has_quota, false);
    const rt2 = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: fakeFactory(calls) });
    const r2 = await rt2.consult('cc2', 's1', { prompt: 'after reload' });
    assert.equal(r2.ok, true);
    assert.equal(calls.findLast((c) => c.cli === 'cc2').opts.sessionId, '55555555-5555-4555-8555-555555555555');
    await rt.disposeAsync();
    await rt2.disposeAsync();
    assert(!allText(path.join(root, 'local')).includes('unit-test-fake-'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(sd, { recursive: true, force: true });
  }
});

test('client settings renders right-aligned pill switches, official-provider dropdowns and one save-apply button per API lane', () => {
  const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  const start = code.indexOf("var CLI_SETTINGS = '/api/dsh-advisor-orchestrator/cli-settings';");
  const end = code.indexOf('function AdvisorTabTitle()', start);
  assert.ok(start > 0 && end > start);
  const settingsCode = code.slice(start, end);
  for (const forbidden of ['apiKey', "type:'password'", 'base_url', 'writing_model', 'key_ref', 'auth_mode', '模型 ID', '中央凭据代号', "type:'url'", 'placeholder:\'https://']) {
    assert.equal(settingsCode.includes(forbidden), false, forbidden);
  }
  assert.equal(settingsCode.includes("action:'save-api-and-apply'"), true);
  assert.equal(settingsCode.includes("action:'clear-api-provider'"), true);
  assert.equal(settingsCode.includes('provider_id'), true);
  assert.equal(settingsCode.includes('data.providers'), true);
  assert.equal(settingsCode.includes('p.api === item.protocol'), false);
  assert.equal(settingsCode.includes('p.families.indexOf(item.family) !== -1'), true);
  assert.equal(settingsCode.includes("family:'codex'"), true);
  assert.equal(settingsCode.includes("family:'antigravity'"), true);
  assert.equal(settingsCode.includes("family:'claude'"), true);
  assert.equal(settingsCode.includes('refreshProviders'), true);
  assert.equal(settingsCode.includes('toggleProviderMenu'), true);
  assert.equal(settingsCode.includes("cache:'no-store'"), true);
  assert.equal(settingsCode.includes('请选择官方已配置的供应商'), true);
  assert.equal(settingsCode.includes('(p.display_name || p.id) + \' · \' + p.id'), false);
  assert.equal(settingsCode.includes('刷新状态'), true);
  assert.equal(settingsCode.includes('check-cli-updates'), true);
  assert.equal(settingsCode.includes('update-clis'), true);
  assert.equal(settingsCode.includes('检查更新'), true);
  assert.equal(settingsCode.includes('点击更新'), true);
  assert.equal(settingsCode.includes('currentVersion'), true);
  assert.equal(settingsCode.includes('latestVersion'), true);
  assert.equal(settingsCode.includes('dao-set-desc'), false);
  assert.equal(settingsCode.includes('已选 '), false);
  assert.equal(settingsCode.includes('API 代号'), false);
  assert.match(settingsCode, /corner-shape:round/);
  assert.match(settingsCode, /\.dao-settings,\.dao-settings \*\{corner-shape:round\}/);
  assert.match(settingsCode, /\.dao-set-login-row\{[^}]*justify-content:space-between/);
  assert.match(settingsCode, /\.dao-set-switch\{[^}]*width:36px;height:20px;[^}]*border-radius:999px;corner-shape:round/);
  assert.match(settingsCode, /\.dao-set-thumb\{[^}]*width:16px;height:16px;border-radius:50%;corner-shape:round/);

  let loaded;
  const window = { __ModuleLoader__: { load(spec) { loaded = spec; } } };
  new Function('window', code)(window);
  const ReactStub = { createElement(...args) { return args; }, useState(value) { return [value, () => {}]; }, useEffect() {}, useRef(value) { return { current: value }; } };
  const mod = loaded.factory((id) => { if (id === 'react') return ReactStub; throw new Error('unexpected module ' + id); });
  const tree = mod.components.AdvisorSettingsPage();
  const collected = [];
  (function walk(node) {
    if (!Array.isArray(node)) return;
    collected.push(node);
    for (const child of node) walk(child);
  })(tree);
  const switches = collected.filter((node) => node[0] === 'button' && node[1] && node[1].role === 'switch');
  assert.equal(switches.length, 3);
  for (const sw of switches) {
    assert.equal(sw[1].className, 'dao-set-switch');
    assert.equal(sw[1]['aria-checked'], false);
    assert.equal(sw[1].disabled, true);
    assert.equal(sw[2][0], 'span');
    assert.equal(sw[2][1].className, 'dao-set-thumb');
  }
  assert.equal(collected.filter((node) => node[0] === 'select').length, 0);
  const providerTriggers = collected.filter((node) => node[0] === 'button' && node[1] && String(node[1].className || '').includes('dao-set-select-trigger'));
  assert.equal(providerTriggers.length, 3);
  for (const trigger of providerTriggers) {
    assert.equal(trigger[1].className, 'dao-set-input dao-set-select-trigger');
    assert.equal(trigger[1].disabled, true);
    assert.equal(trigger[1]['aria-haspopup'], 'listbox');
    assert.equal(trigger[1]['aria-expanded'], 'false');
  }
  assert.equal(collected.filter((node) => node[0] === 'input').length, 0);
  const saveButtons = collected.filter((node) => node[0] === 'button' && node.slice(2).includes('保存并应用'));
  assert.equal(saveButtons.length, 3);
  for (const button of saveButtons) assert.equal(button[1].disabled, true);
  assert.match(JSON.stringify(tree), /供应商/);
  const refreshButtons = collected.filter((node) => node[0] === 'button' && node.slice(2).includes('刷新状态'));
  assert.equal(refreshButtons.length, 1);
  const updateButtons = collected.filter((node) => node[0] === 'button' && node.slice(2).includes('检查更新'));
  assert.equal(updateButtons.length, 1);
  assert.equal(updateButtons[0][1].disabled, true);
});


test('cli-settings GET discovers official provider changes without recreating the settings store', async () => {
  const root = temp('provider-refresh');
  try {
    writeFixture(root);
    const store = mkSettings(root);
    const url = 'http://localhost/api/dsh-advisor-orchestrator/cli-settings';
    const read = async () => await (await handleCliSettingsRequest(new Request(url), store)).json();
    let body = await read();
    assert.equal(body.ok, true);
    assert.equal(body.providers.some(p => p.id === 'test-chatgpt'), true);
    assert.equal(body.providers.some(p => p.id === 'test-gemini'), true);
    writeOfficialProviders(root, [...DEFAULT_PROVIDERS, { id: 'new-official-provider', displayName: 'New Official Provider', api: 'openai-responses', apiKeyEnv: 'UNIT_TEST_CHATGPT_REF', baseURL: 'https://new.unit.test/v1', entryId: 'llm-pi-ai-new-official-provider' }]);
    body = await read();
    assert.equal(body.providers.some(p => p.id === 'new-official-provider' && p.display_name === 'New Official Provider'), true);
    assert.equal(body.providers.some(p => p.id === 'test-chatgpt'), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('client settings refreshes official providers when the provider dropdown is opened', async () => {
  const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let loaded; new Function('window', code)({ __ModuleLoader__: { load(spec) { loaded = spec; } } });
  const states = []; const refs = []; const effects = []; let stateI = 0; let refI = 0;
  const ReactStub = {
    Fragment: 'fragment', createElement(...args) { return args; },
    useState(value) { const i = stateI++; if (!(i in states)) states[i] = value; return [states[i], next => { states[i] = typeof next === 'function' ? next(states[i]) : next; }]; },
    useRef(value) { const i = refI++; if (!(i in refs)) refs[i] = { current: value }; return refs[i]; },
    useEffect(fn) { effects.push(fn); }, useLayoutEffect() {}
  };
  const mod = loaded.factory(id => { if (id === 'react') return ReactStub; throw new Error('unexpected module ' + id); });
  function render() { stateI = 0; refI = 0; return mod.components.AdvisorSettingsPage(); }
  function walk(node, fn) { if (!node) return; if (Array.isArray(node)) { if (typeof node[0] === 'string' && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1])) { fn(node); for (let i = 2; i < node.length; i += 1) walk(node[i], fn); } else for (const child of node) walk(child, fn); } }
  function collect(tree, pred) { const out = []; walk(tree, node => { if (pred(node)) out.push(node); }); return out; }
  function textOf(node) { if (typeof node === 'string') return node; if (!Array.isArray(node)) return ''; if (typeof node[0] === 'string' && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1])) return node.slice(2).map(textOf).join(''); return node.map(textOf).join(''); }
  const byClass = (tree, cls) => collect(tree, node => { const c = node[1] && node[1].className; return typeof c === 'string' && c.split(' ').includes(cls); });
  const payload = providers => ({ ok: true, version: 1, revision: 1, desiredRevision: 1, host: { hostKey: 'h', profile: 'web', localRoot: 'C:/host' }, providers, login: { codex1: { enabled: true }, agy1: { enabled: true }, cc1: { enabled: true } }, custom: { codex2: { provider_id: 'test-chatgpt', provider: { id: 'test-chatgpt', display_name: 'Old ChatGPT', api: 'openai-responses' }, configured: true }, agy2: null, cc2: null }, lanes: { codex1: { enabled: true, configApplyState: 'applied', desiredRevision: 0, appliedRevision: 0 }, agy1: { enabled: true, configApplyState: 'applied', desiredRevision: 0, appliedRevision: 0 }, cc1: { enabled: true, configApplyState: 'applied', desiredRevision: 0, appliedRevision: 0 }, codex2: { enabled: true, configApplyState: 'applied', desiredRevision: 1, appliedRevision: 1 }, agy2: { enabled: false, configApplyState: 'pending', desiredRevision: 0, appliedRevision: 0 }, cc2: { enabled: false, configApplyState: 'pending', desiredRevision: 0, appliedRevision: 0 } }, updates: { checking: false, items: [] } });
  const first = payload([{ id: 'test-chatgpt', display_name: 'Old ChatGPT', api: 'openai-responses', families: ['codex'] }]);
  const second = payload([{ id: 'test-chatgpt', display_name: 'Old ChatGPT', api: 'openai-responses', families: ['codex'] }, { id: 'new-chatgpt', display_name: 'New ChatGPT', api: 'openai-responses', families: ['codex'] }, { id: 'new-gemini', display_name: 'New Gemini', api: 'google-generative-ai', families: ['antigravity'] }]);
  const calls = []; const queue = [first, second]; const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => { calls.push({ url, options }); const body = queue.shift(); if (!body) throw new Error('unexpected fetch'); return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }); };
  try {
    let tree = render();
    for (const fn of effects.splice(0)) fn();
    await new Promise(resolve => setTimeout(resolve, 0));
    tree = render();
    assert.equal(calls.length, 1);
    const triggers = () => collect(tree, node => node[0] === 'button' && node[1] && String(node[1].className || '').includes('dao-set-select-trigger'));
    const codexTrigger = triggers().find(b => String(b[1]['aria-label']).includes('ChatGPT Advisor · 自定义 API1'));
    assert.ok(codexTrigger);
    assert.equal(codexTrigger[1].disabled, false);
    const opening = codexTrigger[1].onClick();
    tree = render();
    assert.ok(byClass(tree, 'dao-set-menu-empty').some(node => textOf(node).includes('正在刷新可用供应商')));
    await opening;
    for (let i = 0; i < 20 && states[7]; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
    tree = render();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, '/api/dsh-advisor-orchestrator/cli-settings');
    assert.equal(calls[1].options.cache, 'no-store');
    const menu = byClass(tree, 'dao-set-menu')[0];
    const optionLabels = collect(menu, node => node[0] === 'button' && node[1] && node[1].role === 'option').map(textOf);
    assert.deepEqual(optionLabels, ['Old ChatGPT', 'New ChatGPT']);
    const newOption = collect(menu, node => node[0] === 'button' && textOf(node) === 'New ChatGPT')[0];
    newOption[1].onClick();
    tree = render();
    assert.equal(states[3].codex2.provider_id, 'new-chatgpt');
    assert.equal(byClass(tree, 'dao-set-menu').length, 0);
    states[0] = payload([]);
    tree = render();
    const emptyTrigger = collect(tree, node => node[0] === 'button' && node[1] && String(node[1].className || '').includes('dao-set-select-trigger'))[0];
    assert.equal(emptyTrigger[1].disabled, false, 'empty provider list must still open to refresh');
  } finally { globalThis.fetch = originalFetch; }
});

test('agy2 adapter strips provider v1beta suffix so Antigravity CLI does not duplicate its API path', () => {
  const root = temp('agy-base');
  const sd = temp('agy-state');
  try {
    writeFixture(root);
    const st = mkSettings(root);
    st.saveApi('agy2', { provider_id: 'test-gemini' }, { requireApply: true });
    const tool = path.join(root, 'local/toolchains/agy2/current/agy.exe');
    fs.mkdirSync(path.dirname(tool), { recursive: true });
    fs.writeFileSync(tool, '');
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd });
    const adapter = rt._createAdapter('agy2');
    assert.equal(adapter.config.env.GOOGLE_GEMINI_BASE_URL, 'https://api.unit.test');
    assert.equal(adapter.config.model, null);
    assert.equal(adapter.config.writingModel, null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(sd, { recursive: true, force: true });
  }
});

test('claude quota: NaN and unavailable refreshes are sanitized, persisted across instances and exposed by the refresh script', async () => {
  const dir = temp('claude-quota');
  try {
    const file = path.join(dir, 'quota-claude-code.json');
    let now = Date.parse('2026-12-30T10:00:00.000Z');
    const monitor = new ClaudeQuotaMonitor({ stateFile: file, now: () => now, queryClaude: async () => ({ status: 'ok', plan: 'Pro', five_hour: { remaining_percent: NaN, resets_at: 'not-a-date' }, weekly: { remaining_percent: Infinity } }) });
    assert.equal(monitor.getCachedSnapshot(), null);
    const snapshot = await monitor.refresh();
    assert.equal(snapshot.ok, true);
    assert.equal(snapshot.status, 'ok');
    assert.equal(snapshot.five_hour.remaining_percent, null);
    assert.equal(snapshot.five_hour.resets_at, null);
    assert.equal(snapshot.weekly.remaining_percent, null);
    const diskText = fs.readFileSync(file, 'utf8');
    const disk = JSON.parse(diskText);
    assert.equal(disk.version, 1);
    assert.equal(disk.revision, 1);
    assert.equal(disk.value.five_hour.remaining_percent, null);
    assert.equal(diskText.includes('NaN'), false);
    const reread = new ClaudeQuotaMonitor({ stateFile: file });
    assert.equal(reread.getCachedSnapshot().ok, true);
    assert.equal(reread.readPersistedSnapshot().weekly.remaining_percent, null);
    const notLogin = new ClaudeQuotaMonitor({ stateFile: path.join(dir, 'login.json'), now: () => now });
    const unavailable = await notLogin.refresh();
    assert.equal(unavailable.ok, false);
    assert.equal(unavailable.status, 'unavailable');
    assert.equal(unavailable.error, 'LOGIN_REQUIRED');
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'login.json'), 'utf8')).value.error, 'LOGIN_REQUIRED');
    const failing = new ClaudeQuotaMonitor({ stateFile: path.join(dir, 'fail.json'), now: () => now, queryClaude: async () => { throw new Error('login expired sk-ant-secret123'); } });
    const failed = await failing.refresh();
    assert.equal(failed.ok, false);
    assert.equal(failed.status, 'unavailable');
    assert.equal(failed.error.includes('sk-ant'), false);
    const scriptState = path.join(dir, 'script.json');
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/refresh-claude-quota.mjs', import.meta.url)), '--state', scriptState], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const output = JSON.parse(run.stdout);
    assert.equal(output.ok, false);
    assert.equal(output.error, 'LOGIN_REQUIRED');
    assert.equal(JSON.parse(fs.readFileSync(scriptState, 'utf8')).value.error, 'LOGIN_REQUIRED');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('quota route merges claude-code, manual refresh persists it and sidebar GET stays disk-only', async () => {
  const dir = temp('claude-route');
  try {
    const legacy = { ok: true, fetched_at: '2026-12-30T09:00:00.000Z', providers: { codex: { provider: 'codex', status: 'ok', five_hour: { remaining_percent: 50, resets_at: null }, weekly: { remaining_percent: 60, resets_at: null } }, agy: { provider: 'agy', status: 'ok', five_hour: { remaining_percent: 70, resets_at: null }, weekly: { remaining_percent: 80, resets_at: null } } } };
    let legacyReads = 0; let legacyRefreshes = 0;
    const quota = { readPersistedSnapshot() { legacyReads += 1; return legacy; }, getCachedSnapshot() { return legacy; }, async refreshProviders({ providers }) { legacyRefreshes += 1; return { ...legacy, refreshed: true, due_providers: providers }; } };
    let claudeCalls = 0;
    const stateFile = path.join(dir, 'quota-claude-code.json');
    const monitor = new ClaudeQuotaMonitor({ stateFile, now: () => Date.parse('2026-12-30T10:00:00.000Z'), queryClaude: async () => { claudeCalls += 1; return { status: 'ok', five_hour: { remaining_percent: NaN }, weekly: { remaining_percent: 25, resets_at: '2026-12-31T00:00:00.000Z' } }; } });
    const service = { claudeQuota: monitor };
    const request = body => new Request('http://localhost' + QUOTA_API, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const initial = await (await handleQuotaRequest(request(), quota, service)).json();
    assert.equal(initial.providers['claude-code'], undefined);
    assert.equal(claudeCalls, 0);
    const manual = await (await handleQuotaRequest(request({ action: 'refresh', reason: 'manual-refresh' }), quota, service)).json();
    assert.equal(manual.refreshed, true);
    assert.equal(manual.refresh_reason, 'manual-refresh');
    assert.equal(manual.claude_refreshed, true);
    assert.equal(legacyRefreshes, 1);
    assert.equal(claudeCalls, 1);
    assert.equal(manual.providers['claude-code'].status, 'ok');
    assert.equal(manual.providers['claude-code'].five_hour.remaining_percent, null);
    assert.equal(manual.providers['claude-code'].weekly.remaining_percent, 25);
    assert.equal(fs.readFileSync(stateFile, 'utf8').includes('NaN'), false);
    const persisted = await (await handleQuotaRequest(request(), quota, service)).json();
    assert.equal(claudeCalls, 1, 'sidebar GET must read disk only');
    assert.equal(legacyReads, 2);
    assert.equal(persisted.providers['claude-code'].weekly.remaining_percent, 25);
    const hover = await (await handleQuotaRequest(request({ action: 'refresh', reason: 'hover-refresh', provider: 'claude-code' }), quota, service)).json();
    assert.equal(legacyRefreshes, 1, 'claude hover refresh must not touch legacy providers');
    assert.equal(claudeCalls, 2);
    assert.equal(hover.claude_refreshed, true);
    const bad = await handleQuotaRequest(request({ action: 'refresh', reason: 'hover-refresh', provider: 'nope' }), quota, service);
    assert.equal(bad.status, 400);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('display route projects all six lanes with isolated status, native ID, history and running flags', async () => {
  const sid = 'sid-six';
  const legacy = { ok: true, source: 'local-session-journal', sessions: [{ session_id: sid, thread_id: 'codex-thread', status: 'idle', cwd: 'C:/legacy', entries: [{ kind: 'codex-reply', text: 'legacy codex' }], transcript: 'legacy codex', agy_session: { conversation_id: 'agy-conv', status: 'idle', running: false, entries: [{ kind: 'antigravity-reply', text: 'legacy agy' }], transcript: 'legacy agy' } }] };
  const multi = { table: { sessions: [{ sessionId: sid, cwd: 'C:/v2', lanes: {
    codex2: { nativeId: 'codex2-native', status: 'succeeded', entries: [{ kind: 'codex-reply', text: 'c2' }], transcript: 'c2', updatedAt: 5 },
    agy2: { nativeId: 'agy2-native', status: 'succeeded', entries: [{ kind: 'antigravity-reply', text: 'a2' }], transcript: 'a2', updatedAt: 6 },
    cc2: { nativeId: 'cc2-native', status: 'failed', entries: [], transcript: '', updatedAt: 7 },
  } }] }, active: new Map([['cc1', { sid, status: 'running', nativeId: 'cc1-live', invocationId: 'inv-x' }]]) };
  const called = [];
  const service = { displaySnapshot: () => legacy, multi };
  const shown = await (await handleDisplayRequest(new Request('http://localhost' + DISPLAY_API + '?sessionId=' + encodeURIComponent(sid)), service, { getCachedSnapshot: () => ({ ok: true, marker: 'legacy-quota' }) })).json();
  assert.deepEqual(Object.keys(shown.lanes).sort(), ['agy1', 'agy2', 'cc1', 'cc2', 'codex1', 'codex2']);
  assert.equal(shown.session_cwd, 'C:/legacy');
  assert.deepEqual(shown.quota, { ok: true, marker: 'legacy-quota' });
  assert.equal(shown.lanes.codex1.status, 'succeeded');
  assert.equal(shown.lanes.codex1.native_id, 'codex-thread');
  assert.equal(shown.lanes.codex1.entries[0].text, 'legacy codex');
  assert.equal(shown.lanes.codex1.quota_key, 'codex');
  assert.equal(shown.lanes.agy1.native_id, 'agy-conv');
  assert.equal(shown.lanes.agy1.entries[0].text, 'legacy agy');
  assert.equal(shown.lanes.codex2.status, 'succeeded');
  assert.equal(shown.lanes.codex2.native_id, 'codex2-native');
  assert.equal(shown.lanes.codex2.entries[0].text, 'c2');
  assert.equal(shown.lanes.codex2.quota_key, null);
  assert.equal(shown.lanes.agy2.status, 'succeeded');
  assert.equal(shown.lanes.cc2.status, 'failed');
  assert.equal(shown.lanes.cc2.native_id, 'cc2-native');
  assert.equal(shown.lanes.cc1.status, 'running');
  assert.equal(shown.lanes.cc1.running, true);
  assert.equal(shown.lanes.cc1.native_id, 'cc1-live');
  assert.equal(shown.lanes.cc1.quota_key, 'claude-code');
  assert.deepEqual(shown.lanes.cc1.entries, []);
  assert.equal(called.length, 0);
  const empty = await (await handleDisplayRequest(new Request('http://localhost' + DISPLAY_API + '?sessionId=missing-session'), { displaySnapshot: () => ({ ok: true, source: 'local-session-journal', sessions: [] }), multi }, null)).json();
  for (const id of ['codex1', 'codex2', 'agy1', 'agy2', 'cc1', 'cc2']) {
    assert.equal(empty.lanes[id].status, null, id);
    assert.equal(empty.lanes[id].native_id, null, id);
    assert.equal(empty.lanes[id].running, false, id);
    assert.deepEqual(empty.lanes[id].entries, [], id);
  }
  const agyOnly = { ok: true, source: 'local-session-journal', sessions: [{ session_id: 'sid-agy', thread_id: null, status: 'idle', cwd: null, entries: [], transcript: '', agy_session: { conversation_id: 'a1', status: 'idle', running: false, entries: [], transcript: 'agy only' } }] };
  const agyShown = await (await handleDisplayRequest(new Request('http://localhost' + DISPLAY_API + '?sessionId=sid-agy'), { displaySnapshot: () => agyOnly, multi: null }, null)).json();
  assert.equal(agyShown.lanes.codex1.status, null);
  assert.equal(agyShown.lanes.agy1.status, 'idle');
  assert.equal(agyShown.lanes.agy1.native_id, 'a1');
  const v2Only = { table: { sessions: [{ sessionId: 'sid-v2', cwd: 'C:/v2only', lanes: { cc2: { nativeId: 'v2-cc2', status: 'succeeded', entries: [{ kind: 'claude-reply', text: 'v2 only' }], transcript: 'v2 only', updatedAt: 9 } } }] } };
  const v2Shown = await (await handleDisplayRequest(new Request('http://localhost' + DISPLAY_API + '?sessionId=sid-v2'), { displaySnapshot: () => ({ ok: true, source: 'local-session-journal', sessions: [] }), multi: v2Only }, null)).json();
  assert.equal(v2Shown.session_cwd, 'C:/v2only');
  assert.equal(v2Shown.lanes.cc2.status, 'succeeded');
  assert.equal(v2Shown.lanes.cc2.native_id, 'v2-cc2');
  assert.equal(v2Shown.lanes.cc2.entries[0].text, 'v2 only');
  assert.equal(v2Shown.lanes.codex2.status, null);
});

test('control route cancels an active custom-lane invocation for the matching DSH session only', async () => {
  const calls = [];
  const service = { cancelCurrent() { calls.push(['legacy']); return { ok: true, status: 'idle' }; }, stateSnapshot() { return {}; }, multi: { active: new Map([['cc1', { sid: 's1', status: 'running', invocationId: 'inv-1' }]]), cancel(sid, id) { calls.push([sid, id]); return { ok: true, status: 'cancelling' }; } } };
  const send = body => handleControlRequest(new Request('http://localhost' + API_PREFIX + '/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), service, null);
  let response = await send({ action: 'cancel-current', sessionId: 's1', cli: 'cc1' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'cancelling');
  assert.deepEqual(calls, [['s1', 'inv-1']]);
  response = await send({ action: 'cancel-current', sessionId: 'foreign', cli: 'cc1' });
  assert.equal((await response.json()).status, 'idle');
  assert.equal(calls.length, 1);
  response = await send({ action: 'cancel-current', sessionId: 's1', cli: 'bogus' });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_ARGUMENTS');
  response = await send({ action: 'cancel-current', sessionId: 's1' });
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [['s1', 'inv-1'], ['legacy']]);
  const before = calls.length;
  const noMulti = { cancelCurrent() { calls.push(['legacy']); return { ok: true, status: 'idle' }; }, stateSnapshot() { return {}; }, multi: null };
  const unavailable = await handleControlRequest(new Request('http://localhost' + API_PREFIX + '/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'cancel-current', sessionId: 's1', cli: 'cc2' }) }), noMulti, null);
  assert.equal(unavailable.status, 400);
  assert.equal((await unavailable.json()).error.code, 'LANE_RUNTIME_UNAVAILABLE');
  assert.equal(calls.length, before);
});

test('client sidebar unifies six lanes on the agy1 format with titles, status rows, centered empty state and quota only on lane1', () => {
  const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let loaded;
  new Function('window', code)({ __ModuleLoader__: { load(spec) { loaded = spec; } } });
  const states = []; const refs = []; const effects = []; let stateI = 0; let refI = 0;
  const ReactStub = { Fragment: 'fragment', createElement(...args) { return args; }, useState(value) { const i = stateI++; if (!(i in states)) states[i] = value; return [states[i], next => { states[i] = typeof next === 'function' ? next(states[i]) : next; }]; }, useRef(value) { const i = refI++; if (!(i in refs)) refs[i] = { current: value }; return refs[i]; }, useEffect(fn) { effects.push(fn); }, useLayoutEffect() {} };
  const mod = loaded.factory(id => { if (id === 'react') return ReactStub; throw new Error('unexpected module ' + id); });
  const props = { sessionId: 'sid-ui', useTabInfo: () => ({ tab: { id: 'tab-ui', title: 'Advisor 终端' } }) };
  function render() { stateI = 0; refI = 0; return mod.components.AdvisorRightPanel(props); }
  function walk(node, fn) { if (!node) return; if (Array.isArray(node)) { if (typeof node[0] === 'string' && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1])) { fn(node); for (let i = 2; i < node.length; i += 1) walk(node[i], fn); } else for (const child of node) walk(child, fn); } }
  function collect(tree, predicate) { const out = []; walk(tree, node => { if (predicate(node)) out.push(node); }); return out; }
  function textOf(node) { if (typeof node === 'string') return node; if (!Array.isArray(node)) return ''; if (typeof node[0] === 'string' && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1])) return node.slice(2).map(textOf).join(''); return node.map(textOf).join(''); }
  function byClass(tree, cls, exact) { return collect(tree, node => { const c = node[1] && node[1].className; if (typeof c !== 'string') return false; return exact ? c === cls : c.split(' ').includes(cls); }); }
  function selectLane(tree, id) { const select = collect(tree, node => node[0] === 'select')[0]; select[1].onChange({ target: { value: id } }); }
  const lanes = ['codex1', 'codex2', 'agy1', 'agy2', 'cc1', 'cc2'];
  const expected = {
    codex1: { title: 'ChatGPT Advisor · Codex 登录态通道', sub: 'ChatGPT Advisor · 本地会话回放 · 仅当前 DSH 会话', empty: '当前会话无对应 Codex 会话', brand: 'ChatGPT Advisor', harness: 'Codex', quota: true },
    codex2: { title: 'ChatGPT Advisor · Codex API通道', sub: 'ChatGPT Advisor · 本地会话回放 · 仅当前 DSH 会话', empty: '当前会话无对应 Codex 会话', brand: 'ChatGPT Advisor', harness: 'Codex', quota: false },
    agy1: { title: 'Gemini Advisor · Antigravity 登录态通道', sub: 'Gemini Advisor · 本地会话回放 · 仅当前 DSH 会话', empty: '当前会话无对应 Antigravity 会话', brand: 'Gemini Advisor', harness: 'Antigravity', quota: true },
    agy2: { title: 'Gemini Advisor · Antigravity API通道', sub: 'Gemini Advisor · 本地会话回放 · 仅当前 DSH 会话', empty: '当前会话无对应 Antigravity 会话', brand: 'Gemini Advisor', harness: 'Antigravity', quota: false },
    cc1: { title: 'Claude Advisor · Claude Code 登录态通道', sub: 'Claude Advisor · 本地会话回放 · 仅当前 DSH 会话', empty: '当前会话无对应 Claude Code 会话', brand: 'Claude Advisor', harness: 'Claude Code', quota: true },
    cc2: { title: 'Claude Advisor · Claude Code API通道', sub: 'Claude Advisor · 本地会话回放 · 仅当前 DSH 会话', empty: '当前会话无对应 Claude Code 会话', brand: 'Claude Advisor', harness: 'Claude Code', quota: false },
  };
  assert.equal(mod.components.laneTitle(mod.components.laneMeta('agy1')), expected.agy1.title);
  assert.equal(mod.components.laneTitle(mod.components.laneMeta('cc2')), expected.cc2.title);
  let tree = render();
  assert.equal(effects.length, 6);
  assert.equal(byClass(tree, 'dao-pill').length, 2, 'status row must render before data arrives');
  const emptySnapshot = { ok: true, source: 'local-session-journal', sessions: [], session_cwd: null, lanes: Object.fromEntries(lanes.map(id => [id, { status: null, native_id: null, running: false, entries: [], transcript: '' }])) };
  states[0] = emptySnapshot;
  for (const id of lanes) {
    tree = render(); selectLane(tree, id); tree = render();
    const want = expected[id];
    assert.equal(textOf(byClass(tree, 'dao-title', true)[0]), want.title, id + ' title');
    assert.equal(textOf(byClass(tree, 'dao-desc', true)[0]), want.sub, id + ' subtitle');
    const pills = byClass(tree, 'dao-pill').map(textOf);
    assert.deepEqual(pills, ['状态=未启用', want.brand + ' 会话 ID=null'], id + ' status row');
    const terminal = byClass(tree, 'dao-terminal')[0];
    assert.equal(byClass(terminal, 'dao-agy-pane').length, 1, id + ' centered empty pane');
    assert.equal(textOf(terminal), want.empty, id + ' empty state');
    assert.equal(byClass(tree, 'dao-quota').length, want.quota ? 1 : 0, id + ' quota row presence');
  }
  const populatedLanes = {
    codex1: { status: 'idle', native_id: 'codex-1-id', running: false, entries: [{ kind: 'codex-reply', text: 'c1 output' }], transcript: 'c1 output' },
    codex2: { status: 'succeeded', native_id: 'codex-2-id', running: false, entries: [{ kind: 'codex-reply', text: 'c2 output' }], transcript: 'c2 output' },
    agy1: { status: 'running', native_id: 'agy-1-id', running: true, entries: [{ kind: 'antigravity-reply', text: 'a1 output' }], transcript: 'a1 output' },
    agy2: { status: 'failed', native_id: 'agy-2-id', running: false, entries: [{ kind: 'antigravity-reply', text: 'a2 output' }], transcript: 'a2 output' },
    cc1: { status: 'cancelled', native_id: 'cc-1-id', running: false, entries: [{ kind: 'claude-reply', text: 'cc1 output' }], transcript: 'cc1 output' },
    cc2: { status: 'idle', native_id: 'cc-2-id', running: false, entries: [{ kind: 'claude-reply', text: 'cc2 output' }], transcript: 'cc2 output' },
  };
  states[0] = { ok: true, source: 'local-session-journal', sessions: [], session_cwd: 'C:/six', lanes: populatedLanes };
  states[2] = { ok: true, fetched_at: '2026-12-30T10:00:00.000Z', providers: {
    codex: { status: 'ok', five_hour: { remaining_percent: 61, resets_at: null }, weekly: { remaining_percent: 81, resets_at: null } },
    agy: { status: 'ok', five_hour: { remaining_percent: null, resets_at: null }, weekly: { remaining_percent: 87, resets_at: null } },
    'claude-code': { ok: true, provider: 'claude-code', status: 'ok', five_hour: { remaining_percent: NaN, resets_at: null }, weekly: { remaining_percent: null, resets_at: null }, fetched_at: '2026-12-30T10:00:00.000Z' },
  } };
  const statusWanted = {
    codex1: ['状态=空闲', 'ChatGPT Advisor 会话 ID=codex-1-id'],
    codex2: ['状态=已完成', 'ChatGPT Advisor 会话 ID=codex-2-id'],
    agy1: ['状态=运行中', 'Gemini Advisor 会话 ID=agy-1-id'],
    agy2: ['状态=失败', 'Gemini Advisor 会话 ID=agy-2-id'],
    cc1: ['状态=已取消', 'Claude Advisor 会话 ID=cc-1-id'],
    cc2: ['状态=空闲', 'Claude Advisor 会话 ID=cc-2-id'],
  };
  for (const id of lanes) {
    tree = render(); selectLane(tree, id); tree = render();
    const want = expected[id];
    assert.deepEqual(byClass(tree, 'dao-pill').map(textOf), statusWanted[id], id + ' populated status');
    const terminal = byClass(tree, 'dao-terminal')[0];
    assert.equal(textOf(terminal).includes(id.startsWith('agy') ? 'a' + id.slice(-1) + ' output' : (id.startsWith('cc') ? 'cc' + id.slice(-1) + ' output' : 'c' + id.slice(-1) + ' output')), true, id + ' history');
    const quotaRows = byClass(tree, 'dao-quota');
    assert.equal(quotaRows.length, want.quota ? 1 : 0, id + ' quota presence');
    if (want.quota) {
      const label = id === 'codex1' ? 'Codex' : (id === 'agy1' ? 'Antigravity' : 'Claude Code');
      assert.equal(textOf(byClass(tree, 'dao-quota-title')[0]), '余量 · ' + label, id + ' quota label');
      assert.equal(JSON.stringify(tree).includes('NaN'), false, id + ' must never render NaN');
      if (id === 'codex1') assert.deepEqual(byClass(tree, 'dao-quota-value').map(textOf), ['61%', '81%']);
      if (id === 'agy1') assert.deepEqual(byClass(tree, 'dao-quota-value').map(textOf), ['—', '87%']);
      if (id === 'cc1') { assert.deepEqual(byClass(tree, 'dao-quota-value').map(textOf), ['—', '—']); assert.equal(byClass(tree, 'dao-quota-fill').every(node => node[1].className.includes('is-empty')), true); }
      assert.equal(byClass(tree, 'dao-quota-refresh').length, 1, id + ' refresh button');
    } else {
      assert.equal(byClass(tree, 'dao-quota-refresh').length, 0, id + ' must not show quota refresh');
    }
    const stop = collect(tree, node => node[0] === 'button' && node.slice(2).includes('停止本轮'))[0];
    assert.equal(stop[1].disabled, id !== 'agy1', id + ' stop availability mirrors running state');
  }
  function normalizeValue(value) {
    if (typeof value === 'function') return '[fn]';
    if (value === null || value === undefined || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(normalizeValue);
    const out = {};
    for (const [key, child] of Object.entries(value)) out[key] = key === 'ref' ? '[ref]' : normalizeValue(child);
    return out;
  }
  function normalize(node) {
    if (node === null || node === undefined) return node;
    if (Array.isArray(node)) {
      if (typeof node[0] === 'string' && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1])) {
        const props = normalizeValue(node[1]); delete props.onChange; delete props.onClick; delete props['data-lane'];
        const cls = typeof props.className === 'string' ? props.className : '';
        if (cls === 'dao-title' || cls.split(' ').includes('dao-quota')) return null;
        if (node[0] === 'select') props.value = '';
        return [node[0], props, ...node.slice(2).map(normalize).filter(child => child !== null)];
      }
      return node.map(normalize).filter(child => child !== null);
    }
    return node;
  }
  for (const pair of [['codex1', 'codex2', 'codex-reply'], ['agy1', 'agy2', 'antigravity-reply'], ['cc1', 'cc2', 'claude-reply']]) {
    const shared = { status: 'idle', native_id: 'same-native', running: false, entries: [{ kind: pair[2], text: 'same output' }], transcript: 'same output' };
    states[0] = { ok: true, source: 'local-session-journal', sessions: [], session_cwd: 'C:/same', lanes: { [pair[0]]: shared, [pair[1]]: shared } };
    tree = render(); selectLane(tree, pair[0]); tree = render(); const first = normalize(tree);
    tree = render(); selectLane(tree, pair[1]); tree = render(); const second = normalize(tree);
    assert.deepEqual(first, second, pair[0] + ' and ' + pair[1] + ' differ only in quota bar and title');
  }
  assert.match(code, /\.dao-quota-claude-code \.dao-quota-brand\{color:#f0b49b\}/);
  for (const fn of effects) { try { if (typeof fn.dispose === 'function') fn.dispose(); } catch {} }
});

test('legacy bridge writes codex1/agy1 history and error lines into v2 so empty legacy disk no longer blanks the pages', () => {
  let saves = 0;
  const multi = { table: { sessions: [] }, _save() { saves += 1; } };
  const legacyData = { version: 1, savedAt: 1, sessions: [{
    sessionId: 'sid-legacy', cwd: 'C:/legacy-work', createdAt: 1, updatedAt: 10,
    codexThreadId: null, transcript: '[Operator·输入] hello\n[Advisor·失败] MAIN_TURN_UNKNOWN: hot reload\n',
    entries: [{ kind: 'operator', text: 'hello' }, { kind: 'advisor-error', text: 'MAIN_TURN_UNKNOWN: hot reload' }], lastStatus: 'failed',
    antigravity: { conversationId: 'agy-conv-1', status: 'running', running: true, transcript: '[AGY·正式回复] agy hello\n', entries: [{ kind: 'antigravity-reply', text: 'agy hello' }], updatedAt: 11 },
  }, {
    sessionId: 'sid-agy-only', createdAt: 2, updatedAt: 12,
    entries: [], transcript: '', antigravity: { conversationId: null, status: 'failed', running: false, transcript: '[AGY·失败] spawn failed\n', entries: [{ kind: 'antigravity-error', text: 'spawn failed' }] },
  }] };
  const first = bridgeLegacyToV2({ multi, data: legacyData });
  assert.equal(first.changed, true);
  assert.equal(saves, 1);
  const bridged = multi.table.sessions.find(s => s.sessionId === 'sid-legacy');
  assert.equal(bridged.cwd, 'C:/legacy-work');
  assert.equal(bridged.lanes.codex1.status, 'failed');
  assert.equal(bridged.lanes.codex1.nativeId, null);
  assert.equal(bridged.lanes.codex1.entries[1].kind, 'advisor-error');
  assert.match(bridged.lanes.codex1.transcript, /MAIN_TURN_UNKNOWN/);
  assert.equal(bridged.lanes.agy1.status, 'running');
  assert.equal(bridged.lanes.agy1.nativeId, 'agy-conv-1');
  assert.equal(bridged.lanes.agy1.entries[0].kind, 'antigravity-reply');
  const agyOnly = multi.table.sessions.find(s => s.sessionId === 'sid-agy-only');
  assert.equal(agyOnly.lanes.codex1, undefined);
  assert.equal(agyOnly.lanes.agy1.status, 'failed');
  const again = bridgeLegacyToV2({ multi, data: legacyData });
  assert.equal(again.changed, false);
  assert.equal(saves, 1, 'unchanged bridge writes must not rewrite v2');
  const shown = buildDisplayLanes({ snapshot: { sessions: [] }, sessionId: 'sid-legacy', multi });
  assert.equal(shown.session_cwd, 'C:/legacy-work');
  assert.equal(shown.lanes.codex1.status, 'failed');
  assert.equal(shown.lanes.codex1.entries[1].kind, 'advisor-error');
  assert.equal(shown.lanes.agy1.status, 'running');
  assert.equal(shown.lanes.agy1.entries[0].text, 'agy hello');
  const agyShown = buildDisplayLanes({ snapshot: { sessions: [] }, sessionId: 'sid-agy-only', multi });
  assert.equal(agyShown.lanes.codex1.status, null);
  assert.equal(agyShown.lanes.agy1.status, 'failed');
  assert.equal(agyShown.lanes.agy1.entries[0].kind, 'antigravity-error');
});

test('multi-lane runtime persists failed v2 lane errors as visible error lines even without prior history', async () => {
  const sd = temp('lane-failure');
  try {
    const rt = new MultiLaneRuntime({ settings: {}, stateDir: sd, adapterFactory: () => ({ dispose() {}, async disposeAsync() {}, async runTurn() { const e = new Error('spawn claude ENOENT'); e.code = 'CLAUDE_SPAWN_FAILED'; throw e; } }) });
    const result = await rt.consult('cc1', 'sid-fail', { prompt: 'hello' });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'CLAUDE_SPAWN_FAILED');
    const table = JSON.parse(fs.readFileSync(path.join(sd, 'sessions.v2.json'), 'utf8'));
    const lane = table.sessions.find(s => s.sessionId === 'sid-fail').lanes.cc1;
    assert.equal(lane.status, 'failed');
    assert.equal(lane.nativeId, null);
    assert.ok(lane.entries.some(e => e.kind === 'claude-error' && e.text.includes('CLAUDE_SPAWN_FAILED') && e.text.includes('spawn claude ENOENT')));
    const shown = buildDisplayLanes({ snapshot: { sessions: [] }, sessionId: 'sid-fail', multi: { table } });
    assert.equal(shown.lanes.cc1.status, 'failed');
    assert.ok(shown.lanes.cc1.entries.some(e => e.kind === 'claude-error'));
    await rt.disposeAsync();
    const rt2 = new MultiLaneRuntime({ settings: {}, stateDir: sd, adapterFactory: () => { const e = new Error('codex2 CLI is missing'); e.code = 'CLI_NOT_INSTALLED'; throw e; } });
    assert.throws(() => rt2.codexConsult('codex2', 'sid-pre', { prompt: 'hello' }), e => e.code === 'CLI_NOT_INSTALLED');
    const table2 = JSON.parse(fs.readFileSync(path.join(sd, 'sessions.v2.json'), 'utf8'));
    const lane2 = table2.sessions.find(s => s.sessionId === 'sid-pre').lanes.codex2;
    assert.equal(lane2.status, 'failed');
    assert.ok(lane2.entries.some(e => e.kind === 'codex-error' && e.text.includes('CLI_NOT_INSTALLED')));
    const reloaded = new MultiLaneRuntime({ settings: {}, stateDir: sd, adapterFactory: () => ({}) });
    assert.equal(reloaded.table.sessions.find(s => s.sessionId === 'sid-fail').lanes.cc1.status, 'failed');
    await rt2.disposeAsync();
    await reloaded.disposeAsync();
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-1 lane authorization and fresh adapter config: disabled or unapplied lanes never reach adapters and provider switches take effect next call', async () => {
  const root = temp('authz'); const sd = temp('authz-state');
  try {
    writeFixture(root); const st = mkSettings(root);
    st.saveApi('cc2', { provider_id: 'test-claude' }, { requireApply: true }); st.setLoginEnabled('cc1', true);
    const created = []; const calls = [];
    const factory = (cli, settings) => ({ dispose() {}, async disposeAsync() {}, async runTurn(opts) { calls.push({ cli, opts }); const id = opts.threadId || opts.sessionId || '55555555-5555-4555-8555-555555555555'; return { nativeId: id, threadId: id, sessionId: id, output: 'ok', usage: null }; } });
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: (cli, settings) => { created.push({ cli, key: settings.getApiKey ? settings.getApiKey(cli) : null }); return factory(cli, settings); } });
    const first = await rt.consult('cc2', 's1', { prompt: 'one', cwd: 'C:/work' });
    assert.equal(first.ok, true); assert.equal(created.length, 1); assert.equal(created[0].key, 'unit-test-fake-claude-credential');
    assert.equal(calls[0].opts.cwd, 'C:/work');
    st.saveApi('cc2', { provider_id: 'test-claude-alt' });
    assert.throws(() => rt.consult('cc2', 's1', { prompt: 'two', cwd: 'C:/work' }), (e) => e.code === 'CLI_CONFIG_NOT_APPLIED');
    assert.equal(created.length, 1); assert.equal(calls.length, 1);
    st.apply('cc2', st.state.lanes.cc2.desiredRevision);
    await rt.consult('cc2', 's1', { prompt: 'two', cwd: 'C:/work' });
    assert.equal(created.length, 2); assert.equal(created[1].key, 'unit-test-fake-claude-alt-credential');
    assert.equal(calls[1].opts.sessionId, first.native_id, 'continuation keeps native mapping');
    st.clearApiProvider('cc2');
    assert.throws(() => rt.consult('cc2', 's1', { prompt: 'three', cwd: 'C:/work' }), (e) => e.code === 'CLI_DISABLED');
    assert.equal(created.length, 2); assert.equal(calls.length, 2);
    await rt.consult('cc1', 's1', { prompt: 'login', cwd: 'C:/work' });
    assert.equal(created.length, 3);
    st.setLoginEnabled('cc1', false);
    assert.throws(() => rt.consult('cc1', 's1', { prompt: 'login2', cwd: 'C:/work' }), (e) => e.code === 'CLI_DISABLED');
    assert.equal(created.length, 3); assert.equal(calls.length, 3);
    await rt.disposeAsync();
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-2 legacy v2 store restores native mappings and journal for reload and continue', async () => {
  const multi = { table: { sessions: [] }, _save() { this.saves = (this.saves || 0) + 1; } };
  const store = createV2LegacyStore({ multi });
  const legacy = { version: 1, savedAt: 1, sessions: [{ sessionId: 'sid-rel', cwd: 'C:/work', createdAt: 1, updatedAt: 2, codexThreadId: '11111111-1111-4111-8111-111111111111', codexModel: 'gpt-x', codexReasoningEffort: 'high', firstTurnInjected: true, codexPromptVersion: '2026-12-30.1', codexPromptMode: 'advisor', transcript: '[Operator·输入] hi\n', entries: [{ kind: 'operator', text: 'hi' }], lastStatus: 'idle', antigravity: { conversationId: '22222222-2222-4222-8222-222222222222', model: 'gemini-x', promptVersion: '2026-12-30.1', promptMode: 'advisor', transcript: 'agy ok\n', entries: [{ kind: 'antigravity-reply', text: 'agy ok' }], status: 'idle', running: false } }] };
  store.save(legacy);
  const loaded = store.load(); const row = loaded.sessions.find(x => x.sessionId === 'sid-rel');
  assert.equal(row.codexThreadId, '11111111-1111-4111-8111-111111111111'); assert.equal(row.codexModel, 'gpt-x'); assert.equal(row.codexReasoningEffort, 'high'); assert.equal(row.entries[0].text, 'hi');
  assert.equal(row.antigravity.conversationId, '22222222-2222-4222-8222-222222222222'); assert.equal(row.antigravity.entries[0].text, 'agy ok');
  const calls = [];
  const codex = { config: {}, async runTurn(opts) { calls.push(['codex', opts]); opts.onEvent({ type: 'thread.started', thread_id: opts.threadId }); opts.onEvent({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }); opts.onEvent({ type: 'turn.completed', usage: {} }); return { threadId: opts.threadId, output: 'ok', usage: null }; } };
  const agy = { config: {}, async runTurn(opts) { calls.push(['agy', opts]); return { conversationId: opts.conversationId, output: 'ok2', model: 'gemini-x', usage: null }; } };
  const service = new AdvisorService({ adapter: codex, antigravityAdapter: agy, stateStore: store });
  try {
    assert.equal(service.status('sid-rel').logical.codex_thread_id, '11111111-1111-4111-8111-111111111111');
    const cont = service.continueSession('sid-rel', { prompt: 'next' }, 'C:/work'); const done = await service.wait('sid-rel', cont.invocation_id, 2000);
    assert.equal(done.status, 'succeeded'); assert.equal(calls[0][0], 'codex'); assert.equal(calls[0][1].threadId, '11111111-1111-4111-8111-111111111111');
    const agyRes = await service.antigravityConsult('sid-rel', { prompt: 'next agy', taskKind: 'advice' }, 'C:/work');
    assert.equal(agyRes.ok, true); assert.equal(calls[1][0], 'agy'); assert.equal(calls[1][1].conversationId, '22222222-2222-4222-8222-222222222222');
  } finally { service.dispose(); }
});

test('P0-3/P0-4/P0-7 apply tool entry enforces cwd, authorization and injects collaboration contract into new lanes', async () => {
  const root = temp('apply-p0'); const sd = temp('apply-p0-state');
  try {
    writeFixture(root); const dshHome = path.join(root, 'home');
    const st0 = new SettingsStore({ pluginDir: root, dshHome, profile: 'web' });
    st0.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    st0.saveApi('agy2', { provider_id: 'test-gemini' }, { requireApply: true });
    st0.saveApi('cc2', { provider_id: 'test-claude' }, { requireApply: true }); st0.setLoginEnabled('cc1', true);
    const laneCalls = []; let hold = false; let releaseHold = null;
    const laneFactory = (cli) => ({ dispose() {}, async disposeAsync() {}, async runTurn(opts) { laneCalls.push({ cli, opts }); if (hold) await new Promise(resolve => { releaseHold = resolve; }); const native = cli === 'codex2' ? (opts.threadId || '33333333-3333-4333-8333-333333333333') : (cli === 'agy2' ? (opts.conversationId || '44444444-4444-4444-8444-444444444444') : (opts.sessionId || '55555555-5555-4555-8555-555555555555')); return { threadId: native, conversationId: native, nativeId: native, output: cli + ' ok', usage: null }; } });
    const legacyCalls = []; const fakeLegacy = { config: {}, async runTurn() { legacyCalls.push('codex1'); return { threadId: '11111111-1111-4111-8111-111111111111', output: 'ok', usage: null }; } };
    const fakeAgy = { config: {}, async runTurn() { legacyCalls.push('agy1'); return { conversationId: '22222222-2222-4222-8222-222222222222', output: 'ok', model: 'm', usage: null }; } };
    const workDir = path.join(root, 'work'); fs.mkdirSync(workDir, { recursive: true });
    const registered = new Map(); const cleanups = [];
    const ctx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
    const runtime = apply(ctx, { adapter: fakeLegacy, antigravityAdapter: fakeAgy, stateDir: sd, pluginDir: root, dshHome, profile: 'web', laneAdapterFactory: laneFactory, cliUpdater: null, disableExitControl: true });
    const service = runtime.service;
    const execFor = (sid, cwd) => ({ agent: { session: { id: sid, header: cwd ? { id: sid, cwd } : { id: sid } } } });
    try {
      const noCwdClaude = await registered.get('claude_consult').execute({ cli: 'cc2', task_kind: 'advice', prompt: 'x' }, execFor('sid-cc'));
      assert.equal(noCwdClaude.error.code, 'WORKSPACE_UNAVAILABLE');
      const noCwdCodex2 = await registered.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: 'x' }, execFor('sid-codex2'));
      assert.equal(noCwdCodex2.error.code, 'WORKSPACE_UNAVAILABLE');
      const c2 = await registered.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: 'hello' }, execFor('sid-tool', workDir));
      assert.equal(c2.ok, true); assert.equal(c2.status, 'running');
      const c2done = await service.multi.wait('sid-tool', c2.invocation_id, 2000);
      assert.equal(c2done.status, 'succeeded'); assert.equal(c2done.thread_id, '33333333-3333-4333-8333-333333333333');
      const firstCall = laneCalls.find(x => x.cli === 'codex2'); assert.equal(firstCall.opts.cwd, workDir);
      assert.ok(firstCall.opts.prompt.includes('当前协作模式：ADV模式。')); assert.ok(firstCall.opts.prompt.includes('hello'));
      const contMissing = await registered.get('codex_continue').execute({ cli: 'codex2', prompt: 'x' }, execFor('sid-no-thread', workDir));
      assert.equal(contMissing.error.code, 'NO_ADVISOR_SESSION');
      const cont = await registered.get('codex_continue').execute({ cli: 'codex2', prompt: 'again' }, execFor('sid-tool', workDir));
      await service.multi.wait('sid-tool', cont.invocation_id, 2000);
      const secondCall = laneCalls.filter(x => x.cli === 'codex2')[1]; assert.equal(secondCall.opts.threadId, c2done.native_id); assert.ok(secondCall.opts.prompt.startsWith('【续聊｜模式=ADV模式】'));
      const cc = await registered.get('claude_consult').execute({ cli: 'cc2', task_kind: 'advice', prompt: 'hi claude' }, execFor('sid-cc', workDir));
      assert.equal(cc.ok, true); const ccCall = laneCalls.find(x => x.cli === 'cc2'); assert.equal(ccCall.opts.cwd, workDir);
      assert.ok(ccCall.opts.prompt.startsWith('[Advisor contract 2026-12-30.5 | mode=ADV]')); assert.ok(ccCall.opts.prompt.includes('hi claude'));
      const cc2again = await registered.get('claude_consult').execute({ cli: 'cc2', task_kind: 'advice', prompt: 'delta' }, execFor('sid-cc', workDir));
      assert.equal(cc2again.ok, true); const ccCall2 = laneCalls.filter(x => x.cli === 'cc2')[1]; assert.ok(ccCall2.opts.prompt.startsWith('[Advisor continuation | mode=ADV | contract=2026-12-30.5]')); assert.equal(ccCall2.opts.sessionId, cc.native_id);
      service.settings.setLoginEnabled('codex1', false); const beforeLegacy = legacyCalls.length;
      const disabledCodex = await registered.get('codex_consult').execute({ task_kind: 'advice', prompt: 'x' }, execFor('sid-disabled', workDir));
      assert.equal(disabledCodex.error.code, 'CLI_DISABLED'); assert.equal(legacyCalls.length, beforeLegacy);
      service.settings.setLoginEnabled('agy1', false);
      const disabledAgy = await registered.get('antigravity_consult').execute({ cli: 'agy1', task_kind: 'advice', prompt: 'x' }, execFor('sid-disabled', workDir));
      assert.equal(disabledAgy.error.code, 'CLI_DISABLED'); assert.equal(legacyCalls.length, beforeLegacy);
      service.settings.setLoginEnabled('cc1', false);
      const disabledCc1 = await registered.get('claude_consult').execute({ cli: 'cc1', task_kind: 'advice', prompt: 'x' }, execFor('sid-disabled', workDir));
      assert.equal(disabledCc1.error.code, 'CLI_DISABLED');
      const cancelledRender = registered.get('claude_consult').output.render({}, { ok: true, status: 'cancelled', cli: 'cc1', invocation_id: 'inv-cancelled' })[0].text;
      assert.match(cancelledRender, /已取消/); assert.equal(cancelledRender.includes('已完成'), false);
      const agyCancelledRender = registered.get('antigravity_consult').output.render({}, { ok: true, status: 'cancelled', cli: 'agy2', invocation_id: 'inv-agy-cancelled' })[0].text;
      assert.match(agyCancelledRender, /已取消/); assert.equal(agyCancelledRender.includes('已完成'), false);
    } finally { for (const c of cleanups) { try { c(); } catch {} } service.dispose(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-5 runtime snapshots distinguish running from failure, report thread_id, isolate session status and reap on exit', async () => {
  const root = temp('runtime-life'); const sd = temp('runtime-life-state');
  try {
    writeFixture(root); const st = mkSettings(root); st.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    let signals = []; let succeed = false;
    const factory = () => ({ dispose() {}, async disposeAsync() {}, runTurn(opts) { signals.push(opts.signal); if (succeed) return Promise.resolve({ threadId: opts.threadId || '33333333-3333-4333-8333-333333333333', output: 'ok', usage: null }); return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); }); } });
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: factory });
    const accepted = rt.codexConsult('codex2', 'sid-A', { prompt: 'hold', cwd: 'C:/work' });
    const running = rt.get('sid-A', accepted.invocation_id);
    assert.equal(running.status, 'running'); assert.equal(running.ok, true); assert.equal(running.thread_id, null);
    assert.throws(() => rt.get('sid-B', accepted.invocation_id), (e) => e.code === 'INVOCATION_NOT_FOUND');
    assert.throws(() => rt.codexConsult('codex2', 'sid-B', { prompt: 'x', cwd: 'C:/work' }), (e) => e.code === 'INVOCATION_RUNNING');
    rt.freeze(true); assert.throws(() => rt.codexConsult('codex2', 'sid-C', { prompt: 'x', cwd: 'C:/work' }), (e) => e.code === 'EXIT_FROZEN'); rt.freeze(false);
    const shutdown = await rt.shutdownForExit('test');
    assert.equal(shutdown.ok, true); assert.equal(shutdown.active.codex2 || 0, 0); assert.equal(signals[0].aborted, true);
    const cancelled = rt.get('sid-A', accepted.invocation_id); assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.ok, true);
    await rt.disposeAsync();
    succeed = true; const rt2 = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: factory });
    const done = rt2.codexConsult('codex2', 'sid-D', { prompt: 'ok', cwd: 'C:/work' });
    const result = await rt2.wait('sid-D', done.invocation_id, 2000);
    assert.equal(result.status, 'succeeded'); assert.equal(result.ok, true); assert.equal(result.thread_id, '33333333-3333-4333-8333-333333333333'); assert.equal(result.thread_id, result.native_id);
    await rt2.disposeAsync();
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-5 legacy cancel-current targets only the requested login lane', async () => {
  const dir = temp('legacy-cancel');
  try {
    const pending = (onStart) => ({ config: {}, runTurn({ onEvent, signal, ...rest }) { onStart?.(onEvent); return new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); }); } });
    const codex = pending((onEvent) => { onEvent?.({ type: 'thread.started', thread_id: '11111111-1111-4111-8111-111111111111' }); onEvent?.({ type: 'turn.started' }); });
    const agy = pending();
    const service = new AdvisorService({ adapter: codex, antigravityAdapter: agy, stateStore: new JsonSessionStore(dir) });
    const c = service.consult('sid-cancel', { taskKind: 'advice', prompt: 'hold codex' }, 'C:/work');
    const a = service.antigravityConsult('sid-cancel', { prompt: 'hold agy', taskKind: 'advice' }, 'C:/work'); a.catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(service.get('sid-cancel', c.invocation_id).status, 'running');
    const agyCancel = service.cancelCurrent('sid-cancel', 'agy1'); assert.equal(agyCancel.provider, 'antigravity');
    await assert.rejects(a, (e) => e.code === 'CANCELLED');
    assert.equal(service.get('sid-cancel', c.invocation_id).status, 'running', 'cancelling agy1 must not cancel codex1');
    const codexCancel = service.cancelCurrent('sid-cancel', 'codex1'); assert.equal(codexCancel.status, 'cancelling');
    const done = await service.wait('sid-cancel', c.invocation_id, 2000); assert.equal(done.status, 'cancelled');
    service.dispose();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P0-6 migration commit recovery repairs marker after interrupted runtime write and verifies runtime-evolved v2', () => {
  const sd = temp('migration-recovery');
  try {
    fs.writeFileSync(path.join(sd, 'sessions.json'), JSON.stringify(fixture(), null, 2));
    migrateWrite({ stateDir: sd, now: 1700000001000 });
    const initialMarker = verifyMigration({ stateDir: sd, now: 1700000002000 });
    const table = JSON.parse(fs.readFileSync(path.join(sd, V2_FILE), 'utf8'));
    table.sessions[0].lanes.cc2 = { family: 'claude', nativeId: '55555555-5555-4555-8555-555555555555', entries: [{ kind: 'claude-reply', text: 'runtime' }], transcript: 'runtime', status: 'succeeded', updatedAt: 99 };
    persistV2({ stateDir: sd, table, now: 1700000003000 });
    const newMarker = JSON.parse(fs.readFileSync(path.join(sd, MARKER_FILE), 'utf8'));
    assert.notEqual(newMarker.targetSha256, initialMarker.targetSha256);
    assert.equal(JSON.parse(fs.readFileSync(path.join(sd, V2_FILE), 'utf8')).sessions[0].lanes.cc2.transcript, 'runtime');
    // Simulate crash after v2 replacement but before marker commit.
    fs.writeFileSync(path.join(sd, MARKER_FILE), JSON.stringify(initialMarker, null, 2) + '\n');
    fs.writeFileSync(path.join(sd, V2_PENDING_FILE), JSON.stringify({ version: 1, marker: newMarker }, null, 2) + '\n');
    const loaded = loadVerifiedV2({ stateDir: sd });
    assert.equal(loaded.recovered, true);
    assert.equal(loaded.table.sessions[0].lanes.cc2.transcript, 'runtime');
    assert.equal(JSON.parse(fs.readFileSync(path.join(sd, MARKER_FILE), 'utf8')).targetSha256, newMarker.targetSha256);
    assert.equal(fs.existsSync(path.join(sd, V2_PENDING_FILE)), false);
    const verified = verifyMigration({ stateDir: sd, now: 1700000004000 });
    assert.equal(verified.targetSha256, newMarker.targetSha256);
    // Fresh install marker-write failure uses pending commit recovery too.
    const fresh = temp('migration-fresh');
    try {
      const freshTable = { version: 2, savedAt: '', sessions: [{ sessionId: 'fresh', createdAt: 1, updatedAt: 2, lanes: { codex1: { family: 'codex', nativeId: null, entries: [], transcript: '', status: 'idle' } } }] };
      const originalRename = fs.renameSync; let failedMarker = false;
      fs.renameSync = (src, dst) => { if (!failedMarker && String(dst).endsWith(MARKER_FILE)) { failedMarker = true; throw new Error('simulated marker write failure'); } return originalRename(src, dst); };
      try { persistV2({ stateDir: fresh, table: freshTable, now: 1700000005000 }); } catch (e) { assert.match(String(e.message), /simulated marker write failure/); }
      finally { fs.renameSync = originalRename; }
      assert.equal(failedMarker, true);
      assert.equal(fs.existsSync(path.join(fresh, V2_PENDING_FILE)), true);
      const recovered = loadVerifiedV2({ stateDir: fresh });
      assert.equal(recovered.recovered, true); assert.equal(recovered.table.sessions[0].sessionId, 'fresh');
      assert.equal(fs.existsSync(path.join(fresh, MARKER_FILE)), true);
      assert.equal(fs.existsSync(path.join(fresh, V2_PENDING_FILE)), false);
      const verifiedFresh = verifyMigration({ stateDir: fresh, now: 1700000006000 });
      assert.equal(verifiedFresh.state, 'verified');
    } finally { fs.rmSync(fresh, { recursive: true, force: true }); }
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-3 adapters reject missing cwd and Claude delivers prompts via stdin rather than argv', async () => {
  const dir = temp('cwd-adapters');
  try {
    const codex = new CodexOfficialAdapter({ command: process.execPath, baseArgs: ['-e', ''] });
    await assert.rejects(() => codex.runTurn({ prompt: 'x' }), (e) => e.code === 'WORKSPACE_UNAVAILABLE');
    const appserver = new CodexAppServerAdapter({ command: process.execPath, baseArgs: ['-e', ''] });
    await assert.rejects(() => appserver.runTurn({ prompt: 'x' }), (e) => e.code === 'WORKSPACE_UNAVAILABLE');
    const agy = new AntigravityOfficialAdapter({ command: process.execPath, baseArgs: ['-e', ''] });
    await assert.rejects(() => agy.runTurn({ prompt: 'x' }), (e) => e.code === 'WORKSPACE_UNAVAILABLE');
    const claude = new ClaudeCodeAdapter({ mode: 'login', command: process.execPath, baseArgs: [fileURLToPath(new URL('./mock-claude.mjs', import.meta.url))] });
    await assert.rejects(() => claude.runTurn({ prompt: 'x' }), (e) => e.code === 'WORKSPACE_UNAVAILABLE');
    const longPrompt = 'SENSITIVE_PROMPT 中文长文' + '汉'.repeat(30000);
    const result = await claude.runTurn({ prompt: longPrompt, cwd: dir });
    assert.equal(result.output, 'ECHO:' + longPrompt);
    assert.equal(result.nativeId, '77777777-7777-4777-8777-777777777777');
    const second = await claude.runTurn({ sessionId: result.nativeId, prompt: 'SENSITIVE_PROMPT again', cwd: dir });
    assert.equal(second.nativeId, result.nativeId);
    assert.equal(second.output, 'ECHO:SENSITIVE_PROMPT again');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P0-5 codex_status is session-specific and exit control inventories, freezes and reaps multi-lane work', async () => {
  const root = temp('exit-multi'); const sd = temp('exit-multi-state');
  try {
    writeFixture(root); const dshHome = path.join(root, 'home');
    const st0 = new SettingsStore({ pluginDir: root, dshHome, profile: 'web' }); st0.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    const signals = [];
    const laneFactory = () => ({ dispose() {}, async disposeAsync() {}, runTurn(opts) { signals.push(opts.signal); return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); }); } });
    const workDir = path.join(root, 'work'); fs.mkdirSync(workDir, { recursive: true });
    const registered = new Map(); const cleanups = [];
    const ctx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
    const runtime = apply(ctx, { adapter: { config: {}, async runTurn() { throw new Error('unused'); } }, antigravityAdapter: { config: {}, async runTurn() { throw new Error('unused'); } }, stateDir: sd, pluginDir: root, dshHome, profile: 'web', laneAdapterFactory: laneFactory, cliUpdater: null });
    const service = runtime.service;
    const execFor = (sid) => ({ agent: { session: { id: sid, header: { id: sid, cwd: workDir } } } });
    try {
      const accepted = await registered.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: 'hold' }, execFor('sid-A'));
      assert.equal(accepted.ok, true);
      const statusA = await registered.get('codex_status').execute({ cli: 'codex2' }, execFor('sid-A'));
      const statusB = await registered.get('codex_status').execute({ cli: 'codex2' }, execFor('sid-B'));
      assert.equal(statusA.logical.active, true); assert.equal(statusA.logical.status, 'running'); assert.equal(statusB.logical.active, false);
      assert.equal(service.exitControl.freeze(true).ok, true);
      const blocked = await registered.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: 'x' }, execFor('sid-C'));
      assert.equal(blocked.error.code, 'EXIT_FROZEN');
      const inventory = service.exitControl.inventory();
      assert.ok(inventory.some(item => item.purpose === 'advisor-codex2-cli' && item.sessionId === 'sid-A' && item.runtimeId === accepted.invocation_id));
      const reaped = await service.exitControl.cancelAndReap('test');
      assert.equal(reaped.ok, true, JSON.stringify(reaped.errors));
      assert.equal(signals[0].aborted, true);
      assert.equal(Object.values(service.multi.activeCounts()).reduce((a, b) => a + b, 0), 0);
      assert.equal(service.multi.get('sid-A', accepted.invocation_id).status, 'cancelled');
    } finally { for (const c of cleanups) { try { c(); } catch {} } service.dispose(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-1 materialized config drift is rejected until re-apply and finished invocations release adapter references', async () => {
  const root = temp('drift'); const sd = temp('drift-state'); const work = path.join(root, 'work');
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const st = mkSettings(root);
    st.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    let calls = 0; let disposed = 0;
    const factory = () => ({ dispose() {}, async disposeAsync() { disposed += 1; }, async runTurn(opts) { calls += 1; return { threadId: opts.threadId || '33333333-3333-4333-8333-333333333333', output: 'ok', usage: null }; } });
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: factory });
    const first = rt.codexConsult('codex2', 's-drift', { prompt: 'one', cwd: work });
    const done = await rt.wait('s-drift', first.invocation_id, 2000);
    assert.equal(done.ok, true); assert.equal(calls, 1); assert.equal(disposed, 1);
    assert.equal(rt._invocations.get(first.invocation_id).adapter, null);
    const mutated = DEFAULT_PROVIDERS.map(p => p.id === 'test-chatgpt' ? { ...p, baseURL: 'https://alt.unit.test/v1' } : p);
    writeOfficialProviders(root, mutated);
    assert.throws(() => rt.codexConsult('codex2', 's-drift', { prompt: 'two', cwd: work }), (e) => e.code === 'CLI_CONFIG_NOT_APPLIED');
    assert.equal(calls, 1);
    st.apply('codex2', st.state.lanes.codex2.desiredRevision);
    assert.ok(fs.readFileSync(path.join(root, 'local/hosts/testhost/homes/codex2/config.toml'), 'utf8').includes('https://alt.unit.test/v1'));
    const again = rt.codexConsult('codex2', 's-drift', { prompt: 'two', cwd: work }); await rt.wait('s-drift', again.invocation_id, 2000);
    assert.equal(calls, 2);
    const cfg = path.join(root, 'local/hosts/testhost/homes/codex2/config.toml'); fs.appendFileSync(cfg, '# tampered\n');
    assert.throws(() => rt.codexConsult('codex2', 's-drift', { prompt: 'three', cwd: work }), (e) => e.code === 'CLI_CONFIG_NOT_APPLIED');
    assert.equal(calls, 2);
    await rt.disposeAsync();
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-2 storage preflight keeps v1 frozen and blocks legacy calls on migration errors, while normal reload restores v2 mappings', async () => {
  const root = temp('preflight'); const work = path.join(root, 'work');
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const dshHome = path.join(root, 'home');
    let calls = 0;
    const fakeAdapter = { config: {}, async runTurn(opts) { calls += 1; opts.onEvent?.({ type: 'thread.started', thread_id: opts.threadId }); opts.onEvent?.({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }); opts.onEvent?.({ type: 'turn.completed', usage: {} }); return { threadId: opts.threadId, output: 'ok', usage: null }; } };
    const fakeAgy = { config: {}, async runTurn() { calls += 1; return { conversationId: '22222222-2222-4222-8222-222222222222', output: 'ok', model: 'm', usage: null }; } };
    const runApply = (stateDir, adapter = fakeAdapter) => {
      const registered = new Map(); const cleanups = [];
      const ctx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
      const runtime = apply(ctx, { adapter, antigravityAdapter: fakeAgy, stateDir, pluginDir: root, dshHome, profile: 'web', cliUpdater: null, disableExitControl: true });
      return { runtime, registered, cleanups, cleanup() { for (const c of cleanups) { try { c(); } catch {} } } };
    };
    const exec = { agent: { session: { id: 'sid-both', header: { id: 'sid-both', cwd: work } } } };
    const running = fixture(); running.sessions[0].lastStatus = 'running'; running.sessions[0].currentInvocationId = 'inv-old';
    const sd1 = temp('preflight-run'); fs.mkdirSync(sd1, { recursive: true }); fs.writeFileSync(path.join(sd1, 'sessions.json'), JSON.stringify(running, null, 2));
    const before1 = fs.readFileSync(path.join(sd1, 'sessions.json'));
    const h1 = runApply(sd1);
    assert.ok(h1.runtime.service.multiError);
    const blocked1 = await h1.registered.get('codex_continue').execute({ prompt: 'x' }, exec);
    assert.equal(blocked1.ok, false); assert.ok(['MIGRATION_REQUIRED', 'MIGRATION_NOT_IDLE'].includes(blocked1.error.code));
    assert.equal(calls, 0); assert.deepEqual(fs.readFileSync(path.join(sd1, 'sessions.json')), before1);
    h1.cleanup(); fs.rmSync(sd1, { recursive: true, force: true });
    const sd2 = temp('preflight-unverified'); fs.writeFileSync(path.join(sd2, 'sessions.json'), JSON.stringify(fixture(), null, 2));
    migrateWrite({ stateDir: sd2, now: 1700000010000 });
    const before2 = fs.readFileSync(path.join(sd2, 'sessions.json'));
    const h2 = runApply(sd2);
    assert.equal(h2.runtime.service.multiError.code, 'MIGRATION_UNVERIFIED');
    const blocked2 = await h2.registered.get('codex_continue').execute({ prompt: 'x' }, exec);
    assert.equal(blocked2.error.code, 'MIGRATION_UNVERIFIED'); assert.equal(calls, 0); assert.deepEqual(fs.readFileSync(path.join(sd2, 'sessions.json')), before2);
    h2.cleanup(); fs.rmSync(sd2, { recursive: true, force: true });
    const sd3 = temp('preflight-ok'); fs.writeFileSync(path.join(sd3, 'sessions.json'), JSON.stringify(fixture(), null, 2));
    migrateWrite({ stateDir: sd3, now: 1700000020000 }); verifyMigration({ stateDir: sd3, now: 1700000021000 });
    const seen = []; const adapter3 = { config: {}, async runTurn(opts) { seen.push(opts); opts.onEvent?.({ type: 'thread.started', thread_id: opts.threadId }); opts.onEvent?.({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }); opts.onEvent?.({ type: 'turn.completed', usage: {} }); return { threadId: opts.threadId, output: 'ok', usage: null }; } };
    const h3 = runApply(sd3, adapter3);
    const ok = await h3.registered.get('codex_continue').execute({ prompt: 'next' }, exec);
    assert.equal(ok.ok, true); const done = await h3.runtime.service.wait('sid-both', ok.invocation_id, 2000); assert.equal(done.status, 'succeeded');
    assert.equal(seen[0].threadId, '11111111-1111-4111-8111-111111111111');
    h3.cleanup(); fs.rmSync(sd3, { recursive: true, force: true });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('P0-3 cwd validation matrix rejects missing, relative, file, root and nonexistent paths for all six lanes', async () => {
  const root = temp('cwd-matrix'); const sd = temp('cwd-matrix-state');
  try {
    writeFixture(root); const dshHome = path.join(root, 'home');
    const st0 = new SettingsStore({ pluginDir: root, dshHome, profile: 'web' });
    st0.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    st0.saveApi('agy2', { provider_id: 'test-gemini' }, { requireApply: true });
    st0.saveApi('cc2', { provider_id: 'test-claude' }, { requireApply: true }); st0.setLoginEnabled('cc1', true);
    const work = path.join(root, 'work'); fs.mkdirSync(work, { recursive: true }); const file = path.join(root, 'not-a-dir.txt'); fs.writeFileSync(file, 'x');
    const calls = [];
    const fakeAdapter = { config: {}, async runTurn(opts) { calls.push(opts.cwd); opts.onEvent?.({ type: 'thread.started', thread_id: '11111111-1111-4111-8111-111111111111' }); opts.onEvent?.({ type: 'item.completed', item: { type: 'agent_message', text: 'ok' } }); opts.onEvent?.({ type: 'turn.completed', usage: {} }); return { threadId: '11111111-1111-4111-8111-111111111111', output: 'ok', usage: null }; } };
    const fakeAgy = { config: {}, async runTurn(opts) { calls.push(opts.cwd); return { conversationId: '22222222-2222-4222-8222-222222222222', output: 'ok', model: 'm', usage: null }; } };
    const laneFactory = (cli) => ({ dispose() {}, async disposeAsync() {}, async runTurn(opts) { calls.push(opts.cwd); const id = cli === 'codex2' ? (opts.threadId || '33333333-3333-4333-8333-333333333333') : (cli === 'agy2' ? (opts.conversationId || '44444444-4444-4444-8444-444444444444') : (opts.sessionId || '55555555-5555-4555-8555-555555555555')); return { threadId: id, conversationId: id, nativeId: id, output: 'ok', usage: null }; } });
    const registered = new Map(); const cleanups = [];
    const ctx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
    const runtime = apply(ctx, { adapter: fakeAdapter, antigravityAdapter: fakeAgy, stateDir: sd, pluginDir: root, dshHome, profile: 'web', laneAdapterFactory: laneFactory, cliUpdater: null, disableExitControl: true });
    const tools = [
      ['codex_consult', { task_kind: 'advice', prompt: 'x' }],
      ['codex_consult', { cli: 'codex2', task_kind: 'advice', prompt: 'x' }],
      ['antigravity_consult', { cli: 'agy1', prompt: 'x' }],
      ['antigravity_consult', { cli: 'agy2', prompt: 'x' }],
      ['claude_consult', { cli: 'cc1', prompt: 'x' }],
      ['claude_consult', { cli: 'cc2', prompt: 'x' }],
    ];
    const badCwds = [undefined, '', '   ', '.', '..', 'relative/work', path.join(root, 'missing-dir'), file, path.parse(work).root, 'C:', 'C:/.', 'C:/synthetic/..', 'C://', '/synthetic', '\\synthetic'];
    try {
      for (const cwd of badCwds) {
        for (const [tool, args] of tools) {
          const exec = { agent: { session: { id: 'sid-bad', header: cwd === undefined ? { id: 'sid-bad' } : { id: 'sid-bad', cwd } } } };
          const result = await registered.get(tool).execute(args, exec);
          assert.equal(result.ok, false, tool + ' cwd=' + String(cwd));
          assert.equal(result.error.code, 'WORKSPACE_UNAVAILABLE', tool + ' cwd=' + String(cwd));
        }
      }
      assert.equal(calls.length, 0, 'invalid cwd must not start any adapter');
      const execOk = { agent: { session: { id: 'sid-ok', header: { id: 'sid-ok', cwd: work } } } };
      for (const [tool, args] of tools) {
        const result = await registered.get(tool).execute(args, execOk);
        assert.equal(result.ok !== false, true, tool);
        if (result.status === 'running' || result.invocation_id) {
          if (result.status === 'accepted' || result.status === 'running') { try { await runtime.service.wait('sid-ok', result.invocation_id, 2000); } catch {} }
        }
      }
      await runtime.service.multi.wait('sid-ok', runtime.service.multi._invocations.values().next().value.invocationId, 2000).catch(() => {});
      assert.equal(calls.length, 6);
      assert.equal(calls.every(cwd => cwd === work), true, JSON.stringify(calls));
    } finally { for (const c of cleanups) { try { c(); } catch {} } runtime.service.dispose(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-4 apply wires new lanes into the shared ORC standby gate lifecycle', async () => {
  const root = temp('orc-gate'); const sd = temp('orc-gate-state'); const work = path.join(root, 'work');
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const dshHome = path.join(root, 'home');
    const st0 = new SettingsStore({ pluginDir: root, dshHome, profile: 'web' }); st0.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    const laneFactory = () => ({ dispose() {}, async disposeAsync() {}, async runTurn(opts) { return { threadId: opts.threadId || '33333333-3333-4333-8333-333333333333', nativeId: opts.threadId || '33333333-3333-4333-8333-333333333333', output: 'ORC FINAL', usage: null }; } });
    const registered = new Map(); const cleanups = [];
    const ctx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
    const runtime = apply(ctx, { adapter: { config: {}, async runTurn() { throw new Error('unused'); } }, antigravityAdapter: { config: {}, async runTurn() { throw new Error('unused'); } }, stateDir: sd, pluginDir: root, dshHome, profile: 'web', laneAdapterFactory: laneFactory, cliUpdater: null, disableExitControl: true, turnTracker: { current: new Map([['sid-orc', 7], ['sid-adv', 8]]) } });
    const registeredTools = registered;
    const execFor = (sid) => ({ agent: { session: { id: sid, header: { id: sid, cwd: work } } } });
    const ledger = runtime.opeGate?.ledger ?? runtime.opeLedger;
    try {
      const orcPrompt = '【升格模式 · 首次启动｜ORC 自备】\n[用户原文] TASK';
      const orc = await registeredTools.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: orcPrompt }, execFor('sid-orc'));
      assert.equal(orc.ok, true); await runtime.service.multi.wait('sid-orc', orc.invocation_id, 2000);
      assert.equal(ledger.isPromoted('sid-orc'), true);
      const blockers = ledger.blockers('sid-orc', 7);
      assert.equal(blockers.some(b => b.kind === 'orc-reply-pending' && b.provider === 'codex'), true, JSON.stringify(blockers));
      const cleared = ledger.noteAssistantMessage('sid-orc', { turn: 7, text: '已原样转发：ORC FINAL' });
      assert.equal(cleared.cleared.length > 0, true); assert.equal(ledger.blockers('sid-orc', 7).length, 0);
      const ordinary = await registeredTools.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: 'hello' }, execFor('sid-adv'));
      assert.equal(ordinary.ok, true); await runtime.service.multi.wait('sid-adv', ordinary.invocation_id, 2000);
      assert.equal(ledger.isPromoted('sid-adv'), false); assert.equal(ledger.blockers('sid-adv', 8).length, 0);
    } finally { for (const c of cleanups) { try { c(); } catch {} } runtime.service.dispose(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-5 shutdown and dispose report reap failures and a disposed instance cannot overwrite newer v2 history', async () => {
  const root = temp('reap-race'); const sd = temp('reap-race-state'); const work = path.join(root, 'work');
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const st = mkSettings(root);
    st.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true }); st.saveApi('cc2', { provider_id: 'test-claude' }, { requireApply: true });
    const failingFactory = () => ({ dispose() {}, async disposeAsync() { throw new Error('cannot reap'); }, runTurn(opts) { return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => setTimeout(() => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), 20), { once: true }); }); } });
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: failingFactory });
    const held = rt.codexConsult('codex2', 'sid-reap', { prompt: 'hold', cwd: work });
    const shutdown = await rt.shutdownForExit('test');
    assert.equal(shutdown.ok, false); assert.equal(shutdown.errors.some(e => e.includes('cannot reap')), true, JSON.stringify(shutdown.errors));
    assert.equal(rt.get('sid-reap', held.invocation_id).status, 'cancelled');
    await rt.disposeAsync();
    const sd2 = temp('reap-race-2');
    try {
      const slowFactory = () => ({ dispose() {}, async disposeAsync() {}, runTurn(opts) { return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => setTimeout(() => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), 60), { once: true }); }); } });
      const rtOld = new MultiLaneRuntime({ settings: st, stateDir: sd2, adapterFactory: slowFactory });
      rtOld.codexConsult('codex2', 'sid-old', { prompt: 'old', cwd: work });
      await new Promise(resolve => setTimeout(resolve, 10)); rtOld.dispose();
      const rtNew = new MultiLaneRuntime({ settings: st, stateDir: sd2, adapterFactory: () => ({ dispose() {}, async disposeAsync() {}, async runTurn(opts) { return { nativeId: opts.sessionId || '55555555-5555-4555-8555-555555555555', output: 'new cc2', usage: null }; } }) });
      const fresh = await rtNew.consult('cc2', 'sid-new', { prompt: 'new', cwd: work }); assert.equal(fresh.ok, true);
      await new Promise(resolve => setTimeout(resolve, 130));
      const table = JSON.parse(fs.readFileSync(path.join(sd2, 'sessions.v2.json'), 'utf8'));
      const cc2Lane = table.sessions.find(s => s.sessionId === 'sid-new')?.lanes?.cc2;
      assert.match(cc2Lane.transcript, /^\[Operator·输入\] new\n\[CC·信息\] invocation /);
      assert.match(cc2Lane.transcript, /\[CC·正式回复\] new cc2\n\[CC·信息\] 回合完成/);
      assert.equal(table.sessions.find(s => s.sessionId === 'sid-old'), undefined);
      await rtNew.disposeAsync();
    } finally { fs.rmSync(sd2, { recursive: true, force: true }); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-5 terminal status derives from the last event so a later failure stays failed after reload and flush', () => {
  const multi = { table: { sessions: [] }, _save() {} }; const store = createV2LegacyStore({ multi });
  store.save({ version: 1, savedAt: 1, sessions: [{ sessionId: 'sid-order', transcript: 'x', entries: [{ kind: 'codex-reply', text: 'old success' }, { kind: 'advisor-error', text: 'last failed' }], lastStatus: 'failed' }] });
  const service = new AdvisorService({ adapter: { config: {}, async runTurn() { throw new Error('unused'); } }, stateStore: store });
  try {
    service.flushJournal();
    const shown = buildDisplayLanes({ snapshot: { sessions: [] }, sessionId: 'sid-order', multi });
    assert.equal(shown.lanes.codex1.status, 'failed');
    assert.equal(shown.lanes.codex1.entries.at(-1).kind, 'advisor-error');
  } finally { service.dispose(); }
});

test('P0-6 migration repairs previous pending before a new write and refuses missing migrated source', () => {
  const sd = temp('migration-consecutive'); const sdMissing = temp('migration-missing'); const sdFresh = temp('migration-fresh-conflict');
  const origRename = fs.renameSync;
  try {
    fs.writeFileSync(path.join(sd, 'sessions.json'), JSON.stringify(fixture(), null, 2));
    migrateWrite({ stateDir: sd, now: 1700000100000 }); verifyMigration({ stateDir: sd, now: 1700000101000 });
    const table = JSON.parse(fs.readFileSync(path.join(sd, V2_FILE), 'utf8'));
    table.sessions[0].lanes.cc2 = { family: 'claude', nativeId: '55555555-5555-4555-8555-555555555555', entries: [{ kind: 'claude-reply', text: 'v1' }], transcript: 'v1', status: 'succeeded' };
    let failMarkerOnce = true;
    fs.renameSync = (src, dst) => { if (failMarkerOnce && String(dst).endsWith(MARKER_FILE)) { failMarkerOnce = false; throw new Error('marker fail once'); } return origRename(src, dst); };
    try { assert.throws(() => persistV2({ stateDir: sd, table, now: 1700000102000 }), /marker fail once/); } finally { fs.renameSync = origRename; }
    assert.equal(fs.existsSync(path.join(sd, V2_PENDING_FILE)), true);
    // Next write must repair previous pending first; then its own v2 replacement fails and leaves the repaired v1 state intact.
    table.sessions[0].lanes.cc2.transcript = 'v2';
    let failV2Once = true;
    fs.renameSync = (src, dst) => { if (failV2Once && String(dst).endsWith(V2_FILE)) { failV2Once = false; throw new Error('v2 fail once'); } return origRename(src, dst); };
    try { assert.throws(() => persistV2({ stateDir: sd, table, now: 1700000103000 }), /v2 fail once/); } finally { fs.renameSync = origRename; }
    const recovered = loadVerifiedV2({ stateDir: sd });
    assert.equal(recovered.table.sessions[0].lanes.cc2.transcript, 'v1');
    assert.equal(fs.existsSync(path.join(sd, V2_PENDING_FILE)), false);
    // verifyMigration must propagate marker persistence failure and keep pending for recovery.
    const table2 = JSON.parse(fs.readFileSync(path.join(sd, V2_FILE), 'utf8'));
    table2.sessions[0].lanes.cc2.transcript = 'v3';
    let failMarkerPending = true;
    fs.renameSync = (src, dst) => { if (failMarkerPending && String(dst).endsWith(MARKER_FILE)) { failMarkerPending = false; throw new Error('marker pending fail'); } return origRename(src, dst); };
    try { assert.throws(() => persistV2({ stateDir: sd, table: table2, now: 1700000104000 }), /marker pending fail/); } finally { fs.renameSync = origRename; }
    assert.equal(fs.existsSync(path.join(sd, V2_PENDING_FILE)), true);
    let failRepair = true;
    fs.renameSync = (src, dst) => { if (failRepair && String(dst).endsWith(MARKER_FILE)) { failRepair = false; throw new Error('repair persist fail'); } return origRename(src, dst); };
    try { assert.throws(() => verifyMigration({ stateDir: sd, now: 1700000105000 }), /repair persist fail/); } finally { fs.renameSync = origRename; }
    assert.equal(fs.existsSync(path.join(sd, V2_PENDING_FILE)), true);
    const fixed = loadVerifiedV2({ stateDir: sd }); assert.equal(fixed.recovered, true); assert.equal(fixed.table.sessions[0].lanes.cc2.transcript, 'v3');
    // Missing migrated source must fail consistently for load and verify.
    fs.writeFileSync(path.join(sdMissing, 'sessions.json'), JSON.stringify(fixture(), null, 2));
    migrateWrite({ stateDir: sdMissing, now: 1700000200000 }); verifyMigration({ stateDir: sdMissing, now: 1700000201000 });
    fs.rmSync(path.join(sdMissing, 'sessions.json'));
    assert.throws(() => loadVerifiedV2({ stateDir: sdMissing }), (e) => e.code === 'MIGRATION_SOURCE_MISSING');
    assert.throws(() => verifyMigration({ stateDir: sdMissing, now: 1700000202000 }), (e) => e.code === 'MIGRATION_SOURCE_MISSING');
    // Fresh install must reject a v1 file that appears later.
    persistV2({ stateDir: sdFresh, table: { version: 2, sessions: [] }, now: 1700000300000 });
    fs.writeFileSync(path.join(sdFresh, 'sessions.json'), JSON.stringify({ version: 1, sessions: [] }));
    assert.throws(() => loadVerifiedV2({ stateDir: sdFresh }), (e) => e.code === 'MIGRATION_DIVERGED');
  } finally { fs.renameSync = origRename; fs.rmSync(sd, { recursive: true, force: true }); fs.rmSync(sdMissing, { recursive: true, force: true }); fs.rmSync(sdFresh, { recursive: true, force: true }); }
});

test('P0-5 apply returned dispose aborts running multi-lane work', async () => {
  const root = temp('apply-dispose'); const sd = temp('apply-dispose-state'); const work = path.join(root, 'work');
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const dshHome = path.join(root, 'home');
    const st0 = new SettingsStore({ pluginDir: root, dshHome, profile: 'web' }); st0.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    const signals = [];
    const laneFactory = () => ({ dispose() {}, async disposeAsync() {}, runTurn(opts) { signals.push(opts.signal); return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); }); } });
    const registered = new Map();
    const ctx = { effect(fn) { return fn(); }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
    const runtime = apply(ctx, { adapter: { config: {}, async runTurn() { throw new Error('unused'); } }, antigravityAdapter: { config: {}, async runTurn() { throw new Error('unused'); } }, stateDir: sd, pluginDir: root, dshHome, profile: 'web', laneAdapterFactory: laneFactory, cliUpdater: null, disableExitControl: true });
    const exec = { agent: { session: { id: 'sid-dispose', header: { id: 'sid-dispose', cwd: work } } } };
    const accepted = await registered.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: 'hold' }, exec);
    assert.equal(accepted.ok, true); assert.equal(signals.length, 1); assert.equal(signals[0].aborted, false);
    runtime.dispose();
    assert.equal(signals[0].aborted, true);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(Object.values(runtime.service.multi.activeCounts()).reduce((a, b) => a + b, 0), 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-6 fresh orphan pending and temp-write failure recover cleanly; persistence failure is visible in result', async () => {
  const root = temp('fresh-recover'); const sd = temp('fresh-recover-state'); const work = path.join(root, 'work'); const origWrite = fs.writeFileSync;
  try {
    fs.mkdirSync(work, { recursive: true });
    // Orphan pending for an unfinished first commit is discarded safely when no v1/v2/marker exists.
    fs.mkdirSync(sd, { recursive: true });
    fs.writeFileSync(path.join(sd, V2_PENDING_FILE), JSON.stringify({ version: 1, marker: { version: 1, state: 'verified', targetFile: V2_FILE, sourceSha256: null, targetSha256: 'deadbeef' } }) + '\n');
    const loaded = loadVerifiedV2({ stateDir: sd });
    assert.equal(loaded.fresh, true); assert.equal(fs.existsSync(path.join(sd, V2_PENDING_FILE)), false);
    // Temp write failure after pending write leaves no orphan pending and allows a later successful save.
    let failTmp = true;
    fs.writeFileSync = (file, ...rest) => { if (failTmp && String(file).includes(V2_FILE + '.tmp-')) { failTmp = false; throw new Error('v2 temp write failed'); } return origWrite(file, ...rest); };
    let threw = false; try { persistV2({ stateDir: sd, table: { version: 2, sessions: [] }, now: 1700000400000 }); } catch (e) { threw = true; assert.match(String(e.message), /v2 temp write failed/); }
    fs.writeFileSync = origWrite;
    assert.equal(threw, true); assert.equal(fs.existsSync(path.join(sd, V2_FILE)), false); assert.equal(fs.existsSync(path.join(sd, MARKER_FILE)), false); assert.equal(fs.existsSync(path.join(sd, V2_PENDING_FILE)), false);
    const ok = loadVerifiedV2({ stateDir: sd }); assert.equal(ok.fresh, true);
    persistV2({ stateDir: sd, table: { version: 2, sessions: [] }, now: 1700000401000 });
    assert.equal(fs.existsSync(path.join(sd, V2_FILE)), true); assert.equal(fs.existsSync(path.join(sd, MARKER_FILE)), true);
    // Fresh verify must propagate marker repair failure rather than returning verified.
    const sd2 = temp('fresh-verify-fail');
    try {
      persistV2({ stateDir: sd2, table: { version: 2, sessions: [] }, now: 1700000410000 });
      const marker = JSON.parse(fs.readFileSync(path.join(sd2, MARKER_FILE), 'utf8'));
      fs.rmSync(path.join(sd2, MARKER_FILE));
      fs.writeFileSync(path.join(sd2, V2_PENDING_FILE), JSON.stringify({ version: 1, marker }) + '\n');
      const origRename = fs.renameSync; let failRepair = true;
      fs.renameSync = (src, dst) => { if (failRepair && String(dst).endsWith(MARKER_FILE)) { failRepair = false; throw new Error('fresh marker repair fail'); } return origRename(src, dst); };
      try { assert.throws(() => verifyMigration({ stateDir: sd2, now: 1700000411000 }), /fresh marker repair fail/); } finally { fs.renameSync = origRename; }
      assert.equal(fs.existsSync(path.join(sd2, MARKER_FILE)), false); assert.equal(fs.existsSync(path.join(sd2, V2_PENDING_FILE)), true);
      const repaired = verifyMigration({ stateDir: sd2, now: 1700000412000 }); assert.equal(repaired.state, 'verified');
      assert.equal(fs.existsSync(path.join(sd2, MARKER_FILE)), true); assert.equal(fs.existsSync(path.join(sd2, V2_PENDING_FILE)), false);
    } finally { fs.rmSync(sd2, { recursive: true, force: true }); }
    // Runtime success with failed persistence is reported as persisted:false/persist_error while retaining visible output.
    const root2 = temp('persist-visible'); writeFixture(root2); const st = mkSettings(root2); st.saveApi('cc2', { provider_id: 'test-claude' }, { requireApply: true });
    const origRename2 = fs.renameSync; let failV2 = true;
    fs.renameSync = (src, dst) => { if (failV2 && String(dst).endsWith(V2_FILE)) { failV2 = false; throw new Error('v2 rename failed'); } return origRename2(src, dst); };
    let rt;
    try {
      rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: () => ({ dispose() {}, async disposeAsync() {}, async runTurn(opts) { return { nativeId: opts.sessionId || '55555555-5555-4555-8555-555555555555', output: 'visible reply', usage: null }; } }) });
      const bad = await rt.consult('cc2', 'sid-persist', { prompt: 'one', cwd: work });
      assert.equal(bad.status, 'succeeded'); assert.equal(bad.ok, false); assert.equal(bad.persisted, false); assert.equal(bad.output, 'visible reply'); assert.equal(bad.persist_error.code, 'STATE_WRITE_FAILED');
      fs.renameSync = origRename2;
      const good = await rt.consult('cc2', 'sid-persist', { prompt: 'two', cwd: work });
      assert.equal(good.status, 'succeeded'); assert.equal(good.ok, true); assert.equal(good.persisted, true); assert.equal(good.persist_error, null);
      assert.equal(fs.existsSync(path.join(sd, V2_FILE)), true);
    } finally { fs.renameSync = origRename2; if (rt) await rt.disposeAsync(); }
    fs.rmSync(root2, { recursive: true, force: true });
  } finally { fs.writeFileSync = origWrite; fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-5 active invocation survives history eviction, query/cancel work after workspace loss, reap failures persist and waits are bounded', async () => {
  const root = temp('ownership'); const sd = temp('ownership-state'); const work = path.join(root, 'work');
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const st = mkSettings(root);
    st.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true }); st.saveApi('cc2', { provider_id: 'test-claude' }, { requireApply: true }); st.saveApi('agy2', { provider_id: 'test-gemini' }, { requireApply: true }); st.setLoginEnabled('cc1', true);
    let codexSignal = null;
    const factory = (cli) => ({ dispose() {}, async disposeAsync() {}, runTurn(opts) { if (cli === 'codex2') { codexSignal = opts.signal; return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); }); } const id = opts.sessionId || '55555555-5555-4555-8555-555555555555'; return Promise.resolve({ nativeId: id, output: 'ok', usage: null }); } });
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: factory });
    const held = rt.codexConsult('codex2', 'sid-own', { prompt: 'hold', cwd: work });
    for (let i = 0; i < 205; i += 1) await rt.consult('cc2', 'sid-own', { prompt: 'tick ' + i, cwd: work });
    assert.equal(rt.has('sid-own', held.invocation_id), true, 'active invocation must not be evicted by history cap');
    const cancel = rt.cancel('sid-own', held.invocation_id); assert.equal(cancel.status, 'cancelling'); assert.equal(codexSignal.aborted, true);
    const cancelled = await rt.wait('sid-own', held.invocation_id, 2000); assert.equal(cancelled.status, 'cancelled');
    await rt.disposeAsync();
    // Reap failure must remain visible after a later successful invocation on the same lane.
    const sdReap = temp('ownership-reap'); let first = true;
    try {
      const reapRt = new MultiLaneRuntime({ settings: st, stateDir: sdReap, adapterFactory: () => ({ dispose() {}, async disposeAsync() { if (first) { first = false; throw new Error('old reap failed'); } }, async runTurn(opts) { return { nativeId: opts.sessionId || '55555555-5555-4555-8555-555555555555', output: 'ok', usage: null }; } }) });
      const a = await reapRt.consult('cc2', 'sid-reap', { prompt: 'first', cwd: work }); assert.equal(a.ok, true);
      const b = await reapRt.consult('cc2', 'sid-reap', { prompt: 'second', cwd: work }); assert.equal(b.ok, true);
      const shut = await reapRt.shutdownForExit('test');
      assert.equal(shut.ok, false); assert.equal(shut.errors.some(e => e.includes('old reap failed')), true, JSON.stringify(shut.errors));
      await reapRt.disposeAsync();
    } finally { fs.rmSync(sdReap, { recursive: true, force: true }); }
    // Adapter ignoring abort must time out instead of hanging shutdown/disposeAsync.
    const sdTimeout = temp('ownership-timeout');
    try {
      const stuckFactory = () => ({ dispose() {}, async disposeAsync() {}, runTurn() { return new Promise(() => {}); } });
      const stuck = new MultiLaneRuntime({ settings: st, stateDir: sdTimeout, adapterFactory: stuckFactory, exitWaitMs: 30 });
      stuck.codexConsult('codex2', 'sid-stuck', { prompt: 'hold', cwd: work });
      const t0 = Date.now(); const shut = await stuck.shutdownForExit('test');
      assert.equal(shut.ok, false); assert.equal(shut.errors.some(e => e.includes('reap timeout')), true, JSON.stringify(shut.errors)); assert.ok(Date.now() - t0 < 1000);
      const stuck2 = new MultiLaneRuntime({ settings: st, stateDir: sdTimeout, adapterFactory: stuckFactory, exitWaitMs: 30 });
      stuck2.codexConsult('codex2', 'sid-stuck2', { prompt: 'hold', cwd: work });
      const disposed = await stuck2.disposeAsync(); assert.equal(disposed.ok, false); assert.equal(disposed.errors.some(e => e.includes('reap timeout')), true);
    } finally { fs.rmSync(sdTimeout, { recursive: true, force: true }); }
    // Adapter that ignores abort and resolves late must be recorded as cancelled, not succeeded.
    const sdLate = temp('ownership-late');
    try {
      const lateRt = new MultiLaneRuntime({ settings: st, stateDir: sdLate, adapterFactory: () => ({ dispose() {}, async disposeAsync() {}, runTurn(opts) { return new Promise(resolve => { opts.signal.addEventListener('abort', () => setTimeout(() => resolve({ threadId: opts.threadId || '33333333-3333-4333-8333-333333333333', output: 'late', usage: null }), 15), { once: true }); }); } }) });
      const late = lateRt.codexConsult('codex2', 'sid-late', { prompt: 'late', cwd: work });
      await new Promise(resolve => setTimeout(resolve, 10)); lateRt.cancel('sid-late', late.invocation_id);
      const result = await lateRt.wait('sid-late', late.invocation_id, 2000);
      assert.equal(result.status, 'cancelled'); assert.notEqual(result.status, 'succeeded');
      await lateRt.disposeAsync();
    } finally { fs.rmSync(sdLate, { recursive: true, force: true }); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-5 get/wait/cancel remain available after the session workspace disappears', async () => {
  const root = temp('cwd-gone'); const sd = temp('cwd-gone-state'); const work = path.join(root, 'work'); const gone = work + '-gone';
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const dshHome = path.join(root, 'home');
    const st0 = new SettingsStore({ pluginDir: root, dshHome, profile: 'web' }); st0.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    const signals = [];
    const laneFactory = () => ({ dispose() {}, async disposeAsync() {}, runTurn(opts) { signals.push(opts.signal); return new Promise((resolve, reject) => { opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { code: 'CANCELLED' })), { once: true }); }); } });
    const registered = new Map(); const cleanups = [];
    const ctx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
    const runtime = apply(ctx, { adapter: { config: {}, async runTurn() { throw new Error('unused'); } }, antigravityAdapter: { config: {}, async runTurn() { throw new Error('unused'); } }, stateDir: sd, pluginDir: root, dshHome, profile: 'web', laneAdapterFactory: laneFactory, cliUpdater: null, disableExitControl: true });
    const execFor = (sid) => ({ agent: { session: { id: sid, header: { id: sid, cwd: work } } } });
    try {
      const accepted = await registered.get('codex_consult').execute({ cli: 'codex2', task_kind: 'advice', prompt: 'hold' }, execFor('sid-gone'));
      assert.equal(accepted.ok, true); assert.equal(signals.length, 1);
      fs.renameSync(work, gone);
      const got = await registered.get('codex_get').execute({ invocation_id: accepted.invocation_id }, execFor('sid-gone'));
      assert.equal(got.status, 'running', JSON.stringify(got));
      const waited = await registered.get('codex_wait').execute({ invocation_id: accepted.invocation_id, timeout_ms: 30 }, execFor('sid-gone'));
      assert.equal(waited.status, 'running', JSON.stringify(waited));
      const cancelled = await registered.get('codex_cancel').execute({ invocation_id: accepted.invocation_id }, execFor('sid-gone'));
      assert.equal(cancelled.ok, true, JSON.stringify(cancelled));
      const done = await registered.get('codex_wait').execute({ invocation_id: accepted.invocation_id, timeout_ms: 1000 }, execFor('sid-gone'));
      assert.equal(done.status, 'cancelled');
    } finally { for (const c of cleanups) { try { c(); } catch {} } runtime.service.dispose(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('P0-6A legacy codex1 and agy1 persistence failures are visible, retryable and recover after restart', async () => {
  const root = temp('legacy-persist'); const work = path.join(root, 'work'); const origRename = fs.renameSync;
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const dshHome = path.join(root, 'home');
    const makeHarness = (sd) => {
      const registered = new Map(); const cleanups = [];
      const ctx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject() {}, get() { return null; } };
      const codex = { config: {}, async runTurn() { return { threadId: '11111111-1111-4111-8111-111111111111', output: 'ACK:persisted', usage: null }; } };
      const agy = { config: {}, async runTurn() { return { conversationId: '22222222-2222-4222-8222-222222222222', output: 'AGY OK', model: 'gemini-test', usage: null }; } };
      const runtime = apply(ctx, { adapter: codex, antigravityAdapter: agy, stateDir: sd, pluginDir: root, dshHome, profile: 'web', cliUpdater: null, disableExitControl: true });
      return { runtime, registered, cleanup() { for (const c of cleanups) { try { c(); } catch {} } } };
    };
    const execFor = (sid) => ({ agent: { session: { id: sid, header: { id: sid, cwd: work } } } });
    const sd1 = temp('legacy-persist-codex');
    try {
      let h = makeHarness(sd1); let fail = true;
      fs.renameSync = (src, dst) => { if (fail && String(dst).endsWith(V2_FILE)) { fail = false; throw new Error('v2 transient fail'); } return origRename(src, dst); };
      const accepted = await h.registered.get('codex_consult').execute({ task_kind: 'advice', prompt: 'hello' }, execFor('sid-legacy-persist'));
      assert.equal(accepted.ok, true);
      const waited = await h.registered.get('codex_wait').execute({ invocation_id: accepted.invocation_id, timeout_ms: 5000 }, execFor('sid-legacy-persist'));
      fs.renameSync = origRename;
      assert.equal(waited.status, 'succeeded'); assert.equal(waited.ok, false); assert.equal(waited.persisted, false); assert.equal(waited.persist_error.code, 'STATE_WRITE_FAILED'); assert.match(waited.final_output, /ACK:persisted/);
      const render = h.registered.get('codex_wait').output.render({}, waited)[0].text; assert.match(render, /持久化失败/); assert.match(render, /可见回复/);
      h.runtime.service.flushJournal();
      const saved1 = JSON.parse(fs.readFileSync(path.join(sd1, V2_FILE), 'utf8'));
      assert.equal(saved1.sessions.find(s => s.sessionId === 'sid-legacy-persist').lanes.codex1.nativeId, '11111111-1111-4111-8111-111111111111');
      h.cleanup();
      h = makeHarness(sd1);
      assert.equal(h.runtime.service.sessions.get('sid-legacy-persist')?.codexThreadId, '11111111-1111-4111-8111-111111111111');
      const failText = h.registered.get('codex_wait').output.render({}, { ok: false, status: 'failed', error: { code: 'CODEX_FAILED', message: 'boom' }, persist_error: { code: 'STATE_WRITE_FAILED', message: 'write failed' } })[0].text;
      assert.match(failText, /工具 codex_wait 失败/); assert.match(failText, /持久化失败/); assert.equal(failText.includes('已收到可见回复'), false);
      h.cleanup();
    } finally { fs.renameSync = origRename; fs.rmSync(sd1, { recursive: true, force: true }); }
    const sd2 = temp('legacy-persist-agy');
    try {
      const h = makeHarness(sd2); let fail = true;
      fs.renameSync = (src, dst) => { if (fail && String(dst).endsWith(V2_FILE)) { fail = false; throw new Error('v2 agy transient'); } return origRename(src, dst); };
      const agyRes = await h.registered.get('antigravity_consult').execute({ cli: 'agy1', task_kind: 'advice', prompt: 'hello agy' }, execFor('sid-legacy-persist'));
      fs.renameSync = origRename;
      assert.equal(agyRes.ok, false); assert.equal(agyRes.status, 'succeeded'); assert.equal(agyRes.persisted, false); assert.equal(agyRes.persist_error.code, 'STATE_WRITE_FAILED'); assert.match(agyRes.output, /AGY OK/);
      const render = h.registered.get('antigravity_consult').output.render({}, agyRes)[0].text; assert.match(render, /持久化失败/); assert.match(render, /可见回复/);
      h.runtime.service.flushJournal();
      assert.equal(JSON.parse(fs.readFileSync(path.join(sd2, V2_FILE), 'utf8')).sessions.find(s => s.sessionId === 'sid-legacy-persist').lanes.agy1.nativeId, '22222222-2222-4222-8222-222222222222');
      fs.renameSync = (src, dst) => { if (String(dst).endsWith(V2_FILE)) throw new Error('v2 agy persistent'); return origRename(src, dst); };
      const agyFail = await h.registered.get('antigravity_consult').execute({ cli: 'agy1', task_kind: 'advice', prompt: 'again' }, execFor('sid-legacy-persist'));
      fs.renameSync = origRename;
      assert.equal(agyFail.ok, false); assert.equal(agyFail.persisted, false); assert.equal(agyFail.persist_error.code, 'STATE_WRITE_FAILED');
      h.runtime.service.flushJournal();
      h.cleanup();
      const restarted = makeHarness(sd2);
      assert.equal(restarted.runtime.service.sessions.get('sid-legacy-persist')?.agySessionId, '22222222-2222-4222-8222-222222222222');
      restarted.cleanup();
    } finally { fs.renameSync = origRename; fs.rmSync(sd2, { recursive: true, force: true }); }
  } finally { fs.renameSync = origRename; fs.rmSync(root, { recursive: true, force: true }); }
});

test('P0-5 pending adapter disposal from an overwritten same-lane record is still awaited and reported at exit', async () => {
  const root = temp('pending-reap'); const sd = temp('pending-reap-state'); const work = path.join(root, 'work');
  try {
    fs.mkdirSync(work, { recursive: true }); writeFixture(root); const st = mkSettings(root); st.saveApi('codex2', { provider_id: 'test-chatgpt' }, { requireApply: true });
    let first = true; let releaseFirst = null;
    const factory = () => ({ dispose() {}, async disposeAsync() { if (first) { first = false; await new Promise((resolve, reject) => { releaseFirst = () => reject(new Error('old dispose failed')); }); } }, async runTurn(opts) { return { threadId: opts.threadId || '33333333-3333-4333-8333-333333333333', output: 'ok', usage: null }; } });
    const rt = new MultiLaneRuntime({ settings: st, stateDir: sd, adapterFactory: factory, exitWaitMs: 300 });
    const r1 = rt.codexConsult('codex2', 'sid-pend', { prompt: 'one', cwd: work });
    for (let i = 0; i < 200 && typeof releaseFirst !== 'function'; i += 1) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(typeof releaseFirst, 'function', 'first adapter disposal must be pending');
    const r2 = rt.codexConsult('codex2', 'sid-pend', { prompt: 'two', cwd: work });
    const done2 = await rt.wait('sid-pend', r2.invocation_id, 2000); assert.equal(done2.status, 'succeeded');
    setTimeout(() => releaseFirst(), 20);
    const shutdown = await rt.shutdownForExit('test');
    assert.equal(shutdown.ok, false); assert.equal(shutdown.errors.some(e => e.includes('old dispose failed')), true, JSON.stringify(shutdown.errors));
    await rt.disposeAsync();
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(sd, { recursive: true, force: true }); }
});

test('client sidebar ping button is per-lane memory state, uses browser proxy probes and follows CLI state', async () => {
  const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let loaded; new Function('window', code)({ __ModuleLoader__: { load(spec) { loaded = spec; } } });
  const states = []; const refs = []; const effects = []; let stateI = 0; let refI = 0;
  const ReactStub = { Fragment: 'fragment', createElement(...args) { return args; },
    useState(value) { const i = stateI++; if (!(i in states)) states[i] = value; return [states[i], next => { states[i] = typeof next === 'function' ? next(states[i]) : next; }]; },
    useRef(value) { const i = refI++; if (!(i in refs)) refs[i] = { current: value }; return refs[i]; },
    useEffect(fn) { effects.push(fn); }, useLayoutEffect() {} };
  const mod = loaded.factory(id => { if (id === 'react') return ReactStub; throw new Error('unexpected module ' + id); });
  const props = { sessionId: 'sid-ping', useTabInfo: () => ({ tab: { id: 'tab-ping', title: 'Advisor 终端' } }) };
  function renderTree() { stateI = 0; refI = 0; effects.length = 0; return mod.components.AdvisorRightPanel(props); }
  function runEffects(indexes) { const pending = effects.slice(); effects.length = 0; for (const i of indexes) if (pending[i]) pending[i](); }
  function walk(node, fn) { if (!node) return; if (Array.isArray(node)) { if (typeof node[0] === 'string' && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1])) { fn(node); for (let i = 2; i < node.length; i += 1) walk(node[i], fn); } else for (const child of node) walk(child, fn); } }
  function collect(tree, pred) { const out = []; walk(tree, node => { if (pred(node)) out.push(node); }); return out; }
  function textOf(node) { if (typeof node === 'string') return node; if (!Array.isArray(node)) return ''; if (typeof node[0] === 'string' && node[1] && typeof node[1] === 'object' && !Array.isArray(node[1])) return node.slice(2).map(textOf).join(''); return node.map(textOf).join(''); }
  const buttonOf = tree => collect(tree, node => node[0] === 'button' && node[1] && String(node[1].className || '').includes('dao-ip-check'))[0];
  const baseLanes = { codex1: { status: 'idle', native_id: null, running: false, entries: [], transcript: '' }, agy1: { status: 'running', native_id: 'agy-ping-id', running: true, entries: [{ kind: 'antigravity-reply', text: 'x' }], transcript: 'x' }, codex2: { status: null, native_id: null, running: false, entries: [], transcript: '' }, agy2: { status: null, native_id: null, running: false, entries: [], transcript: '' }, cc1: { status: null, native_id: null, running: false, entries: [], transcript: '' }, cc2: { status: null, native_id: null, running: false, entries: [], transcript: '' } };
  const idleSnapshot = { ok: true, source: 'local-session-journal', sessions: [], lanes: baseLanes };
  const runningSnapshot = { ok: true, source: 'local-session-journal', sessions: [], lanes: { ...baseLanes, codex1: { status: 'running', native_id: 'codex-ping-id', running: true, entries: [], transcript: '' } } };
  states[0] = idleSnapshot;
  const probes = []; const targetRequests = []; const deferred = () => { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options = {}) => { const u = String(url); if (u.includes('/network-target')) { targetRequests.push({ url: u, options }); const cli = new URL(u, 'http://localhost').searchParams.get('cli'); const target = cli === 'agy2' ? 'https://relay.example.test' : null; return Promise.resolve(new Response(JSON.stringify({ ok: true, cli, target }), { status: 200, headers: { 'content-type': 'application/json' } })); } if (!u.includes('chatgpt.com') && !u.includes('gemini.google.com') && !u.includes('relay.example.test')) throw new Error('unexpected fetch ' + u); const d = deferred(); probes.push({ url: u, options, ...d }); return d.promise; };
  const flush = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); };
  try {
    let tree = renderTree(); runEffects([2, 3, 4, 5]); await flush(); tree = renderTree();
    let btn = buttonOf(tree); assert.ok(btn); assert.equal(textOf(btn), '正在自检'); assert.ok(btn[1].className.includes('is-checking')); assert.equal(btn[1].disabled, true);
    assert.equal(probes.length, 1); assert.equal(probes[0].options.method, 'HEAD'); assert.equal(probes[0].options.mode, 'no-cors'); assert.equal(probes[0].options.cache, 'no-store'); assert.equal(probes[0].options.credentials, 'omit'); assert.ok(probes[0].url.startsWith('https://chatgpt.com/') && !probes[0].url.includes('/ip-check') && !probes[0].url.includes('/network-check'));
    probes[0].resolve({}); await flush(); tree = renderTree(); btn = buttonOf(tree);
    assert.equal(textOf(btn), '网络可用 · CLI未启动'); assert.ok(btn[1].className.includes('is-network-idle')); assert.equal(btn[1].disabled, false); probes.length = 0;
    states[0] = runningSnapshot; tree = renderTree(); btn = buttonOf(tree); assert.equal(textOf(btn), '网络可用 · CLI已启动'); assert.ok(btn[1].className.includes('is-network-running'));
    runEffects([5]); await flush(); tree = renderTree(); assert.equal(textOf(buttonOf(tree)), '正在自检'); assert.equal(probes.length, 1);
    probes.forEach(p => p.resolve({})); await flush(); tree = renderTree(); assert.equal(textOf(buttonOf(tree)), '网络可用 · CLI已启动'); probes.length = 0;
    const select = collect(tree, node => node[0] === 'select' && node[1] && String(node[1].className || '').includes('dao-btn-mode'))[0]; assert.ok(select); select[1].onChange({ target: { value: 'agy1' } }); tree = renderTree(); runEffects([3, 4, 5]); await flush();
    tree = renderTree(); assert.equal(textOf(buttonOf(tree)), '正在自检'); assert.equal(probes.length, 1); assert.ok(probes[0].url.startsWith('https://gemini.google.com/'));
    probes.forEach(p => p.resolve({})); await flush(); tree = renderTree(); btn = buttonOf(tree); assert.equal(textOf(btn), '网络可用 · CLI已启动'); assert.ok(btn[1].className.includes('is-network-running'));
    assert.equal(states[4].codex1.networkAvailable, true); assert.equal(states[4].agy1.networkAvailable, true); probes.length = 0;
    const clickPromise = btn[1].onClick(); tree = renderTree(); assert.equal(textOf(buttonOf(tree)), '正在自检'); await flush(); assert.equal(probes.length, 1); assert.ok(probes[0].url.startsWith('https://gemini.google.com/'));
    probes.forEach(p => p.reject(new Error('offline'))); await clickPromise; await flush(); tree = renderTree(); btn = buttonOf(tree);
    assert.equal(textOf(btn), '网络不可用 · CLI已启动'); assert.ok(btn[1].className.includes('is-network-down')); assert.equal(btn[1].disabled, false);
    probes.length = 0;
    const apiSelect = collect(tree, node => node[0] === 'select' && node[1] && String(node[1].className || '').includes('dao-btn-mode'))[0]; apiSelect[1].onChange({ target: { value: 'agy2' } }); tree = renderTree(); runEffects([3, 4, 5]); await flush();
    tree = renderTree(); assert.equal(textOf(buttonOf(tree)), '正在自检'); assert.equal(targetRequests.length, 1); assert.ok(targetRequests[0].url.includes('/network-target?cli=agy2')); assert.equal(targetRequests[0].options.credentials, 'same-origin'); assert.equal(probes.length, 1); assert.ok(probes[0].url.startsWith('https://relay.example.test/')); assert.equal(probes[0].options.method, 'HEAD'); assert.equal(probes[0].options.mode, 'no-cors');
    probes[0].resolve({}); await flush(); tree = renderTree(); btn = buttonOf(tree); assert.equal(textOf(btn), '网络可用 · CLI未启动'); assert.ok(btn[1].className.includes('is-network-idle'));
  } finally { globalThis.fetch = originalFetch; }
});
