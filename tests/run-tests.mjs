import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateAdvisorArgs, validateLeaseRequest, AdvisorError } from '../lib/contract.js';
import { TerminalLeaseController } from '../lib/terminal-leases.js';
import { CodexOfficialAdapter } from '../lib/codex-adapter.js';
import { CodexAppServerAdapter } from '../lib/codex-appserver-adapter.js';
import { AntigravityOfficialAdapter } from '../lib/antigravity-adapter.js';
import { AdvisorService, parseLegacyTranscript } from '../lib/advisor-service.js';
import { JsonSessionStore } from '../lib/state-store.js';
import { apply, createRuntime, handleControlRequest, handleQuotaRequest, handleIpCheckRequest, handleActivityRequest, handleSessionPolicyRequest, handleDisplayRequest, API_PREFIX, QUOTA_API, IP_CHECK_API, ACTIVITY_API, POLICY_API, DISPLAY_API, sessionIdFromExec, cwdFromExec } from '../lib/index.js';
import { QuotaMonitor, parseCodexRateLimits, parseAgyUsage } from '../lib/quota.js';
import { IpCheckMonitor } from '../lib/ip-check.js';
import { NetworkGuard, isUsNodeName } from '../lib/network-guard.js';
import { HarnessActivityMonitor, harnessFamilyForImage, parseTasklistCsv } from '../lib/harness-activity.js';
import { SessionPolicyStore } from '../lib/session-policy.js';
import { ModelFingerprintRunner, summarizeFingerprintReport } from '../lib/model-fingerprint.js';
import { discoverOfficialCodexExecutable, resolveCodexExecutable } from '../lib/codex-executable.js';
import { ADVISOR_ROLE_TEMPLATE, ADVISOR_CONSENSUS, ADVISOR_CONSENSUS_VERSION, FIRST_TURN_PREFIX, CONTINUATION_PREFIX, ORDINARY_MARKER, ESCALATION_FIRST_MARKER, advisorModeForPrompt, composeTurnPrompt } from '../lib/prompts.js';
import { createAdvisorSkillProvider, BUNDLED_SKILL_NAME, BUNDLED_SKILL_PROVIDER, BUNDLED_SKILL_RANK, BUNDLED_SKILL_DESCRIPTION } from '../lib/skill.js';

const mock = fileURLToPath(new URL('./mock-codex.mjs', import.meta.url));
const mockAgy = fileURLToPath(new URL('./mock-antigravity.mjs', import.meta.url));
const mockAppServerPath = fileURLToPath(new URL('./mock-codex-appserver.mjs', import.meta.url));
const mockAppServer = (dir, extraEnv = {}) => new CodexAppServerAdapter({ command: process.execPath, baseArgs: [mockAppServerPath], cwd: process.cwd(), env: { MOCK_APPSERVER_HOLD_MS: '500', ...extraEnv } });
const waitUntil = async (predicate, timeoutMs = 4000) => { const end = Date.now() + timeoutMs; while (Date.now() < end) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('waitUntil timed out'); };
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dao-test-'));
const mockAdapter = (dir, extraEnv = {}) => new CodexOfficialAdapter({ command: process.execPath, baseArgs: [mock], env: { MOCK_CODEX_STATE: path.join(dir, 'mock-token.txt'), MOCK_CODEX_DELAY_MS: '35', ...extraEnv } });
const mockAntigravityAdapter = (dir, extraEnv = {}) => new AntigravityOfficialAdapter({ command: process.execPath, baseArgs: [mockAgy], env: { MOCK_AGY_STATE: path.join(dir, 'mock-agy-state.txt'), MOCK_AGY_DELAY_MS: '20', ...extraEnv } });
const waitForEvent = (adapter, prompt, onEvent) => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('mock event timeout')), 3000);
  const controller = new AbortController();
  const promise = adapter.runTurn({ prompt, onEvent: e => { try { onEvent(e); } catch {} if (e.type === 'thread.started') { clearTimeout(timeout); resolve({ controller, promise }); } }, signal: controller.signal });
  promise.catch(error => { if (error.code !== 'CANCELLED') reject(error); });
});

