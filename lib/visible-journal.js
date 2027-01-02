/** Visible, redacted journal helpers shared by the v2 multi-lane runtime and legacy adapters. Hidden reasoning text is never copied. */

export const ENTRY_LABELS = Object.freeze({
  operator: 'Operator·输入', 'operator-interject': 'Operator·插话', 'advisor-consult': 'Advisor·咨询', 'advisor-continue': 'Advisor·续聊', 'advisor-info': 'Advisor·信息',
  'advisor-warning': 'Advisor·已取消', 'advisor-error': 'Advisor·失败', 'codex-info': 'Codex·信息', 'codex-thinking': 'Codex·思考',
  'codex-tool': 'Codex·工具调用', 'codex-reply': 'Codex·正式回复', 'codex-error': 'Codex·错误', 'codex-warning': 'Codex·已取消',
  'antigravity-consult': 'AGY·咨询', 'antigravity-continue': 'AGY·续聊', 'antigravity-info': 'AGY·信息',
  'antigravity-thinking': 'AGY·思考', 'antigravity-tool': 'AGY·工具调用', 'antigravity-reply': 'AGY·正式回复',
  'antigravity-warning': 'AGY·已取消', 'antigravity-error': 'AGY·失败',
  'claude-info': 'CC·信息', 'claude-thinking': 'CC·思考', 'claude-tool': 'CC·工具调用', 'claude-reply': 'CC·正式回复',
  'claude-error': 'CC·错误', 'claude-warning': 'CC·已取消', legacy: '历史·记录',
});
export const ENTRY_KINDS = new Set(Object.keys(ENTRY_LABELS));
const VISIBLE_CODEX_TOOL_KINDS = new Set(['command_execution', 'file_change', 'mcp_tool_call', 'web_search', 'custom_tool_call', 'function_call', 'local_shell_call', 'tool_call']);
const OUTPUT_TAIL_CHARS = 2000;
const THINKING_NOTICE = '思考阶段（仅显示阶段状态，不展示隐藏推理内容）';

export function clampText(text, maxChars) { const value = String(text ?? ''); return value.length > maxChars ? value.slice(value.length - maxChars) : value; }
const SECRET_TOKEN_PATTERNS = [
  /sk-[A-Za-z0-9_-]+/g,
  /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /xox[abprs]-[A-Za-z0-9-]{10,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];
export function redactVisible(text) {
  let out = String(text ?? '');
  for (const pattern of SECRET_TOKEN_PATTERNS) out = out.replace(pattern, '[redacted]');
  out = out.replace(/\b(Authorization\s*[:=]\s*Bearer\s+)[^\s'\"`]+/gi, '$1[redacted]');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]');
  out = out.replace(/(\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd|secret|token)\b["']?\s*[:=]\s*["']?)([^\s"',;&]{6,})/gi, '$1[redacted]');
  return out;
}
export function safeMessage(error) { return redactVisible(error?.message || error || 'unknown error').slice(0, 1000); }
export function oneLineExcerpt(text, max = 180) { const clean = redactVisible(text).replace(/\s+/g, ' ').trim(); return clean.length > max ? clean.slice(0, max) + '…' : clean; }
export function visibleInput(text) { return redactVisible(text).replace(/\r\n/g, '\n').trim(); }
export function makeEntry(kind, text, extra = {}) { return { kind, label: ENTRY_LABELS[kind] || ENTRY_LABELS['codex-info'], text: redactVisible(String(text ?? '')).replace(/\r\n/g, '\n').trimEnd(), ...extra }; }
export function renderJournal(entries) { return (Array.isArray(entries) ? entries : []).map(entry => `[${ENTRY_LABELS[entry.kind] || entry.kind}] ${entry.text}\n`).join(''); }
export function formatUsage(usage) {
  if (!usage || typeof usage !== 'object') return '用量不可用';
  return `输入=${usage.input_tokens ?? '?'} 缓存=${usage.cached_input_tokens ?? '?'} 输出=${usage.output_tokens ?? '?'}`;
}
export function formatAntigravityUsage(usage) {
  if (!usage || typeof usage !== 'object') return '用量不可用';
  return `输入=${usage.input_tokens ?? '?'} 输出=${usage.output_tokens ?? '?'} 思考=${usage.thinking_tokens ?? '?'} 缓存读取=${usage.cache_read_tokens ?? '?'} 总计=${usage.total_tokens ?? '?'}`;
}
export function formatClaudeUsage(usage) {
  if (!usage || typeof usage !== 'object') return '用量不可用';
  return `输入=${usage.input_tokens ?? '?'} 输出=${usage.output_tokens ?? '?'} 缓存读取=${usage.cache_read_input_tokens ?? '?'} 缓存写入=${usage.cache_creation_input_tokens ?? '?'}`;
}

function valueText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(part => {
    if (typeof part === 'string') return part;
    if (part && typeof part === 'object') { if (typeof part.text === 'string') return part.text; if (typeof part.content === 'string') return part.content; if (part.type === 'image') return '[image]'; }
    return '';
  }).filter(Boolean).join('\n');
  if (typeof value === 'object') { if (typeof value.text === 'string') return value.text; if (typeof value.content === 'string') return value.content; try { return JSON.stringify(value); } catch { return ''; } }
  return String(value);
}
function previewValue(value, max = 180) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return oneLineExcerpt(value, max);
  try { return oneLineExcerpt(JSON.stringify(value), max); } catch { return ''; }
}
function firstStringField(obj, keys, max = 180) {
  if (!obj || typeof obj !== 'object') return '';
  for (const key of keys) if (typeof obj[key] === 'string' && obj[key].trim()) return oneLineExcerpt(obj[key], max);
  return '';
}
function claudeToolDetail(name, input) {
  if (input === null || input === undefined) return '';
  if (typeof input === 'string') return oneLineExcerpt(input, 180);
  return firstStringField(input, ['command', 'cmd', 'file_path', 'path', 'url', 'pattern', 'query', 'description']) || previewValue(input, 160);
}
function antigravityToolDetail(args) {
  if (!args) return '';
  if (typeof args === 'string') return oneLineExcerpt(args, 180);
  return firstStringField(args, ['command_line', 'commandLine', 'CommandLine', 'Command', 'command', 'cmd', 'Path', 'path', 'file_path', 'AbsolutePath', 'DirectoryPath', 'directory', 'Query', 'query', 'Pattern', 'pattern', 'URL', 'url']) || previewValue(args, 160);
}

