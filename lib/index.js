import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdvisorService } from './advisor-service.js';
import { CodexOfficialAdapter } from './codex-adapter.js';
import { CodexAppServerAdapter } from './codex-appserver-adapter.js';
import { AntigravityOfficialAdapter } from './antigravity-adapter.js';
import { registerAdvisorSkill } from './skill.js';
import { AdvisorError, FINITE_COMMANDS, TOOL_PARAMETERS, validateAdvisorArgs, validateLeaseRequest } from './contract.js';
import { JsonSessionStore } from './state-store.js';
import { QuotaMonitor } from './quota.js';
import { IpCheckMonitor } from './ip-check.js';
import { ClashController } from './clash-control.js';
import { HarnessActivityMonitor } from './harness-activity.js';
import { SessionPolicyStore } from './session-policy.js';
import { ModelFingerprintRunner } from './model-fingerprint.js';
import { TurnSlotSupervisor } from './turn-lifecycle.js';
import { SessionCliSlots } from './session-cli-slots.js';
import { OpeStandbyLedger } from './ope-standby-ledger.js';
import { OpeStandbyGate } from './ope-standby-gate.js';
import { registerAdvisorExitControl } from './exit-control.js';
import { SettingsStore } from './settings-store.js';
import { MultiLaneRuntime } from './lane-runtime.js';
import { ClaudeQuotaMonitor } from './claude-quota.js';
import { CliUpdater } from './cli-updater.js';
import { LANES, publicLane } from './lanes.js';
import { buildDisplayLanes } from './display-lanes.js';
import { bridgeLegacyToV2, createV2LegacyStore } from './legacy-bridge.js';

export const name = 'advisor-orchestrator';
export const inject = ['tools'];
export const API_PREFIX = '/api/dsh-advisor-orchestrator';
export const QUOTA_API = API_PREFIX + '/quota';
export const IP_CHECK_API = API_PREFIX + '/ip-check';
export const NETWORK_TARGET_API = API_PREFIX + '/network-target';
export const ACTIVITY_API = API_PREFIX + '/activity';
export const POLICY_API = API_PREFIX + '/session-policy';
export const DISPLAY_API = API_PREFIX + '/display';
export const CLI_SETTINGS_API = API_PREFIX + '/cli-settings';

export function createRuntime(config = {}) {
  const transport = config.codex?.transport ?? process.env.DSH_ADVISOR_CODEX_TRANSPORT ?? 'app-server';
  if (!['app-server', 'exec'].includes(transport)) throw new AdvisorError('INVALID_CONFIG', 'Codex transport must be app-server or exec');
  const adapter = config.adapter ?? (transport === 'exec' ? new CodexOfficialAdapter(config.codex ?? {}) : new CodexAppServerAdapter(config.codex ?? {}));
  const antigravityAdapter = config.antigravityAdapter !== undefined ? config.antigravityAdapter : new AntigravityOfficialAdapter(config.antigravity ?? {});
  const stateDir = config.stateDir === undefined ? path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'advisor-orchestrator') : config.stateDir;
  const stateStore = config.stateStore ?? new JsonSessionStore(stateDir);
  const ipCheck = config.ipCheck ?? new IpCheckMonitor(config.ipCheckOptions ?? {});
  const clash = config.clashController ?? new ClashController(config.clashOptions ?? {});
  const quota = config.quota ?? new QuotaMonitor({ codex: adapter.config ?? {}, antigravity: antigravityAdapter?.config ?? {}, stateFile: config.quotaStateFile ?? path.join(stateDir, 'quota.json'), ...(config.quotaOptions ?? {}) });
  // Automatic quota refresh occurs only when a successful CLI reply is actually returned into the calling DSH tool context.
  const onReplyDelivered = config.onReplyDelivered ?? (event => { try { if (service?.exitFrozen) return; const options = { reason: event.provider + '-reply-delivered', triggerId: 'reply:' + event.provider + ':' + event.invocationId, provider: event.provider === 'agy' ? 'agy' : 'codex' }; const pending = typeof quota.refreshProviders === 'function' ? quota.refreshProviders({ reason: options.reason, triggerId: options.triggerId, providers: [options.provider] }) : quota.refresh?.(options); Promise.resolve(pending).catch(() => {}); } catch {} });
  const onTurnFinished = config.onTurnFinished ?? null;
  const onCliLifecycleEnd = config.onCliLifecycleEnd ?? null;
  const turnTracker = config.turnTracker ?? { current: new Map() };
  const mainTurnFor = config.mainTurnFor ?? (sid => turnTracker.current.has(sid) ? turnTracker.current.get(sid) : null);
  let lifecycleSupervisor = null; let slots = config.slots ?? null;
  if (!slots && config.adapter === undefined && config.antigravityAdapter === undefined) {
    lifecycleSupervisor = config.lifecycleSupervisor ?? new TurnSlotSupervisor(config.lifecycleOptions ?? {});
    const createCodex = config.codexAdapterFactory ?? (() => transport === 'exec' ? new CodexOfficialAdapter(config.codex ?? {}) : new CodexAppServerAdapter(config.codex ?? {}, { autoReap: false }));
    const createAntigravity = config.antigravityAdapterFactory ?? (() => new AntigravityOfficialAdapter(config.antigravity ?? {}));
    slots = new SessionCliSlots({ supervisor: lifecycleSupervisor, createCodex, createAntigravity, onLifecycleEnd: onCliLifecycleEnd });
  }
  const service = new AdvisorService({ adapter, antigravityAdapter, stateStore, leaseTtlMs: config.leaseTtlMs, maxTranscriptChars: config.maxTranscriptChars, onTurnFinished, onReplyDelivered, slots, mainTurnFor });
  service.quota = quota;
  service.ipCheck = ipCheck;
  service.clash = clash;
  const activity = config.activity ?? new HarnessActivityMonitor(config.activityOptions ?? {});
  const sessionPolicy = config.sessionPolicy ?? new SessionPolicyStore(config.policyFile ?? (stateDir ? path.join(stateDir, 'session-policy.json') : null));
  service.sessionPolicy = sessionPolicy;
  const fingerprint = config.fingerprint ?? new ModelFingerprintRunner({ stateDir, ...(config.fingerprintOptions ?? {}) });
  service.fingerprint = fingerprint;
  const opeLedger = config.opeLedger ?? new OpeStandbyLedger();
  const opeGate = config.opeGate === null ? null : (config.opeGate ?? new OpeStandbyGate({ ledger: opeLedger, maxReminderSteers: config.maxReminderSteers, logger: config.logger ?? null, ...(config.opeGateOptions ?? {}) }));
  if (opeGate && typeof opeGate.onServiceLifecycle === 'function') service.subscribeLifecycle(event => opeGate.onServiceLifecycle(event));
  return { service, adapter, antigravityAdapter, stateStore, quota, ipCheck, clash, activity, sessionPolicy, fingerprint, turnTracker, lifecycleSupervisor, slots, opeLedger, opeGate };
}

