import fs from 'node:fs';

/** One canonical guide for OPE and ADV. The host injects the guide plus only the current mode role volume when a thread/mode/protocol needs (re)initialization. */
const SKILL_URL = new URL('../assets/advisor-orchestrator-modes/SKILL.md', import.meta.url);
function readSkillBody(url) { const raw = fs.readFileSync(url, 'utf8').trim(); return raw.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').trim(); }
/** The guide itself is both the shared consensus and the index. Role volumes are attached only on initialization of the matching mode. */
export const ADVISOR_CONSENSUS = readSkillBody(SKILL_URL);
export const ADVISOR_ROLE_VOLUMES = Object.freeze({ advisor: readSkillBody(new URL('./references/advisor.md', SKILL_URL)), orc: readSkillBody(new URL('./references/orchestrator.md', SKILL_URL)) });
const VERSION_MATCH = /契约版本：\*\*([0-9]{4}-[0-9]{2}-[0-9]{2}(?:\.[0-9]+)?)\*\*/.exec(ADVISOR_CONSENSUS);
if (!VERSION_MATCH) throw new Error('SKILL.md is missing its contract version marker');
export const ADVISOR_CONSENSUS_VERSION = VERSION_MATCH[1];
/** Backward-compatible export: the old hard-coded ordinary-only role prompt is replaced by the shared dual-mode consensus. */
export const ADVISOR_ROLE_TEMPLATE = ADVISOR_CONSENSUS;
export const FIRST_TURN_PREFIX = '宿主已载入共同共识；以下为 OPE 本轮消息，请按其中保留标记声明的模式直接履职。';
export const CONTINUATION_PREFIX = '沿用首轮共同共识、工作模式与已确认任务账；只处理本轮增量，不重发未变化背景。';
export const LANGUAGE_POLICY = '默认简体中文；用户原文或 OPE 明确要求其他语言时随其语言。代码、命令、路径、标识符、哈希与原文引用保持原样。';
export const ORDINARY_MARKER = '【OPE→ADV｜agent 间工作咨询｜非升格】';
export const ESCALATION_FIRST_MARKER = '【升格模式 · 首次启动｜ORC 自备】';
const ESCALATION_NEXT_RE = /^【升格轮次 \d+｜用户原文转发】$/;

/** Return the effective advisor mode declared by the first non-empty line of the OPE-originated message; null means inherit the native thread mode. Never scan quoted body text. */
export function advisorModeForPrompt(prompt) {
  if (typeof prompt !== 'string') return null;
  const first = prompt.split(/\r?\n/).find(line => line.trim().length > 0);
  const head = first === undefined ? '' : first.trim();
  if (head === ESCALATION_FIRST_MARKER || ESCALATION_NEXT_RE.test(head)) return 'orc';
  if (head === ORDINARY_MARKER) return 'advisor';
  return null;
}

/** First use, new native thread, mode switch or stale contract gets the full consensus. Healthy same-mode continuations carry only this short fixed wrapper plus the OPE delta. */
export function composeTurnPrompt({ threadId, prompt, mode = null, requiresConsensus = false } = {}) {
  const effectiveMode = mode === 'orc' || mode === 'advisor' ? mode : (advisorModeForPrompt(prompt) ?? 'advisor');
  const body = typeof prompt === 'string' ? prompt : String(prompt ?? '');
  if (!threadId || requiresConsensus === true) {
    const modeLine = effectiveMode === 'orc' ? '当前协作模式：ORC模式。' : '当前协作模式：ADV模式。';
    return ADVISOR_CONSENSUS + '\n\n' + ADVISOR_ROLE_VOLUMES[effectiveMode] + '\n\n' + modeLine + '\n\n' + FIRST_TURN_PREFIX + '\n' + body;
  }
  return '【续聊｜模式=' + (effectiveMode === 'orc' ? 'ORC模式' : 'ADV模式') + '】' + CONTINUATION_PREFIX + '\n' + body;
}

const CLAUDE_FIRST_PREFIX = 'You are the external Claude Advisor for a DeepSeek Harness operator. Follow the operator instructions in this message as the task specification; you do not need to inspect local files or run local tools unless explicitly instructed. Answer in English unless the operator explicitly asks for another language.';
/** English contract wrapper for Claude lanes; OPE remains the prompt guide per the Claude exception. */
export function composeClaudeTurnPrompt({ threadId = null, prompt, mode = null, version = ADVISOR_CONSENSUS_VERSION, requiresConsensus = false } = {}) {
  const effectiveMode = mode === 'orc' || mode === 'advisor' ? mode : (advisorModeForPrompt(prompt) ?? 'advisor');
  const body = typeof prompt === 'string' ? prompt : String(prompt ?? '');
  if (!threadId || requiresConsensus === true) {
    const modeLine = effectiveMode === 'orc' ? 'Current collaboration mode: ORC. Take responsibility for the final user-facing reply and direct the operator as needed.' : 'Current collaboration mode: ADV. Advise the operator; the operator owns delivery.';
    return '[Advisor contract ' + version + ' | mode=' + (effectiveMode === 'orc' ? 'ORC' : 'ADV') + '] ' + CLAUDE_FIRST_PREFIX + ' ' + modeLine + '\n\n' + body;
  }
  return '[Advisor continuation | mode=' + (effectiveMode === 'orc' ? 'ORC' : 'ADV') + ' | contract=' + version + '] Continue the existing collaboration; handle only this delta:\n' + body;
}
