/** Bridge legacy codex1/agy1 in-memory journal writes into the v2 table without touching sessions.json. */
function cleanEntries(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(e => e && typeof e === 'object' && typeof e.kind === 'string' && typeof e.text === 'string').map(e => ({ kind: e.kind, text: e.text, ...(typeof e.state === 'string' ? { state: e.state } : {}) }));
}
function sameLane(a, b) { return Boolean(a) && JSON.stringify(a) === JSON.stringify(b); }
function outcomeStatus(status, entries) {
  if (status === 'running' || status === 'failed' || status === 'cancelled' || status === 'succeeded') return status;
  if (Array.isArray(entries)) { for (let i = entries.length - 1; i >= 0; i--) { const kind = String(entries[i]?.kind || ''); if (kind.endsWith('-error') || kind === 'advisor-error') return 'failed'; if (kind.endsWith('-warning') || kind === 'advisor-warning') return 'cancelled'; if (kind.endsWith('-reply')) return 'succeeded'; } }
  return status || 'idle';
}

export function bridgeLegacyToV2({ multi = null, data = null } = {}) {
  if (!multi || !multi.table || !Array.isArray(multi.table.sessions) || !data || !Array.isArray(data.sessions)) return { changed: false };
  let changed = false;
  for (const raw of data.sessions) {
    if (!raw || typeof raw.sessionId !== 'string' || !raw.sessionId) continue;
    let session = multi.table.sessions.find(s => s && s.sessionId === raw.sessionId);
    if (!session) { session = { sessionId: raw.sessionId, cwd: raw.cwd ?? null, createdAt: Number(raw.createdAt) || null, updatedAt: Number(raw.updatedAt) || null, lanes: {} }; multi.table.sessions.push(session); changed = true; }
    if (typeof raw.cwd === 'string' && raw.cwd && session.cwd !== raw.cwd) { session.cwd = raw.cwd; changed = true; }
    const rawEntries = Array.isArray(raw.entries) ? raw.entries : [];
    const rawTranscript = typeof raw.transcript === 'string' ? raw.transcript : '';
    if (raw.codexThreadId || rawEntries.length > 0 || rawTranscript.length > 0) {
      const next = { family: 'codex', nativeId: typeof raw.codexThreadId === 'string' && raw.codexThreadId ? raw.codexThreadId : null, model: raw.codexModel ?? null, reasoningEffort: raw.codexReasoningEffort ?? null, promptVersion: raw.codexPromptVersion ?? null, promptMode: raw.codexPromptMode ?? null, firstTurnInjected: raw.firstTurnInjected === true, entries: cleanEntries(rawEntries), transcript: rawTranscript, usage: null, status: outcomeStatus(raw.lastStatus, rawEntries), updatedAt: Number(raw.updatedAt) || null, configRevision: null };
      if (!sameLane(session.lanes.codex1, next)) { session.lanes.codex1 = next; changed = true; }
    }
    const agy = raw.antigravity && typeof raw.antigravity === 'object' ? raw.antigravity : null;
    if (agy && (agy.conversationId || (Array.isArray(agy.entries) && agy.entries.length > 0) || (typeof agy.transcript === 'string' && agy.transcript.length > 0) || agy.running === true || agy.status === 'running')) {
      const running = agy.running === true || agy.status === 'running';
      const next = { family: 'antigravity', nativeId: typeof agy.conversationId === 'string' && agy.conversationId ? agy.conversationId : null, model: agy.model ?? null, promptVersion: agy.promptVersion ?? null, promptMode: agy.promptMode ?? null, entries: cleanEntries(agy.entries), transcript: typeof agy.transcript === 'string' ? agy.transcript : '', usage: agy.usage && typeof agy.usage === 'object' ? agy.usage : null, status: running ? 'running' : outcomeStatus(agy.status, agy.entries), updatedAt: Number(agy.updatedAt) || null, configRevision: null };
      if (!sameLane(session.lanes.agy1, next)) { session.lanes.agy1 = next; changed = true; }
    }
    const updated = Number(raw.updatedAt) || 0; if (updated && (!session.updatedAt || updated > session.updatedAt)) { session.updatedAt = updated; changed = true; }
  }
  if (changed || multi.legacyDirty) {
    const saved = typeof multi._save === 'function' ? multi._save() !== false : true;
    multi.legacyDirty = !saved;
    if (!saved) return { changed, saved: false, error: multi.lastPersistError || { code: 'STATE_WRITE_FAILED', message: 'failed to persist v2 session state' } };
    return { changed, saved: true };
  }
  return { changed: false, saved: true };
}

function legacyStatus(status) {
  if (status === 'succeeded') return 'idle';
  if (status === 'failed' || status === 'cancelled' || status === 'running') return status;
  return 'idle';
}
export function legacyTableFromV2({ multi = null, now = Date.now } = {}) {
  const sessions = [];
  for (const session of multi?.table?.sessions || []) {
    if (!session || typeof session.sessionId !== 'string') continue;
    const codex = session.lanes?.codex1 || null; const agy = session.lanes?.agy1 || null;
    if (!codex && !agy) continue;
    const row = {
      sessionId: session.sessionId, cwd: session.cwd ?? null, createdAt: session.createdAt ?? null, updatedAt: session.updatedAt ?? null,
      codexThreadId: typeof codex?.nativeId === 'string' && codex.nativeId ? codex.nativeId : null,
      codexModel: codex?.model ?? null, codexReasoningEffort: codex?.reasoningEffort ?? null, firstTurnInjected: codex?.firstTurnInjected === true,
      codexPromptVersion: codex?.promptVersion ?? null, codexPromptMode: codex?.promptMode ?? null,
      transcript: typeof codex?.transcript === 'string' ? codex.transcript : '', entries: Array.isArray(codex?.entries) ? codex.entries : [],
      lastStatus: legacyStatus(codex?.status), currentInvocationId: null, lastInvocationId: null, antigravity: null,
    };
    if (agy) row.antigravity = { conversationId: typeof agy.nativeId === 'string' && agy.nativeId ? agy.nativeId : null, model: agy.model ?? null, promptVersion: agy.promptVersion ?? null, promptMode: agy.promptMode ?? null, transcript: typeof agy.transcript === 'string' ? agy.transcript : '', entries: Array.isArray(agy.entries) ? agy.entries : [], usage: agy.usage && typeof agy.usage === 'object' ? agy.usage : null, updatedAt: agy.updatedAt ?? null, status: agy.status === 'running' ? 'running' : legacyStatus(agy.status), running: agy.status === 'running', invocationId: null };
    sessions.push(row);
  }
  return { version: 1, savedAt: now(), sessions };
}
export function createV2LegacyStore({ multi, now = Date.now } = {}) {
  return { load() { return legacyTableFromV2({ multi, now }); }, save(data) { return bridgeLegacyToV2({ multi, data }); } };
}