export function sessionIdFromExec(exec) {
  const agent = exec?.agent;
  const id = agent?.session?.id ?? agent?.session?.header?.id ?? agent?.sessionId;
  if (typeof id !== 'string' || id.length === 0) throw new AdvisorError('NO_AGENT_SESSION', 'Advisor tools require the calling DSH Agent session');
  return id;
}

export function cwdFromExec(exec) {
  const agent = exec?.agent;
  const raw = agent?.session?.header?.cwd ?? agent?.session?.cwd ?? agent?.cwd ?? exec?.cwd;
  if (typeof raw !== 'string' || raw.trim().length === 0) return undefined;
  const trimmed = raw.trim();
  if (process.platform === 'win32') {
    const driveAbsolute = /^[A-Za-z]:[\\/]/.test(trimmed);
    const uncAbsolute = /^(\\\\|\/\/)[^\\/]+[\\/][^\\/]+/.test(trimmed);
    if (!driveAbsolute && !uncAbsolute) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session workspace cwd must be a fully qualified drive or UNC path');
  }
  if (!path.isAbsolute(trimmed)) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session workspace cwd must be an absolute path');
  if (/^[A-Za-z]:$/.test(trimmed) || trimmed === path.parse(trimmed).root) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session workspace cwd must not be a drive root');
  const resolved = path.resolve(trimmed);
  if (resolved === path.parse(resolved).root) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session workspace cwd must not resolve to a drive root');
  let stat; try { stat = fs.statSync(resolved); } catch { throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session workspace cwd does not exist'); }
  if (!stat.isDirectory()) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session workspace cwd is not a directory');
  return resolved;
}

function safeErrorMessage(error) { return String(error?.message || error || 'unknown error').replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 1200); }
function okResult(value) { return value; }
function errorResult(error) { return { ok: false, error: { code: error?.code || 'ADVISOR_ERROR', message: safeErrorMessage(error) }, ...(error?.persistError ? { persisted: false, persist_error: error.persistError } : {}) }; }

function formatResult(toolName, value) {
  if (!value || typeof value !== 'object') return `${toolName}：无结果`;
  if (value.ok === false && value.persist_error && value.status === 'succeeded') return `工具 ${toolName} 已收到可见回复，但持久化失败 [${value.persist_error.code || 'STATE_WRITE_FAILED'}]：${value.persist_error.message || 'unable to persist session state'}\n可见回复：\n${value.final_output || value.output || ''}`;
  if (value.ok === false) return `工具 ${toolName} 失败 [${value.error?.code || 'ERROR'}]：${value.error?.message || 'unknown error'}${value.persist_error ? `；持久化失败 [${value.persist_error.code || 'STATE_WRITE_FAILED'}]：${value.persist_error.message || 'unable to persist session state'}` : ''}`;
  if (toolName === 'codex_consult') return `Advisor 回合已受理。invocation_id=${value.invocation_id} session_id=${value.session_id} status=${value.status}。可使用 codex_wait 或 codex_get 读取可见最终回答。`;
  if ((toolName === 'codex_wait' || toolName === 'codex_get') && value.invocation_id) {
    if (value.status === 'running') return `Advisor 仍在运行。invocation_id=${value.invocation_id}。可调用 codex_wait 有界等待，或用 codex_get 再次检查。`;
    if (value.status === 'succeeded') return `Advisor 已完成（${value.command}）。invocation_id=${value.invocation_id} thread_id=${value.thread_id}\n可见最终回答：\n${value.final_output || ''}\n用量：${value.usage ? JSON.stringify(value.usage) : '不可用'}`;
    if (value.status === 'cancelled') return `Advisor 已取消。invocation_id=${value.invocation_id}`;
    if (value.status === 'failed') return `Advisor 本轮失败。invocation_id=${value.invocation_id} error=${value.error?.code || 'CODEX_FAILED'}：${value.error?.message || '未知错误'}`;
  }
  if (toolName === 'codex_interject' && value.ok === true) return `插话已接入运行中的 Codex Advisor 回合。invocation_id=${value.invocation_id} thread_id=${value.thread_id} turn_id=${value.turn_id ?? '未知'} status=${value.status}。官方 app-server turn/steer 已受理；后续可见回答仍归同一 invocation，可用 codex_wait 或 codex_get 获取。`;
  if (toolName === 'antigravity_consult') { if (value.ok === true && value.status === 'succeeded') return `Antigravity Advisor（${value.cli||'agy1'}${value.model? ' · '+value.model:''}）已完成。native_id=${value.native_id ?? value.conversation_id ?? '不可用'} invocation_id=${value.invocation_id}\n可见最终回答：\n${value.output || ''}\n用量：${value.usage ? JSON.stringify(value.usage) : '不可用'}`; const status = value.status || 'failed'; const detail = value.error ? ` error=${value.error.code || 'ERROR'}: ${value.error.message || 'unknown error'}` : ''; return `Antigravity Advisor（${value.cli||'agy1'}）${status === 'cancelled' ? '已取消' : (status === 'failed' ? '失败' : '未完成')}。invocation_id=${value.invocation_id || 'unknown'}${detail}`; }
  if (toolName === 'claude_consult') { if (value.ok === true && value.status === 'succeeded') return `Claude Advisor（${value.cli}）已完成。native_id=${value.native_id} invocation_id=${value.invocation_id}\n可见最终回答：\n${value.final_output || ''}\n用量：${value.usage ? JSON.stringify(value.usage) : '不可用'}`; const status = value.status || 'failed'; const detail = value.error ? ` error=${value.error.code || 'ERROR'}: ${value.error.message || 'unknown error'}` : ''; return `Claude Advisor（${value.cli}）${status === 'cancelled' ? '已取消' : (status === 'failed' ? '失败' : '未完成')}。invocation_id=${value.invocation_id || 'unknown'}${detail}`; }
  return JSON.stringify(value, null, 2);
}