function visibleKind(item) { return item && typeof item === 'object' && VISIBLE_CODEX_TOOL_KINDS.has(item.type) ? item.type : null; }
function toolLabel(item) {
  const kind = visibleKind(item);
  if (kind === 'command_execution' || kind === 'local_shell_call') return '执行命令';
  if (kind === 'file_change') return '修改文件';
  if (kind === 'mcp_tool_call') { const name = [item.server, item.tool].filter(x => typeof x === 'string' && x.length > 0).join('/'); return name ? `调用 ${oneLineExcerpt(name, 80)}` : '调用原生工具'; }
  if (kind === 'web_search') return '网络搜索';
  if (kind === 'custom_tool_call' || kind === 'function_call' || kind === 'tool_call') { const name = item.name || item.tool || item.function?.name; return name ? `调用 ${oneLineExcerpt(name, 80)}` : '调用工具'; }
  return null;
}

function toolIdFrom(...values) { for (const value of values) if (typeof value === 'string' && value.trim()) return value; return null; }
export function formatToolStartedEntry(item, family = 'codex') {
  const kind = visibleKind(item); if (!kind) return null;
  const entryKind = `${family}-tool`; const label = toolLabel(item); const toolId = toolIdFrom(item.id, item.call_id, item.tool_call_id, item.tool_use_id);
  const extra = state => ({ state: 'running', ...(toolId ? { toolId } : {}) });
  if (kind === 'command_execution' || kind === 'local_shell_call') { const cmd = typeof item.command === 'string' ? oneLineExcerpt(item.command, 180) : ''; return makeEntry(entryKind, `开始${label}${cmd ? '：' + cmd : ''}`, extra()); }
  if (kind === 'web_search') { const query = typeof item.query === 'string' ? oneLineExcerpt(item.query, 120) : ''; return makeEntry(entryKind, `开始${label}${query ? '：' + query : ''}`, extra()); }
  if (kind === 'custom_tool_call' || kind === 'function_call' || kind === 'tool_call') { const detail = previewValue(item.input ?? item.arguments ?? item.args, 160); return makeEntry(entryKind, `开始${label}${detail ? '：' + detail : ''}`, extra()); }
  return makeEntry(entryKind, `开始${label}`, extra());
}
export function formatToolCompletedEntries(item, family = 'codex') {
  const kind = visibleKind(item); if (!kind) return [];
  const entryKind = `${family}-tool`; let failed = item.status === 'failed' || item.is_error === true;
  const label = toolLabel(item); let line = '';
  if (kind === 'command_execution' || kind === 'local_shell_call') {
    const code = item.exit_code === null || item.exit_code === undefined ? '未知' : item.exit_code;
    if (typeof code === 'number' && code !== 0) failed = true;
    line = `${label}${failed ? '失败' : (item.status === 'completed' || item.status === 'succeeded' ? '完成' : '结束')} · 退出码=${code}`;
  } else {
    line = `${label}${failed ? '失败' : (item.status === 'completed' || item.status === 'succeeded' ? '完成' : '结束')}`;
  }
  const toolId = toolIdFrom(item.id, item.call_id, item.tool_call_id, item.tool_use_id);
  const entries = [makeEntry(entryKind, line, { state: failed ? 'failed' : 'done', ...(toolId ? { toolId } : {}) })];
  const rawOutput = item.aggregated_output ?? item.output ?? item.result ?? null;
  if (typeof rawOutput === 'string' && rawOutput.trim().length > 0) {
    const output = redactVisible(rawOutput.trim()); const tail = output.length > OUTPUT_TAIL_CHARS ? output.slice(-OUTPUT_TAIL_CHARS) : output;
    entries.push(makeEntry(entryKind, `可见输出${output.length > OUTPUT_TAIL_CHARS ? '（尾部节选）' : ''}：\n${tail}`, { state: 'output' }));
  }
  return entries;
}

