import { LANE_BY_ID } from './lanes.js';

export class AdvisorError extends Error {
  constructor(code, message) { super(message); this.name = 'AdvisorError'; this.code = code; }
}

export const TASK_KINDS = Object.freeze(['advice']);
export const MAX_PROMPT_CHARS = 200000;
export const MAX_WAIT_MS = 120000;
export const FINITE_COMMANDS = Object.freeze({
  codex_consult: 'ASK',
  codex_continue: 'CONTINUE',
  codex_wait: 'WAIT',
  codex_get: 'GET',
  codex_cancel: 'CANCEL',
  codex_interject: 'INTERJECT',
  codex_status: 'STATUS',
  codex_history: 'HISTORY',
  codex_usage: 'USAGE',
  antigravity_consult: 'ANTIGRAVITY_CONSULT',
  codex_quota: 'QUOTA',
  antigravity_quota: 'QUOTA',
  adv_ip_check: 'IP_CHECK',
  adv_clash_nodes: 'CLASH_NODES',
  adv_clash_select: 'CLASH_SELECT',
  adv_model_fingerprint: 'MODEL_FINGERPRINT',
  claude_consult: 'CLAUDE_CONSULT',
  claude_quota: 'QUOTA',
  adv_lanes: 'ADV_LANES',
});
export const MAX_ANTIGRAVITY_PROMPT_CHARS = 24000;

const INVOCATION_ID = /^inv-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
export const CODEX_REASONING_EFFORTS = Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function keysOnly(args, allowed) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new AdvisorError('INVALID_ARGUMENTS', 'arguments must be an object');
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw new AdvisorError('INVALID_ARGUMENTS', `unsupported argument: ${key}`);
  }
}

function textValue(value, field) {
  if (typeof value !== 'string') throw new AdvisorError('INVALID_ARGUMENTS', `${field} must be a string`);
  if (value.length === 0 || value.trim().length === 0) throw new AdvisorError('INVALID_ARGUMENTS', `${field} must not be empty`);
  if (value.length > MAX_PROMPT_CHARS) throw new AdvisorError('INVALID_ARGUMENTS', `${field} is too long`);
  if (CONTROL_CHARS.test(value)) throw new AdvisorError('INVALID_ARGUMENTS', `${field} contains disallowed control characters`);
  return value;
}

function invocationId(value) {
  if (typeof value !== 'string' || !INVOCATION_ID.test(value)) throw new AdvisorError('INVALID_ARGUMENTS', 'invocation_id is invalid');
  return value;
}