const TOOL_META = {
  codex_consult: {
    description: 'Start a Codex Advisor consultation for this DSH session using a native persistent Codex thread. Only the fixed ASK/advice command is available: send planning or review text as data. Optional model and reasoning_effort select the official Codex model/effort; fresh=true creates a new native thread and replaces this DSH session mapping after the new thread starts. The external Codex CLI is self-driven; its native permissions belong to the Codex Harness. This tool never accepts shell commands, argv, env, cwd, or terminal input. Returns an invocation id; retrieve the visible answer with codex_wait/get.',
    run: (service, sid, args, cwd) => { if (args.cli === 'codex2') return requireMulti(service).codexConsult('codex2', sid, { ...args, cwd }); assertLaneReady(service, 'codex1'); return service.consult(sid, args, cwd); },
  },
  codex_continue: {
    description: 'Continue the same logical Codex Advisor conversation for this DSH session via the official CLI native-thread resume. Use after DS Operator investigates requested evidence. Only text data is accepted; no shell or terminal control.',
    run: (service, sid, args, cwd) => { if (args.cli === 'codex2') return requireMulti(service).codexConsult('codex2', sid, { ...args, cwd, fresh: false, requireExisting: true }); assertLaneReady(service, 'codex1'); return service.continueSession(sid, args, cwd); },
  },
  codex_wait: {
    description: 'Wait up to a bounded timeout for one Advisor invocation owned by this DSH session. Returns the final visible answer when completed, or running/timeout status. This reads results only and does not write to any terminal.',
    run: (service, sid, args) => service.multi?.has(sid, args.invocationId) ? service.multi.wait(sid, args.invocationId, args.timeoutMs) : service.wait(sid, args.invocationId, args.timeoutMs),
  },
  codex_get: {
    description: 'Read the status and final visible answer of one Advisor invocation owned by this DSH session. Does not expose hidden reasoning or credentials.',
    run: (service, sid, args) => service.multi?.has(sid, args.invocationId) ? service.multi.get(sid, args.invocationId) : service.get(sid, args.invocationId),
  },
  codex_cancel: {
    description: 'Cancel the running Advisor invocation owned by this DSH session. Uses the fixed Codex adapter cancellation path; it is not a raw signal or terminal control API.',
    run: (service, sid, args) => service.multi?.has(sid, args.invocationId) ? service.multi.cancel(sid, args.invocationId) : service.cancel(sid, args.invocationId),
  },
  codex_interject: {
    description: 'Interject Operator text into one currently running Codex Advisor invocation owned by this DSH session via the official Codex app-server turn/steer protocol. Unlike codex_continue (next turn), this adds a user message to the active turn so the next model round sees it; the same invocation continues and its last visible answer becomes the result. Requires the exact running invocation_id; rejects stale, completed, cancelled, foreign, or non-Codex targets. Text only: no shell, argv, env, cwd, or raw terminal input. Does not yet support Antigravity print-mode turns.',
    run: (service, sid, args) => service.interject(sid, args.invocationId, args.prompt, args.requestId),
  },
  codex_status: {
    description: 'Report this DSH session Advisor logical-thread status and dedicated terminal lifecycle state. Read-only; cannot address another DSH session or an Agent terminal.',
    run: (service, sid, args) => args.cli === 'codex2' ? codexLaneStatus(service, sid) : service.status(sid),
  },
  codex_history: {
    description: 'Read the visible output transcript cached for this DSH session Advisor conversation. This is display data, not hidden reasoning or model context input.',
    run: (service, sid, args) => args.cli === 'codex2' ? codexLaneHistory(service, sid, args.maxChars) : service.history(sid, args.maxChars),
  },
  codex_usage: {
    description: 'Read the official Codex event usage recorded for an invocation in this DSH session, or report unavailable. Never reads API credentials or fabricates accounting.',
    run: (service, sid, args) => args.cli === 'codex2' ? codexLaneUsage(service, sid, args.invocationId) : service.usage(sid, args.invocationId),
  },
  adv_model_fingerprint: {
    description: 'Third-party advisory model fingerprint through the official Dubias lmfpd CLI and lm.ikale.io reference bank. Runs official lmfpd --codex-cli --json using a fresh independent native Codex exec process; runs without any IP or node gate, then returns sanitized official scores/rankings or explicit invalid/unscored diagnostics. Defaults to low-cost gpt-5.6-luna at low effort, one sample, one round, no retries. Advisory only: fingerprint rankings do not measure general intelligence and cannot alone diagnose degradation; combine with visible behavior and evidence. Does not read API keys or store sampled outputs. Cost note: each sample is a real Codex request; Antigravity/Gemini is not sampled by this CLI transport.',
    run: (service, sid, args) => service.fingerprint.run(args),
  },
  adv_clash_nodes: {
    description: 'Agent-operated Clash selector view. Returns the currently selected node and all node names in the configured selector group. Read-only; never selects, rotates, verifies US policy, or changes egress automatically.',
    run: (service) => service.clashNodes(),
  },
  adv_clash_select: {
    description: 'Agent-operated Clash control: select exactly the node name given by the Operator agent from the current adv_clash_nodes list, then read back the selected value. Any listed node is allowed and the agent decides freely. Performs one explicit selection only; no IP gating, policy restriction, automatic retry, rotation, or fallback. Returns {ok,switched,node_before,node_after,all} or an error.',
    run: (service, sid, args) => service.clashSelect(args.node),
  },
  adv_ip_check: {
    description: 'Shared Operator manual read-only egress observation. Actively queries actual external IP attribution sources and returns {ok,country,isUS,services:{chatgpt,gemini,available,both_available,partial},available,source,checked_at,attributions}. Measures only: never blocks or switches a node. ok means attribution consensus was observed. service availability is classified from official ChatGPT/Gemini regional availability; red is reserved for regions where neither service is offered.',
    run: (service) => service.ipCheckNow(),
  },
  codex_quota: {
    description: 'Explicit Operator quota query for the official Codex ChatGPT account: refreshes official quota and returns separate five_hour and weekly objects with remaining_percent (higher means more remaining), resets_at and plan. Automatic background refresh happens only when a successful CLI reply enters the DSH context. Unavailable windows are null; never reads credentials or sends a model prompt.',
    run: (service) => service.quotaSnapshot('codex'),
  },
  antigravity_quota: {
    description: 'Explicit Operator quota query for the official Antigravity account: refreshes official quota and returns separate five_hour and weekly objects with remaining_percent (higher means more remaining), resets_at and plan. Automatic background refresh happens only when a successful CLI reply enters the DSH context. A missing window such as a 5-hour bucket is null; never reads credentials or sends a model prompt.',
    run: (service) => service.quotaSnapshot('agy'),
  },
  antigravity_consult: {
    description: 'Run one real Antigravity Advisor turn in the current DSH session via the official installed Antigravity CLI in stream-json print mode. For legacy agy1, task_kind selects CLI1-configured advice/writing defaults. For custom agy2, the plugin does not pin a model or writing model: task_kind is passed through and the Antigravity CLI/API chooses the available model. Continues the same DSH session Antigravity conversation when one exists, otherwise creates it. Streams visible text deltas into the Antigravity terminal view and returns the final visible answer plus official usage. Only prompt text and task_kind are accepted; the external Antigravity Harness owns its own native tool permissions. Never reads or stores credentials or hidden reasoning.',
    run: (service, sid, args, cwd) => { if (args.cli === 'agy2') return requireMulti(service).antigravityConsult('agy2', sid, { ...args, cwd }); assertLaneReady(service, 'agy1'); return service.antigravityConsult(sid, args, cwd); },
  },
  claude_consult: {
    description: 'Run Claude Code through the selected Claude Advisor lane. cli is required: cc1 uses the official Claude login environment; cc2 uses the isolated custom API3 configuration. Never falls back between lanes. Returns visible answer, separate DSH session_id, native_id, invocation_id and usage.',
    run: (service, sid, args, cwd) => requireMulti(service).consult(args.cli, sid, { ...args, cwd }),
  },
  claude_quota: {
    description: 'Refresh and return the official Claude Code quota provider for the cc1 login lane only. cc2 and other custom API lanes are never queried. Current unverified login may return unavailable/LOGIN_REQUIRED; the provider remains available and non-blocking.',
    run: async (service) => await service.claudeQuota.refresh(),
  },
  adv_lanes: {
    description: 'Read-only six-lane registry and per-lane readiness: cli, family, Advisor label, auth mode, enabled, status, quota capability, desiredRevision/appliedRevision/configApplyState. Never returns secrets or endpoints.',
    run: (service) => JSON.parse(JSON.stringify({ ok:true, host:service.settings.hostSummary(), ...(service.multiError?{multiError:{code:service.multiError.code||'LANE_RUNTIME_UNAVAILABLE',message:String(service.multiError.message||service.multiError).slice(0,300)}}:{}), lanes:service.multi?service.multi.lanes():simpleLanes(service) })),
  },
};