export function formatFamilyToolStartedEntry(family, name, args, toolId = null) {
  const cleanName = oneLineExcerpt(name || '工具', 80) || '工具';
  const detail = family === 'antigravity' ? antigravityToolDetail(args) : claudeToolDetail(cleanName, args);
  return makeEntry(`${family}-tool`, `开始调用 ${cleanName}${detail ? '：' + detail : ''}`, { state: 'running', ...(toolId ? { toolId } : {}) });
}
export function formatFamilyToolCompletedEntries(family, name, { output = null, failed = false, status = null, toolId = null } = {}) {
  const cleanName = oneLineExcerpt(name || '工具', 80) || '工具';
  const isFailed = failed === true || /fail|error/i.test(String(status || ''));
  const entries = [makeEntry(`${family}-tool`, `调用 ${cleanName} ${isFailed ? '失败' : '完成'}`, { state: isFailed ? 'failed' : 'done', ...(toolId ? { toolId } : {}) })];
  const text = redactVisible(valueText(output).trim());
  if (text) { const tail = text.length > OUTPUT_TAIL_CHARS ? text.slice(-OUTPUT_TAIL_CHARS) : text; entries.push(makeEntry(`${family}-tool`, `可见输出${text.length > OUTPUT_TAIL_CHARS ? '（尾部节选）' : ''}：\n${tail}`, { state: 'output' })); }
  return entries;
}
export function formatClaudeToolUseEntry(block) { return formatFamilyToolStartedEntry('claude', block?.name || '工具', block?.input, block?.id || block?.tool_use_id || null); }
export function formatClaudeToolResultEntries(block, name, toolId = null) { return formatFamilyToolCompletedEntries('claude', name || '工具', { output: block?.content, failed: block?.is_error === true, toolId }); }