function integerRange(value, field, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    throw new AdvisorError('INVALID_ARGUMENTS', `${field} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function optionalCli(args, allowed, fallback) { if (args.cli === undefined) return fallback; if (typeof args.cli !== 'string' || !allowed.includes(args.cli)) throw new AdvisorError('INVALID_ARGUMENTS', 'cli must be one of ' + allowed.join(', ')); return args.cli; }
export function validateAdvisorArgs(toolName, argsInput) {
  const args = argsInput === undefined ? {} : argsInput;
  switch (toolName) {
    case 'codex_consult': {
      keysOnly(args, ['cli', 'task_kind', 'prompt', 'request_id', 'model', 'reasoning_effort', 'fresh']);
      const cli = optionalCli(args, ['codex1','codex2']);
      if (!TASK_KINDS.includes(args.task_kind)) throw new AdvisorError('INVALID_TASK_KIND', 'task_kind must be advice');
      const prompt = textValue(args.prompt, 'prompt');
      let requestId;
      if (args.request_id !== undefined) {
        if (typeof args.request_id !== 'string' || !REQUEST_ID.test(args.request_id)) throw new AdvisorError('INVALID_ARGUMENTS', 'request_id is invalid');
        requestId = args.request_id;
      }
      if (args.model !== undefined && (typeof args.model !== 'string' || !MODEL_ID.test(args.model))) throw new AdvisorError('INVALID_ARGUMENTS', 'model must be an official Codex model id');
      if (args.reasoning_effort !== undefined && !CODEX_REASONING_EFFORTS.includes(args.reasoning_effort)) throw new AdvisorError('INVALID_ARGUMENTS', 'reasoning_effort is not supported');
      if (args.fresh !== undefined && typeof args.fresh !== 'boolean') throw new AdvisorError('INVALID_ARGUMENTS', 'fresh must be a boolean');
      return { ...(cli ? { cli } : {}), taskKind: args.task_kind, prompt, requestId, ...(args.model !== undefined ? { model: args.model } : {}), ...(args.reasoning_effort !== undefined ? { reasoningEffort: args.reasoning_effort } : {}), ...(args.fresh === true ? { fresh: true } : {}) };
    }
    case 'codex_continue': {
      keysOnly(args, ['cli', 'prompt', 'request_id']);
      const cli = optionalCli(args, ['codex1','codex2']);
      const prompt = textValue(args.prompt, 'prompt');
      let requestId;
      if (args.request_id !== undefined) {
        if (typeof args.request_id !== 'string' || !REQUEST_ID.test(args.request_id)) throw new AdvisorError('INVALID_ARGUMENTS', 'request_id is invalid');
        requestId = args.request_id;
      }
      return { ...(cli ? { cli } : {}), prompt, requestId };
    }
    case 'codex_interject': {
      keysOnly(args, ['invocation_id', 'prompt', 'request_id']);
      const prompt = textValue(args.prompt, 'prompt');
      let requestId;
      if (args.request_id !== undefined) {
        if (typeof args.request_id !== 'string' || !REQUEST_ID.test(args.request_id)) throw new AdvisorError('INVALID_ARGUMENTS', 'request_id is invalid');
        requestId = args.request_id;
      }
      return { invocationId: invocationId(args.invocation_id), prompt, requestId };
    }
    case 'codex_wait': {
      keysOnly(args, ['invocation_id', 'timeout_ms']);
      return { invocationId: invocationId(args.invocation_id), timeoutMs: args.timeout_ms === undefined ? 30000 : integerRange(args.timeout_ms, 'timeout_ms', 0, MAX_WAIT_MS) };
    }
    case 'codex_get':
    case 'codex_cancel': {
      keysOnly(args, ['invocation_id']);
      return { invocationId: invocationId(args.invocation_id) };
    }
    case 'codex_status': {
      keysOnly(args, ['cli']);
      const cli = optionalCli(args, ['codex1','codex2']);
      return cli ? { cli } : {};
    }
    case 'codex_history': {
      keysOnly(args, ['cli', 'max_chars']);
      const cli = optionalCli(args, ['codex1','codex2']);
      return { ...(cli ? { cli } : {}), maxChars: args.max_chars === undefined ? 24000 : integerRange(args.max_chars, 'max_chars', 256, 64000) };
    }
    case 'codex_usage': {
      keysOnly(args, ['cli', 'invocation_id']);
      const cli = optionalCli(args, ['codex1','codex2']);
      return { ...(cli ? { cli } : {}), ...(args.invocation_id === undefined ? {} : { invocationId: invocationId(args.invocation_id) }) };
    }
    case 'adv_model_fingerprint': {
      keysOnly(args, ['model', 'reasoning_effort', 'count', 'repeats', 'timeout_seconds']);
      const out = {};
      if (args.model !== undefined) { if (typeof args.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(args.model)) throw new AdvisorError('INVALID_ARGUMENTS', 'model must be an official model id'); out.model = args.model; }
      if (args.reasoning_effort !== undefined) { if (!['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(args.reasoning_effort)) throw new AdvisorError('INVALID_ARGUMENTS', 'reasoning_effort is not supported'); out.reasoningEffort = args.reasoning_effort; }
      if (args.count !== undefined) { if (!Number.isInteger(args.count) || args.count < 1 || args.count > 3) throw new AdvisorError('INVALID_ARGUMENTS', 'count must be an integer 1..3'); out.count = args.count; }
      if (args.repeats !== undefined) { if (!Number.isInteger(args.repeats) || args.repeats < 1 || args.repeats > 3) throw new AdvisorError('INVALID_ARGUMENTS', 'repeats must be an integer 1..3'); out.repeats = args.repeats; }
      if (args.timeout_seconds !== undefined) { if (!Number.isInteger(args.timeout_seconds) || args.timeout_seconds < 30 || args.timeout_seconds > 180) throw new AdvisorError('INVALID_ARGUMENTS', 'timeout_seconds must be an integer 30..180'); out.timeoutSeconds = args.timeout_seconds; }
      return out;
    }
    case 'adv_ip_check':
    case 'adv_clash_nodes': {
      keysOnly(args, []);
      return {};
    }
    case 'adv_clash_select': {
      keysOnly(args, ['node']);
      if (typeof args.node !== 'string' || args.node.trim().length === 0 || args.node.length > 512 || CONTROL_CHARS.test(args.node)) throw new AdvisorError('INVALID_ARGUMENTS', 'node must be a non-empty Clash selector node name (max 512 chars, no control characters)');
      return { node: args.node };
    }
    case 'codex_quota':
    case 'claude_quota':
    case 'adv_lanes':
    case 'antigravity_quota': {
      keysOnly(args, []);
      return {};
    }
    case 'claude_consult': {
      keysOnly(args, ['cli', 'prompt', 'task_kind', 'request_id']);
      if (typeof args.cli !== 'string' || !['cc1','cc2'].includes(args.cli)) throw new AdvisorError('INVALID_ARGUMENTS', 'cli is required for claude_consult and must be cc1 or cc2');
      const prompt = textValue(args.prompt, 'prompt');
      const taskKind = args.task_kind ?? 'advice';
      if (!['advice','writing'].includes(taskKind)) throw new AdvisorError('INVALID_TASK_KIND', 'task_kind must be advice or writing');
      if (args.request_id !== undefined && (typeof args.request_id !== 'string' || !REQUEST_ID.test(args.request_id))) throw new AdvisorError('INVALID_ARGUMENTS', 'request_id is invalid');
      return { cli: args.cli, prompt, taskKind, ...(args.request_id === undefined ? {} : { requestId: args.request_id }) };
    }
    case 'antigravity_consult': {
      keysOnly(args, ['cli', 'prompt', 'request_id', 'task_kind']);
      const cli = optionalCli(args, ['agy1','agy2']);
      const prompt = textValue(args.prompt, 'prompt');
      const taskKind = args.task_kind ?? 'advice';
      if (!['advice', 'writing'].includes(taskKind)) throw new AdvisorError('INVALID_TASK_KIND', 'task_kind must be advice or writing');
      if (prompt.length > MAX_ANTIGRAVITY_PROMPT_CHARS) throw new AdvisorError('INVALID_ARGUMENTS', `prompt exceeds the Antigravity print-mode limit of ${MAX_ANTIGRAVITY_PROMPT_CHARS} characters`);
      let requestId;
      if (args.request_id !== undefined) {
        if (typeof args.request_id !== 'string' || !REQUEST_ID.test(args.request_id)) throw new AdvisorError('INVALID_ARGUMENTS', 'request_id is invalid');
        requestId = args.request_id;
      }
      return { ...(cli ? { cli } : {}), prompt, requestId, taskKind };
    }
    default: throw new AdvisorError('UNKNOWN_COMMAND', `unknown Advisor tool: ${toolName}`);
  }
}

const promptParam = { type: 'string', description: 'Text sent to the external Codex Advisor as message data. It is never interpreted as a shell command.' };
const cliParam = (values, description) => ({ type: 'string', enum: [...values], description });
const antigravityPromptParam = { type: 'string', description: 'Text sent to the official Antigravity Advisor CLI as message data; it is never interpreted as a shell command.' };

export const TOOL_PARAMETERS = Object.freeze({
  codex_consult: { cli: cliParam(['codex1','codex2'], 'Optional Codex lane. Defaults to codex1 for legacy callers; pass codex2 explicitly for the custom API1 lane. Never silently falls back.'), task_kind: { type: 'string', enum: ['advice'], required: true, description: 'Fixed task profile. The current Codex-first MVP supports advice (planning/review) only.' }, prompt: { ...promptParam, required: true }, request_id: { type: 'string', description: 'Optional idempotency-agnostic caller tag; letters, digits, dot, underscore, colon, hyphen.' }, model: { type: 'string', description: 'Optional official Codex model id (for example gpt-5.6-luna). Omit to use the mapped session model or official CLI default. Text data only; never argv.' }, reasoning_effort: { type: 'string', enum: [...CODEX_REASONING_EFFORTS], description: 'Optional official Codex reasoning effort for the new or resumed mapped thread.' }, fresh: { type: 'boolean', description: 'When true, start a new native Codex thread and replace this DSH session native mapping after the new thread starts. Combined with model to select the new backend model.' } },
  codex_continue: { cli: cliParam(['codex1','codex2'], 'Optional Codex lane. Defaults to codex1; use codex2 explicitly to continue the custom API1 lane.'), prompt: { ...promptParam, required: true }, request_id: { type: 'string', description: 'Optional caller tag.' } },
  codex_wait: { invocation_id: { type: 'string', required: true, description: 'Invocation returned by codex_consult or codex_continue.' }, timeout_ms: { type: 'number', description: 'Bounded wait in milliseconds (0..120000, default 30000).' } },
  codex_get: { invocation_id: { type: 'string', required: true, description: 'Invocation id owned by this DSH session.' } },
  codex_cancel: { invocation_id: { type: 'string', required: true, description: 'Running invocation id owned by this DSH session.' } },
  codex_interject: { invocation_id: { type: 'string', required: true, description: 'Currently running Codex invocation id owned by this DSH session.' }, prompt: { type: 'string', required: true, description: 'Operator interjection text injected into the active Codex turn through official app-server turn/steer; message data only, never shell or terminal input.' }, request_id: { type: 'string', description: 'Optional caller tag; letters, digits, dot, underscore, colon, hyphen.' } },
  codex_status: { cli: cliParam(['codex1','codex2'], 'Optional Codex lane; defaults codex1.') },
  codex_history: { cli: cliParam(['codex1','codex2'], 'Optional Codex lane; defaults codex1.'), max_chars: { type: 'number', description: 'Maximum visible transcript suffix to return (256..64000).' } },
  codex_usage: { cli: cliParam(['codex1','codex2'], 'Optional Codex lane; defaults codex1.'), invocation_id: { type: 'string', description: 'Optional invocation id from this DSH session.' } },
  antigravity_consult: { cli: cliParam(['agy1','agy2'], 'Optional Antigravity lane; defaults agy1 for legacy callers; use agy2 for isolated API2.'), prompt: { ...antigravityPromptParam, required: true }, task_kind: { type: 'string', enum: ['advice', 'writing'], description: 'Optional task profile. Legacy agy1 uses CLI1 configured advice/writing defaults; custom agy2 passes task_kind through and leaves model selection to the Antigravity CLI.' }, request_id: { type: 'string', description: 'Optional caller tag; letters, digits, dot, underscore, colon, hyphen.' } },
  claude_consult: { cli: cliParam(['cc1','cc2'], 'Required Claude lane: cc1 official login or cc2 custom API3. No silent fallback between them.'), prompt: { type: 'string', required: true, description: 'Text sent to Claude Code as message data; never shell input.' }, task_kind: { type: 'string', enum: ['advice','writing'], description: 'Optional task profile; model selection is left to the Claude CLI.' }, request_id: { type: 'string', description: 'Optional caller tag.' } },
  claude_quota: {},
  adv_lanes: {},
  codex_quota: {},
  antigravity_quota: {},
  adv_ip_check: {},
  adv_model_fingerprint: { model: { type: 'string', description: 'Optional native Codex model id to fingerprint through official lmfpd --codex-cli; defaults to low-cost gpt-5.6-luna.' }, reasoning_effort: { type: 'string', enum: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'], description: 'Optional sampling effort; default low to conserve quota.' }, count: { type: 'integer', description: 'Samples per round, 1..3; default 1. Fewer than 3 samples have no confidence score.' }, repeats: { type: 'integer', description: 'Sequential rounds, 1..3; default 1.' }, timeout_seconds: { type: 'integer', description: 'Per-attempt timeout in seconds, 30..180; default 120.' } },
  adv_clash_nodes: {},
  adv_clash_select: { node: { type: 'string', required: true, description: 'Exact node name returned by adv_clash_nodes. The Operator agent chooses freely; any selectable node is allowed. This performs one explicit selection and reads it back, with no policy check, automatic retry, rotation, or fallback.' } },
});

export function validateLeaseRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new AdvisorError('INVALID_ARGUMENTS', 'request body must be an object');
  if (!['acquire', 'heartbeat', 'release', 'cancel-current'].includes(body.action)) throw new AdvisorError('INVALID_ARGUMENTS', 'unsupported control action');
  if (typeof body.sessionId !== 'string' || body.sessionId.length < 1 || body.sessionId.length > 256 || CONTROL_CHARS.test(body.sessionId)) throw new AdvisorError('INVALID_ARGUMENTS', 'invalid sessionId');
  if (body.action !== 'cancel-current') {
    if (typeof body.viewId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(body.viewId)) throw new AdvisorError('INVALID_ARGUMENTS', 'invalid viewId');
  } else if (body.cli !== undefined && (typeof body.cli !== 'string' || !Object.prototype.hasOwnProperty.call(LANE_BY_ID, body.cli))) {
    throw new AdvisorError('INVALID_ARGUMENTS', 'invalid cli');
  }
  return { action: body.action, sessionId: body.sessionId, viewId: body.viewId, ...(body.action === 'cancel-current' && body.cli !== undefined ? { cli: body.cli } : {}) };
}