const ADVISOR_TOOL_NAMES = new Set(['codex_consult', 'claude_consult', 'codex_continue', 'codex_wait', 'codex_get', 'codex_cancel', 'codex_interject', 'codex_status', 'codex_history', 'codex_usage', 'antigravity_consult']);
function requireMulti(service){ if(service.multi) return service.multi; const e=service.multiError; throw new AdvisorError(e?.code||'LANE_RUNTIME_UNAVAILABLE', e?.message||'six-lane runtime is unavailable; check migration marker and settings'); }
const START_TOOL_NAMES = new Set(['codex_consult','codex_continue','antigravity_consult','claude_consult']);
function assertLaneReady(service, cli) { if (service?.multiError) throw new AdvisorError(service.multiError.code || 'LANE_RUNTIME_UNAVAILABLE', String(service.multiError.message || service.multiError).slice(0, 300)); const settings = service?.settings; if (!settings || typeof settings.enabled !== 'function') return; if (!settings.enabled(cli)) throw new AdvisorError('CLI_DISABLED', cli + ' is disabled or not configured'); const lane = settings.state?.lanes?.[cli]; if (lane && (lane.configApplyState !== 'applied' || lane.appliedRevision !== lane.desiredRevision)) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED', cli + ' configuration is not applied; save/apply settings and retry'); }
function simpleLanes(service){ const pub=service.settings.publicState(); return LANES.map(l=>({...publicLane(l),label:l.advisor,enabled:service.settings.enabled(l.id),status:pub.lanes[l.id].configApplyState==='applied'?(service.settings.enabled(l.id)?'ready':'disabled'):'stale',reason:pub.lanes[l.id].lastApplyError||null,has_quota:Boolean(l.quotaKey),capabilities:{quota:Boolean(l.quotaKey),stream:true,resume:true,interject:l.id==='codex1',sync:l.family!=='codex'},...pub.lanes[l.id]})); }
function codexLaneStatus(service,sid){ const rt=requireMulti(service);const s=rt.table.sessions.find(x=>x.sessionId===sid);const l=s?.lanes?.codex2||null;const inv=rt.active?.get?.('codex2')||null;const active=Boolean(inv&&inv.sid===sid&&inv.status==='running');return {ok:true,cli:'codex2',session_id:sid,logical:{native_id:(active?inv.nativeId:null)||l?.nativeId||null,status:active?'running':(l?.status||'idle'),model:l?.model||null,updated_at:l?.updatedAt||null,active}}; }
function codexLaneHistory(service,sid,maxChars){const rt=requireMulti(service);const s=rt.table.sessions.find(x=>x.sessionId===sid);const l=s?.lanes?.codex2;const text=l?.transcript||'';return {ok:true,cli:'codex2',session_id:sid,transcript:text.slice(-maxChars),total_chars:text.length};}
function codexLaneUsage(service,sid,id){const rt=requireMulti(service);if(id){const r=rt._owned(sid,id);if(!r||r.cli!=='codex2')throw new AdvisorError('INVOCATION_NOT_FOUND','codex2 invocation not found');return {ok:true,cli:'codex2',invocation_id:id,usage:r.usage??null,available:r.usage!==null};}let last=null;for(const r of rt._invocations?.values()||[])if(r.sid===sid&&r.cli==='codex2')last=r;return {ok:true,cli:'codex2',invocation_id:last?.invocationId??null,usage:last?.usage??null,available:last?.usage!=null};}
function registration(nameKey, service) {
  const meta = TOOL_META[nameKey];
  if (!meta) throw new AdvisorError('UNKNOWN_COMMAND', nameKey);
  return {
    name: nameKey, description: meta.description, parameters: TOOL_PARAMETERS[nameKey],
    output: { schema: { type: 'object' }, render: (_args, value) => [{ type: 'text', text: formatResult(nameKey, value) }] },
    async execute(args, exec) {
      try {
        if (service.exitFrozen) throw new AdvisorError('EXIT_FROZEN', 'application exit is frozen; new work is not admitted');
        const sid = sessionIdFromExec(exec); const parsed = validateAdvisorArgs(nameKey, args); const cwd = START_TOOL_NAMES.has(nameKey) ? cwdFromExec(exec) : undefined;
        if (ADVISOR_TOOL_NAMES.has(nameKey) && service.sessionPolicy && !service.sessionPolicy.isAllowedAdv(sid)) throw new AdvisorError('ADV_DISABLED', 'Advisor CLI is disabled for this DSH session by its persistent session switch');
        if (START_TOOL_NAMES.has(nameKey)) { if (service.cliUpdater?.snapshot?.().updating) throw new AdvisorError('UPDATE_BUSY', 'CLI update is in progress; retry after it finishes'); if (!cwd) throw new AdvisorError('WORKSPACE_UNAVAILABLE', 'calling DSH session has no workspace cwd; refusing to run Advisor in the Host process directory'); }
        return okResult(await meta.run(service, sid, parsed, cwd));
      }
      catch (error) { return errorResult(error); }
    },
  };
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

async function readJsonBody(request) {
  try {
    if (typeof request?.json === 'function') return await request.json();
    if (typeof request?.text === 'function') { const text = await request.text(); return text ? JSON.parse(text) : {}; }
  } catch {}
  return {};
}

export async function handleControlRequest(request, service, quota = null) {
  const method = String(request?.method || 'GET').toUpperCase();
  try {
    if (method === 'GET') {
      let sessionId;
      try { const u = new URL(String(request?.url || API_PREFIX + '/control'), 'http://localhost'); sessionId = u.searchParams.get('sessionId') || undefined; } catch {}
      return jsonResponse({ ...service.stateSnapshot(sessionId), ...(quota ? { quota: quota.getCachedSnapshot?.() ?? null } : {}) });
    }
    if (method !== 'POST') return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET and POST are supported' } }, 405);
    const body = await readJsonBody(request); const req = validateLeaseRequest(body);
    let result;
    if (req.action === 'release') result = service.releaseLease(req.sessionId, req.viewId);
    else if (req.action === 'cancel-current') {
      if (req.cli === 'codex1' || req.cli === 'agy1') result = service.cancelCurrent(req.sessionId, req.cli);
      else if (req.cli && (req.cli === 'codex2' || req.cli === 'agy2' || req.cli === 'cc1' || req.cli === 'cc2') && !service.multi) throw new AdvisorError('LANE_RUNTIME_UNAVAILABLE', 'six-lane runtime is unavailable; cannot cancel ' + req.cli);
      else if (req.cli && service.multi) {
        const active = service.multi.active;
        const inv = active && typeof active.get === 'function' ? active.get(req.cli) : null;
        if (inv && inv.sid === req.sessionId && inv.status === 'running') result = service.multi.cancel(req.sessionId, inv.invocationId);
        else result = { ok: true, status: 'idle' };
      } else result = service.cancelCurrent(req.sessionId);
    } else { service.acquireLease(req.sessionId, req.viewId); result = { ok: true, ...service.leases.snapshot(req.sessionId, service.now()) }; }
    return jsonResponse({ ...result, action: req.action, snapshot: service.stateSnapshot(), ...(quota ? { quota: quota.getCachedSnapshot?.() ?? null } : {}) });
  } catch (error) { return jsonResponse(errorResult(error), error instanceof AdvisorError ? 400 : 500); }
}

export async function handleDisplayRequest(request, service, quota = null) {
  const method = String(request?.method || 'GET').toUpperCase(); if (method !== 'GET') return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET is supported' } }, 405);
  try { let sessionId = undefined; try { sessionId = new URL(String(request?.url || DISPLAY_API), 'http://localhost').searchParams.get('sessionId') || undefined; } catch {} const snapshot = service.displaySnapshot(sessionId); const lanes = buildDisplayLanes({ snapshot, sessionId, multi: service.multi || null }); return jsonResponse({ ...snapshot, lanes: lanes.lanes, session_cwd: lanes.session_cwd, ...(quota ? { quota: quota.getCachedSnapshot?.() ?? null } : {}) }); } catch { return jsonResponse({ ok: false, error: { code: 'DISPLAY_UNAVAILABLE', message: 'Local session journal is unavailable' } }, 500); }
}

function readClaudeQuotaSnapshot(service) {
  const monitor = service && service.claudeQuota;
  if (!monitor) return null;
  try {
    if (typeof monitor.readPersistedSnapshot === 'function') return monitor.readPersistedSnapshot();
    if (typeof monitor.getCachedSnapshot === 'function') return monitor.getCachedSnapshot();
  } catch {}
  return null;
}
function mergeClaudeQuotaSnapshot(base, claude) {
  if (!claude) return base;
  const source = base && typeof base === 'object' && !Array.isArray(base) ? base : {};
  const providers = { ...(source.providers && typeof source.providers === 'object' ? source.providers : {}), 'claude-code': claude };
  return { ...source, ok: source.ok === false ? false : true, fetched_at: source.fetched_at || claude.fetched_at || null, providers };
}
export async function handleQuotaRequest(request, quota, service = null) {
  const method = String(request?.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET and manual-refresh POST are supported' } }, 405);
  try {
    if (method === 'POST') {
      if (service?.exitFrozen) return jsonResponse({ ok: false, error: { code: 'EXIT_FROZEN', message: 'application exit is frozen; manual quota refresh is not admitted' } }, 409);
      const body = await readJsonBody(request);
      const isManual = body && body.action === 'refresh' && body.reason === 'manual-refresh';
      const hoverProvider = body && body.action === 'refresh' && body.reason === 'hover-refresh' && (body.provider === 'codex' || body.provider === 'agy' || body.provider === 'claude-code') ? body.provider : null;
      if (!isManual && !hoverProvider) return jsonResponse({ ok: false, error: { code: 'INVALID_ARGUMENTS', message: 'Only the refresh symbol ({action:"refresh",reason:"manual-refresh"}) or an overdue hovered provider ({action:"refresh",reason:"hover-refresh",provider:"codex"|"agy"|"claude-code"}) may POST; automatic polling is disk-only' } }, 400);
      const legacyProviders = hoverProvider ? (hoverProvider === 'claude-code' ? [] : [hoverProvider]) : ['codex', 'agy'];
      let value = null; let legacyRefreshed = false;
      if (legacyProviders.length > 0) {
        const pending = typeof quota.refreshProviders === 'function' ? quota.refreshProviders({ reason: body.reason, providers: legacyProviders }) : quota.refresh({ reason: body.reason });
        value = await pending; legacyRefreshed = value?.not_due !== true;
      } else {
        const saved = typeof quota.readPersistedSnapshot === 'function' ? quota.readPersistedSnapshot() : (quota.getCachedSnapshot?.() ?? null);
        value = saved && typeof saved === 'object' ? saved : { ok: true, providers: {} };
      }
      let claudeRefreshed = false;
      if ((isManual || hoverProvider === 'claude-code') && service?.claudeQuota && typeof service.claudeQuota.refresh === 'function') {
        try { const claude = await service.claudeQuota.refresh(); if (claude) { value = mergeClaudeQuotaSnapshot(value, claude); claudeRefreshed = true; } } catch {}
      } else if (service?.claudeQuota) {
        const persisted = readClaudeQuotaSnapshot(service);
        if (persisted) value = mergeClaudeQuotaSnapshot(value, persisted);
      }
      const notDue = value?.not_due === true;
      return jsonResponse({ ...value, refreshed: legacyRefreshed || claudeRefreshed || !notDue, ...((!notDue || claudeRefreshed) ? { refresh_reason: body.reason } : {}), ...(claudeRefreshed ? { claude_refreshed: true } : {}) });
    }
    const saved = typeof quota.readPersistedSnapshot === 'function' ? quota.readPersistedSnapshot() : (quota.getCachedSnapshot?.() ?? null);
    const claude = readClaudeQuotaSnapshot(service);
    const merged = saved ? mergeClaudeQuotaSnapshot(saved, claude) : (claude ? mergeClaudeQuotaSnapshot({ ok: true, providers: {} }, claude) : null);
    return jsonResponse(merged ?? { ok: false, unavailable: true, error: { code: 'QUOTA_UNAVAILABLE', message: 'No persisted quota snapshot yet; it is written only after a successful CLI reply enters DSH context, an explicit Operator quota query, or manual refresh' } });
  } catch { return jsonResponse({ ok: false, error: { code: 'QUOTA_UNAVAILABLE', message: 'Quota snapshot is unavailable' } }, 500); }
}
async function ipResultWithCliState(result, force, activity, service) {
  if (!activity || typeof activity.getStatus !== 'function') return { ...result, ...(force ? { refreshed: true } : {}) };
  let cliState = 'unknown'; let codexCli = 0; let antigravityCli = 0; let advisors = 0;
  try { const status = await activity.getStatus(service?.activeInvocationCounts?.() ?? {}, service?.quota?.getActiveProbePids?.() ?? []); if (status && status.ok === true && status.uncertain !== true) { codexCli = Number(status.codex?.cli_processes) || 0; antigravityCli = Number(status.antigravity?.cli_processes) || 0; advisors = Number(status.advisors?.total) || 0; cliState = codexCli + antigravityCli + advisors > 0 ? 'running' : 'stopped'; } } catch {}
  return { ...result, ...(force ? { refreshed: true } : {}), cli_state: cliState, cli_running: cliState === 'running' ? true : (cliState === 'stopped' ? false : null), cli_processes: { codex: codexCli, antigravity: antigravityCli, advisors } };
}

export async function handleIpCheckRequest(request, ipCheck, activity = null, service = null) {
  const method = String(request?.method || 'GET').toUpperCase(); if (method !== 'GET' && method !== 'POST') return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET and POST are supported' } }, 405);
  try { if (method === 'POST') { const body = await readJsonBody(request); if (body.action !== 'refresh') return jsonResponse({ ok: false, error: { code: 'INVALID_ARGUMENTS', message: 'Only refresh is supported' } }, 400); return jsonResponse(await ipResultWithCliState(await ipCheck.check(true), true, activity, service)); } return jsonResponse(await ipResultWithCliState(await ipCheck.check(false), false, activity, service)); } catch { return jsonResponse({ ok: false, country: null, isUS: false, error: 'IP check failed' }, 500); }
}

export async function handleNetworkTargetRequest(request, settings) {
  const method = String(request?.method || 'GET').toUpperCase(); if (method !== 'GET') return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET is supported' } }, 405);
  try {
    let cli = null; try { cli = new URL(String(request?.url || NETWORK_TARGET_API), 'http://localhost').searchParams.get('cli') || null; } catch {}
    if (!['codex2', 'agy2', 'cc2'].includes(cli)) throw new AdvisorError('INVALID_ARGUMENTS', 'cli must be codex2, agy2 or cc2');
    const target = typeof settings?.networkTarget === 'function' ? settings.networkTarget(cli) : null;
    return jsonResponse({ ok: true, cli, target });
  } catch (error) { return jsonResponse(errorResult(error), error instanceof AdvisorError ? 400 : 500); }
}

export async function handleActivityRequest(request, service, activity) {
  const method = String(request?.method || 'GET').toUpperCase();
  if (method !== 'GET') return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET is supported' } }, 405);
  let sessionId = null; try { sessionId = new URL(String(request?.url || ACTIVITY_API), 'http://localhost').searchParams.get('sessionId') || null; } catch {}
  const policy = service?.sessionPolicy ?? null; const allowAdv = sessionId && policy ? policy.isAllowedAdv(sessionId) : null;
  try { return jsonResponse({ ...(await activity.getStatus(service.activeInvocationCounts(), service?.quota?.getActiveProbePids?.() ?? [])), ...(sessionId ? { sessionId, allowAdv } : {}) }); } catch { return jsonResponse({ ok: false, active: true, uncertain: true, error: 'Harness activity detection failed', advisors: service.activeInvocationCounts(), ...(sessionId ? { sessionId, allowAdv } : {}), checked_at: new Date().toISOString() }, 200); }
}

export async function handleSessionPolicyRequest(request, policy) {
  const method = String(request?.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') return jsonResponse({ ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET and POST are supported' } }, 405);
  try {
    let sessionId; let allowAdv;
    if (method === 'GET') { sessionId = new URL(String(request?.url || POLICY_API), 'http://localhost').searchParams.get('sessionId'); if (!sessionId) throw new AdvisorError('INVALID_ARGUMENTS', 'sessionId is required'); return jsonResponse({ ok: true, ...policy.get(sessionId) }); }
    const body = await readJsonBody(request); if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['sessionId', 'allowAdv'].includes(key))) throw new AdvisorError('INVALID_ARGUMENTS', 'Only sessionId and allowAdv are accepted'); sessionId = body.sessionId; allowAdv = body.allowAdv; if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 512) throw new AdvisorError('INVALID_ARGUMENTS', 'sessionId must be a non-empty string'); if (typeof allowAdv !== 'boolean') throw new AdvisorError('INVALID_ARGUMENTS', 'allowAdv must be a boolean'); return jsonResponse({ ok: true, ...policy.setAllowAdv(sessionId, allowAdv) });
  } catch (error) { return jsonResponse(errorResult(error), error instanceof AdvisorError ? 400 : 500); }
}