export function createAntigravityLogState() { return { thinkingLogged: false, tools: new Map(), pending: [], seq: 0 }; }
function agyInfoFrom(source, allowGenericName = false) {
  if (!source || typeof source !== 'object') return null;
  const info = source.tool_info || source.toolInfo || (source.tool && typeof source.tool === 'object' ? source.tool : null) || null;
  const name = info?.name || info?.tool_name || info?.toolName || source.tool_name || source.toolName || (typeof source.tool === 'string' ? source.tool : null) || (allowGenericName ? source.name : null) || null;
  const args = info?.parameters ?? info?.arguments ?? info?.args ?? info?.input ?? source.parameters ?? source.arguments ?? source.args ?? source.input ?? null;
  const output = info?.output ?? info?.result ?? source.output ?? source.result ?? null;
  const status = info?.status ?? source.status ?? source.state ?? null;
  const error = source.error_message ?? source.errorMessage ?? source.error ?? info?.error ?? null;
  const id = info?.id ?? info?.call_id ?? info?.tool_call_id ?? source.tool_call_id ?? source.toolCallId ?? source.call_id ?? (allowGenericName ? source.id : null) ?? null;
  return { name: typeof name === 'string' && name.trim() ? name.trim() : null, args, output, status, error, id };
}
export function extractAntigravityVisibleEntries(event, state = createAntigravityLogState()) {
  const out = []; if (!event || typeof event !== 'object') return out;
  const name = event.event || event.type; let payload = null; let allowGenericName = false;
  if (name === 'step_update') payload = event.step_update && typeof event.step_update === 'object' ? event.step_update : null;
  else if (name === 'tool_call' || name === 'tool_result' || name === 'tool_update') { payload = event.tool_call || event.tool_result || event.tool_update || event; allowGenericName = true; }
  if (!payload) return out;
  if (!state.thinkingLogged && (payload.thinking_delta || payload.thinking || /think|thought|reasoning/i.test(String(payload.step_type || payload.stepType || '')))) { state.thinkingLogged = true; out.push(makeEntry('antigravity-thinking', THINKING_NOTICE)); }
  const stepType = String(payload.step_type || payload.stepType || '');
  const info = agyInfoFrom(payload, allowGenericName);
  const rawKey = info.id ?? payload.step_index ?? payload.stepIndex ?? payload.call_id ?? payload.tool_call_id;
  const key = rawKey === null || rawKey === undefined ? null : 'step:' + rawKey; let rec = key !== null ? state.tools.get(key) : null;
  const toolish = Boolean(info && (info.name || info.output !== null || info.error)) || /tool/i.test(stepType) || /tool/i.test(String(name || ''));
  if (!toolish && !rec) return out;
  const outputPresent = info.output !== null && info.output !== undefined && (typeof info.output !== 'string' || info.output.length > 0);
  const statusDone = /done|complete|success|fail|error/i.test(String(info.status || ''));
  const resultEvent = /^tool_(result|output|response)$/i.test(String(name || '')) || /tool[_-]?(result|output|response)/i.test(stepType);
  const failed = Boolean(info.error) || /fail|error/i.test(String(info.status || ''));
  const completing = outputPresent || failed || statusDone || resultEvent;
  if (!rec) {
    if (key !== null) {
      if (completing) return out;
    } else {
      if (info.name) rec = [...state.tools.values()].find(item => item.name === info.name && !item.completed) || null;
      if (!rec) rec = state.pending.find(item => !item.completed) || null;
      if (!rec && completing) return out;
    }
  }
  if (!rec) {
    const finalKey = key ?? (info.name ? ('step:' + rawKey + ':' + (++state.seq)) : ('seq:' + (++state.seq)));
    rec = { key: finalKey, name: info.name || '工具', completed: false }; state.tools.set(finalKey, rec); state.pending.push(rec);
    out.push(formatFamilyToolStartedEntry('antigravity', rec.name, info.args, rec.key));
  } else if (info.name && info.args && !rec.completed) {
    rec.name = info.name;
  }
  if (!rec.completed && completing) {
    for (const entry of formatFamilyToolCompletedEntries('antigravity', rec.name, { output: info.error || info.output, failed, status: info.status, toolId: rec.key })) out.push(entry);
    rec.completed = true; state.pending = state.pending.filter(item => item !== rec);
  }
  return out;
}

