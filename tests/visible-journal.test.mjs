import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VisibleTurnJournal, renderJournal, ENTRY_LABELS, redactVisible } from '../lib/visible-journal.js';
import { MultiLaneRuntime } from '../lib/lane-runtime.js';
import { AdvisorService } from '../lib/advisor-service.js';
import { JsonSessionStore } from '../lib/state-store.js';
import { buildDisplayLanes } from '../lib/display-lanes.js';

const temp = tag => fs.mkdtempSync(path.join(os.tmpdir(), 'adv-journal-' + tag + '-'));
const UUID_CODEX = '33333333-3333-4333-8333-333333333333';
const UUID_AGY = '44444444-4444-4444-8444-444444444444';
const UUID_CLAUDE = '55555555-5555-4555-8555-555555555555';

test('visible journal renders operator, thinking stage, tools, streamed reply and completion for all families without hidden reasoning', () => {
  function run(family) {
    const lane = { entries: [], transcript: '' }; let changes = 0;
    const journal = new VisibleTurnJournal({ family, lane, onChange: () => { changes += 1; } });
    journal.operator('请读取 sk-secret-123 文件'); journal.info('invocation inv-test accepted');
    if (family === 'codex') {
      journal.handle({ type: 'thread.started', thread_id: UUID_CODEX });
      journal.handle({ type: 'turn.started' });
      journal.handle({ type: 'item.completed', item: { type: 'reasoning', text: 'HIDDEN_CODEX_REASONING' } });
      journal.handle({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'Get-Content a.txt', status: 'in_progress' } });
      journal.handle({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'Get-Content a.txt', status: 'completed', exit_code: 0, aggregated_output: 'VISIBLE_CODEX_OUTPUT' } });
      journal.handle({ type: 'item.completed', item: { type: 'agent_message', text: 'CODEX_FINAL' } });
      journal.handle({ type: 'turn.completed', usage: { input_tokens: 2, cached_input_tokens: 1, output_tokens: 3 } });
      journal.complete('CODEX_FINAL', { usage: { input_tokens: 2, cached_input_tokens: 1, output_tokens: 3 } });
    } else if (family === 'antigravity') {
      journal.handle({ event: 'init', conversation_id: UUID_AGY, init: { model: 'gemini-test', permission_mode: 'request-review' } });
      journal.handle({ event: 'step_update', step_update: { step_index: 1, step_type: 'planner_response', thinking: 'HIDDEN_AGY_THINKING', tool_info: { name: 'read_file', parameters: { Path: 'a.txt' } } } });
      journal.handle({ event: 'step_update', step_update: { step_index: 1, state: 'DONE', step_type: 'planner_response', tool_info: { name: 'read_file', parameters: { Path: 'a.txt' }, output: 'VISIBLE_AGY_OUTPUT' } } });
      journal.handle({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: 'AGY_' } });
      journal.handle({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'DONE', text_delta: 'FINAL\n' } });
      journal.complete('AGY_FINAL', { usage: { input_tokens: 2, output_tokens: 3, thinking_tokens: 1, cache_read_tokens: 4, total_tokens: 10 }, model: 'gemini-test', durationSeconds: 0.5 });
    } else {
      journal.handle({ type: 'system', subtype: 'init', session_id: UUID_CLAUDE });
      journal.handle({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'HIDDEN_CLAUDE_THINKING' }, { type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'a.txt' } }] } });
      journal.handle({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'VISIBLE_CLAUDE_OUTPUT', is_error: false }] } });
      journal.handle({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'CLAUDE_' } } });
      journal.handle({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'FINAL' } } });
      journal.complete('CLAUDE_FINAL', { usage: { input_tokens: 2, output_tokens: 3, cache_read_input_tokens: 4, cache_creation_input_tokens: 5 } });
    }
    return { lane, changes };
  }
  for (const [family, finalText, outputText, hidden] of [
    ['codex', 'CODEX_FINAL', 'VISIBLE_CODEX_OUTPUT', 'HIDDEN_CODEX_REASONING'],
    ['antigravity', 'AGY_FINAL', 'VISIBLE_AGY_OUTPUT', 'HIDDEN_AGY_THINKING'],
    ['claude', 'CLAUDE_FINAL', 'VISIBLE_CLAUDE_OUTPUT', 'HIDDEN_CLAUDE_THINKING'],
  ]) {
    const { lane, changes } = run(family);
    const kinds = lane.entries.map(entry => entry.kind);
    assert.equal(kinds[0], 'operator', family + ' operator first');
    assert.ok(kinds.includes(`${family}-thinking`), family + ' thinking');
    assert.ok(kinds.includes(`${family}-tool`), family + ' tool');
    assert.ok(kinds.includes(`${family}-reply`), family + ' reply');
    assert.ok(kinds.includes(`${family}-info`), family + ' info');
    assert.equal(lane.entries.find(entry => entry.kind === `${family}-reply`).text, finalText);
    assert.ok(lane.entries.some(entry => entry.kind === `${family}-tool` && entry.text.includes(outputText)), family + ' tool output');
    assert.ok(lane.entries.some(entry => entry.kind === `${family}-tool` && entry.text.startsWith('开始') && entry.state === 'done'), family + ' tool start settled done');
    assert.ok(lane.entries.some(entry => entry.kind === `${family}-tool` && entry.state === 'done' && !entry.text.startsWith('开始')), family + ' tool completed');
    assert.equal(lane.entries.some(entry => entry.state === 'running'), false, family + ' no lingering running tool');
    assert.equal(JSON.stringify(lane.entries).includes(hidden), false, family + ' hidden reasoning not copied');
    assert.equal(lane.entries[0].text.includes('sk-secret-123'), false, 'operator secret redacted');
    assert.equal(lane.entries[0].text.includes('[redacted]'), true);
    assert.equal(lane.transcript, renderJournal(lane.entries));
    assert.match(lane.transcript, /^\[Operator·输入\]/);
    assert.ok(lane.transcript.includes(`[${ENTRY_LABELS[`${family}-tool`]}]`));
    assert.ok(changes >= 5, 'journal must refresh live while the turn runs');
  }
});