test('contract: finite tools accept only bounded text data', () => {
  assert.deepEqual(validateAdvisorArgs('codex_consult', { task_kind: 'advice', prompt: 'review this', request_id: 'req-1' }), { taskKind: 'advice', prompt: 'review this', requestId: 'req-1' });
  assert.deepEqual(validateAdvisorArgs('codex_interject', { invocation_id: 'inv-11111111-1111-4111-8111-111111111111', prompt: '改为先验证 A', request_id: 'steer-1' }), { invocationId: 'inv-11111111-1111-4111-8111-111111111111', prompt: '改为先验证 A', requestId: 'steer-1' });
  assert.throws(() => validateAdvisorArgs('codex_interject', { invocation_id: 'inv-11111111-1111-4111-8111-111111111111', prompt: 'x', command: 'whoami' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('codex_interject', { invocation_id: 'inv-11111111-1111-4111-8111-111111111111', prompt: 'bad\u001b' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('codex_interject', { invocation_id: 'agy-11111111-1111-4111-8111-111111111111', prompt: 'x' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('codex_consult', { task_kind: 'advice', prompt: 'x', command: 'whoami' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('codex_consult', { task_kind: 'writing', prompt: 'x' }), error => error.code === 'INVALID_TASK_KIND');
  assert.throws(() => validateAdvisorArgs('codex_consult', { task_kind: 'advice', prompt: { argv: ['ls'] } }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('codex_consult', { task_kind: 'advice', prompt: 'hello\u001b[31m' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('codex_wait', { invocation_id: 'not-an-id' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('codex_status', { terminal_id: 'pty-1' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateLeaseRequest({ action: 'acquire', sessionId: 'dsh-a', viewId: 'bad view' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.deepEqual(validateLeaseRequest({ action: 'heartbeat', sessionId: 'dsh-a', viewId: 'view-1' }), { action: 'heartbeat', sessionId: 'dsh-a', viewId: 'view-1' });
  assert.deepEqual(validateAdvisorArgs('antigravity_consult', { prompt: '你好 Helium', request_id: 'agy-req1' }), { prompt: '你好 Helium', requestId: 'agy-req1', taskKind: 'advice' });
  assert.deepEqual(validateAdvisorArgs('antigravity_consult', { prompt: '写一段说明', task_kind: 'writing' }), { prompt: '写一段说明', requestId: undefined, taskKind: 'writing' });
  assert.throws(() => validateAdvisorArgs('antigravity_consult', { prompt: 'x', task_kind: 'coding' }), error => error.code === 'INVALID_TASK_KIND');
  assert.throws(() => validateAdvisorArgs('antigravity_consult', { prompt: 'x', model: 'gemini-4-hydrogen-high' }), error => error.code === 'INVALID_ARGUMENTS');
  assert.throws(() => validateAdvisorArgs('antigravity_consult', { prompt: '甲'.repeat(24001) }), error => error.code === 'INVALID_ARGUMENTS');
});

test('prompts: one canonical dual-read consensus is injected for first use, mode switch or stale protocol; continuations stay delta-only', () => {
  assert.equal(ADVISOR_ROLE_TEMPLATE, ADVISOR_CONSENSUS); assert.equal(ADVISOR_CONSENSUS_VERSION, '2026-12-24.2');
  for (const token of ['# 共同共识：OPE 与 ADV 首轮必读', '普通咨询（ADVISOR）', '升格（ORC）', '不是伪实现或非常态例外', 'gpt-6.3-astra', 'gpt-5.6-luna', '首轮契约', '续聊增量', '上下文校准', '已评估**暂缓**']) assert.ok(ADVISOR_CONSENSUS.includes(token), token);
  assert.equal(ADVISOR_CONSENSUS.includes('You are not the Orchestrator'), false);
  const first = composeTurnPrompt({ threadId: null, prompt: 'TASK' }); assert.ok(first.startsWith(ADVISOR_CONSENSUS + '\n\n当前协作模式：普通咨询（ADVISOR）。')); assert.ok(first.includes(FIRST_TURN_PREFIX)); assert.ok(first.endsWith('TASK')); assert.equal(first.split('# 共同共识：OPE 与 ADV 首轮必读').length - 1, 1);
  const escalated = composeTurnPrompt({ threadId: null, prompt: ESCALATION_FIRST_MARKER + '\n[用户原文] TASK' }); assert.match(escalated, /当前协作模式：升格（ORC）。/); assert.equal(escalated.includes('当前协作模式：普通咨询'), false);
  const continued = composeTurnPrompt({ threadId: '11111111-1111-4111-8111-111111111111', prompt: 'NEXT' }); assert.ok(continued.startsWith('【续聊｜模式=ADVISOR】' + CONTINUATION_PREFIX + '\n')); assert.ok(continued.endsWith('NEXT')); assert.equal(continued.length - 'NEXT'.length <= 100, true); assert.equal(continued.includes('# 共同共识'), false); assert.equal(continued.includes('当前协作模式：'), false);
  const continuedOrc = composeTurnPrompt({ threadId: '11111111-1111-4111-8111-111111111111', prompt: 'NEXT', mode: 'orc' }); assert.ok(continuedOrc.startsWith('【续聊｜模式=ORC】')); assert.equal(continuedOrc.includes('# 共同共识'), false);
  const upgraded = composeTurnPrompt({ threadId: '11111111-1111-4111-8111-111111111111', prompt: 'NEXT', requiresConsensus: true }); assert.ok(upgraded.startsWith(ADVISOR_CONSENSUS)); assert.ok(upgraded.endsWith('NEXT'));
  assert.equal(advisorModeForPrompt(ESCALATION_FIRST_MARKER + '\n正文'), 'orc'); assert.equal(advisorModeForPrompt('\n  【升格轮次 12｜用户原文转发】\n原文'), 'orc'); assert.equal(advisorModeForPrompt(ORDINARY_MARKER + '\n正文引用了【升格模式 · 首次启动｜ORC 自备】'), 'advisor'); assert.equal(advisorModeForPrompt('普通请求，正文引用【升格模式 · 首次启动｜ORC 自备】'), null);
});

test('protocol: both transports inject consensus once per thread/mode/version; failed first attempts retry it and ordinary/ORC continuations remain compact', async () => {
  const dir = tmpDir(); const codexCalls = []; const agyCalls = []; let failNext = false;
  const codex = { config: { model: 'gpt-6.3-astra', reasoningEffort: 'max' }, async runTurn({ threadId, prompt }) { codexCalls.push({ threadId, prompt }); if (failNext) { failNext = false; throw new Error('mock first attempt failed'); } return { threadId: threadId ?? '11111111-1111-4111-8111-111111111111', output: 'ok', usage: {} }; }, dispose() {} };
  const agy = { config: { model: 'gemini-4-hydrogen-xhigh', writingModel: 'gemini-helium-xhigh' }, async runTurn({ conversationId, prompt }) { agyCalls.push({ conversationId, prompt }); return { conversationId: conversationId ?? '22222222-2222-4222-8222-222222222222', model: 'gemini-4-hydrogen-xhigh', output: 'ok', usage: {}, durationSeconds: 0.01 }; }, dispose() {} };
  const service = new AdvisorService({ adapter: codex, antigravityAdapter: agy, stateStore: new JsonSessionStore(dir) }); const sid = 'protocol-thread'; const count = text => (text.match(/# 共同共识：OPE 与 ADV 首轮必读/g) || []).length;
  try {
    const firstIn = ORDINARY_MARKER + '\n首轮任务'; const a = service.consult(sid, { taskKind: 'advice', prompt: firstIn }); assert.equal((await service.wait(sid, a.invocation_id, 3000)).status, 'succeeded'); assert.equal(count(codexCalls[0].prompt), 1); assert.match(codexCalls[0].prompt, /当前协作模式：普通咨询（ADVISOR）。/); assert.ok(codexCalls[0].prompt.endsWith(firstIn)); assert.equal(codexCalls[0].prompt.includes('not the Orchestrator'), false);
    const delta2 = '【OPE→ADV｜续聊增量｜轮次 2】\nE2=新增真实结果'; const b = service.continueSession(sid, { prompt: delta2 }); assert.equal((await service.wait(sid, b.invocation_id, 3000)).status, 'succeeded'); assert.ok(codexCalls[1].prompt.startsWith('【续聊｜模式=ADVISOR】')); assert.equal(codexCalls[1].prompt.endsWith(delta2), true); assert.equal(count(codexCalls[1].prompt), 0); assert.equal(codexCalls[1].prompt.length - delta2.length <= 100, true);
    const esc = ESCALATION_FIRST_MARKER + '\n【用户原文｜保持原样】\n用户原话A'; const c = service.consult(sid, { taskKind: 'advice', prompt: esc }); assert.equal((await service.wait(sid, c.invocation_id, 3000)).status, 'succeeded'); assert.equal(count(codexCalls[2].prompt), 1); assert.match(codexCalls[2].prompt, /当前协作模式：升格（ORC）。/); assert.ok(codexCalls[2].prompt.endsWith(esc)); assert.equal(service.status(sid).logical.prompt_mode, 'orc');
    const next = '【升格轮次 2｜用户原文转发】\n用户原话B'; const d = service.continueSession(sid, { prompt: next }); assert.equal((await service.wait(sid, d.invocation_id, 3000)).status, 'succeeded'); assert.ok(codexCalls[3].prompt.startsWith('【续聊｜模式=ORC】')); assert.equal(count(codexCalls[3].prompt), 0); assert.ok(codexCalls[3].prompt.endsWith(next));
    const back = ORDINARY_MARKER + '\n回到普通咨询'; const e = service.consult(sid, { taskKind: 'advice', prompt: back }); assert.equal((await service.wait(sid, e.invocation_id, 3000)).status, 'succeeded'); assert.equal(count(codexCalls[4].prompt), 1); assert.match(codexCalls[4].prompt, /当前协作模式：普通咨询（ADVISOR）。/);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8')).sessions.find(x => x.sessionId === sid); assert.equal(saved.codexPromptVersion, ADVISOR_CONSENSUS_VERSION); assert.equal(saved.codexPromptMode, 'advisor');
    failNext = true; const r1 = service.consult('protocol-retry', { taskKind: 'advice', prompt: '首次尝试' }); assert.equal((await service.wait('protocol-retry', r1.invocation_id, 3000)).status, 'failed'); const r2 = service.consult('protocol-retry', { taskKind: 'advice', prompt: '重试首轮' }); assert.equal((await service.wait('protocol-retry', r2.invocation_id, 3000)).status, 'succeeded'); const retryCalls = codexCalls.filter(x => x.prompt.endsWith('首次尝试') || x.prompt.endsWith('重试首轮')); assert.equal(retryCalls.length, 2); assert.equal(retryCalls.every(x => count(x.prompt) === 1), true); const r3 = service.continueSession('protocol-retry', { prompt: '重试后的增量' }); assert.equal((await service.wait('protocol-retry', r3.invocation_id, 3000)).status, 'succeeded'); assert.equal(count(codexCalls.at(-1).prompt), 0);
    const agySid = 'protocol-agy'; const af = await service.antigravityConsult(agySid, { prompt: ORDINARY_MARKER + '\n首轮AGY' }, dir); assert.equal(af.status, 'succeeded'); assert.equal(count(agyCalls[0].prompt), 1); assert.match(agyCalls[0].prompt, /当前协作模式：普通咨询（ADVISOR）。/); const an = await service.antigravityConsult(agySid, { prompt: '【OPE→ADV｜续聊增量｜轮次 2】\n增量AGY' }, dir); assert.equal(an.status, 'succeeded'); assert.ok(agyCalls[1].prompt.startsWith('【续聊｜模式=ADVISOR】')); assert.equal(count(agyCalls[1].prompt), 0); const ae = await service.antigravityConsult(agySid, { prompt: ESCALATION_FIRST_MARKER + '\n用户升格原文AGY' }, dir); assert.ok(agyCalls[2].prompt.endsWith(ESCALATION_FIRST_MARKER + '\n用户升格原文AGY')); assert.equal(count(agyCalls[2].prompt), 1); assert.match(agyCalls[2].prompt, /当前协作模式：升格（ORC）。/); const an2 = await service.antigravityConsult(agySid, { prompt: '【升格轮次 2｜用户原文转发】\n用户后续原文AGY' }, dir); assert.equal(an2.status, 'succeeded'); assert.ok(agyCalls[3].prompt.startsWith('【续聊｜模式=ORC】')); assert.ok(agyCalls[3].prompt.endsWith('【升格轮次 2｜用户原文转发】\n用户后续原文AGY')); assert.equal(count(agyCalls[3].prompt), 0);
  } finally { service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('service: typed journal streams both agents in order, localizes tools, and never exposes hidden reasoning', async () => {
  const sid = 'session-progress'; const threadId = '11111111-1111-4111-8111-111111111111'; let emit = null; let releaseTurn = null; let adapterPrompt = null;
  const fakeDisplaySecret = 'sk-' + 'displaysecret123456'; const fakeToolSecret = 'sk-' + 'secret123456';
  const adapter = { runTurn({ prompt, onEvent }) { adapterPrompt = prompt; emit = onEvent; return new Promise(resolve => { releaseTurn = () => resolve({ threadId, output: '最终中文回答', usage: { input_tokens: 12, cached_input_tokens: 3, output_tokens: 4 } }); }); } };
  const service = new AdvisorService({ adapter, stateStore: new JsonSessionStore(null) });
  const started = service.consult(sid, { taskKind: 'advice', prompt: '中文输出测试 ' + fakeDisplaySecret }, 'C:\\work');
  assert.equal(started.terminal.state, 'ephemeral_running'); assert.equal(typeof emit, 'function'); assert.ok(adapterPrompt.includes('中文输出测试 ' + fakeDisplaySecret));
  emit({ type: 'thread.started', thread_id: threadId }); emit({ type: 'turn.started' });
  emit({ type: 'item.started', item: { id: 'cmd-1', type: 'command_execution', command: 'Get-Date; Write-Output ' + fakeToolSecret, status: 'in_progress' } });
  let snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid);
  assert.deepEqual(snap.entries.map(e => e.kind), ['operator', 'advisor-consult', 'codex-info', 'codex-info', 'codex-thinking', 'codex-tool']);
  assert.deepEqual(snap.entries.map(e => e.label), ['Operator·输入', 'Advisor·咨询', 'Codex·信息', 'Codex·信息', 'Codex·思考', 'Codex·工具调用']);
  assert.equal(snap.entries[0].text, '中文输出测试 [redacted]'); assert.equal(snap.transcript.includes(fakeDisplaySecret), false); assert.equal(snap.transcript.includes(fakeToolSecret), false);
  assert.match(snap.entries[1].text, /^#[0-9a-f]{8} 已受理，等待 Codex$/); assert.equal(snap.entries[2].text, '原生线程 ' + threadId); assert.equal(snap.entries[3].text, '回合开始，等待可见事件…');
  assert.equal(snap.entries[4].text, '正在思考并等待首个可见事件…（仅显示阶段状态，不展示隐藏推理内容）'); assert.equal(snap.entries[5].state, 'running'); assert.match(snap.entries[5].text, /^开始执行命令：Get-Date/); assert.match(snap.transcript, /^\[Operator·输入\] 中文输出测试/m); assert.match(snap.transcript, /^\[Advisor·咨询\] #/m);
  assert.equal(service.status(sid).logical.current_invocation_id, started.invocation_id);
  emit({ type: 'item.started', item: { type: 'reasoning', text: 'HIDDEN_REASONING_MUST_NOT_APPEAR' } });
  emit({ type: 'item.updated', item: { type: 'reasoning', text: 'HIDDEN_REASONING_MUST_NOT_APPEAR' } });
  emit({ type: 'item.completed', item: { type: 'reasoning', text: 'HIDDEN_REASONING_MUST_NOT_APPEAR' } });
  snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid);
  const thinking = snap.entries.filter(e => e.kind === 'codex-thinking'); assert.equal(thinking.length, 1); assert.equal(thinking[0].label, 'Codex·思考'); assert.match(thinking[0].text, /仅显示阶段状态，不展示隐藏推理内容/); assert.equal(thinking[0].text.startsWith('正在思考并等待首个可见事件'), true); assert.doesNotMatch(JSON.stringify(snap), /HIDDEN_REASONING_MUST_NOT_APPEAR/);
  emit({ type: 'item.completed', item: { id: 'cmd-1', type: 'command_execution', command: 'Get-Date', aggregated_output: '可见工具输出\n' + fakeToolSecret, exit_code: 0, status: 'completed' } });
  emit({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'demo', tool: 'ping', status: 'completed' } });
  snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid);
  const tools = snap.entries.filter(e => e.kind === 'codex-tool'); assert.deepEqual(tools.slice(-3).map(e => e.state), ['done', 'output', 'done']);
  assert.match(tools.at(-3).text, /执行命令完成 · 退出码=0/); assert.match(tools.at(-2).text, /可见输出：\n可见工具输出\n\[redacted\]/); assert.match(tools.at(-1).text, /调用 demo\/ping完成/); assert.equal(snap.transcript.includes(fakeToolSecret), false);
  emit({ type: 'item.completed', item: { id: 'msg-1', type: 'agent_message', text: '最终中文回答' } });
  snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid); const reply = snap.entries.at(-1); assert.equal(reply.kind, 'codex-reply'); assert.equal(reply.label, 'Codex·正式回复'); assert.equal(reply.text, '最终中文回答'); assert.equal(snap.current_invocation_id, started.invocation_id);
  emit({ type: 'turn.completed', usage: { input_tokens: 12, cached_input_tokens: 3, output_tokens: 4 } }); releaseTurn();
  const done = await service.wait(sid, started.invocation_id, 2000); assert.equal(done.status, 'succeeded'); assert.equal(done.final_output, '最终中文回答');
  snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.equal(snap.entries.at(-1).kind, 'codex-info'); assert.equal(snap.entries.at(-1).text, '回合完成 | 输入=12 缓存=3 输出=4'); assert.equal((snap.entries.filter(e => e.kind === 'codex-reply').length), 1);
  assert.equal(service.history(sid, 64000).transcript, snap.transcript); service.dispose();
});

test('journal: complete Operator input, typed entries persistence, and legacy cache migration', async () => {
  const dir = tmpDir(); const sid = 'session-journal'; const threadId = '11111111-1111-4111-8111-111111111111'; const longPrompt = '完整输入：' + '甲'.repeat(5000);
  const adapter = { async runTurn({ onEvent }) { onEvent({ type: 'thread.started', thread_id: threadId }); onEvent({ type: 'turn.started' }); onEvent({ type: 'item.completed', item: { type: 'agent_message', text: '答复正文\n第二行' } }); onEvent({ type: 'turn.completed', usage: { input_tokens: 7, cached_input_tokens: 2, output_tokens: 3 } }); return { threadId, output: '答复正文\n第二行', usage: { input_tokens: 7, cached_input_tokens: 2, output_tokens: 3 } }; } };
  let service = new AdvisorService({ adapter, stateStore: new JsonSessionStore(dir) }); const started = service.consult(sid, { taskKind: 'advice', prompt: longPrompt }, 'C:\\work'); const done = await service.wait(sid, started.invocation_id, 2000); assert.equal(done.status, 'succeeded');
  let snap = service.stateSnapshot(sid).sessions[0];
  assert.deepEqual(snap.entries.map(e => e.kind), ['operator', 'advisor-consult', 'codex-info', 'codex-info', 'codex-thinking', 'codex-reply', 'codex-info']);
  assert.equal(snap.entries[0].label, 'Operator·输入'); assert.equal(snap.entries[0].text, longPrompt); assert.equal(snap.entries[0].text.length, 5005);
  assert.deepEqual(snap.entries[5], { kind: 'codex-reply', label: 'Codex·正式回复', text: '答复正文\n第二行' }); assert.match(snap.transcript, /^\[Operator·输入\] 完整输入/m); assert.match(snap.transcript, /\[Codex·正式回复\] 答复正文\n第二行/); assert.match(snap.transcript, /\[Codex·信息\] 回合完成 \| 输入=7 缓存=2 输出=3/);
  const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8')); assert.equal(persisted.sessions[0].entries.length, snap.entries.length); assert.equal(persisted.sessions[0].entries[0].text, longPrompt);
  service.dispose(); service = new AdvisorService({ adapter, stateStore: new JsonSessionStore(dir) }); const loaded = service.stateSnapshot(sid).sessions[0]; assert.deepEqual(loaded.entries, snap.entries); assert.equal(loaded.transcript, snap.transcript); service.dispose();
  const legacy = ['', '[Advisor CONTINUE #0123abcd]', '[codex] native thread ' + threadId, '[codex] turn started', '旧回答第一行', '旧回答第二行', '[codex] turn completed | input=5 cached=1 output=9', '[Advisor cancelled] Advisor turn was cancelled', '[Codex 原生工具] 开始执行命令：Get-Date', ''].join('\n');
  const entries = parseLegacyTranscript(legacy); assert.deepEqual(entries.map(e => e.kind), ['advisor-continue', 'codex-info', 'codex-info', 'codex-reply', 'codex-info', 'advisor-warning', 'codex-tool']);
  assert.equal(entries[0].label, 'Advisor·续聊'); assert.equal(entries[1].text, '原生线程 ' + threadId); assert.equal(entries[3].label, 'Codex·正式回复'); assert.equal(entries[3].text, '旧回答第一行\n旧回答第二行'); assert.equal(entries[4].text, '回合完成 | 输入=5 缓存=1 输出=9'); assert.equal(entries[5].label, 'Advisor·已取消'); assert.equal(entries[5].text, '本轮已取消。'); assert.equal(entries[6].state, 'running'); assert.equal(entries.every(e => e.legacy === true), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('antigravity adapter: official stream-json deltas, Helium model, conversation resume and typed failures', async () => {
  const dir = tmpDir(); const adapter = mockAntigravityAdapter(dir); const events = [];
  assert.equal(adapter.config.model, 'gemini-4-hydrogen-xhigh'); assert.equal(adapter.config.writingModel, 'gemini-helium-xhigh');
  const first = await adapter.runTurn({ prompt: 'HELLO-AGY', cwd: dir, onEvent: event => events.push(event) });
  assert.equal(first.conversationId, '22222222-2222-4222-8222-222222222222'); assert.equal(first.model, 'gemini-4-hydrogen-xhigh'); assert.equal(first.output, 'HELIUM_OK:gemini-4-hydrogen-xhigh:HELLO-AGY\n'); assert.equal(first.usage.total_tokens, 31); assert.equal(first.permissionMode, 'request-review');
  const deltas = events.filter(event => event.event === 'step_update' && event.step_update.step_type === 'agent_response' && typeof event.step_update.text_delta === 'string').map(event => event.step_update.text_delta); assert.ok(deltas.length >= 3); assert.equal(deltas.join(''), first.output); assert.equal(events.at(-1).event, 'result');
  const second = await adapter.runTurn({ conversationId: first.conversationId, prompt: 'RECALL_AGY', cwd: dir }); assert.equal(second.conversationId, first.conversationId); assert.equal(second.output, 'AGY_RESUME:HELLO-AGY\n');
  const failed = mockAntigravityAdapter(tmpDir(), { MOCK_AGY_STATUS: 'FAILED' }); await assert.rejects(failed.runTurn({ prompt: 'x', cwd: dir }), error => error.code === 'ANTIGRAVITY_FAILED' && /MOCK_AGY_FAILED/.test(error.message));
  await assert.rejects(adapter.runTurn({ conversationId: 'not-a-conversation', prompt: 'x', cwd: dir }), error => error.code === 'INVALID_CONVERSATION_ID');
  await assert.rejects(adapter.runTurn({ prompt: 'x'.repeat(24001), cwd: dir }), error => error.code === 'INVALID_ARGUMENTS');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('service: real Antigravity path streams typed Helium history, cancels, persists and leaves Codex state untouched', async () => {
  const dir = tmpDir(); const codex = mockAdapter(dir); const antigravity = mockAntigravityAdapter(dir); const store = new JsonSessionStore(dir); const service = new AdvisorService({ adapter: codex, antigravityAdapter: antigravity, stateStore: store, leaseTtlMs: 1000 }); const sid = 'session-agy'; const cwd = dir;
  const pending = service.antigravityConsult(sid, { prompt: '你好 Helium' }, cwd);
  let snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.ok(snap.agy_session); assert.equal(snap.agy_session.status, 'running'); assert.equal(snap.agy_session.model, 'gemini-4-hydrogen-xhigh'); assert.equal(snap.agy_session.entries[0].kind, 'operator'); assert.equal(snap.agy_session.entries[0].text, '你好 Helium'); assert.equal(snap.agy_session.entries[1].kind, 'antigravity-consult');
  let sawPartial = false; let partialText = ''; for (let i = 0; i < 160; i++) { await new Promise(resolve => setTimeout(resolve, 5)); snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid); const reply = snap.agy_session && snap.agy_session.entries.find(e => e.kind === 'antigravity-reply'); if (reply && reply.state === 'streaming' && reply.text.length > 0 && snap.agy_session.running) { sawPartial = true; partialText = reply.text; break; } } assert.equal(sawPartial, true); assert.ok(partialText.length > 0);
  const result = await pending; assert.equal(result.ok, true); assert.equal(result.model, 'gemini-4-hydrogen-xhigh'); assert.equal(result.conversation_id, '22222222-2222-4222-8222-222222222222'); assert.ok(result.output.startsWith('HELIUM_OK:gemini-4-hydrogen-xhigh:' + ADVISOR_CONSENSUS + '\n\n当前协作模式：普通咨询（ADVISOR）。')); assert.ok(result.output.endsWith('\n你好 Helium\n')); assert.equal(result.usage.total_tokens, 31);
  snap = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.equal(snap.agy_session.session_id, result.conversation_id); assert.equal(snap.agy_session.status, 'idle'); assert.equal(snap.agy_session.running, false); assert.equal(snap.agy_session.entries.filter(e => e.kind === 'antigravity-reply').length, 1); assert.equal(snap.agy_session.entries.filter(e => e.kind === 'antigravity-reply')[0].state, 'done'); assert.match(snap.agy_session.entries.at(-1).text, /^回合完成 \| 模型=gemini-4-hydrogen-xhigh · 用时=0\.25秒 · 输入=21 输出=10 思考=3 缓存读取=4 总计=31$/); assert.match(snap.agy_session.transcript, /^\[Operator·输入\] 你好 Helium/m); assert.match(snap.agy_session.transcript, /\[AGY·正式回复\] HELIUM_OK/);
  assert.equal(snap.thread_id, null); assert.equal(snap.transcript, ''); assert.equal(snap.entries.length, 0); assert.equal(service.history(sid, 64000).total_chars, 0);
  const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8')).sessions.find(s => s.sessionId === sid); assert.equal(persisted.antigravity.conversationId, result.conversation_id); assert.equal(persisted.antigravity.entries.find(e => e.kind === 'antigravity-reply').text, result.output.trimEnd()); assert.equal(persisted.antigravity.promptVersion, ADVISOR_CONSENSUS_VERSION); assert.equal(persisted.antigravity.promptMode, 'advisor');
  service.dispose(); const reloaded = new AdvisorService({ adapter: codex, antigravityAdapter: antigravity, stateStore: new JsonSessionStore(dir), leaseTtlMs: 1000 }); let restored = reloaded.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.equal(restored.agy_session.session_id, result.conversation_id); assert.deepEqual(restored.agy_session.entries, snap.agy_session.entries);
  const second = await reloaded.antigravityConsult(sid, { prompt: 'RECALL_AGY' }, cwd); assert.equal(second.conversation_id, result.conversation_id); assert.ok(second.output.startsWith('AGY_RESUME:' + ADVISOR_CONSENSUS)); assert.ok(second.output.endsWith('\n你好 Helium\n')); restored = reloaded.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.equal(restored.agy_session.entries.filter(e => e.kind === 'antigravity-continue').length, 1);
  const writing = await reloaded.antigravityConsult(sid, { prompt: 'WRITE_NOTE', taskKind: 'writing' }, cwd); assert.equal(writing.conversation_id, result.conversation_id); assert.equal(writing.model, 'gemini-helium-xhigh'); assert.ok(writing.output.startsWith('HELIUM_OK:gemini-helium-xhigh:【续聊｜模式=ADVISOR】' + CONTINUATION_PREFIX + '\n')); assert.ok(writing.output.endsWith('\nWRITE_NOTE\n')); assert.equal(writing.output.includes('# 共同共识'), false); restored = reloaded.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.equal(restored.agy_session.model, 'gemini-helium-xhigh'); assert.match(restored.agy_session.entries.filter(e => e.kind === 'antigravity-info' && /原生会话/.test(e.text)).at(-1).text, /模型 gemini-helium-xhigh.*任务=writing/); assert.equal(restored.agy_session.entries.filter(e => e.kind === 'antigravity-reply').length, 3);
  const holdDir = tmpDir(); const hold = new AdvisorService({ adapter: codex, antigravityAdapter: mockAntigravityAdapter(holdDir, { MOCK_AGY_HOLD: '1', MOCK_AGY_DELAY_MS: '100' }), stateStore: new JsonSessionStore(holdDir) }); const running = hold.antigravityConsult('hold-session', { prompt: 'MOCK_AGY_HOLD' }, cwd); await new Promise(resolve => setTimeout(resolve, 180)); const cancelled = hold.cancelCurrent('hold-session'); assert.equal(cancelled.status, 'cancelling'); assert.equal(cancelled.provider, 'antigravity'); await assert.rejects(running, error => error.code === 'CANCELLED'); const held = hold.stateSnapshot('hold-session').sessions.find(s => s.session_id === 'hold-session'); assert.equal(held.agy_session.status, 'cancelled'); assert.equal(held.agy_session.running, false); assert.equal(held.agy_session.entries.at(-1).kind, 'antigravity-warning'); hold.dispose();
  reloaded.dispose(); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(holdDir, { recursive: true, force: true });
});

test('leases: ephemeral lifecycle, promotion, persistence, demotion and expiry', () => {
  let now = 1000; const c = new TerminalLeaseController({ now: () => now, leaseTtlMs: 1000 });
  assert.equal(c.getState('A'), 'absent');
  assert.equal(c.onTurnStart('A').state, 'ephemeral_running');
  assert.equal(c.onTurnFinish('A').state, 'absent');
  c.acquire('A', 'view-1'); assert.equal(c.snapshot('A').state, 'persistent_idle'); assert.equal(c.snapshot('A').leaseCount, 1);
  assert.equal(c.onTurnStart('A').state, 'persistent_running');
  assert.equal(c.acquire('A', 'view-2').leaseCount, 2);
  c.release('A', 'view-1'); assert.equal(c.snapshot('A').state, 'persistent_running');
  assert.equal(c.onTurnFinish('A').state, 'persistent_idle');
  c.release('A', 'view-2'); assert.equal(c.snapshot('A').state, 'absent');
  c.onTurnStart('A'); c.acquire('A', 'view-3'); assert.equal(c.getState('A'), 'persistent_running');
  now += 1500; assert.equal(c.sweep(now).length > 0 || c.getState('A') === 'ephemeral_running', true); assert.equal(c.getState('A'), 'ephemeral_running'); assert.equal(c.snapshot('A').leaseCount, 0);
  assert.equal(c.onTurnFinish('A').state, 'absent');
  c.acquire('A', 'view-a'); c.acquire('B', 'view-b'); c.release('A', 'view-a'); assert.equal(c.getState('A'), 'absent'); assert.equal(c.getState('B'), 'persistent_idle');
  now += 1001; c.sweep(now); assert.equal(c.getState('B'), 'absent');
  const opened = new TerminalLeaseController({ now: () => 2000, leaseTtlMs: 1000 });
  assert.equal(opened.onTurnStart('C').state, 'ephemeral_running');
  assert.equal(opened.acquire('C', 'sidebar-opened').state, 'persistent_running');
  assert.equal(opened.onTurnFinish('C').state, 'persistent_idle');
  assert.equal(opened.snapshot('C').leaseCount, 1); assert.equal(opened.release('C', 'sidebar-opened').state, 'absent');
});

test('config: default Advisor permission maps workspace-write to official approve-for-me and carries it on resume', () => {
  const defaults = new CodexOfficialAdapter({}); assert.equal(defaults.config.sandbox, 'workspace-write'); assert.equal(defaults.config.reasoningEffort, 'xhigh');
  const firstArgs = defaults._cliArgs(null); assert.ok(firstArgs.includes('--approve-for-me')); assert.equal(firstArgs.includes('--sandbox'), false); assert.ok(firstArgs.includes('--color')); assert.ok(firstArgs.includes('model_reasoning_effort="xhigh"'));
  const thread = '11111111-1111-4111-8111-111111111111'; const resumeArgs = defaults._cliArgs(thread);
  assert.deepEqual(resumeArgs.slice(0, 3), ['exec', 'resume', '--json']);
  assert.ok(resumeArgs.includes('sandbox_mode=workspace-write')); assert.ok(resumeArgs.includes('approval_policy=on-request')); assert.ok(resumeArgs.includes('approvals_reviewer=auto_review')); assert.ok(resumeArgs.includes('model_reasoning_effort="xhigh"')); assert.equal(resumeArgs.includes('--approve-for-me'), false); assert.equal(resumeArgs.includes('--sandbox'), false);
  assert.equal(resumeArgs[resumeArgs.length - 1], '-'); assert.equal(resumeArgs[resumeArgs.length - 2], thread);
  const readOnly = new CodexOfficialAdapter({ sandbox: 'read-only' }); assert.equal(readOnly.config.sandbox, 'read-only');
  assert.deepEqual(readOnly._cliArgs(null), ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never', '-c', 'model_reasoning_effort="xhigh"', '-']);
  const readOnlyResume = readOnly._cliArgs(thread); assert.ok(readOnlyResume.includes('sandbox_mode=read-only')); assert.equal(readOnlyResume.includes('approvals_reviewer=auto_review'), false);
  const lowerEffort = new CodexOfficialAdapter({ reasoningEffort: 'medium' }); assert.equal(lowerEffort.config.reasoningEffort, 'medium'); assert.ok(lowerEffort._cliArgs(null).includes('model_reasoning_effort="medium"'));
  assert.throws(() => new CodexOfficialAdapter({ sandbox: 'invalid-mode' }), error => error.code === 'INVALID_CONFIG'); assert.throws(() => new CodexOfficialAdapter({ reasoningEffort: 'impossible' }), error => error.code === 'INVALID_CONFIG');
});

test('service: consult and continue forward the calling DSH session cwd to the Codex adapter', async () => {
  const dir = tmpDir(); const seen = []; const calls = [];
  const fakeAdapter = { async runTurn(options) { seen.push(options.cwd); calls.push(options); options.onEvent({ type: 'thread.started', thread_id: '11111111-1111-4111-8111-111111111111' }); options.onEvent({ type: 'turn.started' }); options.onEvent({ type: 'item.completed', item: { type: 'agent_message', text: 'OK' } }); options.onEvent({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }); return { threadId: '11111111-1111-4111-8111-111111111111', output: 'OK', usage: { input_tokens: 1, output_tokens: 1 } }; } };
  const service = new AdvisorService({ adapter: fakeAdapter, stateStore: new JsonSessionStore(dir), leaseTtlMs: 1000 }); const cwdA = path.resolve('test-session-workspace');
  const first = service.consult('session-cwd', { taskKind: 'advice', prompt: 'first' }, cwdA); await service.wait('session-cwd', first.invocation_id, 2000);
  const second = service.continueSession('session-cwd', { prompt: 'second' }, cwdA); await service.wait('session-cwd', second.invocation_id, 2000);
  assert.deepEqual(seen, [cwdA, cwdA]); assert.equal(calls[0].threadId, null); assert.equal(calls[1].threadId, '11111111-1111-4111-8111-111111111111');
  assert.equal(service.status('session-cwd').logical.cwd, cwdA); assert.equal(service.stateSnapshot('session-cwd').sessions[0].cwd, cwdA);
  service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('adapter: mock official CLI supports initial turn, native resume and typed failures', async () => {
  const dir = tmpDir(); const adapter = mockAdapter(dir);
  const events = [];
  const first = await adapter.runTurn({ prompt: 'hello TOKEN=Alpha42', onEvent: e => events.push(e) });
  assert.match(first.threadId, /^[0-9a-f-]{36}$/); assert.equal(first.output, 'ACK:Alpha42'); assert.equal(first.usage.output_tokens, 'ACK:Alpha42'.length);
  assert.deepEqual(events.map(e => e.type), ['thread.started', 'turn.started', 'item.completed', 'turn.completed']);
  const second = await adapter.runTurn({ threadId: first.threadId, prompt: 'please recall' });
  assert.equal(second.threadId, first.threadId); assert.equal(second.output, 'RECALL:Alpha42:TURN2');
  await assert.rejects(adapter.runTurn({ prompt: 'MOCK_REPORT_ERROR' }), error => error.code === 'CODEX_FAILED');
  await assert.rejects(adapter.runTurn({ prompt: 'MOCK_EMPTY_ANSWER' }), error => error.code === 'CODEX_EMPTY_ANSWER');
  await assert.rejects(adapter.runTurn({ prompt: 'MOCK_EXIT_WITHOUT_TERMINAL' }), error => error.code === 'CODEX_PROTOCOL_ERROR');
  await assert.rejects(adapter.runTurn({ threadId: 'not-a-thread', prompt: 'x' }), error => error.code === 'INVALID_THREAD_ID');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('adapter: abort terminates the child and reports CANCELLED', async () => {
  const dir = tmpDir(); const adapter = mockAdapter(dir);
  let release; const started = new Promise(resolve => { release = resolve; });
  const controller = new AbortController();
  const pending = adapter.runTurn({ prompt: 'MOCK_HOLD wait forever', signal: controller.signal, onEvent: e => { if (e.type === 'thread.started') release(); } });
  await started; controller.abort();
  await assert.rejects(pending, error => error.code === 'CANCELLED');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('service: ASK then CONTINUE reuse one native thread; visible transcript and usage are recorded', async () => {
  const dir = tmpDir(); const service = new AdvisorService({ adapter: mockAdapter(dir), stateStore: new JsonSessionStore(dir), leaseTtlMs: 1000 });
  const sid = 'dsh-session-A';
  const first = service.consult(sid, { taskKind: 'advice', prompt: 'remember TOKEN=Alpha42', requestId: 'req-a' });
  assert.equal(first.ok, true); assert.equal(first.status, 'accepted'); assert.match(first.invocation_id, /^inv-/); assert.equal(first.terminal.state, 'ephemeral_running');
  const done1 = await service.wait(sid, first.invocation_id, 5000);
  assert.equal(done1.status, 'succeeded'); assert.equal(done1.final_output, 'ACK:Alpha42'); assert.equal(done1.usage.output_tokens, 'ACK:Alpha42'.length);
  assert.match(done1.thread_id, /^[0-9a-f-]{36}$/);
  const st1 = service.status(sid); assert.equal(st1.logical.last_status, 'idle'); assert.equal(st1.terminal.state, 'absent'); assert.equal(st1.logical.codex_thread_id, done1.thread_id);
  assert.match(service.history(sid, 64000).transcript, /ACK:Alpha42/);
  assert.equal(service.usage(sid, first.invocation_id).available, true);
  const second = service.continueSession(sid, { prompt: 'what did I ask you to remember?', requestId: 'req-b' });
  const done2 = await service.wait(sid, second.invocation_id, 5000);
  assert.equal(done2.status, 'succeeded'); assert.equal(done2.thread_id, done1.thread_id); assert.equal(done2.final_output, 'RECALL:Alpha42:TURN2');
  assert.equal(done2.command, 'CONTINUE');
  assert.equal((service.history(sid, 64000).transcript.match(/\[Advisor·咨询\]/g) || []).length, 1);
  assert.equal((service.history(sid, 64000).transcript.match(/\[Advisor·续聊\]/g) || []).length, 1);
  service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('service: page leases promote terminal, keep it idle-persistent, release cleans it; expiry demotes running terminal', async () => {
  const dir = tmpDir(); let now = 1000; const adapter = mockAdapter(dir, { MOCK_CODEX_DELAY_MS: '80' }); const service = new AdvisorService({ adapter, now: () => now, stateStore: new JsonSessionStore(dir), leaseTtlMs: 500 });
  const sid = 'dsh-session-leases';
  assert.equal(service.acquireLease(sid, 'view-1').state, 'persistent_idle');
  assert.equal(service.status(sid).terminal.state, 'persistent_idle');
  const first = service.consult(sid, { taskKind: 'advice', prompt: 'TOKEN=Lease9' }); assert.equal(first.terminal.state, 'persistent_running');
  const done = await service.wait(sid, first.invocation_id, 5000); assert.equal(done.status, 'succeeded');
  assert.equal(service.status(sid).terminal.state, 'persistent_idle');
  assert.equal(service.releaseLease(sid, 'not-owner').state, 'persistent_idle');
  assert.equal(service.releaseLease(sid, 'view-1').state, 'absent');
  service.acquireLease(sid, 'view-2');
  const second = service.continueSession(sid, { prompt: 'recall with lease' }); assert.equal(second.terminal.state, 'persistent_running');
  service.releaseLease(sid, 'view-2'); assert.equal(service.status(sid).terminal.state, 'ephemeral_running');
  const done2 = await service.wait(sid, second.invocation_id, 5000); assert.equal(done2.status, 'succeeded'); assert.equal(service.status(sid).terminal.state, 'absent');
  service.acquireLease(sid, 'view-exp'); now += 100;
  const third = service.continueSession(sid, { prompt: 'recall again' }); assert.equal(third.terminal.state, 'persistent_running');
  now += 600; service.sweep(); assert.equal(service.status(sid).terminal.state, 'ephemeral_running');
  const done3 = await service.wait(sid, third.invocation_id, 5000); assert.equal(done3.status, 'succeeded'); assert.equal(service.status(sid).terminal.state, 'absent');
  service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('service: opening sidebar during active ephemeral turn attaches same invocation and cancels completion cleanup', async () => {
  const dir = tmpDir(); const adapter = mockAdapter(dir, { MOCK_CODEX_DELAY_MS: '300' }); const service = new AdvisorService({ adapter, stateStore: new JsonSessionStore(dir), leaseTtlMs: 15000 });
  const sid = 'session-open-while-running';
  const started = service.consult(sid, { taskKind: 'advice', prompt: 'TOKEN=Attach99' });
  assert.equal(started.terminal.state, 'ephemeral_running');
  assert.equal(service.status(sid).logical.current_invocation_id, started.invocation_id);
  const attached = service.acquireLease(sid, 'sidebar-view-open');
  assert.equal(attached.state, 'persistent_running'); assert.equal(attached.leaseCount, 1); assert.equal(attached.persistent, true);
  const during = service.stateSnapshot().sessions.find(s => s.session_id === sid);
  assert.equal(during.status, 'running'); assert.equal(during.current_invocation_id, started.invocation_id); assert.equal(during.terminal.state, 'persistent_running'); assert.match(during.transcript, /\[Advisor·咨询\]/g);
  const finished = await service.wait(sid, started.invocation_id, 5000);
  assert.equal(finished.status, 'succeeded'); assert.equal(finished.invocation_id, started.invocation_id); assert.equal(finished.final_output, 'ACK:Attach99');
  const after = service.status(sid); assert.equal(after.terminal.state, 'persistent_idle'); assert.equal(after.terminal.leaseCount, 1); assert.equal(after.logical.current_invocation_id, null);
  assert.match(service.history(sid, 64000).transcript, /ACK:Attach99/);
  assert.equal(service.acquireLease(sid, 'second-view').leaseCount, 2);
  service.releaseLease(sid, 'sidebar-view-open'); assert.equal(service.status(sid).terminal.state, 'persistent_idle');
  const continued = service.continueSession(sid, { prompt: 'recall after attached turn' }); assert.equal(continued.terminal.state, 'persistent_running');
  const done2 = await service.wait(sid, continued.invocation_id, 5000); assert.equal(done2.final_output, 'RECALL:Attach99:TURN2'); assert.equal(done2.thread_id, finished.thread_id);
  assert.equal(service.status(sid).terminal.state, 'persistent_idle');
  assert.equal(service.releaseLease(sid, 'second-view').state, 'absent');
  service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('service: different DSH sessions isolate threads, invocations, transcripts and leases', async () => {
  const dir = tmpDir(); const service = new AdvisorService({ adapter: mockAdapter(dir), stateStore: new JsonSessionStore(dir), leaseTtlMs: 1000 });
  const a = service.consult('session-A', { taskKind: 'advice', prompt: 'TOKEN=OnlyA' }); const b = service.consult('session-B', { taskKind: 'advice', prompt: 'TOKEN=OnlyB' });
  const [da, db] = await Promise.all([service.wait('session-A', a.invocation_id, 5000), service.wait('session-B', b.invocation_id, 5000)]);
  assert.equal(da.final_output, 'ACK:OnlyA'); assert.equal(db.final_output, 'ACK:OnlyB'); assert.notEqual(da.thread_id, db.thread_id);
  assert.throws(() => service.get('session-A', b.invocation_id), error => error.code === 'INVOCATION_NOT_OWNED');
  assert.throws(() => service.cancel('session-B', a.invocation_id), error => error.code === 'INVOCATION_NOT_OWNED');
  assert.throws(() => service.continueSession('session-unknown', { prompt: 'x' }), error => error.code === 'NO_ADVISOR_SESSION');
  assert.equal(service.history('session-A', 64000).transcript.includes('OnlyB'), false); assert.equal(service.history('session-B', 64000).transcript.includes('OnlyA'), false);
  assert.equal(service.acquireLease('session-A', 'same-view-name').state, 'persistent_idle'); assert.equal(service.status('session-B').terminal.state, 'absent');
  assert.equal(service.releaseLease('session-A', 'same-view-name').state, 'absent'); assert.equal(service.status('session-B').terminal.state, 'absent');
  const contA = service.continueSession('session-A', { prompt: 'recall' }); const doneA = await service.wait('session-A', contA.invocation_id, 5000); assert.equal(doneA.final_output, 'RECALL:OnlyA:TURN2');
  assert.equal(service.status('session-B').logical.codex_thread_id, db.thread_id);
  service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('service: cancel_current and busy guard use only the session-owned invocation', async () => {
  const dir = tmpDir(); const service = new AdvisorService({ adapter: mockAdapter(dir), stateStore: new JsonSessionStore(dir), leaseTtlMs: 1000 });
  const sid = 'session-cancel'; const first = service.consult(sid, { taskKind: 'advice', prompt: 'MOCK_HOLD forever' });
  assert.throws(() => service.consult(sid, { taskKind: 'advice', prompt: 'second' }), error => error.code === 'ADVISOR_BUSY');
  await new Promise(resolve => setTimeout(resolve, 80)); const cancelled = service.cancelCurrent(sid); assert.equal(cancelled.invocation_id, first.invocation_id);
  const done = await service.wait(sid, first.invocation_id, 5000); assert.equal(done.status, 'cancelled'); assert.equal(done.ok, true); assert.equal(service.status(sid).terminal.state, 'absent');
  service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('persistence: logical thread and visible cache survive service reload; leases and running state do not', async () => {
  const dir = tmpDir(); const store = new JsonSessionStore(dir); const adapter = mockAdapter(dir); let service = new AdvisorService({ adapter, stateStore: store, leaseTtlMs: 1000 });
  const sid = 'session-persist'; const first = service.consult(sid, { taskKind: 'advice', prompt: 'TOKEN=Persist77' }); const done = await service.wait(sid, first.invocation_id, 5000);
  service.acquireLease(sid, 'view-open'); assert.equal(service.status(sid).terminal.state, 'persistent_idle'); service.dispose();
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'sessions.json'), 'utf8')); assert.equal(saved.sessions[0].codexThreadId, done.thread_id); assert.equal('leases' in saved.sessions[0], false); assert.equal(saved.sessions[0].transcript.includes('ACK:Persist77'), true);
  service = new AdvisorService({ adapter: mockAdapter(dir), stateStore: new JsonSessionStore(dir), leaseTtlMs: 1000 });
  assert.equal(service.status(sid).terminal.state, 'absent'); assert.equal(service.status(sid).logical.codex_thread_id, done.thread_id); assert.match(service.history(sid, 64000).transcript, /ACK:Persist77/);
  const again = service.continueSession(sid, { prompt: 'recall after reload' }); const done2 = await service.wait(sid, again.invocation_id, 5000);
  assert.equal(done2.thread_id, done.thread_id); assert.equal(done2.final_output, 'RECALL:Persist77:TURN2');
  service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('bundled skill: lightweight index routes both roles through one consensus; split volumes remove duplication and stale snapshots', async () => {
  const dir = tmpDir(); const fakeHome = path.join(dir, 'home'); fs.mkdirSync(fakeHome);
  try {
    const provider = createAdvisorSkillProvider({ homeDir: fakeHome }); assert.equal(provider.name, BUNDLED_SKILL_PROVIDER);
    const listing = await provider.list(); assert.equal(listing.complete, true); assert.equal(listing.candidates.length, 1); const candidate = listing.candidates[0]; assert.equal(candidate.name, BUNDLED_SKILL_NAME); assert.equal(candidate.name, 'advisor-orchestrator-modes'); assert.equal(candidate.rank, BUNDLED_SKILL_RANK); assert.equal(candidate.provider, BUNDLED_SKILL_PROVIDER); assert.equal(candidate.source, 'bundled'); assert.equal(candidate.invocation.modelInvocable, true); assert.equal(candidate.invocation.userInvocable, true);
    const raw = fs.readFileSync(candidate.locator, 'utf8'); const fm = /^---\r?\n[\s\S]*?description: (.+)\r?\n---/.exec(raw); assert.ok(fm); assert.equal(fm[1], BUNDLED_SKILL_DESCRIPTION); assert.equal(BUNDLED_SKILL_DESCRIPTION.length <= 500, true);
    const loaded = await provider.get(candidate); assert.equal(loaded.name, BUNDLED_SKILL_NAME); assert.equal(loaded.content.startsWith('---'), false); assert.match(loaded.content, /^# ADV／升格协作：轻量索引/); assert.equal(loaded.content.length < 6000, true); for (const token of ['references/shared-consensus.md', '工具装卸载（PTC', '首轮阅读顺序', '角色切换与冲突', '已评估暂缓']) assert.ok(loaded.content.includes(token), token);
    const rootDir = path.dirname(candidate.locator); const refs = path.join(rootDir, 'references'); const expected = ['adv-normal-methodology.md','advisor.md','agent-communication.md','operator-vol1-advisor.md','operator-vol2-orchestrator.md','orchestrator.md','shared-consensus.md','tools.md']; assert.deepEqual(fs.readdirSync(refs).sort(), expected);
    let totalBytes = fs.statSync(candidate.locator).size; for (const name of expected) totalBytes += fs.statSync(path.join(refs, name)).size; assert.equal(totalBytes < 65000, true);
    for (const file of [candidate.locator, ...expected.map(n => path.join(refs, n))]) { const text = fs.readFileSync(file, 'utf8'); for (const match of text.matchAll(/\]\(([^)#]+\.md)(?:#[^)]+)?\)/g)) { const target = path.resolve(path.dirname(file), match[1]); assert.equal(fs.existsSync(target), true, file + ' -> ' + match[1]); } }
    const consensus = fs.readFileSync(path.join(refs, 'shared-consensus.md'), 'utf8'); assert.equal(ADVISOR_CONSENSUS, consensus.trim()); assert.match(consensus, /契约版本：\*\*2026-12-24\.2\*\*/); for (const token of ['OPE 与 ADV 首轮必读', '不是伪实现或非常态例外', '已评估**暂缓**', '首轮契约：一次建账', '后续对话：只传增量', '上下文校准与恢复', '不要另发纯确认回合', '已执行动作的真实结果']) assert.ok(consensus.includes(token), token); assert.equal(consensus.includes('可选阅读'), false);
    const advisor = fs.readFileSync(path.join(refs, 'advisor.md'), 'utf8'); assert.equal(advisor.includes('可选共识'), false); for (const token of ['已收到并须遵守', '普通咨询职责的简洁增量', '不要输出整本账']) assert.ok(advisor.includes(token), token);
    const tools = fs.readFileSync(path.join(refs, 'tools.md'), 'utf8'); for (const token of ['gpt-6.3-astra', 'reasoning_effort:"max"', 'gpt-5.6-luna', '每 30 秒', '当前暂缓', 'ADV_DISABLED']) assert.ok(tools.includes(token), token); assert.equal(tools.includes('gpt-6.1-terra'), false);
    const vol1 = fs.readFileSync(path.join(refs, 'operator-vol1-advisor.md'), 'utf8'), vol2 = fs.readFileSync(path.join(refs, 'operator-vol2-orchestrator.md'), 'utf8'), normal = fs.readFileSync(path.join(refs, 'adv-normal-methodology.md'), 'utf8'), comms = fs.readFileSync(path.join(refs, 'agent-communication.md'), 'utf8'), orc = fs.readFileSync(path.join(refs, 'orchestrator.md'), 'utf8');
    for (const token of ['普通咨询操作卷', '首轮包：填写与发送', '续聊增量', '最终回复作者']) assert.ok(vol1.includes(token), token); for (const token of ['升格 ORC 操作卷', '常规、可选、真实的协作模式', '七个职责', '原文直通', '原始证据回执', '最终正文']) assert.ok(vol2.includes(token), token); for (const token of ['OODA 中的默认邀请点', '首轮一次讲清']) assert.ok(normal.includes(token), token); for (const token of [ORDINARY_MARKER, ESCALATION_FIRST_MARKER, '【OPE→ADV｜续聊增量｜轮次 2】', '【升格轮次 2｜用户原文转发】', '【给用户的最终回复】', '【OPE→ADV｜上下文校准']) assert.ok(comms.includes(token), token); for (const token of ['首次履职自备', '亲自读当前正文', '实际回执', '已评估暂缓']) assert.ok(orc.includes(token), token);
    await assert.rejects(provider.get({ name: 'other-skill' }), /unknown bundled skill/);
    const installed = path.join(fakeHome, 'skills', BUNDLED_SKILL_NAME); fs.mkdirSync(installed, { recursive: true }); fs.writeFileSync(path.join(installed, 'SKILL.md'), '---\nname: advisor-orchestrator-modes\ndescription: marker\n---\nmarker\n', 'utf8');
    const shadowed = await provider.list(); assert.equal(shadowed.complete, true); assert.deepEqual(shadowed.candidates, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('host plugin: registers fifteen finite tools and plugin-owned routes including read-only display', async () => {
  const dir = tmpDir(); const registered = new Map(); const routes = []; const skillProviders = []; let cleanup;
  const ctx = { effect(fn) { cleanup = fn(); return cleanup; }, tools: { register(def) { registered.set(def.name, def); return () => registered.delete(def.name); } }, inject(names, callback) { if (names.length === 1 && names[0] === 'connection') { callback({ effect(fn) { return fn(); }, connection: { fetch: { register(route) { routes.push(route); return () => {}; } } } }); } else if (names.length === 1 && names[0] === 'skills') { callback({ effect(fn) { return fn(); }, skills: { registerProvider(factory) { skillProviders.push(factory); return () => {}; } } }); } else assert.fail('unexpected injected services: ' + names.join(',')); } };
  let quotaRefreshes = 0; const fakeQuota = { getCachedSnapshot: () => null, refresh: async () => { quotaRefreshes += 1; return { ok: true, fetched_at: '2026-12-23T02:40:00.000Z', providers: { codex: { provider: 'codex', status: 'ok', plan: 'plus', five_hour: { remaining_percent: 77, resets_at: null }, weekly: { remaining_percent: 88, resets_at: null }, fetched_at: '2026-12-23T02:40:00.000Z' }, agy: { provider: 'agy', status: 'ok', plan: 'Gemini Models', five_hour: { remaining_percent: null, resets_at: null }, weekly: { remaining_percent: 91, resets_at: null }, fetched_at: '2026-12-23T02:40:00.000Z' } } }; } };
  let ipChecks = 0; const fakeIpCheck = { check: async force => { ipChecks += 1; return { ok: true, country: 'US', isUS: true, source: 'country.is', checked_at: '2026-12-23T02:42:00.000Z', forced: force }; } };
  let guardChecks = 0; const fakeGuard = { ensureUS: async opts => { guardChecks += 1; return { ok: true, switched: false, reason: opts.reason, rotate: opts.rotate === true }; } };
  let activityCalls = 0; const fakeActivity = { getStatus: async counts => { activityCalls += 1; return { ok: true, active: counts.active, uncertain: false, advisors: counts, codex: { processes: 0, advisors: counts.codex, active: counts.codex > 0, images: [] }, antigravity: { processes: 0, advisors: counts.antigravity, active: counts.antigravity > 0, images: [] }, checked_at: '2026-12-23T03:00:00.000Z' }; } };
  const runtime = apply(ctx, { adapter: mockAdapter(dir), stateDir: dir, leaseTtlMs: 1000, quota: fakeQuota, ipCheck: fakeIpCheck, networkGuard: fakeGuard, activity: fakeActivity });
  assert.equal(skillProviders.length, 1); const bundledProvider = skillProviders[0](); assert.equal(bundledProvider.name, BUNDLED_SKILL_PROVIDER); assert.equal(typeof bundledProvider.list, 'function'); assert.equal(typeof bundledProvider.get, 'function');
  assert.deepEqual([...registered.keys()].sort(), ['adv_ensure_us_node', 'adv_ip_check', 'adv_model_fingerprint', 'antigravity_consult', 'antigravity_quota', 'codex_cancel', 'codex_consult', 'codex_continue', 'codex_get', 'codex_history', 'codex_interject', 'codex_quota', 'codex_status', 'codex_usage', 'codex_wait']);
  assert.equal(routes.length, 6); assert.equal(routes[5].path, DISPLAY_API); assert.deepEqual(routes[5].methods, ['GET']); assert.equal(routes[3].path, ACTIVITY_API); assert.deepEqual(routes[3].methods, ['GET']); assert.equal(routes[4].path, POLICY_API); assert.deepEqual(routes[4].methods, ['GET', 'POST']); assert.equal(routes[0].path, API_PREFIX + '/control'); assert.deepEqual(routes[0].methods, ['GET', 'POST']); assert.equal(routes[1].path, QUOTA_API); assert.deepEqual(routes[1].methods, ['GET', 'POST']); assert.equal(routes[2].path, IP_CHECK_API); assert.deepEqual(routes[2].methods, ['GET', 'POST']);
  const exec = { agent: { session: { id: 'dsh-http-A', header: { id: 'dsh-http-A', cwd: path.resolve('.') } } } }; assert.equal(sessionIdFromExec(exec), 'dsh-http-A'); assert.equal(cwdFromExec(exec), path.resolve('.'));
  const noCwdResult = await registered.get('codex_consult').execute({ task_kind: 'advice', prompt: 'x' }, { agent: { session: { id: 'missing-cwd' } } }); assert.equal(noCwdResult.ok, false); assert.equal(noCwdResult.error.code, 'WORKSPACE_UNAVAILABLE');
  const rejected = await registered.get('codex_consult').execute({ task_kind: 'advice', prompt: 'x', command: 'whoami' }, exec); assert.equal(rejected.ok, false); assert.equal(rejected.error.code, 'INVALID_ARGUMENTS');
  const accepted = await registered.get('codex_consult').execute({ task_kind: 'advice', prompt: 'TOKEN=Route88' }, exec); assert.equal(accepted.ok, true); assert.equal(accepted.status, 'accepted');
  const unsupportedInterject = await registered.get('codex_interject').execute({ invocation_id: accepted.invocation_id, prompt: 'legacy transport cannot steer' }, exec); assert.equal(unsupportedInterject.ok, false); assert.equal(unsupportedInterject.error.code, 'INTERJECTION_UNSUPPORTED');
  const waited = await registered.get('codex_wait').execute({ invocation_id: accepted.invocation_id, timeout_ms: 5000 }, exec); assert.equal(waited.status, 'succeeded');
  const rendered = registered.get('codex_wait').output.render({}, waited); assert.match(rendered[0].text, /ACK:Route88/); assert.equal(quotaRefreshes, 1); // turn finish itself forces one refresh through the default host callback
  const beforeOperatorQuota = quotaRefreshes; const codexQuota = await registered.get('codex_quota').execute({}, exec); assert.equal(codexQuota.ok, true); assert.equal(codexQuota.provider, 'codex'); assert.equal(codexQuota.five_hour.remaining_percent, 77); assert.equal(codexQuota.weekly.remaining_percent, 88); assert.equal(quotaRefreshes, beforeOperatorQuota + 1); const agyQuota = await registered.get('antigravity_quota').execute({}, exec); assert.equal(agyQuota.ok, true); assert.equal(agyQuota.provider, 'agy'); assert.equal(agyQuota.five_hour.remaining_percent, null); assert.equal(agyQuota.weekly.remaining_percent, 91); assert.equal(quotaRefreshes, beforeOperatorQuota + 2); assert.match(registered.get('antigravity_quota').output.render({}, agyQuota)[0].text, /"remaining_percent": 91/); const badQuotaArgs = await registered.get('codex_quota').execute({ refresh: true }, exec); assert.equal(badQuotaArgs.ok, false); assert.equal(badQuotaArgs.error.code, 'INVALID_ARGUMENTS');
  const beforeIpChecks = ipChecks; const ipResult = await registered.get('adv_ip_check').execute({}, exec); assert.equal(ipResult.ok, true); assert.equal(ipResult.country, 'US'); assert.equal(ipResult.isUS, true); assert.equal(ipResult.forced, true); assert.equal(ipChecks, beforeIpChecks + 1); const badIpArgs = await registered.get('adv_ip_check').execute({ force: true }, exec); assert.equal(badIpArgs.ok, false); assert.equal(badIpArgs.error.code, 'INVALID_ARGUMENTS');
  const guardBefore = guardChecks; const guarded = await registered.get('adv_ensure_us_node').execute({}, exec); assert.equal(guarded.ok, true); assert.equal(guarded.reason, 'operator-tool'); assert.equal(guardChecks, guardBefore + 1); const rotatedTool = await registered.get('adv_ensure_us_node').execute({ rotate: true }, exec); assert.equal(rotatedTool.ok, true); assert.equal(rotatedTool.rotate, true); assert.equal(guardChecks, guardBefore + 2); const badGuardArgs = await registered.get('adv_ensure_us_node').execute({ force: true }, exec); assert.equal(badGuardArgs.error.code, 'INVALID_ARGUMENTS');
  const getReq = new Request('http://localhost' + API_PREFIX + '/control?sessionId=dsh-http-A', { method: 'GET' }); const stateResp = await handleControlRequest(getReq, runtime.service); const state = await stateResp.json(); assert.equal(state.ok, true); assert.equal(state.sessions.length, 1); assert.equal(state.sessions[0].thread_id, waited.thread_id);
  const postReq = new Request('http://localhost' + API_PREFIX + '/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'acquire', sessionId: 'dsh-http-A', viewId: 'view-ui-1' }) }); const postResp = await handleControlRequest(postReq, runtime.service); const post = await postResp.json(); assert.equal(post.ok, true); assert.equal(post.state, 'persistent_idle'); assert.equal(post.snapshot.sessions[0].terminal.leaseCount, 1);
  const policyInitial = await (await routes[4].fetch(new Request('http://localhost' + POLICY_API + '?sessionId=dsh-http-A'))).json(); assert.equal(policyInitial.ok, true); assert.equal(policyInitial.allowAdv, true); assert.equal(policyInitial.updatedAt, null); const policyOff = await (await routes[4].fetch(new Request('http://localhost' + POLICY_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'dsh-http-A', allowAdv: false }) }))).json(); assert.equal(policyOff.ok, true); assert.equal(policyOff.allowAdv, false); const guardCountBeforeLocked = guardChecks; const lockedConsult = await registered.get('codex_consult').execute({ task_kind: 'advice', prompt: 'must be locked' }, exec); assert.equal(lockedConsult.ok, false); assert.equal(lockedConsult.error.code, 'ADV_DISABLED'); const lockedContinue = await registered.get('codex_continue').execute({ prompt: 'must be locked' }, exec); assert.equal(lockedContinue.error.code, 'ADV_DISABLED'); const lockedStatus = await registered.get('codex_status').execute({}, exec); assert.equal(lockedStatus.error.code, 'ADV_DISABLED'); const lockedAgy = await registered.get('antigravity_consult').execute({ prompt: 'must be locked', task_kind: 'advice' }, exec); assert.equal(lockedAgy.error.code, 'ADV_DISABLED'); assert.equal(guardChecks, guardCountBeforeLocked); const otherSession = await registered.get('codex_status').execute({}, { agent: { session: { id: 'dsh-http-B', header: { id: 'dsh-http-B', cwd: path.resolve('.') } } } }); assert.equal(otherSession.ok, true); const otherGuard = await registered.get('adv_ensure_us_node').execute({}, exec); assert.equal(otherGuard.ok, true); assert.equal(guardChecks, guardCountBeforeLocked + 1); const activityWithPolicy = await (await routes[3].fetch(new Request('http://localhost' + ACTIVITY_API + '?sessionId=dsh-http-A'))).json(); assert.equal(activityWithPolicy.allowAdv, false); assert.equal(activityWithPolicy.sessionId, 'dsh-http-A'); const persistedPolicy = JSON.parse(fs.readFileSync(path.join(dir, 'session-policy.json'), 'utf8')); assert.equal(persistedPolicy.version, 1); assert.equal(persistedPolicy.sessions['dsh-http-A'].allowAdv, false); const policyOn = await (await routes[4].fetch(new Request('http://localhost' + POLICY_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'dsh-http-A', allowAdv: true }) }))).json(); assert.equal(policyOn.allowAdv, true); assert.equal((await registered.get('codex_status').execute({}, exec)).ok, true); const badPolicy = await handleSessionPolicyRequest(new Request('http://localhost' + POLICY_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: 'dsh-http-A', allowAdv: 'no' }) }), runtime.sessionPolicy); assert.equal(badPolicy.status, 400);
  const activityResponse = await routes[3].fetch(new Request('http://localhost' + ACTIVITY_API)); const activity = await activityResponse.json(); assert.equal(activityResponse.status, 200); assert.equal(activity.ok, true); assert.equal(activity.active, false); assert.equal(activity.advisors.total, 0); assert.equal(activityCalls, 2); const badActivity = await handleActivityRequest(new Request('http://localhost' + ACTIVITY_API, { method: 'POST' }), runtime.service, fakeActivity); assert.equal(badActivity.status, 405);
  const releaseReq = new Request('http://localhost' + API_PREFIX + '/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'release', sessionId: 'dsh-http-A', viewId: 'view-ui-1' }) }); const released = await (await handleControlRequest(releaseReq, runtime.service)).json(); assert.equal(released.state, 'absent');
  runtime.dispose(); if (typeof cleanup === 'function') cleanup(); fs.rmSync(dir, { recursive: true, force: true });
});

test('host control route: acquiring a view for an active ephemeral Advisor attaches it and prevents completion cleanup', async () => {
  const dir = tmpDir(); const runtime = createRuntime({ adapter: mockAdapter(dir, { MOCK_CODEX_DELAY_MS: '300' }), stateDir: dir, leaseTtlMs: 15000, networkGuard: { ensureUS: async () => ({ ok: true, switched: false }) } });
  const sid = 'dsh-route-attach'; const started = runtime.service.consult(sid, { taskKind: 'advice', prompt: 'TOKEN=RouteAttach7' }); assert.equal(started.terminal.state, 'ephemeral_running');
  const stateResp = await handleControlRequest(new Request('http://localhost' + API_PREFIX + '/control', { method: 'GET' }), runtime.service); const state = await stateResp.json();
  const live = state.sessions.find(s => s.session_id === sid); assert.equal(live.status, 'running'); assert.equal(live.current_invocation_id, started.invocation_id); assert.equal(live.terminal.state, 'ephemeral_running'); assert.match(live.transcript, /\[Advisor·咨询\]/g);
  const openResp = await handleControlRequest(new Request('http://localhost' + API_PREFIX + '/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'acquire', sessionId: sid, viewId: 'opened-sidebar-view' }) }), runtime.service);
  const opened = await openResp.json(); assert.equal(opened.ok, true); assert.equal(opened.state, 'persistent_running'); const attached = opened.snapshot.sessions.find(s => s.session_id === sid); assert.equal(attached.status, 'running'); assert.equal(attached.current_invocation_id, started.invocation_id); assert.equal(attached.terminal.state, 'persistent_running'); assert.equal(attached.terminal.leaseCount, 1);
  const finished = await runtime.service.wait(sid, started.invocation_id, 5000); assert.equal(finished.status, 'succeeded'); assert.equal(finished.final_output, 'ACK:RouteAttach7'); assert.match(finished.thread_id, /^[0-9a-f-]{36}$/);
  const after = runtime.service.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.equal(after.status, 'idle'); assert.equal(after.terminal.state, 'persistent_idle'); assert.equal(after.terminal.leaseCount, 1); assert.match(after.transcript, /ACK:RouteAttach7/);
  const releaseResp = await handleControlRequest(new Request('http://localhost' + API_PREFIX + '/control', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'release', sessionId: sid, viewId: 'opened-sidebar-view' }) }), runtime.service); const released = await releaseResp.json(); assert.equal(released.state, 'absent');
  runtime.service.dispose(); fs.rmSync(dir, { recursive: true, force: true });
});

test('app-server adapter: official JSON-RPC translation, native resume, hidden-reasoning isolation, active-turn steer and interrupt', async () => {
  const dir = tmpDir(); const adapter = mockAppServer(dir);
  try {
    const events = []; const first = await adapter.runTurn({ prompt: 'FIRST_PROMPT', cwd: dir, onEvent: event => events.push(event) });
    assert.match(first.threadId, /^[0-9a-f-]{36}$/); assert.equal(first.output, 'TURN1:FIRST_PROMPT'); assert.deepEqual(first.messages, ['TURN1:FIRST_PROMPT']); assert.equal(first.usage.input_tokens, 12); assert.equal(first.usage.cached_input_tokens, 3); assert.equal(first.usage.output_tokens, 3); assert.equal(first.usage.total_tokens, 15); assert.equal(first.usage.reasoning_output_tokens, 2); assert.equal(adapter.activeTurnCount, 0);
    assert.ok(events.some(e => e.type === 'thread.started')); assert.ok(events.some(e => e.type === 'turn.started')); assert.ok(events.some(e => e.type === 'item.started' && e.item.type === 'reasoning')); assert.ok(events.some(e => e.type === 'item.completed' && e.item.type === 'reasoning')); assert.ok(events.some(e => e.type === 'item.completed' && e.item.type === 'agent_message')); assert.ok(events.some(e => e.type === 'turn.completed')); assert.equal(events.some(e => String(e.type).includes('/')), false); assert.equal(JSON.stringify(events).includes('MOCK_HIDDEN_REASONING'), false);
    const second = await adapter.runTurn({ threadId: first.threadId, prompt: 'SECOND_PROMPT', cwd: dir }); assert.equal(second.threadId, first.threadId); assert.equal(second.output, 'TURN1:SECOND_PROMPT'); assert.equal(adapter._server, null);
    const steerEvents = []; const pending = adapter.runTurn({ threadId: first.threadId, prompt: 'LONG_TASK', cwd: dir, onEvent: event => steerEvents.push(event) }); await waitUntil(() => adapter.activeTurnCount === 1 && [...adapter._active.values()][0]?.turnId !== null);
    const accepted = await adapter.steer({ threadId: first.threadId, prompt: 'NEW_DIRECTION', requestId: 'steer-test-1' }); assert.equal(accepted.status, 'accepted'); assert.equal(accepted.threadId, first.threadId); assert.equal(accepted.turnId, [...adapter._active.values()][0].turnId);
    const steered = await pending; assert.equal(steered.output, 'STEERED:NEW_DIRECTION'); assert.deepEqual(steered.messages, ['FIRST:LONG_TASK', 'STEERED:NEW_DIRECTION']); assert.equal(steered.usage.input_tokens, 29); assert.equal(steered.usage.cached_input_tokens, 12); assert.equal(steered.usage.output_tokens, 4); assert.equal(steered.usage.total_tokens, 33); assert.equal(steered.usage.reasoning_output_tokens, 2); assert.equal(steerEvents.filter(e => e.type === 'item.completed' && e.item.type === 'agent_message').length, 2); assert.equal(adapter.activeTurnCount, 0); await assert.rejects(adapter.steer({ threadId: first.threadId, prompt: 'too late' }), error => error.code === 'NO_ACTIVE_TURN');
    const abortEvents = []; const controller = new AbortController(); const held = adapter.runTurn({ threadId: first.threadId, prompt: 'ABORT_ME', cwd: dir, signal: controller.signal, onEvent: event => abortEvents.push(event) }); await waitUntil(() => abortEvents.some(e => e.type === 'turn.started') && adapter.activeTurnCount === 1); controller.abort(); await assert.rejects(held, error => error.code === 'CANCELLED'); assert.equal(adapter.activeTurnCount, 0);
  } finally { adapter.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('service: interject steers only an owned running app-server turn and records Operator interjection in typed history', async () => {
  const dir = tmpDir(); const adapter = mockAppServer(dir, { MOCK_APPSERVER_HOLD_MS: '800' }); const store = new JsonSessionStore(dir); const service = new AdvisorService({ adapter, stateStore: store, leaseTtlMs: 1000 }); const sid = 'session-steer-A';
  try {
    const started = service.consult(sid, { taskKind: 'advice', prompt: 'ORIGINAL_TASK' }); await waitUntil(() => Boolean(service.status(sid).logical?.codex_thread_id) && adapter.activeTurnCount === 1 && [...adapter._active.values()][0]?.turnId !== null);
    await assert.rejects(service.interject('foreign-session', started.invocation_id, 'not yours'), error => error.code === 'INVOCATION_NOT_OWNED');
    await assert.rejects(service.interject(sid, 'inv-11111111-1111-4111-8111-111111111111', 'missing'), error => error.code === 'INVOCATION_NOT_FOUND');
    const injected = await service.interject(sid, started.invocation_id, '插话：改为只验证 B 方案', 'interject-req-1'); assert.equal(injected.ok, true); assert.equal(injected.status, 'accepted'); assert.equal(injected.invocation_id, started.invocation_id); assert.equal(injected.session_id, sid); assert.equal(injected.thread_id, service.status(sid).logical.codex_thread_id); assert.match(injected.turn_id, /^turn-/);
    const finished = await service.wait(sid, started.invocation_id, 5000); assert.equal(finished.status, 'succeeded'); assert.equal(finished.final_output, 'STEERED:插话：改为只验证 B 方案'); assert.equal(finished.usage.total_tokens, 33); assert.equal(finished.usage.input_tokens, 29);
    const after = service.stateSnapshot(sid).sessions.find(s => s.session_id === sid); const interjection = after.entries.find(e => e.kind === 'operator-interject'); assert.ok(interjection); assert.equal(interjection.label, 'Operator·插话'); assert.equal(interjection.text, '插话：改为只验证 B 方案'); assert.match(after.transcript, /\[Operator·插话\]/); assert.equal(after.entries.filter(e => e.kind === 'codex-reply').length, 2); assert.equal(after.entries.filter(e => e.kind === 'codex-reply').at(-1).text, 'STEERED:插话：改为只验证 B 方案'); assert.equal(after.status, 'idle');
    await assert.rejects(service.interject(sid, started.invocation_id, 'after finish'), error => error.code === 'INVOCATION_NOT_RUNNING');
    const reloaded = new AdvisorService({ adapter: mockAppServer(dir), stateStore: store, leaseTtlMs: 1000 }); const restored = reloaded.stateSnapshot(sid).sessions.find(s => s.session_id === sid); assert.equal(restored.entries.find(e => e.kind === 'operator-interject').text, '插话：改为只验证 B 方案'); assert.ok(restored.transcript.includes('[Operator·插话] 插话：改为只验证 B 方案')); assert.ok(restored.transcript.includes('[Codex·正式回复] STEERED:插话：改为只验证 B 方案')); reloaded.dispose();
  } finally { service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('client bundle: registers passive Advisor display, activity policy pill and no lifecycle hooks', () => {
  const code = fs.readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'); let loaded;
  const window = { __ModuleLoader__: { load(spec) { loaded = spec; } } }; new Function('window', code)(window);
  assert.equal(loaded.id, 'dsh-advisor-orchestrator');
  const ReactStub = { Fragment: 'fragment', createElement(...args) { return args; }, useState(value) { return [value, () => {}]; }, useEffect() {}, useRef(value) { return { current: value }; }, useLayoutEffect() {} };
  const mod = loaded.factory(id => { if (id === 'react') return ReactStub; throw new Error('unexpected module ' + id); });
  const effects = []; const types = []; const closeHandlers = []; const seen = [];
  const ctx = {
    effect(fn, label) { const dispose = fn(); effects.push({ label, dispose }); return dispose; },
    sidebarRightTabs: { register(def) { types.push(def); return () => {}; } },
    sidebarRight: { registerCloseHandler(kind, handler) { closeHandlers.push({ kind, handler }); return () => {}; } },
    slots: { inject(name, fn) { fn(); }, register(def, component) { seen.push({ def, component }); return () => {}; } },
  };
  mod.apply(ctx);
  assert.deepEqual(mod.inject, ['slots', 'sidebarRightTabs']);
  assert.deepEqual(seen.map(x => x.def.name).sort(), ['conversation.input.left', 'sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']); assert.equal(seen.some(x => x.def.name === 'main' || x.def.name === 'sidebar.panellist'), false); const seat = seen.find(x => x.def.name === 'conversation.input.left'); assert.equal(seat.def.id, 'advisor-cli-activity'); assert.equal(seat.def.order, 30); assert.ok(seat.def.order > 20); assert.equal(seat.component, mod.components.AdvisorCliPill);
  assert.equal(types.length, 1); const type = types[0];
  assert.equal(type.id, 'dsh-advisor-orchestrator'); assert.equal(type.kind, 'advisor-terminal'); assert.equal(type.keepMounted, true); assert.equal(type.title(), 'Advisor 终端');
  assert.equal(type.guide.length, 1); assert.equal(type.guide[0].id, 'advisor-terminal'); assert.equal(type.guide[0].order, 25); assert.equal(type.guide[0].title(), 'Advisor 终端'); assert.match(type.guide[0].description(), /当前会话专属/); assert.equal(type.guide[0].icon, mod.components.AdvisorIcon);
  const body = seen.find(x => x.def.name === 'sidebar.right.pane.tab'); assert.equal(body.def.key, type.id); assert.deepEqual(body.def.inject('session-A'), { sessionId: 'session-A' });
  const title = seen.find(x => x.def.name === 'sidebar.right.pane.tab.title'); assert.equal(title.def.key, type.id);
  const pillTree = seat.component({ sessionId: 'session-A' }); assert.equal(pillTree[0], 'fragment'); const pillButton = pillTree[3]; assert.equal(pillButton[0], 'button'); assert.equal(pillButton[1].className, 'dao-cli-pill is-idle is-allowed'); assert.equal(pillButton[1].title, '允许当前会话使用ADV'); assert.equal(pillButton[1]['aria-pressed'], true); assert.equal(pillButton[1].disabled, false); assert.equal(pillButton[1]['data-allow-adv'], 'true'); assert.equal(typeof pillButton[1].onClick, 'function'); assert.equal(pillButton[2], 'Advisor CLI'); assert.match(pillTree[2][2], /height:32px;padding:0 12px;border-radius:16px;corner-shape:round;border:1px solid transparent/); assert.match(pillTree[2][2], /\.dao-cli-pill\.is-active\{background:rgba\(56,189,248,\.18\);color:#93c5fd/); assert.match(pillTree[2][2], /\.dao-cli-pill\.is-idle\{background:#6b7280;color:#ffffff\}/); assert.match(pillTree[2][2], /\.dao-cli-pill\.is-active\.is-allowed\{border-color:#93c5fd\}/); assert.match(pillTree[2][2], /\.dao-cli-pill\.is-idle\.is-allowed\{border-color:#ffffff\}/); assert.match(pillTree[2][2], /\.dao-cli-pill\.is-disallowed\{border-color:transparent\}/); assert.match(code, /POLICY_API = '\/api\/dsh-advisor-orchestrator\/session-policy'/); assert.match(code, /onClick: toggleAdv/); assert.match(code, /body: JSON\.stringify\(\{ sessionId: sessionId, allowAdv: next \}\)/); assert.match(code, /setInterval\(refreshActivity, 1000\)/); const activeView = mod.components.activityPresentation({ ok: true, active: true, codex: { processes: 2 }, antigravity: { processes: 0 }, advisors: { codex: 1, antigravity: 0 } }); assert.equal(activeView.className, 'is-active is-allowed'); assert.equal(activeView.title, '允许当前会话使用ADV'); assert.match(activeView.label, /Advisor CLI 活跃/); assert.match(activeView.description, /全局仍有活跃.*2 个进程／1 个回合/); assert.equal(mod.components.activityPresentation({ ok: true, active: false, codex: { processes: 0 }, antigravity: { processes: 0 }, advisors: { codex: 0, antigravity: 0 } }).className, 'is-idle is-allowed'); assert.equal(mod.components.activityPresentation({ ok: false, active: true, uncertain: true }).className, 'is-active is-allowed'); const offView = mod.components.activityPresentation({ ok: true, active: true, codex: { processes: 1 }, antigravity: { processes: 0 }, advisors: {} }, false); assert.equal(offView.className, 'is-active is-disallowed'); assert.equal(offView.title, '不允许当前会话使用ADV（点击允许使用）'); assert.equal(offView.allowed, false); assert.equal(mod.components.activityPresentation({ ok: true, active: false }, false).className, 'is-idle is-disallowed');
  const tree = body.component({ sessionId: 'session-A', useTabInfo: () => ({ tab: { id: 'tab-1', title: 'Advisor 终端' } }) }); assert.equal(tree[0], 'div'); assert.equal(tree[1].className, 'dao-page'); assert.equal(tree[1]['data-advisor-session'], 'session-A'); assert.equal(tree[1]['data-view-mode'], 'codex');
  assert.equal(closeHandlers.length, 0); assert.equal(mod.components.viewIdFor, undefined); assert.equal(mod.components.terminalStateLabel, undefined);
  const follower = mod.components.createScrollFollower(); const el = { scrollHeight: 1000, scrollTop: 0, clientHeight: 200 };
  assert.equal(follower.update(el, 'session-A', 'tab-1', 'initial cached answer'), true); assert.equal(el.scrollTop, 1000);
  el.scrollHeight = 1500; assert.equal(follower.update(el, 'session-A', 'tab-1', 'initial cached answer\nnew live text'), true); assert.equal(el.scrollTop, 1500);
  el.scrollTop = 300; assert.equal(follower.onScroll(el), false); el.scrollHeight = 2200; assert.equal(follower.update(el, 'session-A', 'tab-1', 'reading history; appended while scrolled up'), false); assert.equal(el.scrollTop, 300);
  follower.jump(el); assert.equal(el.scrollTop, 2200); assert.equal(follower.isFollowing(), true);
  el.scrollTop = 100; assert.equal(follower.onScroll(el), false); el.scrollHeight = 3000; assert.equal(follower.update(el, 'session-B', 'tab-1', 'different session transcript'), true); assert.equal(el.scrollTop, 3000);
  assert.equal(mod.components.isNearBottom({ scrollHeight: 1028, scrollTop: 800, clientHeight: 200 }), true); assert.equal(mod.components.isNearBottom({ scrollHeight: 1029, scrollTop: 800, clientHeight: 200 }), false);
  assert.equal(mod.components.advisorStatusLabel('running'), '运行中'); assert.equal(mod.components.advisorStatusLabel('cancelled'), '已取消');
  assert.match(code, /dao-inner\{width:100%;height:100%;min-height:0;flex:1 1 auto;overflow:hidden/); assert.match(code, /dao-terminal\{[^}]*flex:1 1 0;min-height:160px;overflow:auto/); assert.match(code, /ref: terminalRef, onScroll: reportScroll/); assert.match(code, /回到底部 ↓/);
  const normalized = mod.components.normalizeEntries({ entries: [{ kind: 'operator', label: 'Operator·输入', text: '你好，顾问' }, { kind: 'codex-reply', label: 'Codex·正式回复', text: '中文答复' }, { kind: 'unknown', text: 'skip' }] }, 'fallback');
  assert.equal(normalized.length, 2); assert.deepEqual(normalized.map(e => e.kind), ['operator', 'codex-reply']);
  const operatorElement = mod.components.renderEntry(normalized[0], 0); assert.equal(operatorElement[0], 'div'); assert.match(operatorElement[1].className, /dao-entry--operator/); assert.equal(operatorElement[2][2], '[Operator·输入]'); assert.equal(operatorElement[3][2], '你好，顾问');
  const replyElement = mod.components.renderEntry(normalized[1], 1); assert.match(replyElement[1].className, /dao-entry--codex-reply/); assert.equal(replyElement[2][2], '[Codex·正式回复]'); assert.equal(replyElement[3][2], '中文答复');
  const fallbackEntries = mod.components.normalizeEntries(null, '仅有旧纯文本'); assert.equal(fallbackEntries.length, 1); assert.equal(fallbackEntries[0].label, '历史·记录'); assert.equal(mod.components.ENTRY_LABELS['codex-thinking'], 'Codex·思考'); assert.equal(mod.components.ENTRY_LABELS['codex-tool'], 'Codex·工具调用'); assert.equal(mod.components.ENTRY_LABELS['codex-info'], 'Codex·信息'); assert.equal(mod.components.ENTRY_LABELS['operator-interject'], 'Operator·插话'); assert.match(code, /dao-entry--operator,\.dao-entry--operator-interject/); assert.equal(mod.components.ENTRY_LABELS['antigravity-reply'], 'AGY·正式回复'); assert.equal(mod.components.ENTRY_LABELS['antigravity-thinking'], 'AGY·思考'); assert.equal(mod.components.ENTRY_LABELS['antigravity-tool'], 'AGY·工具调用'); const agyRendered = mod.components.renderEntry({ kind: 'antigravity-reply', label: 'stale verbose label', text: 'Helium 回复', state: 'streaming' }, 0); assert.match(agyRendered[1].className, /dao-entry--antigravity-reply/); assert.equal(agyRendered[2][2], '[AGY·正式回复]'); const agyCanonical = mod.components.normalizeEntries({ entries: [{ kind: 'antigravity-info', label: 'Antigravity Advisor·信息', text: '模型 gemini-helium-medium' }] }, ''); assert.equal(agyCanonical[0].label, 'AGY·信息'); assert.match(code, /dao-tag\{flex:0 0 auto;min-width:116px;/); assert.equal(code.includes('视图=Codex'), false); assert.equal(code.includes('视图=Antigravity'), false); assert.match(code, /'状态=' \+ antigravityStatus/); assert.match(code, /'状态=' \+ advisorStatusLabel\(current.status\)/);
  const interjectionRendered = mod.components.renderEntry({ kind: 'operator-interject', label: 'Operator·插话', text: '插话正文' }, 0); assert.match(interjectionRendered[1].className, /dao-entry--operator-interject/); assert.equal(interjectionRendered[2][2], '[Operator·插话]'); assert.equal(interjectionRendered[3][2], '插话正文');
  assert.equal(mod.components.switchViewLabel('codex'), '切换到 Antigravity 终端'); assert.equal(mod.components.switchViewLabel('agy'), '切换到 Codex 终端'); assert.equal(mod.components.nextViewMode('codex'), 'agy'); assert.equal(mod.components.nextViewMode('agy'), 'codex');
  assert.equal(mod.components.agySessionFor(null), null); assert.equal(mod.components.agySessionFor({ session_id: 'session-A' }), null); const agyRecord = { session_id: 'antigravity-A', entries: [] }; assert.equal(mod.components.agySessionFor({ agy_session: agyRecord }), agyRecord);
  assert.equal(mod.components.activeAdvisorIdLabel('codex'), 'Codex Advisor 会话 ID'); assert.equal(mod.components.activeAdvisorIdLabel('agy'), 'Antigravity Advisor 会话 ID');
  assert.equal(typeof mod.components.canStopTurn, 'function'); assert.equal(mod.components.canStopTurn('codex', false, true, false), true); assert.equal(mod.components.canStopTurn('codex', true, true, false), false); assert.equal(mod.components.canStopTurn('agy', false, false, true), true); assert.equal(mod.components.canStopTurn('agy', false, true, false), false);
  assert.equal(mod.components.formatQuotaPercent({ remaining_percent: 86.91 }), '86.9%'); assert.equal(mod.components.formatQuotaPercent({ remaining_percent: null }), '—'); assert.equal(mod.components.formatQuotaPercent({ remaining_percent: NaN }), '—'); assert.equal(mod.components.quotaBarWidth({ remaining_percent: 25 }), '25%'); assert.equal(mod.components.quotaBarWidth({ remaining_percent: null }), '0%'); assert.equal(mod.components.quotaBarWidth({ remaining_percent: 120 }), '100%'); assert.match(mod.components.quotaProviderText({ status: 'ok', five_hour: { remaining_percent: 75 }, weekly: { remaining_percent: 100 } }), /5 小时 75%.*周 100%/); assert.match(mod.components.quotaProviderText({ status: 'unavailable' }), /5 小时 —.*周 —/); assert.match(code, /dao-quota-meter/); assert.match(code, /dao-quota-fill/); assert.match(code, /style: \{ width: quotaBarWidth\(bucket\) \}/); assert.match(code, /var quotaKey = isAgy \? 'agy' : 'codex'/); assert.match(code, /reply\.quota/); assert.match(code, /method: 'POST'/); assert.equal(code.includes('terminal-turn-ended'), false); assert.equal(code.includes('heartbeat'), false); assert.equal(code.includes('sendBeacon'), false); assert.equal(code.includes('leases='), false); assert.equal(code.includes('租约='), false); assert.match(code, /DISPLAY_API \+ '\?sessionId=' \+ encodeURIComponent\(sessionId\)/); assert.match(code, /credentials: 'same-origin', cache: 'no-store' \}\)\.then\(parseResponse\)/); assert.match(code, /quotaTimer = setInterval\(refreshQuota, 30000\)/); assert.match(code, /from本地会话回放|本地会话回放/); assert.match(code, /不会启动、保留或终止 Advisor CLI/); const us = mod.components.ipCheckPresentation({ ok: true, country: 'US', isUS: true, source: 'country.is' }); assert.equal(us.className, 'is-us'); assert.match(us.text, /美国/); const compliant = mod.components.ipCheckPresentation({ ok: true, country: 'US', isUS: true, source: 'country.is', cli_state: 'stopped', cli_running: false }); assert.equal(compliant.className, 'is-compliant'); assert.equal(compliant.text, 'IP 自检 · 合规 · CLI 未启动'); assert.match(compliant.title, /US.*未检测到已启动/); const runningIp = mod.components.ipCheckPresentation({ ok: true, country: 'US', isUS: true, cli_state: 'running', cli_running: true }); assert.equal(runningIp.className, 'is-us'); const unknownIp = mod.components.ipCheckPresentation({ ok: true, country: 'US', isUS: true, cli_state: 'unknown', cli_running: null }); assert.equal(unknownIp.className, 'is-us'); assert.match(unknownIp.title, /不判定为未启动/); const jpRunning = mod.components.ipCheckPresentation({ ok: true, country: 'JP', isUS: false, cli_state: 'running' }); assert.equal(jpRunning.className, 'is-not-us'); const jp = mod.components.ipCheckPresentation({ ok: true, country: 'JP', isUS: false, source: 'country.is' }); assert.equal(jp.className, 'is-not-us'); assert.match(jp.text, /非美国.*JP/); const pending = mod.components.ipCheckPresentation(null); assert.equal(pending.className, 'is-pending'); assert.equal(mod.components.ipCheckPresentation({ ok: false, error: 'offline' }).className, 'is-not-us'); assert.match(code, /\.dao-ip-check\.is-us\{color:#4ade80;border-color:/); assert.match(code, /\.dao-ip-check\.is-not-us\{color:#f87171;border-color:/); assert.match(code, /\.dao-ip-check\.is-compliant\{color:#60a5fa;border-color:rgba\(96,165,250,\.72\);background:rgba\(59,130,246,\.09\)\}/); const ipControlAt = code.indexOf("className: 'dao-ip-check ' + ipBadge.className, onClick: triggerIpCheck"); const switchControlAt = code.indexOf("className: 'dao-btn dao-btn-mode'", ipControlAt); assert.ok(ipControlAt > 0 && switchControlAt > ipControlAt); assert.match(code, /function triggerIpCheck\(\)/); assert.match(code, /action: 'refresh'.*empty IP check response/); assert.match(code, /cursor:pointer/); assert.match(code, /setInterval\(refreshIpCheck, 15000\)/);
  for (const x of effects) { try { if (typeof x.dispose === 'function') x.dispose(); } catch {} }
});

test('client quota: 30s timer forces POST refresh and stale display cache cannot overwrite fresh quota', async () => {
  const code = fs.readFileSync(fileURLToPath(new URL('../lib/client.js', import.meta.url)), 'utf8'); let loaded; new Function('window', code)({ __ModuleLoader__: { load(spec) { loaded = spec; } } });
  const states = []; const refs = []; const effects = []; const timers = new Map(); let stateI = 0; let refI = 0; let timerI = 0;
  const ReactStub = { Fragment: 'fragment', createElement(...args) { return args; }, useState(value) { const i = stateI++; if (!(i in states)) states[i] = value; return [states[i], next => { states[i] = next; }]; }, useRef(value) { const i = refI++; if (!(i in refs)) refs[i] = { current: value }; return refs[i]; }, useEffect(fn) { effects.push(fn); }, useLayoutEffect() {} };
  const mod = loaded.factory(id => { if (id === 'react') return ReactStub; throw new Error('unexpected module ' + id); }); const originalFetch = globalThis.fetch; const originalSetInterval = globalThis.setInterval; const originalClearInterval = globalThis.clearInterval;
  const calls = []; const displayPending = []; const quotaPending = []; const response = value => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
  const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
  const oldQuota = { ok: true, fetched_at: '2026-12-24T03:00:00.000Z', providers: { codex: { status: 'ok', five_hour: { remaining_percent: 61 }, weekly: { remaining_percent: 81 } }, agy: { status: 'ok' } } };
  const freshQuota = { ok: true, fetched_at: '2026-12-24T03:00:30.000Z', refreshed: true, providers: { codex: { status: 'ok', five_hour: { remaining_percent: 62 }, weekly: { remaining_percent: 82 } }, agy: { status: 'ok' } } };
  const newerQuota = { ok: true, fetched_at: '2026-12-24T03:01:00.000Z', refreshed: true, providers: { codex: { status: 'ok', five_hour: { remaining_percent: 63 }, weekly: { remaining_percent: 83 } }, agy: { status: 'ok' } } };
  const flush = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };
  try {
    globalThis.setInterval = (fn, ms) => { const id = ++timerI; timers.set(id, { fn, ms }); return id; }; globalThis.clearInterval = id => { timers.delete(id); };
    globalThis.fetch = (url, options = {}) => { calls.push({ url: String(url), options }); if (String(url).includes('/display')) { const d = deferred(); displayPending.push(d); return d.promise; } if (String(url).includes('/quota')) { const d = deferred(); quotaPending.push(d); return d.promise; } return Promise.resolve(response({ ok: true })); };
    const tree = mod.components.AdvisorRightPanel({ sessionId: 'quota-ui-session', useTabInfo: () => ({ tab: { id: 'tab-q', title: 'Advisor 终端' } }) }); assert.ok(tree); assert.equal(effects.length, 3);
    for (const effect of effects) effect();
    assert.deepEqual([...timers.values()].map(t => t.ms).sort((a, b) => a - b), [600, 15000, 30000]);
    assert.equal(displayPending.length, 1); assert.equal(quotaPending.length, 1); const post = calls.find(c => c.options.method === 'POST' && c.url.includes('/quota')); assert.ok(post); assert.equal(post.options.cache, 'no-store'); assert.equal(post.options.credentials, 'same-origin'); assert.deepEqual(JSON.parse(post.options.body), { action: 'refresh', reason: 'sidebar-poll' }); assert.equal(calls.some(c => c.url.includes('/quota') && (!c.options.method || c.options.method === 'GET')), false);
    displayPending[0].resolve(response({ source: 'local-session-journal', sessions: [], quota: oldQuota })); await flush(); assert.equal(states[2].fetched_at, oldQuota.fetched_at);
    const displayTimer = [...timers.values()].find(t => t.ms === 600); const quotaTimer = [...timers.values()].find(t => t.ms === 30000); displayTimer.fn(); await flush(); assert.equal(displayPending.length, 2); // second display response remains in flight while forced refresh completes
    quotaPending[0].resolve(response(freshQuota)); await flush(); assert.equal(states[2].fetched_at, freshQuota.fetched_at); assert.equal(states[2].providers.codex.five_hour.remaining_percent, 62);
    displayPending[1].resolve(response({ source: 'local-session-journal', sessions: [], quota: oldQuota })); await flush(); assert.equal(states[2].fetched_at, freshQuota.fetched_at); assert.equal(states[2].providers.codex.five_hour.remaining_percent, 62); // stale cached reply ignored
    quotaTimer.fn(); await flush(); assert.equal(quotaPending.length, 2); quotaPending[1].resolve(response(newerQuota)); await flush(); assert.equal(states[2].fetched_at, newerQuota.fetched_at); assert.equal(states[2].providers.codex.five_hour.remaining_percent, 63); // periodic tick really refreshes and updates UI state
    for (const poll of calls.filter(c => c.options.method === 'POST' && c.url.includes('/quota'))) assert.deepEqual(JSON.parse(poll.options.body), { action: 'refresh', reason: 'sidebar-poll' });
  } finally { globalThis.fetch = originalFetch; globalThis.setInterval = originalSetInterval; globalThis.clearInterval = originalClearInterval; }
});

test('service: fresh thread selects official model/effort and replaces persisted mapping', async () => {
  const dir = tmpDir(); const sid = 'session-fresh-model'; const store = new JsonSessionStore(dir); let service; let reloaded;
  try {
    assert.deepEqual(validateAdvisorArgs('codex_consult', { task_kind: 'advice', prompt: 'ping', model: 'gpt-5.6-luna', reasoning_effort: 'max', fresh: true }), { taskKind: 'advice', prompt: 'ping', requestId: undefined, model: 'gpt-5.6-luna', reasoningEffort: 'max', fresh: true });
    for (const bad of [{ model: 'gpt 5.6 bad' }, { model: '' }, { model: 56 }, { reasoning_effort: 'turbo' }, { fresh: 'yes' }, { fresh: 1 }]) assert.throws(() => validateAdvisorArgs('codex_consult', { task_kind: 'advice', prompt: 'ping', ...bad }), error => error.code === 'INVALID_ARGUMENTS');
    const defaultProfile = new CodexAppServerAdapter({}); assert.equal(path.basename(defaultProfile.config.codexHome), '.codex'); assert.equal(defaultProfile.config.reasoningEffort, 'xhigh');
    const oldService = new AdvisorService({ adapter: mockAppServer(dir), stateStore: store, leaseTtlMs: 1000 });
    const oldInvocation = oldService.consult(sid, { taskKind: 'advice', prompt: 'OLD_BACKEND' }); const oldResult = await oldService.wait(sid, oldInvocation.invocation_id, 5000); assert.equal(oldResult.status, 'succeeded'); const oldThread = oldResult.thread_id; assert.match(oldThread, /^[0-9a-f-]{36}$/); oldService.dispose();
    service = new AdvisorService({ adapter: mockAppServer(dir, { MOCK_EXPECT_MODEL: 'gpt-5.6-luna', MOCK_EXPECT_EFFORT: 'max', MOCK_APPSERVER_HOLD_MS: '30' }), stateStore: store, leaseTtlMs: 1000 });
    assert.equal(service.status(sid).logical.codex_thread_id, oldThread);
    const accepted = service.consult(sid, { taskKind: 'advice', prompt: '只回复 CODEX_56_LUNA_OK', model: 'gpt-5.6-luna', reasoningEffort: 'max', fresh: true });
    assert.equal(accepted.status, 'accepted'); assert.equal(accepted.thread_id, null); assert.equal(accepted.model, 'gpt-5.6-luna'); assert.equal(accepted.reasoning_effort, 'max');
    const finished = await service.wait(sid, accepted.invocation_id, 5000); assert.equal(finished.status, 'succeeded'); assert.notEqual(finished.thread_id, oldThread); assert.equal(finished.model, 'gpt-5.6-luna'); assert.equal(finished.reasoning_effort, 'max'); assert.ok(finished.final_output.includes(FIRST_TURN_PREFIX)); assert.ok(finished.final_output.includes('只回复 CODEX_56_LUNA_OK'));
    const mapped = service.status(sid).logical; assert.equal(mapped.codex_thread_id, finished.thread_id); assert.equal(mapped.codex_model, 'gpt-5.6-luna'); assert.equal(mapped.codex_reasoning_effort, 'max'); assert.equal(mapped.first_turn_injected, true); service.dispose(); service = undefined;
    reloaded = new AdvisorService({ adapter: mockAppServer(dir), stateStore: store }); const restored = reloaded.status(sid).logical; assert.equal(restored.codex_thread_id, finished.thread_id); assert.equal(restored.codex_model, 'gpt-5.6-luna'); assert.equal(restored.codex_reasoning_effort, 'max'); reloaded.dispose(); reloaded = undefined;
  } finally { try { service?.dispose(); } catch {} try { reloaded?.dispose(); } catch {} fs.rmSync(dir, { recursive: true, force: true }); }
});

test('quota: official window parsers keep remaining semantics and tolerate missing 5-hour data', () => {
  const codex = parseCodexRateLimits({ rateLimits: { primary: { usedPercent: 12.5, windowDurationMins: 300, resetsAt: 1798008726 }, secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: 1798595526 }, planType: 'plus' } }); assert.equal(codex.status, 'ok'); assert.equal(codex.plan, 'plus'); assert.equal(codex.five_hour.remaining_percent, 87.5); assert.equal(codex.weekly.remaining_percent, 60); assert.match(codex.five_hour.resets_at, /^2026-/);
  const advanced = parseCodexRateLimits({ rateLimits: { secondary: { usedPercent: 10, windowDurationMins: 10080, resetsAt: 1798595526 }, planType: 'plus' } }); assert.equal(advanced.status, 'ok'); assert.equal(advanced.five_hour.remaining_percent, null); assert.equal(advanced.weekly.remaining_percent, 90);
  const agy = parseAgyUsage(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.8691120147705078, reset_time: '2026-12-29T04:39:20Z' }] }] } } })); assert.equal(agy.status, 'ok'); assert.equal(agy.five_hour.remaining_percent, null); assert.equal(agy.weekly.remaining_percent, 86.9); assert.equal(agy.weekly.resets_at, '2026-12-29T04:39:20.000Z'); assert.equal(parseAgyUsage('not-json').status, 'unavailable');
});

test('quota: monitor persists atomically across instances, deduplicates turn triggers and coalesces terminal refreshes', async () => {
  const dir = tmpDir(); const file = path.join(dir, 'quota.json'); let currentTime = 1000; let codexCalls = 0; let agyCalls = 0;
  const queryCodex = async () => { codexCalls += 1; return { provider: 'codex', status: 'ok', plan: 'plus', five_hour: { remaining_percent: 70 + codexCalls, resets_at: '2026-12-23T07:00:00.000Z' }, weekly: { remaining_percent: 90, resets_at: '2026-12-30T00:00:00.000Z' }, fetched_at: new Date(currentTime).toISOString() }; };
  const queryAgy = async () => { agyCalls += 1; return { provider: 'agy', status: 'ok', plan: 'Gemini Models', five_hour: { remaining_percent: null, resets_at: null }, weekly: { remaining_percent: 87, resets_at: '2026-12-29T04:39:20.000Z' }, fetched_at: new Date(currentTime).toISOString() }; };
  const q = new QuotaMonitor({ queryCodex, queryAgy, stateFile: file, ttlMs: 30000, refreshCoalesceMs: 1500, now: () => currentTime });
  try {
    const first = await q.getSnapshot(false); assert.equal(first.providers.codex.five_hour.remaining_percent, 71); assert.equal(first.providers.agy.five_hour.remaining_percent, null); assert.equal(first.providers.agy.weekly.remaining_percent, 87); assert.equal(codexCalls, 1); assert.equal(agyCalls, 1);
    const disk1 = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(disk1.version, 1); assert.equal(disk1.revision, 1); assert.equal(disk1.value.providers.codex.weekly.remaining_percent, 90); assert.equal(fs.existsSync(file + '.tmp-' + process.pid), false);
    currentTime = 2500; await q.getSnapshot(false); assert.equal(codexCalls, 1);
    const joinedA = q.refresh({ triggerId: 'codex:inv-A' }); const joinedB = q.refresh({ triggerId: 'codex:inv-A' }); const [a, b] = await Promise.all([joinedA, joinedB]); assert.equal(codexCalls, 2); assert.equal(agyCalls, 2); assert.equal(a.providers.codex.five_hour.remaining_percent, 72); assert.equal(b.providers.codex.five_hour.remaining_percent, 72);
    const disk2 = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(disk2.revision, 2); assert.equal(disk2.value.providers.codex.five_hour.remaining_percent, 72);
    currentTime = 3000; await q.refresh({ client: true, reason: 'terminal-turn-ended' }); assert.equal(codexCalls, 2);
    currentTime = 5000; const afterCoalesce = await q.refresh({ client: true }); assert.equal(codexCalls, 3); assert.equal(afterCoalesce.providers.codex.five_hour.remaining_percent, 73);
    const secondInstance = new QuotaMonitor({ queryCodex, queryAgy, stateFile: file, now: () => currentTime }); assert.equal(secondInstance.getCachedSnapshot().providers.codex.five_hour.remaining_percent, 73); assert.equal(secondInstance.getCachedSnapshot().providers.agy.weekly.remaining_percent, 87); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).revision, 3);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('quota: GET/POST endpoint and both provider turn-end callbacks update the shared snapshot', async () => {
  const dir = tmpDir(); const events = []; let refreshes = 0; const store = new JsonSessionStore(dir); const quota = new QuotaMonitor({ stateFile: path.join(dir, 'quota.json'), refreshCoalesceMs: 0, queryCodex: async () => { refreshes += 1; return { provider: 'codex', status: 'ok', plan: 'plus', five_hour: { remaining_percent: 80, resets_at: null }, weekly: { remaining_percent: 90, resets_at: null }, fetched_at: new Date().toISOString() }; }, queryAgy: async () => ({ provider: 'agy', status: 'ok', plan: 'Gemini Models', five_hour: { remaining_percent: null, resets_at: null }, weekly: { remaining_percent: 87, resets_at: null }, fetched_at: new Date().toISOString() }) });
  const service = new AdvisorService({ adapter: mockAppServer(dir, { MOCK_APPSERVER_HOLD_MS: '30' }), antigravityAdapter: mockAntigravityAdapter(dir), stateStore: store, onTurnFinished: event => { events.push(event); void quota.refresh({ triggerId: event.provider + ':' + event.invocationId }); } });
  try {
    const started = service.consult('quota-session', { taskKind: 'advice', prompt: 'quota codex' }); const done = await service.wait('quota-session', started.invocation_id, 5000); assert.equal(done.status, 'succeeded'); await waitUntil(() => refreshes >= 1); assert.equal(events[0].provider, 'codex'); assert.equal(events[0].status, 'succeeded'); assert.equal(quota.getCachedSnapshot().providers.codex.five_hour.remaining_percent, 80);
    const agy = await service.antigravityConsult('quota-session', { prompt: 'quota agy' }, dir); assert.equal(agy.status, 'succeeded'); await waitUntil(() => refreshes >= 2); assert.ok(events.some(event => event.provider === 'agy' && event.status === 'succeeded'));
    const beforeApi = refreshes; const get = await (await handleQuotaRequest(new Request('http://localhost' + QUOTA_API), quota)).json(); assert.equal(get.ok, true); assert.equal(get.providers.agy.five_hour.remaining_percent, null); assert.equal(get.providers.agy.weekly.remaining_percent, 87); assert.equal(refreshes, beforeApi);
    const posted = await (await handleQuotaRequest(new Request('http://localhost' + QUOTA_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'refresh', reason: 'terminal-turn-ended' }) }), quota)).json(); assert.equal(posted.ok, true); assert.equal(posted.refreshed, true); assert.equal(refreshes, beforeApi + 1);
    const control = await (await handleControlRequest(new Request('http://localhost' + API_PREFIX + '/control?sessionId=quota-session'), service, quota)).json(); assert.equal(control.quota.providers.agy.weekly.remaining_percent, 87);
    const bad = await handleQuotaRequest(new Request('http://localhost' + QUOTA_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'delete' }) }), quota); assert.equal(bad.status, 400);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'quota.json'), 'utf8')).revision, 3);
  } finally { service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('ip check: official-style country fallback, cache, failures and route classify US versus non-US', async () => {
  const dir = tmpDir(); let now = 1000; let calls = 0; let mode = 'us'; const fetcher = async url => { calls += 1; if (mode === 'fallback' && url.includes('country.is')) throw new Error('primary offline'); const data = mode === 'us' ? { country: 'US' } : mode === 'fallback' ? { success: true, country_code: 'JP' } : { success: false }; if (mode === 'all-fail' && url.includes('country.is')) throw new Error('primary offline'); if (mode === 'all-fail' && url.includes('ipwho.is')) throw new Error('secondary offline'); return { ok: true, status: 200, json: async () => data }; };
  try {
    const monitor = new IpCheckMonitor({ fetchImpl: fetcher, now: () => now, ttlMs: 10000 });
    const us = await monitor.check(); assert.equal(us.ok, true); assert.equal(us.country, 'US'); assert.equal(us.isUS, true); assert.equal(us.source, 'country.is'); assert.equal(calls, 1); await monitor.check(); assert.equal(calls, 1); now += 10001; await monitor.check(); assert.equal(calls, 2);
    mode = 'fallback'; const jp = await monitor.check(true); assert.equal(jp.ok, true); assert.equal(jp.country, 'JP'); assert.equal(jp.isUS, false); assert.equal(jp.source, 'ipwho.is');
    mode = 'invalid'; const invalid = await monitor.check(true); assert.equal(invalid.ok, false); assert.equal(invalid.country, null); assert.equal(invalid.isUS, false); assert.match(invalid.error, /did not contain/);
    mode = 'all-fail'; const failed = await monitor.check(true); assert.equal(failed.ok, false); assert.match(failed.error, /primary offline.*secondary offline/);
    const okResp = await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API), { check: async () => ({ ok: true, country: 'US', isUS: true }) }); assert.equal((await okResp.json()).isUS, true); let forced = 0; const routeMonitor = { check: async force => { forced += 1; return { ok: true, country: 'US', isUS: true, force }; } }; const refreshed = await (await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'refresh' }) }), routeMonitor)).json(); assert.equal(refreshed.isUS, true); assert.equal(refreshed.refreshed, true); assert.equal(refreshed.force, true); assert.equal(forced, 1); const badResp = await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'delete' }) }), routeMonitor); assert.equal(badResp.status, 400); const methodResp = await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API, { method: 'DELETE' }), routeMonitor); assert.equal(methodResp.status, 405);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('network guard: verifies US node plus public US exit, switches when non-US, and fails closed when candidates cannot verify', async () => {
  assert.equal(isUsNodeName('🇺🇲 美国Z01 | IEPL | x1.5'), true); assert.equal(isUsNodeName('🇯🇵 日本东京 | IEPL'), false); assert.equal(isUsNodeName('US West'), true);
  let current = '🇯🇵 日本东京 | IEPL'; const selected = []; const all = [current, '🇺🇲 美国Z01 | IEPL | x1.5', '🇺🇲 美国Z02 | IEPL | x1.5']; const exitByNode = new Map(); let exitCountry = 'US';
  const controller = { getGroup: async () => ({ node: current, all }), select: async name => { selected.push(name); current = name; } };
  const ipCheck = { check: async () => { const country = exitByNode.get(current) || exitCountry; return { ok: true, country, isUS: country === 'US', source: 'mock', checked_at: new Date().toISOString() }; } };
  const guard = new NetworkGuard({ controller, ipCheck, settleMs: 0, verifyDelayMs: 0, verifyAttempts: 2, now: () => 1234 });
  const switched = await guard.ensureUS({ reason: 'codex' }); assert.equal(switched.ok, true); assert.equal(switched.switched, true); assert.equal(switched.node_before, '🇯🇵 日本东京 | IEPL'); assert.equal(switched.node_after, '🇺🇲 美国Z01 | IEPL | x1.5'); assert.equal(switched.exit_after.country, 'US'); assert.deepEqual(selected, ['🇺🇲 美国Z01 | IEPL | x1.5']); assert.equal(switched.checked_at, new Date(1234).toISOString());
  const already = await guard.ensureUS({ reason: 'antigravity' }); assert.equal(already.ok, true); assert.equal(already.switched, false); assert.deepEqual(selected, ['🇺🇲 美国Z01 | IEPL | x1.5']);
  selected.length = 0; const rotated = await guard.ensureUS({ reason: 'retry-after-cli-failure', rotate: true }); assert.equal(rotated.ok, true); assert.equal(rotated.switched, true); assert.equal(rotated.rotated, true); assert.equal(rotated.node_before, '🇺🇲 美国Z01 | IEPL | x1.5'); assert.equal(rotated.node_after, '🇺🇲 美国Z02 | IEPL | x1.5'); assert.deepEqual(selected, ['🇺🇲 美国Z02 | IEPL | x1.5']);
  current = '🇯🇵 日本东京 | IEPL'; selected.length = 0; exitByNode.set('🇺🇲 美国Z01 | IEPL | x1.5', 'JP'); exitByNode.set('🇺🇲 美国Z02 | IEPL | x1.5', 'US'); const second = await guard.ensureUS({ reason: 'fallback' }); assert.equal(second.ok, true); assert.equal(second.switched, true); assert.equal(second.node_after, '🇺🇲 美国Z02 | IEPL | x1.5'); assert.equal(second.attempts.length, 2); assert.equal(second.attempts[0].ok, false); assert.equal(second.attempts[1].ok, true); assert.deepEqual(selected, ['🇺🇲 美国Z01 | IEPL | x1.5', '🇺🇲 美国Z02 | IEPL | x1.5']);
  exitByNode.clear(); exitCountry = 'JP'; current = '🇯🇵 日本东京 | IEPL'; const failed = await guard.ensureUS({ reason: 'fail-closed' }); assert.equal(failed.ok, false); assert.match(failed.error, /Unable to confirm/); assert.equal(failed.node_after, '🇺🇲 美国Z02 | IEPL | x1.5');
  const noUs = new NetworkGuard({ controller: { getGroup: async () => ({ node: '🇯🇵 日本', all: ['🇯🇵 日本'] }), select: async () => { throw new Error('must not select'); } }, ipCheck: { check: async () => ({ ok: true, country: 'JP', isUS: false }) }, settleMs: 0, verifyDelayMs: 0 }); const none = await noUs.ensureUS({ reason: 'none' }); assert.equal(none.ok, false); assert.match(none.error, /no US node candidate/);
});

test('network guard: CLI consultations and quota CLI probes cannot start unless US preflight succeeds', async () => {
  const dir = tmpDir(); const events = []; let guardAllowed = true; let guardReason = null; const guard = { ensureUS: async ({ reason }) => { events.push('guard:' + reason); guardReason = reason; return guardAllowed ? { ok: true, switched: false } : { ok: false, error: 'not a US node' }; } };
  const fakeCodex = { config: {}, async runTurn({ onEvent }) { events.push('codex:start'); onEvent({ type: 'thread.started', thread_id: '11111111-1111-4111-8111-111111111111' }); onEvent({ type: 'item.completed', item: { type: 'agent_message', text: 'OK' } }); return { threadId: '11111111-1111-4111-8111-111111111111', output: 'OK', usage: null }; } };
  const fakeAgy = { config: { model: 'm', writingModel: 'm' }, async runTurn() { events.push('agy:start'); return { conversationId: '22222222-2222-4222-8222-222222222222', output: 'OK', model: 'm', usage: null }; } };
  let service = new AdvisorService({ adapter: fakeCodex, antigravityAdapter: fakeAgy, stateStore: new JsonSessionStore(dir), networkGuard: guard });
  try {
    const c = service.consult('guard-session', { taskKind: 'advice', prompt: 'ping' }); const cr = await service.wait('guard-session', c.invocation_id, 3000); assert.equal(cr.status, 'succeeded'); assert.equal(guardReason, 'codex'); assert.deepEqual(events.slice(0, 2), ['guard:codex', 'codex:start']);
    events.length = 0; const agy = await service.antigravityConsult('guard-session', { prompt: 'ping', taskKind: 'advice' }, dir); assert.equal(agy.status, 'succeeded'); assert.equal(guardReason, 'antigravity'); assert.deepEqual(events.slice(0, 2), ['guard:antigravity', 'agy:start']); service.dispose();
    events.length = 0; guardAllowed = false; service = new AdvisorService({ adapter: fakeCodex, antigravityAdapter: fakeAgy, stateStore: new JsonSessionStore(dir), networkGuard: guard }); const denied = service.consult('guard-denied', { taskKind: 'advice', prompt: 'must not start' }); const deniedResult = await service.wait('guard-denied', denied.invocation_id, 3000); assert.equal(deniedResult.status, 'failed'); assert.equal(deniedResult.error.code, 'NETWORK_GUARD_FAILED'); assert.deepEqual(events, ['guard:codex']); let agyError; try { await service.antigravityConsult('guard-denied', { prompt: 'must not start' }, dir); } catch (error) { agyError = error; } assert.equal(agyError.code, 'NETWORK_GUARD_FAILED'); assert.deepEqual(events, ['guard:codex', 'guard:antigravity']); service.dispose(); service = undefined;
    let queried = 0; let allowQuota = false; const quota = new QuotaMonitor({ queryCodex: async () => { queried += 1; return { provider: 'codex', status: 'ok', five_hour: { remaining_percent: 1 }, weekly: { remaining_percent: 1 } }; }, queryAgy: async () => { queried += 1; return { provider: 'agy', status: 'ok', five_hour: { remaining_percent: null }, weekly: { remaining_percent: 1 } }; }, ensureUS: async ({ reason }) => { assert.equal(reason, 'quota'); return allowQuota ? { ok: true } : { ok: false, error: 'no US exit' }; }, stateFile: path.join(dir, 'guard-quota.json') }); await assert.rejects(quota.getSnapshot(true), /US node preflight failed before quota CLI/); assert.equal(queried, 0); allowQuota = true; const snap = await quota.getSnapshot(true); assert.equal(snap.providers.codex.status, 'ok'); assert.equal(queried, 2);
  } finally { try { service?.dispose(); } catch {} fs.rmSync(dir, { recursive: true, force: true }); }
});

test('harness activity: recognizes apps and CLI harnesses, excludes services/helpers/DSH, and unions global advisor turns', async () => {
  assert.equal(harnessFamilyForImage('codex.exe'), 'codex'); assert.equal(harnessFamilyForImage('Codex.exe'), 'codex'); assert.equal(harnessFamilyForImage('codex-cli.exe'), 'codex'); assert.equal(harnessFamilyForImage('agy.exe'), 'antigravity'); assert.equal(harnessFamilyForImage('Antigravity.exe'), 'antigravity'); assert.equal(harnessFamilyForImage('Antigravity-cli.exe'), 'antigravity');
  for (const name of ['codex-windows-sandbox-service.exe', 'codex-code-mode-host.exe', 'codex-command-runner.exe', 'codex-windows-sandbox-setup.exe', 'agy-desktop-helper.exe', 'Uninstall Antigravity.exe', 'antigravity-updater.exe', 'dsh-launcher.exe', 'node.exe', 'chrome.exe']) assert.equal(harnessFamilyForImage(name), null, name);
  const rows = parseTasklistCsv('"codex-windows-sandbox-service.exe","10","Services","0","1,024 K"\r\n"Antigravity.exe","22","Console","1","90,000 K"\r\n"agy.exe","23","Console","1","12,340 K"\r\n"Codex.exe","24","Console","1","100,000 K"\r\n"Antigravity.exe","25","Console","1","8,000 K"\r\n"dsh-launcher.exe","30","Console","1","5,000 K"'); assert.equal(rows.length, 6);
  let now = 1000; let listCalls = 0; let processes = rows; const monitor = new HarnessActivityMonitor({ listProcesses: async () => { listCalls += 1; return { ok: true, processes }; }, now: () => now, ttlMs: 750 });
  const idle = await monitor.getStatus({ codex: 0, antigravity: 0, total: 0, active: false }); assert.equal(idle.ok, true); assert.equal(idle.active, true); assert.equal(idle.uncertain, false); assert.equal(idle.codex.processes, 1); assert.equal(idle.codex.cli_processes, 1); assert.deepEqual(idle.codex.images, ['codex.exe']); assert.equal(idle.antigravity.processes, 3); assert.equal(idle.antigravity.cli_processes, 1); assert.deepEqual(idle.antigravity.images, ['agy.exe', 'antigravity.exe']); assert.equal(listCalls, 1);
  now += 500; const cached = await monitor.getStatus({ codex: 0, antigravity: 0, total: 0, active: false }); assert.equal(cached.active, true); assert.equal(listCalls, 1);
  now += 500; processes = [{ image: 'Antigravity.exe', pid: 22 }]; const onlyApp = await monitor.getStatus({ codex: 0, antigravity: 0, total: 0, active: false }); assert.equal(listCalls, 2); assert.equal(onlyApp.active, true); assert.equal(onlyApp.codex.active, false); assert.equal(onlyApp.antigravity.active, true); assert.equal(onlyApp.antigravity.processes, 1); assert.equal(onlyApp.antigravity.cli_processes, 0);
  now += 1000; processes = []; const none = await monitor.getStatus({ codex: 0, antigravity: 0, total: 0, active: false }); assert.equal(none.active, false); assert.equal(none.codex.active, false); assert.equal(none.antigravity.active, false); assert.equal(none.codex.cli_processes, 0); assert.equal(none.antigravity.cli_processes, 0);
  now += 1000; const advisor = await monitor.getStatus({ codex: 0, antigravity: 1, total: 1, active: true }); assert.equal(advisor.active, true); assert.equal(advisor.codex.active, false); assert.equal(advisor.antigravity.active, true); assert.equal(advisor.antigravity.advisors, 1); assert.equal(advisor.antigravity.processes, 0); assert.equal(advisor.antigravity.cli_processes, 0);
  now += 1000; const broken = new HarnessActivityMonitor({ listProcesses: async () => { throw new Error('tasklist blocked'); }, now: () => now, ttlMs: 0 }); const uncertain = await broken.getStatus({ codex: 0, antigravity: 0, total: 1, active: false }); assert.equal(uncertain.ok, false); assert.equal(uncertain.uncertain, true); assert.equal(uncertain.active, true); assert.match(uncertain.error, /failed/i);
});

test('harness activity: service counts all running Codex and Antigravity invocations across sessions and returns them through the API', async () => {
  const service = { calls: 0, activeInvocationCounts() { this.calls += 1; return { codex: 2, antigravity: 1, total: 3, active: true }; } }; const activity = { seen: null, async getStatus(counts) { this.seen = counts; return { ok: true, active: counts.active, advisors: counts, codex: { processes: 0, advisors: counts.codex, active: counts.codex > 0 }, antigravity: { processes: 0, advisors: counts.antigravity, active: counts.antigravity > 0 }, checked_at: '2026-12-23T03:00:00.000Z' }; } };
  const response = await handleActivityRequest(new Request('http://localhost' + ACTIVITY_API), service, activity); assert.equal(response.status, 200); const body = await response.json(); assert.equal(body.ok, true); assert.equal(body.active, true); assert.equal(body.advisors.total, 3); assert.equal(body.codex.advisors, 2); assert.equal(body.antigravity.advisors, 1); assert.deepEqual(activity.seen, { codex: 2, antigravity: 1, total: 3, active: true }); assert.equal(service.calls, 1);
  const failing = { getStatus: async () => { throw new Error('unavailable'); } }; const fallback = await (await handleActivityRequest(new Request('http://localhost' + ACTIVITY_API), service, failing)).json(); assert.equal(fallback.ok, false); assert.equal(fallback.active, true); assert.equal(fallback.uncertain, true); assert.equal(fallback.advisors.total, 3); assert.equal((await handleActivityRequest(new Request('http://localhost' + ACTIVITY_API, { method: 'POST' }), service, activity)).status, 405);
});


test('session policy: every session defaults allowed, toggles persist atomically across instances and sessions stay independent', () => {
  const dir = tmpDir(); const file = path.join(dir, 'session-policy.json'); let now = 1700000000000; const store = new SessionPolicyStore(file, { now: () => now });
  try {
    assert.equal(store.isAllowedAdv('new-session'), true); const initial = store.get('new-session'); assert.equal(initial.allowAdv, true); assert.equal(initial.updatedAt, null);
    const off = store.setAllowAdv('session-A', false); assert.equal(off.ok, true); assert.equal(off.allowAdv, false); assert.equal(off.updatedAt, new Date(now).toISOString()); const disk = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(disk.version, 1); assert.equal(disk.sessions['session-A'].allowAdv, false); assert.equal(disk.updatedAt, new Date(now).toISOString());
    assert.equal(store.isAllowedAdv('session-A'), false); assert.equal(store.isAllowedAdv('session-B'), true); const reloaded = new SessionPolicyStore(file, { now: () => now }); assert.equal(reloaded.isAllowedAdv('session-A'), false); assert.equal(reloaded.isAllowedAdv('session-B'), true);
    now += 1000; const onB = reloaded.setAllowAdv('session-B', true); assert.equal(onB.allowAdv, true); const both = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(both.sessions['session-A'].allowAdv, false); assert.equal(both.sessions['session-B'].allowAdv, true); assert.equal(both.sessions['session-B'].updatedAt, new Date(now).toISOString()); assert.equal(store.isAllowedAdv('session-A'), false);
    now += 1000; store.setAllowAdv('session-A', true); assert.equal(new SessionPolicyStore(file).isAllowedAdv('session-A'), true); assert.equal(store.snapshot().sessions['session-B'].allowAdv, true);
    fs.writeFileSync(file, '{broken json', 'utf8'); assert.equal(reloaded.isAllowedAdv('session-A'), true); assert.throws(() => store.setAllowAdv('session-A', 'false'), /boolean/); assert.throws(() => store.setAllowAdv('', false), /session id/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('decoupling: streaming Codex journal is persisted while CLI runs; display endpoint reads disk only and never acquires leases or starts quota work', async () => {
  const dir = tmpDir(); const store = new JsonSessionStore(dir); let emit = null; let finish = null; const adapter = { runTurn({ onEvent }) { emit = onEvent; return new Promise(resolve => { finish = () => resolve({ threadId: '11111111-1111-4111-8111-111111111111', output: '流式最终答复', usage: { input_tokens: 10, output_tokens: 4 } }); }); } };
  const service = new AdvisorService({ adapter, stateStore: store, journalFlushMs: 15, maxTranscriptChars: 64000 }); const sid = 'session-journal-codex';
  try {
    const started = service.consult(sid, { taskKind: 'advice', prompt: '请回放流式日志 TOKEN=Journal77' }, 'C:/work'); assert.equal(started.status, 'accepted'); assert.equal(typeof emit, 'function');
    await waitUntil(() => { const s = store.load().sessions.find(x => x.sessionId === sid); return s && s.lastStatus === 'running' && s.currentInvocationId === started.invocation_id && s.entries?.some(e => e.kind === 'advisor-consult'); });
    emit({ type: 'thread.started', thread_id: '11111111-1111-4111-8111-111111111111' }); emit({ type: 'turn.started' }); emit({ type: 'item.started', item: { id: 'cmd-j', type: 'command_execution', command: 'Get-Date', status: 'in_progress' } }); emit({ type: 'item.started', item: { type: 'reasoning', text: 'HIDDEN_STREAM_REASONING' } }); emit({ type: 'item.completed', item: { id: 'cmd-j', type: 'command_execution', aggregated_output: '流式工具输出', exit_code: 0, status: 'completed' } });
    await waitUntil(() => { const s = store.load().sessions.find(x => x.sessionId === sid); return s && s.entries?.some(e => e.kind === 'codex-tool' && e.state === 'output'); });
    const diskMid = store.load().sessions.find(x => x.sessionId === sid); assert.equal(diskMid.lastStatus, 'running'); assert.equal(diskMid.currentInvocationId, started.invocation_id); assert.ok(diskMid.entries.some(e => e.kind === 'codex-tool' && /流式工具输出/.test(e.text))); assert.equal(JSON.stringify(diskMid).includes('HIDDEN_STREAM_REASONING'), false);
    const beforeLease = service.status(sid).terminal; let quotaReads = 0; const cachedQuota = { ok: true, fetched_at: '2026-12-23T04:00:00.000Z', providers: { codex: { status: 'ok', marker: 'cached-only' }, agy: { status: 'ok' } } }; const quotaStub = { getCachedSnapshot: () => { quotaReads += 1; return cachedQuota; }, refresh: async () => { throw new Error('display must not refresh quota CLI'); }, getSnapshot: async () => { throw new Error('display must not query CLI'); } };
    const response = await handleDisplayRequest(new Request('http://localhost' + DISPLAY_API + '?sessionId=' + encodeURIComponent(sid)), service, quotaStub); assert.equal(response.status, 200); const shown = await response.json(); assert.equal(shown.source, 'local-session-journal'); assert.equal(shown.sessions.length, 1); const live = shown.sessions[0]; assert.equal(live.session_id, sid); assert.equal(live.status, 'running'); assert.equal(live.current_invocation_id, started.invocation_id); assert.equal(live.thread_id, '11111111-1111-4111-8111-111111111111'); assert.ok(live.entries.some(e => e.kind === 'codex-tool' && /开始执行命令/.test(e.text))); assert.ok(live.entries.some(e => e.kind === 'codex-tool' && /流式工具输出/.test(e.text))); assert.equal('terminal' in live, false); assert.deepEqual(shown.quota, cachedQuota); assert.equal(quotaReads, 1); assert.deepEqual(service.status(sid).terminal, beforeLease); assert.equal(service.leases.snapshot(sid).leaseCount, 0); assert.equal(finish instanceof Function, true);
    finish(); const done = await service.wait(sid, started.invocation_id, 5000); assert.equal(done.status, 'succeeded'); assert.equal(done.final_output, '流式最终答复'); const finalDisk = store.load().sessions.find(x => x.sessionId === sid); assert.equal(finalDisk.lastStatus, 'idle'); assert.equal(finalDisk.currentInvocationId, null); assert.ok(finalDisk.entries.some(e => e.kind === 'codex-reply' && e.text === '流式最终答复')); const replay = service.displaySnapshot(sid); assert.equal(replay.sessions[0].status, 'idle'); assert.ok(replay.sessions[0].entries.some(e => e.text === '流式最终答复')); assert.equal((await handleDisplayRequest(new Request('http://localhost' + DISPLAY_API, { method: 'POST' }), service)).status, 405);
  } finally { service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('decoupling: Antigravity streaming deltas are incrementally written to the local journal before the CLI turn ends', async () => {
  const dir = tmpDir(); const store = new JsonSessionStore(dir); const codex = mockAdapter(dir); const agy = mockAntigravityAdapter(dir, { MOCK_AGY_DELAY_MS: '300' }); const service = new AdvisorService({ adapter: codex, antigravityAdapter: agy, stateStore: store, journalFlushMs: 15 }); const sid = 'session-journal-agy';
  try {
    const pending = service.antigravityConsult(sid, { prompt: 'AGY_STREAM_JOURNAL', taskKind: 'advice' }, dir);
    await waitUntil(() => { const raw = store.load().sessions.find(x => x.sessionId === sid); return raw?.antigravity?.running === true && raw.antigravity.entries?.some(e => e.kind === 'antigravity-reply' && e.state === 'streaming' && e.text.length > 0); }, 6000);
    const mid = store.load().sessions.find(x => x.sessionId === sid); assert.equal(mid.antigravity.running, true); assert.equal(mid.antigravity.status, 'running'); assert.ok(mid.antigravity.invocationId.startsWith('agy-')); const partial = mid.antigravity.entries.find(e => e.kind === 'antigravity-reply' && e.state === 'streaming').text; assert.ok(partial.length > 0); const midView = service.displaySnapshot(sid).sessions[0]; assert.equal(midView.agy_session.running, true); assert.equal(midView.agy_session.status, 'running'); assert.ok(midView.agy_session.entries.some(e => e.kind === 'antigravity-reply' && e.text.includes(partial)));
    const result = await pending; assert.equal(result.status, 'succeeded'); const final = store.load().sessions.find(x => x.sessionId === sid); assert.equal(final.antigravity.running, false); assert.equal(final.antigravity.status, 'idle'); assert.ok(final.antigravity.entries.some(e => e.kind === 'antigravity-reply' && e.state === 'done' && e.text === result.output.replace(/\r\n/g, '\n').trimEnd()));
  } finally { service.dispose(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('display transport: quota GET only peeks at cached snapshot; IP route reports blue-ready compliant idle vs running CLI', async () => {
  let refreshes = 0; const emptyQuota = { getCachedSnapshot: () => null, getSnapshot: async () => { refreshes += 1; return { ok: true }; }, refresh: async () => { refreshes += 1; return { ok: true }; } }; const absent = await (await handleQuotaRequest(new Request('http://localhost' + QUOTA_API), emptyQuota)).json(); assert.equal(absent.ok, false); assert.equal(absent.unavailable, true); assert.equal(refreshes, 0); const cached = { ok: true, fetched_at: '2026-12-23T04:00:00.000Z', providers: { codex: { status: 'ok', five_hour: { remaining_percent: 50 }, weekly: { remaining_percent: 60 } }, agy: { status: 'ok', five_hour: { remaining_percent: null }, weekly: { remaining_percent: 70 } } } }; const peek = await (await handleQuotaRequest(new Request('http://localhost' + QUOTA_API), { getCachedSnapshot: () => cached, getSnapshot: async () => { refreshes += 1; return cached; } })).json(); assert.deepEqual(peek, cached); assert.equal(refreshes, 0);
  const ip = { check: async force => ({ ok: true, country: 'US', isUS: true, source: 'country.is', checked_at: '2026-12-23T04:00:00.000Z', forced: force }) }; const counts = { codex: 0, antigravity: 0, total: 0, active: false }; const service = { activeInvocationCounts: () => counts }; let cli = { codex: 0, antigravity: 0 }; let uncertain = false; const activity = { getStatus: async () => ({ ok: !uncertain, uncertain, codex: { cli_processes: cli.codex, processes: cli.codex }, antigravity: { cli_processes: cli.antigravity, processes: cli.antigravity }, advisors: { total: counts.total } }) };
  const idleIp = await (await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API), ip, activity, service)).json(); assert.equal(idleIp.isUS, true); assert.equal(idleIp.cli_state, 'stopped'); assert.equal(idleIp.cli_running, false); assert.equal(idleIp.cli_processes.codex, 0);
  cli = { codex: 1, antigravity: 0 }; const runningIp = await (await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API), ip, activity, service)).json(); assert.equal(runningIp.cli_state, 'running'); assert.equal(runningIp.cli_running, true); assert.equal(runningIp.cli_processes.codex, 1);
  cli = { codex: 0, antigravity: 0 }; counts.antigravity = 1; counts.total = 1; counts.active = true; const advisorOnly = await (await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API), ip, activity, service)).json(); assert.equal(advisorOnly.cli_state, 'running'); counts.antigravity = 0; counts.total = 0; counts.active = false;
  uncertain = true; const unknown = await (await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API), ip, activity, service)).json(); assert.equal(unknown.cli_state, 'unknown'); assert.equal(unknown.cli_running, null);
  uncertain = false; const post = await (await handleIpCheckRequest(new Request('http://localhost' + IP_CHECK_API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'refresh' }) }), ip, activity, service)).json(); assert.equal(post.forced, true); assert.equal(post.refreshed, true); assert.equal(post.cli_state, 'stopped');
});

test('model fingerprint: guarded official lmfpd wrapper returns sanitized advisory report and explicit unscored failures', async () => {
  const mockFpd=fileURLToPath(new URL('./mock-fpd.mjs', import.meta.url)); const dir=tmpDir(); const calls=[]; const guard={ensureUS:async opts=>{calls.push(opts);return {ok:true};}}; const runner=new ModelFingerprintRunner({fpdEntry:mockFpd,codexExecutable:path.resolve('mock-codex.exe'),guard});
  try {
    const ok=await runner.run({model:'gpt-5.6-luna',reasoningEffort:'low',count:1,repeats:1,timeoutSeconds:30}); assert.equal(ok.ok,true); assert.equal(ok.advisory,true); assert.equal(ok.source,'https://lm.ikale.io'); assert.equal(ok.requested_model,'gpt-5.6-luna'); assert.equal(ok.report.schema,'fpd-detection-v1'); assert.equal(ok.report.scored_rounds,1); assert.equal(ok.report.request.transport,'codex-cli'); assert.deepEqual(ok.report.result.ranking,[{model:'gpt-5.6-luna',score:0.8},{model:'gpt-6-sol',score:0.2}]); const serialized=JSON.stringify(ok); for(const forbidden of ['RAW_SAMPLE_MUST_NOT_LEAK','RAW_MODEL_OUTPUT_MUST_NOT_LEAK','RAW_CHALLENGE_MUST_NOT_LEAK']) assert.equal(serialized.includes(forbidden),false); assert.equal(calls.length,1); assert.equal(calls[0].reason,'model-fingerprint'); assert.match(ok.caveats.join(' '),/不是能力测评或降智诊断/);
    const bad=await runner.run({model:'gpt-5.6-luna-bad',effort:'low',reasoningEffort:'low',timeoutSeconds:30}); assert.equal(bad.ok,false); assert.equal(bad.advisory,true); assert.equal(bad.error.code,'FINGERPRINT_UNSCORED'); assert.equal(bad.report.scored_rounds,0); assert.match(bad.report.rounds[0].samples[0].error,/Too few valid/); assert.equal(JSON.stringify(bad).includes('RAW_SAMPLE_MUST_NOT_LEAK'),false);
    const blockedRunner=new ModelFingerprintRunner({fpdEntry:mockFpd,codexExecutable:path.resolve('mock-codex.exe'),guard:{ensureUS:async()=>({ok:false,error:'not US'})}}); const blocked=await blockedRunner.run({}); assert.equal(blocked.ok,false); assert.equal(blocked.error.code,'NETWORK_GUARD_FAILED'); assert.equal(calls.length,2);
    const missing=await new ModelFingerprintRunner({fpdEntry:path.join(dir,'absent.js'),guard}).run({}); assert.equal(missing.ok,false); assert.equal(missing.error.code,'FINGERPRINT_RUNTIME_MISSING'); assert.equal(calls.length,2);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('codex executable: dynamically picks highest installed official app package, follows update/removal, never falls back to legacy clone or shim', async()=>{
  assert.equal(discoverOfficialCodexExecutable({platform:'linux',env:{}}),null); const dir=tmpDir(); const root=path.join(dir,'WindowsApps'); fs.mkdirSync(root,{recursive:true}); const make=name=>{const exe=path.join(root,name,'app','resources','codex.exe');fs.mkdirSync(path.dirname(exe),{recursive:true});fs.writeFileSync(exe,'official app-bundled placeholder');return exe;}; try{
    const p=path.join(dir,'LegacyClone','codex.exe'); fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,'stale');
    const old=make('OpenAI.Codex_26.1218.1000.0_x64__abc'); const mid=make('OpenAI.Codex_26.1218.2000.0_x64__abc'); assert.equal(discoverOfficialCodexExecutable({platform:'win32',env:{ProgramFiles:dir}}),mid);
    const latest=make('OpenAI.Codex_26.1219.3.1_x64__abc'); assert.equal(discoverOfficialCodexExecutable({platform:'win32',env:{ProgramFiles:dir}}),latest);
    fs.rmSync(path.dirname(path.dirname(path.dirname(latest))),{recursive:true,force:true}); assert.equal(discoverOfficialCodexExecutable({platform:'win32',env:{ProgramFiles:dir}}),mid);
    fs.rmSync(path.dirname(path.dirname(path.dirname(mid))),{recursive:true,force:true});fs.rmSync(path.dirname(path.dirname(path.dirname(old))),{recursive:true,force:true}); assert.equal(discoverOfficialCodexExecutable({platform:'win32',env:{ProgramFiles:dir}}),null);
    assert.equal(resolveCodexExecutable({codexExecutable:'explicit-exe'}),'explicit-exe'); assert.equal(resolveCodexExecutable({}),discoverOfficialCodexExecutable());
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});


test('turn lifecycle: per-session dual slots, main-turn reuse, idle/timeout cleanup, stale generation and reap failure', async()=>{
  const {TurnSlotSupervisor,LifecycleError}=await import('../lib/turn-lifecycle.js'); const live=new Map(); let next=0; const sup=new TurnSlotSupervisor({cleanupWaitMs:25,reap:async slot=>{await new Promise(r=>setTimeout(r,1)); const x=live.get(slot.runtimeId); if(x?.failReap)throw new Error('cannot kill'); live.delete(slot.runtimeId);}}); const spawn=(sid,provider,turn)=>{const rid=provider+':gen:'+(++next);live.set(rid,{sid,provider,turn,pid:9000+next});return rid;};
  const a=await sup.attach({sessionId:'s1',provider:'codex',turn:1,runtimeId:spawn('s1','codex',1),reap:async s=>{live.delete(s.runtimeId);}}); const b=await sup.attach({sessionId:'s1',provider:'antigravity',turn:1,runtimeId:spawn('s1','antigravity',1),reap:async s=>{live.delete(s.runtimeId);}}); assert.notEqual(a.runtimeId,b.runtimeId); assert.equal(await sup.attach({sessionId:'s1',provider:'codex',turn:1,runtimeId:a.runtimeId,reap:a.reap}),a); assert.equal(sup.snapshot().sessions[0].slots.length,2);
  sup.setBusy(a,true); let ended=sup.endTurn('s1',1,'completed'); assert.deepEqual(ended.started.sort(),['antigravity','codex']); await sup.waitForIdle('s1','antigravity'); assert.equal(sup.sessions.get('s1').slots.has('antigravity'),false); assert.equal(live.has(b.runtimeId),false); assert.equal(sup.sessions.get('s1').slots.get('codex').state,'DRAINING'); assert.equal(live.has(a.runtimeId),true); assert.equal(sup.endTurn('s1',1,'stale').accepted,false);
  const before=Date.now(); const s=sup.sessions.get('s1'); const p=sup.setBusy(a,false); assert.equal(s.slots.get('codex').cleanupRequestedAt!==null,true); await sup.waitForIdle('s1','codex'); assert.equal(Date.now()-before<20,true); assert.equal(live.size,0); assert.equal(s.slots.size,0);
  const c=await sup.attach({sessionId:'s1',provider:'codex',turn:2,runtimeId:spawn('s1','codex',2),reap:async s=>{live.delete(s.runtimeId);}}); sup.setBusy(c,true); const rid3=spawn('s1','codex',3); sup.endTurn('s1',2,'completed'); const nextAttach=sup.attach({sessionId:'s1',provider:'codex',turn:3,runtimeId:rid3,reap:async s=>{live.delete(s.runtimeId);}}); await Promise.resolve(); sup.setBusy(c,false); const d=await nextAttach; assert.equal(d.runtimeId,rid3); assert.equal(d.turn,3); assert.throws(()=>sup.setBusy(c,true),e=>e.code==='STALE_RUNTIME_EVENT');
  sup.setBusy(d,true); sup.endTurn('s1',3,'completed'); await sup.waitForIdle('s1','codex'); const badRid=spawn('s1','codex',4);live.get(badRid).failReap=true; const bad=await sup.attach({sessionId:'s1',provider:'codex',turn:4,runtimeId:badRid,reap:async s=>{if(live.get(s.runtimeId)?.failReap)throw new Error('cannot kill');}});sup.setBusy(bad,true);sup.endTurn('s1',4,'completed');const badResult=await sup.waitForIdle('s1','codex');assert.equal(badResult.ok,false);await assert.rejects(()=>sup.attach({sessionId:'s1',provider:'codex',turn:5,runtimeId:'new',reap:async()=>{}}),e=>e.code==='RUNTIME_REAP_FAILED');
  const other=await sup.attach({sessionId:'s2',provider:'codex',turn:1,runtimeId:spawn('s2','codex',1),reap:async s=>{live.delete(s.runtimeId);}}); assert.notEqual(other.sessionId,'s1'); sup.endTurn('s2',1,'completed'); await sup.waitForIdle('s2','codex');
});