export function createClaudeLogState() { return { thinkingLogged: false, tools: new Map(), pending: [], completed: new Set(), seq: 0 }; }
export function extractClaudeVisibleEntries(event, state = createClaudeLogState()) {
  const out = []; if (!event || typeof event !== 'object') return out;
  const markThinking = () => { if (!state.thinkingLogged) { state.thinkingLogged = true; out.push(makeEntry('claude-thinking', THINKING_NOTICE)); } };
  if (event.type === 'assistant' && event.message && Array.isArray(event.message.content)) {
    for (const block of event.message.content) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'thinking' || block.type === 'redacted_thinking') { markThinking(); continue; }
      if (block.type === 'tool_use') {
        const id = block.id || ('claude:' + (++state.seq)); if (state.tools.has(id)) continue;
        const name = block.name || '工具'; const record = { name, toolId: id }; state.tools.set(id, record); state.pending.push(record); out.push(formatFamilyToolStartedEntry('claude', name, block.input, id));
      }
    }
    return out;
  }
  if (event.type === 'stream_event' && event.event && typeof event.event === 'object') {
    const ev = event.event;
    if (ev.type === 'content_block_start' && ev.content_block && (ev.content_block.type === 'thinking' || ev.content_block.type === 'redacted_thinking')) markThinking();
    if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'thinking_delta') markThinking();
    return out;
  }
  if (event.type === 'user' && event.message && Array.isArray(event.message.content)) {
    for (const block of event.message.content) {
      if (!block || typeof block !== 'object' || block.type !== 'tool_result') continue;
      const providedId = block.tool_use_id || block.toolUseId || null;
      let rec = providedId ? state.tools.get(providedId) : null;
      if (!rec) {
        if (providedId) continue;
        rec = state.pending.find(item => !state.completed.has(item.toolId)) || null;
      }
      if (!rec) continue;
      if (state.completed.has(rec.toolId)) continue;
      for (const entry of formatClaudeToolResultEntries(block, rec.name, rec.toolId)) out.push(entry);
      state.completed.add(rec.toolId);
    }
  }
  return out;
}