test('multi-lane runtime records and persists visible journals for codex2, agy2, cc1 and cc2', async () => {
  const sd = temp('runtime');
  try {
    const work = temp('work');
    let emitCodex = null; let releaseCodex = null;
    const factory = cli => ({
      dispose() {}, async disposeAsync() {},
      runTurn(opts) {
        if (cli === 'codex2') {
          emitCodex = opts.onEvent; const result = { threadId: opts.threadId || UUID_CODEX, output: 'CODEX2_FINAL', usage: { input_tokens: 2, cached_input_tokens: 1, output_tokens: 3 } };
          emitCodex({ type: 'turn.started' }); emitCodex({ type: 'item.completed', item: { type: 'reasoning', text: 'HIDDEN' } });
          emitCodex({ type: 'item.started', item: { type: 'command_execution', command: 'dir', status: 'in_progress' } });
          return new Promise(resolve => { releaseCodex = () => resolve(result); });
        }
        if (cli === 'agy2') {
          opts.onEvent({ event: 'init', conversation_id: opts.conversationId || UUID_AGY, init: { model: 'gemini-test', permission_mode: 'request-review' } });
          opts.onEvent({ event: 'step_update', step_update: { step_index: 1, step_type: 'planner_response', thinking: 'HIDDEN', tool_info: { name: 'read_file', parameters: { Path: 'a.txt' } } } });
          opts.onEvent({ event: 'step_update', step_update: { step_index: 1, state: 'DONE', tool_info: { name: 'read_file', output: 'AGY2_TOOL_OUTPUT' } } });
          opts.onEvent({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: 'AGY2_' } });
          return Promise.resolve({ conversationId: opts.conversationId || UUID_AGY, output: 'AGY2_FINAL', model: 'gemini-test', usage: { input_tokens: 1, output_tokens: 2, thinking_tokens: 1, cache_read_tokens: 0, total_tokens: 4 }, durationSeconds: 0.2 });
        }
        const sid = opts.sessionId || UUID_CLAUDE;
        opts.onEvent({ type: 'system', subtype: 'init', session_id: sid });
        opts.onEvent({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'HIDDEN' }, { type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: 'a.txt' } }] } });
        opts.onEvent({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: cli.toUpperCase() + '_TOOL_OUTPUT', is_error: false }] } });
        opts.onEvent({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: cli.toUpperCase() + '_' } } });
        return Promise.resolve({ nativeId: sid, output: cli.toUpperCase() + '_FINAL', usage: { input_tokens: 1, output_tokens: 2 } });
      },
    });
    const rt = new MultiLaneRuntime({ settings: {}, stateDir: sd, adapterFactory: factory });
    const accepted = rt.codexConsult('codex2', 'sid-live', { prompt: '发给 codex2 的消息 sk-secret-xyz', cwd: work });
    const live = rt.table.sessions.find(s => s.sessionId === 'sid-live').lanes.codex2;
    assert.equal(live.status, 'running'); assert.deepEqual(live.entries.slice(0, 2).map(e => e.kind), ['operator', 'codex-info']);
    assert.ok(live.transcript.startsWith('[Operator·输入] 发给 codex2 的消息 [redacted]'));
    emitCodex({ type: 'item.completed', item: { type: 'command_execution', command: 'dir', status: 'completed', exit_code: 0, aggregated_output: 'CODEX2_TOOL_OUTPUT' } });
    emitCodex({ type: 'item.completed', item: { type: 'agent_message', text: 'CODEX2_FINAL' } });
    emitCodex({ type: 'turn.completed', usage: { input_tokens: 2, cached_input_tokens: 1, output_tokens: 3 } });
    const codexLane = rt.table.sessions.find(s => s.sessionId === 'sid-live').lanes.codex2;
    assert.ok(codexLane.entries.some(e => e.kind === 'codex-tool' && e.text.includes('CODEX2_TOOL_OUTPUT')));
    assert.equal(typeof releaseCodex, 'function');
    releaseCodex();
    const finished = await rt.wait('sid-live', accepted.invocation_id, 5000);
    assert.equal(finished.status, 'succeeded');
    await rt.antigravityConsult('agy2', 'sid-live', { prompt: '发给 agy2 的消息', cwd: work });
    await rt.consult('cc1', 'sid-live', { prompt: '发给 cc1 的消息', cwd: work });
    await rt.consult('cc2', 'sid-live', { prompt: '发给 cc2 的消息', cwd: work });
    const session = rt.table.sessions.find(s => s.sessionId === 'sid-live');
    for (const [cli, family, output] of [
      ['codex2', 'codex', 'CODEX2_TOOL_OUTPUT'], ['agy2', 'antigravity', 'AGY2_TOOL_OUTPUT'],
      ['cc1', 'claude', 'CC1_TOOL_OUTPUT'], ['cc2', 'claude', 'CC2_TOOL_OUTPUT'],
    ]) {
      const lane = session.lanes[cli]; const kinds = lane.entries.map(e => e.kind);
      assert.ok(kinds.includes('operator'), cli + ' operator');
      assert.ok(kinds.includes(`${family}-thinking`), cli + ' thinking');
      assert.ok(kinds.includes(`${family}-tool`), cli + ' tool');
      assert.ok(kinds.includes(`${family}-reply`), cli + ' reply');
      assert.ok(lane.entries.some(e => e.kind === `${family}-tool` && e.text.includes(output)), cli + ' tool output');
      assert.equal(lane.entries.some(e => e.state === 'running'), false, cli + ' no lingering running tool');
      assert.equal(JSON.stringify(lane.entries).includes('HIDDEN'), false, cli + ' hidden not copied');
      assert.ok(lane.transcript.startsWith('[Operator·输入]'), cli + ' transcript operator');
      assert.ok(lane.transcript.includes(`[${ENTRY_LABELS[`${family}-tool`]}]`), cli + ' transcript tool');
    }
    const shown = buildDisplayLanes({ snapshot: { sessions: [] }, sessionId: 'sid-live', multi: rt });
    for (const cli of ['codex2', 'agy2', 'cc1', 'cc2']) { assert.equal(shown.lanes[cli].entries[0].kind, 'operator'); assert.ok(shown.lanes[cli].entries.some(e => e.kind.endsWith('-tool'))); }
    const saved = JSON.parse(fs.readFileSync(path.join(sd, 'sessions.v2.json'), 'utf8'));
    const savedLane = saved.sessions.find(s => s.sessionId === 'sid-live').lanes.codex2;
    assert.equal(savedLane.entries[0].kind, 'operator'); assert.match(savedLane.transcript, /CODEX2_FINAL/);
    await rt.disposeAsync(); fs.rmSync(work, { recursive: true, force: true });
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('legacy agy1 collects operator, thinking stage and Antigravity tool entries', async () => {
  const sd = temp('agy1');
  try {
    const fakeAgy = { config: { model: 'gemini-test', writingModel: 'gemini-test' }, async runTurn(opts) {
      opts.onEvent({ event: 'init', conversation_id: UUID_AGY, init: { model: 'gemini-test', permission_mode: 'request-review' } });
      opts.onEvent({ event: 'step_update', step_update: { step_index: 1, step_type: 'planner_response', thinking: 'HIDDEN_LEGACY_THINKING', tool_info: { name: 'read_file', parameters: { Path: 'a.txt' } } } });
      opts.onEvent({ event: 'step_update', step_update: { step_index: 1, state: 'DONE', tool_info: { name: 'read_file', output: 'LEGACY_AGY_OUTPUT' } } });
      opts.onEvent({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: 'LEGACY_' } });
      return { conversationId: UUID_AGY, output: 'LEGACY_AGY_FINAL', model: 'gemini-test', usage: { input_tokens: 1, output_tokens: 2, thinking_tokens: 1, cache_read_tokens: 0, total_tokens: 4 } };
    } };
    const service = new AdvisorService({ adapter: { config: {}, async runTurn() { throw new Error('unused'); } }, antigravityAdapter: fakeAgy, stateStore: new JsonSessionStore(sd) });
    const res = await service.antigravityConsult('sid-agy1', { prompt: '发给 agy1 的消息', taskKind: 'advice' }, sd);
    assert.equal(res.status, 'succeeded');
    const agy = service.stateSnapshot('sid-agy1').sessions.find(s => s.session_id === 'sid-agy1').agy_session;
    const kinds = agy.entries.map(e => e.kind);
    for (const kind of ['operator', 'antigravity-thinking', 'antigravity-tool', 'antigravity-reply', 'antigravity-info']) assert.ok(kinds.includes(kind), kind);
    assert.ok(agy.entries.some(e => e.kind === 'antigravity-tool' && e.text.includes('LEGACY_AGY_OUTPUT')));
    assert.equal(agy.entries.some(e => e.state === 'running'), false, 'legacy agy1 no lingering running tool');
    assert.ok(agy.entries.some(e => e.kind === 'antigravity-tool' && e.text.startsWith('开始调用') && e.state === 'done'));
    assert.equal(JSON.stringify(agy.entries).includes('HIDDEN_LEGACY_THINKING'), false);
    assert.ok(agy.transcript.startsWith('[Operator·输入] 发给 agy1 的消息'));
    assert.ok(agy.transcript.includes('[AGY·工具调用]'));
    service.dispose();
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('visible journal redacts common bare tokens and key-value secrets', () => {
  const raw = [
    'sk-verysecretplain',
    'Bearer abcdefghijklmnop123456',
    'ghp_' + 'A'.repeat(24),
    'github_pat_' + 'B'.repeat(24),
    'xoxb-1234567890-abcdefghijkl',
    'AIza' + 'C'.repeat(24),
    'AKIA' + 'D'.repeat(16),
    '{"api_key":"plain-secret-value","password":"hunter2hunter2"}',
    'access_token=abcdef1234567890',
  ].join(' | ');
  const redacted = redactVisible(raw);
  for (const secret of ['sk-verysecretplain', 'abcdefghijklmnop123456', 'ghp_A', 'github_pat_B', 'xoxb-123', 'AIzaC', 'AKIAD', 'plain-secret-value', 'hunter2hunter2', 'abcdef1234567890']) {
    assert.equal(redacted.includes(secret), false, 'secret remains: ' + secret);
  }
  assert.ok((redacted.match(/\[redacted\]/g) || []).length >= 8);
  assert.ok(redacted.includes('Bearer [redacted]'));
});

test('visible journal preserves pre-typed legacy transcript when entries are empty', () => {
  const oldTranscript = '[Codex·信息] 旧缓存正文\n[Codex·正式回复] old reply\n';
  const lane = { entries: [], transcript: oldTranscript };
  const journal = new VisibleTurnJournal({ family: 'codex', lane });
  journal.operator('new prompt');
  assert.equal(lane.entries[0].kind, 'legacy');
  assert.equal(lane.entries[0].text, '[Codex·信息] 旧缓存正文\n[Codex·正式回复] old reply');
  assert.match(lane.transcript, /^\[历史·记录\] \[Codex·信息\] 旧缓存正文/);
  assert.ok(lane.transcript.includes('[Operator·输入] new prompt'));
});

test('running tools settle on failure/cancellation and non-zero exit text matches failed state', async () => {
  const lane = { entries: [], transcript: '' };
  const journal = new VisibleTurnJournal({ family: 'codex', lane });
  journal.operator('exit test');
  journal.handle({ type: 'item.started', item: { id: 'c7', type: 'command_execution', command: 'exit 7', status: 'in_progress' } });
  assert.equal(lane.entries.some(entry => entry.state === 'running'), true);
  journal.handle({ type: 'item.completed', item: { id: 'c7', type: 'command_execution', command: 'exit 7', status: 'completed', exit_code: 7, aggregated_output: 'boom' } });
  const completion = lane.entries.find(entry => entry.kind === 'codex-tool' && !entry.text.startsWith('开始'));
  assert.match(completion.text, /失败/); assert.doesNotMatch(completion.text, /完成/); assert.equal(completion.state, 'failed');
  assert.equal(lane.entries.some(entry => entry.state === 'running'), false);
  assert.ok(lane.entries.some(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始') && entry.state === 'failed'));
  const claudeLane = { entries: [], transcript: '' };
  const claudeJournal = new VisibleTurnJournal({ family: 'claude', lane: claudeLane });
  claudeJournal.operator('cancel test');
  claudeJournal.handle({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu-cancel', name: 'Bash', input: { command: 'sleep 10' } }] } });
  assert.equal(claudeLane.entries.some(entry => entry.state === 'running'), true);
  claudeJournal.closeRunningTools('cancelled');
  assert.equal(claudeLane.entries.some(entry => entry.state === 'running'), false);
  assert.ok(claudeLane.entries.some(entry => entry.state === 'cancelled'));
  const sd = temp('settle');
  try {
    const rt = new MultiLaneRuntime({ settings: {}, stateDir: sd, adapterFactory: () => ({ dispose() {}, async disposeAsync() {}, async runTurn(opts) { opts.onEvent({ type: 'item.started', item: { id: 'f1', type: 'command_execution', command: 'sleep 99', status: 'in_progress' } }); throw Object.assign(new Error('mock failure'), { code: 'CODEX_FAILED' }); } }) });
    const accepted = rt.codexConsult('codex2', 'sid-fail-tool', { prompt: '失败测试', cwd: sd });
    const out = await rt.wait('sid-fail-tool', accepted.invocation_id, 5000);
    assert.equal(out.status, 'failed');
    const failedLane = rt.table.sessions.find(s => s.sessionId === 'sid-fail-tool').lanes.codex2;
    assert.equal(failedLane.entries.some(entry => entry.state === 'running'), false);
    assert.ok(failedLane.entries.some(entry => entry.kind === 'codex-tool' && entry.state === 'failed'));
    assert.ok(failedLane.entries.some(entry => entry.kind === 'codex-error'));
    await rt.disposeAsync();
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('redaction applies at reply, migrated transcript, and runtime error persistence boundaries', async () => {
  const githubSecret = 'ghp_' + 'Z'.repeat(24);
  const slackSecret = 'xoxb-1234567890-secretvalue';
  const githubPat = 'github_pat_' + 'Y'.repeat(24);
  for (const [family, event, output] of [
    ['codex', { type: 'item.completed', item: { type: 'agent_message', text: 'reply ' + githubSecret } }, 'reply ' + githubSecret],
    ['antigravity', { event: 'step_update', step_update: { step_type: 'agent_response', state: 'DONE', text_delta: slackSecret.slice(0, 9) } }, slackSecret],
    ['claude', { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: githubPat.slice(0, 12) } } }, githubPat],
  ]) {
    const lane = { entries: [], transcript: '' };
    const journal = new VisibleTurnJournal({ family, lane });
    journal.operator('prompt');
    if (family === 'antigravity') {
      journal.handle(event);
      journal.handle({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'DONE', text_delta: slackSecret.slice(9) } });
    } else if (family === 'claude') {
      journal.handle(event);
      journal.handle({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: githubPat.slice(12) } } });
    } else journal.handle(event);
    journal.complete(output, { usage: null });
    const secret = family === 'antigravity' ? slackSecret : (family === 'claude' ? githubPat : githubSecret);
    assert.equal(JSON.stringify(lane.entries).includes(secret), false, family + ' reply secret redacted');
    assert.equal(lane.transcript.includes(secret), false, family + ' transcript secret redacted');
    assert.ok(lane.entries.some(entry => entry.kind === `${family}-reply` && entry.text.includes('[redacted]')), family + ' reply redacted marker');
  }
  const oldLane = { entries: [], transcript: '[Codex·正式回复] old leak ' + githubSecret + '\n' };
  new VisibleTurnJournal({ family: 'codex', lane: oldLane }).operator('new');
  assert.equal(JSON.stringify(oldLane.entries).includes(githubSecret), false, 'legacy transcript secret redacted');
  assert.ok(oldLane.entries[0].text.includes('[redacted]'));
  const typedLane = { entries: [{ kind: 'codex-reply', label: 'Codex·正式回复', text: 'typed ' + githubPat, state: 'done' }], transcript: 'typed ' + githubPat };
  new VisibleTurnJournal({ family: 'codex', lane: typedLane }).operator('new');
  assert.equal(JSON.stringify(typedLane.entries).includes(githubPat), false, 'existing typed entry secret redacted');
  assert.equal(typedLane.transcript.includes(githubPat), false, 'existing typed transcript secret redacted');
  const sd = temp('error-redact');
  try {
    const runtimeSecret = 'Bearer runtime-secret-token-123456';
    const rt = new MultiLaneRuntime({ settings: {}, stateDir: sd, adapterFactory: () => ({ dispose() {}, async disposeAsync() {}, async runTurn() { throw Object.assign(new Error('upstream rejected ' + runtimeSecret), { code: 'CODEX_FAILED' }); } }) });
    const accepted = rt.codexConsult('codex2', 'sid-redact-error', { prompt: 'err', cwd: sd });
    const out = await rt.wait('sid-redact-error', accepted.invocation_id, 5000);
    assert.equal(out.status, 'failed');
    const lane = rt.table.sessions.find(s => s.sessionId === 'sid-redact-error').lanes.codex2;
    assert.equal(JSON.stringify(lane.entries).includes('runtime-secret-token-123456'), false, 'runtime error secret redacted');
    assert.ok(lane.entries.some(entry => entry.kind === 'codex-error' && entry.text.includes('[redacted]')));
    await rt.disposeAsync();
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('concurrent tool completions settle start entries by call id for v2 and legacy codex1', async () => {
  const lane = { entries: [], transcript: '' };
  const journal = new VisibleTurnJournal({ family: 'codex', lane });
  journal.operator('two tools');
  journal.handle({ type: 'item.started', item: { id: 'call-A', type: 'command_execution', command: 'cmdA', status: 'in_progress' } });
  journal.handle({ type: 'item.started', item: { id: 'call-B', type: 'command_execution', command: 'cmdB', status: 'in_progress' } });
  journal.handle({ type: 'item.completed', item: { id: 'call-B', type: 'command_execution', command: 'cmdB', status: 'completed', exit_code: 7, aggregated_output: 'bad' } });
  journal.handle({ type: 'item.completed', item: { id: 'call-A', type: 'command_execution', command: 'cmdA', status: 'completed', exit_code: 0, aggregated_output: 'ok' } });
  const startA = lane.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdA'));
  const startB = lane.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdB'));
  assert.equal(startA.toolId, 'call-A'); assert.equal(startB.toolId, 'call-B');
  assert.equal(startA.state, 'done', 'earlier start A completes successfully after B');
  assert.equal(startB.state, 'failed', 'later start B fails independently');
  assert.equal(lane.entries.some(entry => entry.state === 'running'), false);
  const sd = temp('legacy-id');
  try {
    const fakeCodex = { config: {}, async runTurn(opts) {
      opts.onEvent({ type: 'thread.started', thread_id: UUID_CODEX }); opts.onEvent({ type: 'turn.started' });
      opts.onEvent({ type: 'item.started', item: { id: 'call-A', type: 'command_execution', command: 'cmdA', status: 'in_progress' } });
      opts.onEvent({ type: 'item.started', item: { id: 'call-B', type: 'command_execution', command: 'cmdB', status: 'in_progress' } });
      opts.onEvent({ type: 'item.completed', item: { id: 'call-B', type: 'command_execution', command: 'cmdB', status: 'completed', exit_code: 7, aggregated_output: 'bad' } });
      opts.onEvent({ type: 'item.completed', item: { id: 'call-A', type: 'command_execution', command: 'cmdA', status: 'completed', exit_code: 0, aggregated_output: 'ok' } });
      opts.onEvent({ type: 'item.completed', item: { id: 'msg', type: 'agent_message', text: 'done' } });
      return { threadId: UUID_CODEX, output: 'done', usage: null };
    } };
    const service = new AdvisorService({ adapter: fakeCodex, stateStore: new JsonSessionStore(sd) });
    const started = service.consult('sid-legacy-id', { taskKind: 'advice', prompt: 'two' }, sd);
    const out = await service.wait('sid-legacy-id', started.invocation_id, 3000);
    assert.equal(out.status, 'succeeded');
    const snap = service.stateSnapshot('sid-legacy-id').sessions[0];
    const legacyA = snap.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdA'));
    const legacyB = snap.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdB'));
    assert.equal(legacyA.state, 'done'); assert.equal(legacyB.state, 'failed');
    const completionB = snap.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('执行命令') && entry.text.includes('失败'));
    assert.ok(completionB); assert.equal(completionB.state, 'failed'); assert.doesNotMatch(completionB.text, /完成/);
    assert.equal(snap.entries.some(entry => entry.state === 'running'), false);
    service.dispose();
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('legacy AdvisorService redacts streamed and final AGY replies at write time', async () => {
  const sd = temp('legacy-agy-redact');
  try {
    const streamSecret = 'ghp_' + 'Q'.repeat(24);
    const finalSecret = 'Bearer final-secret-token-123456';
    const fakeAgy = { config: { model: 'gemini-test', writingModel: 'gemini-test' }, async runTurn(opts) {
      opts.onEvent({ event: 'init', conversation_id: UUID_AGY, init: { model: 'gemini-test', permission_mode: 'request-review' } });
      opts.onEvent({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'ACTIVE', text_delta: streamSecret.slice(0, 10) } });
      opts.onEvent({ event: 'step_update', step_update: { step_type: 'agent_response', state: 'DONE', text_delta: streamSecret.slice(10) } });
      return { conversationId: UUID_AGY, output: 'final ' + finalSecret, model: 'gemini-test', usage: null };
    } };
    const service = new AdvisorService({ adapter: { config: {}, async runTurn() { throw new Error('unused'); } }, antigravityAdapter: fakeAgy, stateStore: new JsonSessionStore(sd) });
    const res = await service.antigravityConsult('sid-agy-redact', { prompt: 'secret stream', taskKind: 'advice' }, sd);
    assert.equal(res.status, 'succeeded');
    const agy = service.stateSnapshot('sid-agy-redact').sessions.find(s => s.session_id === 'sid-agy-redact').agy_session;
    const all = JSON.stringify(agy.entries) + agy.transcript;
    assert.equal(all.includes(streamSecret), false, 'legacy AGY streamed token redacted');
    assert.equal(all.includes('final-secret-token-123456'), false, 'legacy AGY final reply token redacted');
    const reply = agy.entries.filter(entry => entry.kind === 'antigravity-reply').at(-1);
    assert.equal(reply.text, 'final Bearer [redacted]');
    service.dispose();
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('legacy codex1 normal-order completions use toolId and unmatched IDs never FIFO-pair', async () => {
  const sd = temp('legacy-normal-id');
  try {
    const fakeCodex = { config: {}, async runTurn(opts) {
      opts.onEvent({ type: 'thread.started', thread_id: UUID_CODEX }); opts.onEvent({ type: 'turn.started' });
      opts.onEvent({ type: 'item.started', item: { id: 'call-A', type: 'command_execution', command: 'cmdA', status: 'in_progress' } });
      opts.onEvent({ type: 'item.started', item: { id: 'call-B', type: 'command_execution', command: 'cmdB', status: 'in_progress' } });
      opts.onEvent({ type: 'item.completed', item: { id: 'call-A', type: 'command_execution', command: 'cmdA', status: 'completed', exit_code: 0, aggregated_output: 'ok' } });
      opts.onEvent({ type: 'item.completed', item: { id: 'call-B', type: 'command_execution', command: 'cmdB', status: 'completed', exit_code: 7, aggregated_output: 'bad' } });
      opts.onEvent({ type: 'item.completed', item: { id: 'msg', type: 'agent_message', text: 'done' } });
      return { threadId: UUID_CODEX, output: 'done', usage: null };
    } };
    const service = new AdvisorService({ adapter: fakeCodex, stateStore: new JsonSessionStore(sd) });
    const started = service.consult('sid-normal-id', { taskKind: 'advice', prompt: 'normal order' }, sd);
    const out = await service.wait('sid-normal-id', started.invocation_id, 3000);
    assert.equal(out.status, 'succeeded');
    const snap = service.stateSnapshot('sid-normal-id').sessions[0];
    const startA = snap.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdA'));
    const startB = snap.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdB'));
    assert.equal(startA.toolId, 'call-A'); assert.equal(startB.toolId, 'call-B');
    assert.equal(startA.state, 'done'); assert.equal(startB.state, 'failed');
    assert.equal(snap.entries.some(entry => entry.state === 'running'), false);
    service.dispose();
    const lane = { entries: [], transcript: '' };
    const journal = new VisibleTurnJournal({ family: 'codex', lane });
    journal.operator('unknown id');
    journal.handle({ type: 'item.started', item: { id: 'call-A', type: 'command_execution', command: 'cmdA', status: 'in_progress' } });
    journal.handle({ type: 'item.started', item: { id: 'call-B', type: 'command_execution', command: 'cmdB', status: 'in_progress' } });
    journal.handle({ type: 'item.completed', item: { id: 'call-UNKNOWN', type: 'command_execution', command: 'other', status: 'completed', exit_code: 1 } });
    const unknownA = lane.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdA'));
    const unknownB = lane.entries.find(entry => entry.kind === 'codex-tool' && entry.text.startsWith('开始执行命令：cmdB'));
    assert.equal(unknownA.state, 'running', 'unmatched completion must not settle A');
    assert.equal(unknownB.state, 'running', 'unmatched completion must not settle B');
    journal.closeRunningTools('done');
    assert.equal(unknownA.state, 'done'); assert.equal(unknownB.state, 'done');
  } finally { fs.rmSync(sd, { recursive: true, force: true }); }
});

test('Claude and Antigravity explicit unknown tool IDs never claim pending starts', () => {
  const claudeLane = { entries: [], transcript: '' };
  const claudeJournal = new VisibleTurnJournal({ family: 'claude', lane: claudeLane });
  claudeJournal.operator('claude unknown id');
  claudeJournal.handle({ type: 'assistant', message: { content: [
    { type: 'tool_use', id: 'real-A', name: 'Read', input: { file_path: 'a.txt' } },
    { type: 'tool_use', id: 'real-B', name: 'Read', input: { file_path: 'b.txt' } },
  ] } });
  claudeJournal.handle({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'unknown', content: 'must-be-ignored' }] } });
  let claudeTools = claudeLane.entries.filter(entry => entry.kind === 'claude-tool');
  assert.equal(claudeTools.length, 2, 'unknown Claude result must not add completion or claim pending');
  assert.deepEqual(claudeTools.map(entry => entry.toolId), ['real-A', 'real-B']);
  assert.equal(claudeTools.every(entry => entry.state === 'running'), true);
  claudeJournal.handle({ type: 'user', message: { content: [{ type: 'tool_result', content: 'good-A' }] } });
  claudeTools = claudeLane.entries.filter(entry => entry.kind === 'claude-tool');
  assert.equal(claudeTools.length, 4, 'result without ID may fall back to first pending tool');
  assert.equal(claudeTools.find(entry => entry.toolId === 'real-A' && entry.text.startsWith('开始')).state, 'done');
  assert.equal(claudeTools.find(entry => entry.toolId === 'real-B' && entry.text.startsWith('开始')).state, 'running');
  claudeJournal.closeRunningTools('done');
  assert.equal(claudeLane.entries.some(entry => entry.state === 'running'), false);
  const agyLane = { entries: [], transcript: '' };
  const agyJournal = new VisibleTurnJournal({ family: 'antigravity', lane: agyLane });
  agyJournal.operator('agy unknown id');
  agyJournal.handle({ event: 'step_update', step_update: { step_index: 'real-A', step_type: 'planner_response', state: 'ACTIVE', tool_info: { name: 'read_file', parameters: { Path: 'a.txt' } } } });
  assert.equal(agyLane.entries.filter(entry => entry.kind === 'antigravity-tool').length, 1);
  agyJournal.handle({ event: 'step_update', step_update: { step_index: 'unknown', step_type: 'tool_result', state: 'DONE', tool_info: { name: 'read_file', output: 'must-be-ignored' } } });
  let agyTools = agyLane.entries.filter(entry => entry.kind === 'antigravity-tool');
  assert.equal(agyTools.length, 1, 'unknown AGY completion must not claim matching pending tool');
  assert.equal(agyTools[0].toolId, 'step:real-A'); assert.equal(agyTools[0].state, 'running');
  agyJournal.handle({ event: 'step_update', step_update: { step_type: 'tool_result', state: 'DONE', tool_info: { name: 'read_file', output: 'good-A' } } });
  agyTools = agyLane.entries.filter(entry => entry.kind === 'antigravity-tool');
  assert.equal(agyTools.length, 3, 'result without ID may fall back to pending tool');
  assert.equal(agyTools[0].state, 'done');
  assert.equal(agyLane.entries.some(entry => JSON.stringify(entry).includes('must-be-ignored')), false);
});

test('client bundle exposes six-lane labels and aligns non-codex1 history colors to the codex1 palette', () => {
  const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  for (const kind of ['operator', 'codex-thinking', 'codex-tool', 'codex-reply', 'antigravity-thinking', 'antigravity-tool', 'antigravity-reply', 'claude-thinking', 'claude-tool', 'claude-reply', 'codex-warning', 'claude-warning']) {
    assert.ok(code.includes(`'${kind}':`) || code.includes(`${kind}: '`), 'label ' + kind);
    assert.ok(code.includes(`.dao-entry--${kind}`), 'css ' + kind);
  }
  const cssStart = code.indexOf('var CSS = ['); const cssEnd = code.indexOf('var ACTIVITY_CSS = [', cssStart);
  assert.ok(cssStart > 0 && cssEnd > cssStart, 'CSS array boundaries');
  const cssLines = [...code.slice(cssStart, cssEnd).matchAll(/'([^']*)'/g)].map(match => match[1]);
  const rules = new Map();
  for (const cssLine of cssLines) {
    if (!cssLine.includes('.dao-entry--')) continue;
    for (const match of cssLine.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      for (const selector of match[1].split(',')) { const key = selector.trim(); rules.set(key, match[2].trim()); }
    }
  }
  const declaration = selector => rules.get(selector);
  const same = (reference, member, suffix, label) => {
    assert.ok(declaration(reference), 'missing reference rule ' + reference);
    assert.ok(declaration(member), 'missing member rule ' + member);
    assert.equal(declaration(member), declaration(reference), `${label}: ${member} must match ${reference}`);
  };
  for (const group of [
    { ref: '.dao-entry--codex-info', members: ['.dao-entry--antigravity-info', '.dao-entry--claude-info'], label: 'info' },
    { ref: '.dao-entry--codex-thinking', members: ['.dao-entry--antigravity-thinking', '.dao-entry--claude-thinking'], label: 'thinking' },
    { ref: '.dao-entry--codex-tool', members: ['.dao-entry--antigravity-tool', '.dao-entry--claude-tool'], label: 'tool' },
    { ref: '.dao-entry--codex-reply', members: ['.dao-entry--antigravity-reply', '.dao-entry--claude-reply'], label: 'reply' },
    { ref: '.dao-entry--codex-error', members: ['.dao-entry--antigravity-error', '.dao-entry--claude-error'], label: 'error' },
    { ref: '.dao-entry--advisor-warning', members: ['.dao-entry--codex-warning', '.dao-entry--antigravity-warning', '.dao-entry--claude-warning'], label: 'warning' },
    { ref: '.dao-entry--advisor-consult', members: ['.dao-entry--antigravity-consult'], label: 'consult' },
    { ref: '.dao-entry--advisor-continue', members: ['.dao-entry--antigravity-continue'], label: 'continue' },
  ]) for (const suffix of ['', ' .dao-tag', ' .dao-text']) for (const member of group.members) same(group.ref + suffix, member + suffix, suffix, group.label);
  for (const member of ['.dao-entry--antigravity-tool', '.dao-entry--claude-tool']) {
    const ref = '.dao-entry--codex-tool';
    same(`${ref}[data-entry-state="running"]`, `${member}[data-entry-state="running"]`, '', 'tool running background');
    same(`${ref}[data-entry-state="running"] .dao-tag::after`, `${member}[data-entry-state="running"] .dao-tag::after`, '', 'tool running marker');
    for (const state of ['failed', 'cancelled']) for (const part of [' .dao-tag', ' .dao-text']) same(`${ref}[data-entry-state="${state}"]${part}`, `${member}[data-entry-state="${state}"]${part}`, part, 'tool ' + state);
  }
  assert.equal(code.includes('},.dao-entry'), false, 'no selector list appended after a closed declaration block');
  assert.ok(code.includes("if (!e || typeof e.text !== 'string' || !ENTRY_LABELS[e.kind]) continue;"));
});