function settingsPayload(state, service = null) {
  const payload = { ok:true, ...state };
  if (service?.multi && typeof service.multi.lanes === 'function') {
    const runtimeLanes = service.multi.lanes();
    payload.runtime_lanes = runtimeLanes;
    if (payload.lanes && typeof payload.lanes === 'object' && !Array.isArray(payload.lanes)) {
      for (const lane of runtimeLanes) { const id = lane?.cli; if (id && payload.lanes[id]) payload.lanes[id] = { ...payload.lanes[id], runtime_state: lane.status ?? null, runtime_reason: lane.reason ?? null, runtime_enabled: lane.enabled ?? null }; }
    }
  }
  if (service?.cliUpdater && typeof service.cliUpdater.snapshot === 'function') payload.updates = service.cliUpdater.snapshot();
  return payload;
}
export async function handleCliSettingsRequest(request, settings, service = null) {
  const method=String(request?.method||'GET').toUpperCase();
  try {
    if(method==='GET') return jsonResponse(settingsPayload(settings.publicState(), service));
    if(method!=='POST') return jsonResponse({ok:false,error:{code:'METHOD_NOT_ALLOWED',message:'Only GET and POST are supported'}},405);
    const body=await readJsonBody(request); if(!body||typeof body!=='object'||Array.isArray(body))throw new AdvisorError('INVALID_ARGUMENTS','request body must be an object'); const action=body.action;
    let state;
    if(action==='set-login-enabled'){ if(Object.keys(body).some(k=>!['action','cli','enabled'].includes(k)))throw new AdvisorError('INVALID_ARGUMENTS','unsupported field'); state=settings.setLoginEnabled(body.cli,body.enabled); }
    else if(action==='save-api'){ const {action:_a,cli:cli,...input}=body; state=settings.saveApi(cli,input); }
    else if(action==='save-api-and-apply'){ const {action:_a,cli:cli,...input}=body; state=settings.saveApi(cli,input,{requireApply:true}); }
    else if(action==='clear-api-provider'||action==='clear-api-key'){ if(Object.keys(body).some(k=>!['action','cli'].includes(k)))throw new AdvisorError('INVALID_ARGUMENTS','unsupported field'); state=settings.clearApiProvider(body.cli); }
    else if(action==='apply'){ if(Object.keys(body).some(k=>!['action','cli','expectedRevision'].includes(k)))throw new AdvisorError('INVALID_ARGUMENTS','unsupported field'); state=settings.apply(body.cli,body.expectedRevision); }
    else if(action==='check-cli-updates'){ if(Object.keys(body).some(k=>k!=='action'))throw new AdvisorError('INVALID_ARGUMENTS','unsupported field'); if(!service?.cliUpdater)throw new AdvisorError('CLI_UPDATER_UNAVAILABLE','CLI update checker is not available'); await service.cliUpdater.check({trigger:'manual'}); state=settings.publicState(); }
    else if(action==='update-clis'){ if(Object.keys(body).some(k=>k!=='action'))throw new AdvisorError('INVALID_ARGUMENTS','unsupported field'); if(!service?.cliUpdater)throw new AdvisorError('CLI_UPDATER_UNAVAILABLE','CLI update checker is not available'); const active=service.multi?.activeCounts?.()??{}; if(Object.values(active).some(n=>n>0))throw new AdvisorError('UPDATE_BUSY','a CLI invocation is running; retry update after it finishes'); await service.cliUpdater.update(); state=settings.publicState(); }
    else throw new AdvisorError('INVALID_ARGUMENTS','unsupported settings action');
    return jsonResponse(settingsPayload(state, service));
  } catch(error){ const status=error instanceof AdvisorError ? (error.code==='REVISION_CONFLICT'?409:400) : (error?.code==='UPDATE_BUSY'?409:500); return jsonResponse(errorResult(error),status); }
}