export class VisibleTurnJournal {
  constructor({ family, lane, maxChars = 200000, onChange = null } = {}) {
    if (!['codex', 'antigravity', 'claude'].includes(family)) throw new Error('unsupported journal family: ' + family);
    this.family = family; this.lane = lane; this.maxChars = maxChars; this.onChange = typeof onChange === 'function' ? onChange : () => {};
    if (!Array.isArray(lane.entries)) lane.entries = [];
    if (lane.entries.length === 0 && typeof lane.transcript === 'string' && lane.transcript.trim().length > 0) {
      lane.entries = [makeEntry('legacy', lane.transcript, { legacy: true })];
    }
    this.entries = lane.entries;
    for (const entry of this.entries) if (entry && typeof entry.text === 'string') entry.text = redactVisible(entry.text);
    this.streamEntry = null; this.replyLogged = false; this.thinkingLogged = false; this.completedInfoLogged = false;
    this.runningTools = this.entries.filter(entry => this._isToolEntry(entry) && entry.state === 'running');
    this.agyState = createAntigravityLogState(); this.claudeState = createClaudeLogState();
  }
  _isToolEntry(entry) { return Boolean(entry && typeof entry.kind === 'string' && entry.kind.endsWith('-tool')); }
  _settleToolStart(entry) {
    if (!this._isToolEntry(entry)) return;
    if (entry.state === 'running') { this.runningTools.push(entry); return; }
    if (entry.state !== 'done' && entry.state !== 'failed' && entry.state !== 'cancelled') return;
    let index = -1;
    if (entry.toolId) index = this.runningTools.findIndex(previous => previous && previous.state === 'running' && previous.kind === entry.kind && previous.toolId === entry.toolId);
    else index = this.runningTools.findIndex(previous => previous && previous.state === 'running' && previous.kind === entry.kind);
    if (index >= 0) { const previous = this.runningTools[index]; previous.state = entry.state; this.runningTools.splice(index, 1); }
  }
  closeRunningTools(state = 'done') {
    let changed = false;
    for (const entry of this.runningTools || []) { if (entry && entry.state === 'running') { entry.state = state; changed = true; } }
    this.runningTools = [];
    if (changed) this._refresh();
  }
  kind(role) { return `${this.family}-${role}`; }
  _refresh() {
    let transcript = renderJournal(this.entries);
    while (this.entries.length > 1 && transcript.length > this.maxChars) { this.entries.shift(); transcript = renderJournal(this.entries); }
    if (this.entries.length === 1 && transcript.length > this.maxChars) { const only = this.entries[0]; const overhead = (ENTRY_LABELS[only.kind] || only.kind).length + 4; only.text = clampText(only.text, Math.max(0, this.maxChars - overhead)); transcript = renderJournal(this.entries); }
    this.lane.entries = this.entries; this.lane.transcript = transcript; this.onChange();
  }
  _appendEntry(entry) { this._settleToolStart(entry); this.entries.push(entry); this._refresh(); return entry; }
  append(kind, text, extra = {}) { const entry = makeEntry(kind, text, extra); if (!entry.text && extra.state !== 'streaming') return null; this._settleToolStart(entry); this.entries.push(entry); this._refresh(); return entry; }
  operator(prompt) { return this.append('operator', visibleInput(prompt)); }
  info(text) { return this.append(this.kind('info'), text); }
  thinking() { if (this.thinkingLogged) return null; this.thinkingLogged = true; return this.append(this.kind('thinking'), THINKING_NOTICE); }
  appendReplyDelta(delta) {
    if (typeof delta !== 'string' || delta.length === 0) return;
    if (!this.streamEntry) { this.closeRunningTools('done'); this.streamEntry = makeEntry(this.kind('reply'), '', { state: 'streaming' }); this.entries.push(this.streamEntry); }
    this.streamEntry.text = redactVisible(this.streamEntry.text + delta); this.replyLogged = true; this._refresh();
  }
  appendReply(text) { const value = String(text ?? '').replace(/\r\n/g, '\n').trimEnd(); if (!value) return null; this.replyLogged = true; this.closeRunningTools('done'); return this.append(this.kind('reply'), value, { state: 'done' }); }
  finalizeReply(output) {
    const value = String(output ?? '').replace(/\r\n/g, '\n').trimEnd(); if (!value) return;
    if (this.streamEntry && this.entries.includes(this.streamEntry)) { this.streamEntry.text = redactVisible(value); this.streamEntry.state = 'done'; this.replyLogged = true; this._refresh(); }
    else if (!this.replyLogged) this.appendReply(value);
  }
  complete(output, { usage = null, model = null, durationSeconds = null } = {}) {
    this.closeRunningTools('done');
    this.finalizeReply(output);
    if (this.completedInfoLogged) return;
    let text;
    if (this.family === 'codex') text = `回合完成 | ${formatUsage(usage)}`;
    else if (this.family === 'antigravity') { const duration = typeof durationSeconds === 'number' ? ` · 用时=${durationSeconds.toFixed(2)}秒` : ''; text = `回合完成 | 模型=${model || '未知'}${duration} · ${formatAntigravityUsage(usage)}`; }
    else text = `回合完成 | ${formatClaudeUsage(usage)}`;
    this.completedInfoLogged = true; this.info(text);
  }
  handle(event) { if (!event || typeof event !== 'object') return; if (this.family === 'codex') return this._handleCodex(event); if (this.family === 'antigravity') return this._handleAntigravity(event); return this._handleClaude(event); }
  _handleCodex(event) {
    const type = event.type; const item = event.item;
    if ((type === 'item.started' || type === 'item.updated' || type === 'item.completed') && item?.type === 'reasoning') { this.thinking(); return; }
    if (type === 'thread.started' && typeof event.thread_id === 'string') { this.info(`原生线程 ${event.thread_id}`); return; }
    if (type === 'turn.started') { this.info('回合开始，等待可见事件…'); this.thinking(); return; }
    if (type === 'item.started') { const entry = formatToolStartedEntry(item, 'codex'); if (entry) this._appendEntry(entry); return; }
    if (type === 'item.completed' && item?.type === 'agent_message' && typeof item.text === 'string') { this.appendReply(item.text); return; }
    if (type === 'item.completed') { for (const entry of formatToolCompletedEntries(item, 'codex')) this._appendEntry(entry); return; }
    if (type === 'turn.completed') { if (!this.completedInfoLogged) { this.completedInfoLogged = true; this.info(`回合完成 | ${formatUsage(event.usage)}`); } return; }
  }
  _handleAntigravity(event) {
    if (event.event === 'init') {
      const id = typeof event.conversation_id === 'string' ? event.conversation_id : '待确认'; const model = event.init?.model || '未知'; const mode = event.init?.permission_mode || '未知';
      this.info(`原生会话 ${id} · 模型 ${model} · 权限模式 ${mode}`); return;
    }
    for (const entry of extractAntigravityVisibleEntries(event, this.agyState)) this._appendEntry(entry);
    if (event.event === 'step_update' && event.step_update && event.step_update.step_type === 'agent_response' && typeof event.step_update.text_delta === 'string') this.appendReplyDelta(event.step_update.text_delta);
  }
  _handleClaude(event) {
    for (const entry of extractClaudeVisibleEntries(event, this.claudeState)) this._appendEntry(entry);
    if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' && event.event.delta?.type === 'text_delta' && typeof event.event.delta.text === 'string') this.appendReplyDelta(event.event.delta.text);
  }
}