export function apply(ctx, config = {}) {
  const settings = config.settingsStore ?? new SettingsStore({ pluginDir: config.pluginDir, dshHome: config.dshHome ?? process.env.DSH_HOME ?? null, profile: config.profile ?? process.env.DSH_PROFILE ?? 'web' });
  const defaultStateDir = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'advisor-orchestrator');
  const runtimeStateDir = config.stateDir === undefined ? defaultStateDir : config.stateDir;
  const stateDir = config.multiStateDir ?? (runtimeStateDir || defaultStateDir);
  let multi = null, multiError = null;
  if (!config.disableMultiLane) { try { multi = config.multiLaneRuntime ?? new MultiLaneRuntime({ settings, stateDir, adapterFactory: config.laneAdapterFactory ?? null, legacyStatus: config.legacyStatus ?? null }); } catch (error) { multiError = error; } }
  const v2Exists = fs.existsSync(path.join(stateDir, 'sessions.v2.json'));
  const v1Exists = fs.existsSync(path.join(stateDir, 'sessions.json'));
  let stateStore;
  if (multi) stateStore = createV2LegacyStore({ multi });
  else if (v2Exists || (!config.disableMultiLane && v1Exists)) {
    if (!multiError) multiError = Object.assign(new Error('six-lane runtime is unavailable'), { code: 'LANE_RUNTIME_UNAVAILABLE' });
    stateStore = { load() { return { version: 1, savedAt: 0, sessions: [] }; }, save() {} };
  }
  const runtime = createRuntime({ ...config, ...(stateStore ? { stateStore } : {}) });
  const service = runtime.service;
  service.settings = settings; service.multi = multi; service.multiError = multiError;
  if (multi) {
    multi.onLifecycle = (event) => { try { service._emitLifecycle?.(event); } catch {} };
    multi.mainTurnFor = (sid) => { try { return service.mainTurnFor?.(sid) ?? null; } catch { return null; } };
  }
  service.cliUpdater = config.cliUpdater === null ? null : (config.cliUpdater ?? new CliUpdater({ pluginDir: settings.pluginDir, hasActiveInvocations: () => { try { const legacy = service.activeInvocationCounts?.(); const counts = [legacy?.codex, legacy?.antigravity].map(Number).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0); const multiCounts = service.multi?.activeCounts?.() ?? {}; return counts > 0 || Object.values(multiCounts).some(n => n > 0); } catch { return true; } }, ...(config.cliUpdaterOptions ?? {}) }));
  if (service.cliUpdater && config.enableStartupUpdateCheck !== false) service.cliUpdater.scheduleStartupCheck();
  service.claudeQuota = config.claudeQuota ?? new ClaudeQuotaMonitor({ stateFile: path.join(stateDir, 'quota-claude-code.json') });
  if (multi) multi.claudeQuota = service.claudeQuota;
  const gate = runtime.opeGate;
  if (gate && typeof gate.attachHost === 'function') {
    const safeGet = name => { try { return typeof ctx.get === 'function' ? ctx.get(name) : undefined; } catch { return undefined; } };
    gate.attachHost({ getJobs: () => safeGet('jobs'), getSubagents: () => safeGet('subagents'), getActivity: sid => typeof ctx.waterfall === 'function' ? ctx.waterfall('workspace/session-activity', { sessionId: sid }, () => Promise.resolve([])) : Promise.resolve([]) });
  }
  const assistantText = message => Array.isArray(message?.content) ? message.content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n') : '';
  if (typeof ctx.on === 'function' && runtime.turnTracker) {
    ctx.effect(() => ctx.on('session/event', (session, event) => {
      const sid = session?.id; if (typeof sid !== 'string' || !event || typeof event !== 'object') return;
      if (event.type === 'turn/start' && Number.isInteger(event.data?.turn)) { runtime.turnTracker.current.set(sid, event.data.turn); gate?.noteTurnStart(sid, event.data.turn); return; }
      if (event.type === 'assistant/message') { gate?.noteAssistantMessage(sid, { turn: event.data?.turn ?? null, text: assistantText(event.data?.message), interrupted: event.data?.interrupted === true }); gate?.wake(sid, 'assistant-message'); return; }
      if (event.type === 'turn/end' && Number.isInteger(event.data?.turn)) {
        const turn = event.data.turn; if (runtime.turnTracker.current.get(sid) === turn) runtime.turnTracker.current.delete(sid);
        const rawReason = event.data?.reason; const reason = typeof rawReason === 'string' ? rawReason : (rawReason?.kind ?? rawReason?.type ?? 'completed');
        try { service.endMainTurn(sid, turn, reason); } catch {}
        gate?.noteTurnEnded(sid, turn, reason);
      }
    }), 'advisor-orchestrator: main-turn CLI lifecycle boundary');
  }
  if (gate && typeof ctx.on === 'function') {
    ctx.effect(() => {
      const disposers = [];
      disposers.push(ctx.on('agent/turn-stopping', payload => gate.onTurnStopping(payload)));
      for (const name of ['agent/inbox/inserted', 'agent/inbox/claimed', 'agent/inbox/discarded', 'agent/status', 'agent/disposed']) disposers.push(ctx.on(name, payload => { const sid = payload?.agent?.session?.id ?? payload?.agent?.id; if (typeof sid === 'string') gate.wake(sid, name); }));
      try { const jobs = typeof ctx.get === 'function' ? ctx.get('jobs') : null; if (jobs?.events?.subscribe) disposers.push(jobs.events.subscribe({ owners: 'all' }, event => { const owner = event?.job?.owner ?? event?.owner; if (typeof owner === 'string') gate.wake(owner, 'job:' + String(event?.type || '')); })); } catch {}
      return () => { for (const dispose of disposers) { try { if (typeof dispose === 'function') dispose(); } catch {} } };
    }, 'advisor-orchestrator: OPE standby gate and native wakeups');
  }
  let unregisterExitControl = null;
  if (!config.disableExitControl) {
    const control = {
      freeze(frozen) { service.exitFrozen = Boolean(frozen); try { multi?.freeze?.(Boolean(frozen)); } catch {} return { ok: true }; },
      inventory() { const handles = runtime.slots?.snapshot?.().handles ?? []; const rows = handles.filter(handle => Number.isInteger(handle.pid) && handle.pid > 0).map(handle => ({ pid: handle.pid, purpose: 'advisor-' + handle.provider + '-cli', provider: handle.provider, sessionId: handle.sessionId, runtimeId: handle.runtimeId, busyCount: handle.busyCount })); for (const r of multi?.active?.values?.() || []) { if (r && r.status === 'running') rows.push({ pid: Number.isInteger(r.adapter?.childPid) && r.adapter.childPid > 0 ? r.adapter.childPid : null, purpose: 'advisor-' + r.cli + '-cli', provider: r.family, sessionId: r.sid, runtimeId: r.invocationId, busyCount: 1 }); } return rows; },
      async cancelAndReap(reason = 'graceful-exit') { service.exitFrozen = true; try { multi?.freeze?.(true); } catch {} try { gate?.dispose?.(); } catch {} const legacy = await service.shutdownForExit(reason); const multiResult = multi && typeof multi.shutdownForExit === 'function' ? await multi.shutdownForExit(reason) : { ok: true, errors: [] }; const errors = [...(legacy?.errors || []).map(String), ...(multiResult?.errors || []).map(String)]; return { ok: legacy?.ok !== false && multiResult?.ok !== false && errors.length === 0, errors, legacy, multi: multiResult }; },
    };
    unregisterExitControl = registerAdvisorExitControl(control); service.exitControl = control;
  }
  const timer = setInterval(() => service.sweep(), 1000); if (typeof timer.unref === 'function') timer.unref();
  ctx.effect(() => {
    const disposers = [];
    for (const toolName of Object.keys(TOOL_META)) disposers.push(ctx.tools.register(registration(toolName, service)));
    return () => { clearInterval(timer); try { gate?.dispose?.(); } catch {} try { unregisterExitControl?.(); } catch {} service.dispose(); try { service.multi?.dispose?.(); } catch {} for (const dispose of disposers) { try { if (typeof dispose === 'function') dispose(); } catch {} } };
  }, 'advisor-orchestrator: finite Advisor tools');
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (scope) => {
      scope.effect(() => scope.connection.fetch.register({
        path: API_PREFIX + '/control', methods: ['GET', 'POST'], requestBody: 'buffered',
        fetch: async (request) => await handleControlRequest(request, service, runtime.quota),
      }), 'advisor-orchestrator: state and lease routes');
      scope.effect(() => scope.connection.fetch.register({
        path: QUOTA_API, methods: ['GET', 'POST'], requestBody: 'buffered',
        fetch: async (request) => await handleQuotaRequest(request, runtime.quota, runtime.service),
      }), 'advisor-orchestrator: persisted quota reads and explicit manual refresh');
      scope.effect(() => scope.connection.fetch.register({
        path: IP_CHECK_API, methods: ['GET', 'POST'], requestBody: 'buffered',
        fetch: async (request) => await handleIpCheckRequest(request, runtime.ipCheck, runtime.activity, runtime.service),
      }), 'advisor-orchestrator: public egress IP country self-check');
      scope.effect(() => scope.connection.fetch.register({
        path: ACTIVITY_API, methods: ['GET'], requestBody: 'buffered',
        fetch: async (request) => await handleActivityRequest(request, runtime.service, runtime.activity),
      }), 'advisor-orchestrator: global app and CLI harness activity indicator');
      scope.effect(() => scope.connection.fetch.register({
        path: POLICY_API, methods: ['GET', 'POST'], requestBody: 'buffered',
        fetch: async (request) => await handleSessionPolicyRequest(request, runtime.sessionPolicy),
      }), 'advisor-orchestrator: persistent per-session Advisor permission switch');
      scope.effect(() => scope.connection.fetch.register({
        path: DISPLAY_API, methods: ['GET'], requestBody: 'buffered',
        fetch: async (request) => await handleDisplayRequest(request, runtime.service, runtime.quota),
      }), 'advisor-orchestrator: read-only display rebuilt from local session journal');
      scope.effect(() => scope.connection.fetch.register({ path: CLI_SETTINGS_API, methods: ['GET', 'POST'], requestBody: 'buffered', fetch: async (request) => await handleCliSettingsRequest(request, settings, service) }), 'advisor-orchestrator: six-lane CLI settings and apply');
      scope.effect(() => scope.connection.fetch.register({
        path: NETWORK_TARGET_API, methods: ['GET'], requestBody: 'buffered',
        fetch: async (request) => await handleNetworkTargetRequest(request, settings),
      }), 'advisor-orchestrator: current provider origin for browser network probe');
    });
    ctx.inject(['skills'], (scope) => {
      scope.effect(() => registerAdvisorSkill(scope), name + ': bundled formal Advisor skill');
    });
  }
  return { service, adapter: runtime.adapter, antigravityAdapter: runtime.antigravityAdapter, quota: runtime.quota, ipCheck: runtime.ipCheck, clash: runtime.clash, activity: runtime.activity, sessionPolicy: runtime.sessionPolicy, fingerprint: runtime.fingerprint, lifecycleSupervisor: runtime.lifecycleSupervisor, slots: runtime.slots, turnTracker: runtime.turnTracker, opeLedger: runtime.opeLedger, opeGate: runtime.opeGate, dispose: () => { clearInterval(timer); try { gate?.dispose?.(); } catch {} try { unregisterExitControl?.(); } catch {} service.dispose(); try { multi?.dispose?.(); } catch {} } };
}
