import { LANES } from './lanes.js';

/** Read-only six-lane projection for the sidebar. Never queries CLIs or writes state. */
function clampText(text, maxChars) { return text.length > maxChars ? text.slice(text.length - maxChars) : text; }
function activeFor(multi, cli) {
  const active = multi && multi.active;
  if (!active) return null;
  if (typeof active.get === 'function') return active.get(cli) || null;
  return active[cli] || null;
}
function entriesFor(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(e => e && typeof e === 'object' && typeof e.kind === 'string' && typeof e.text === 'string').map(e => ({ kind: e.kind, text: e.text, ...(typeof e.state === 'string' ? { state: e.state } : {}) }));
}
function derivedStatus(status, entries) {
  if (status === 'failed' || status === 'cancelled' || status === 'running' || status === 'succeeded') return status;
  if (Array.isArray(entries)) { for (let i = entries.length - 1; i >= 0; i--) { const kind = String(entries[i]?.kind || ''); if (kind.endsWith('-error') || kind === 'advisor-error') return 'failed'; if (kind.endsWith('-warning') || kind === 'advisor-warning') return 'cancelled'; if (kind.endsWith('-reply')) return 'succeeded'; } }
  return status || 'idle';
}
function storedLaneView(stored, maxTranscriptChars) {
  if (!stored || typeof stored !== 'object') return null;
  const entries = entriesFor(stored.entries);
  const transcript = typeof stored.transcript === 'string' ? clampText(stored.transcript, maxTranscriptChars) : '';
  if (!stored.nativeId && entries.length === 0 && transcript.length === 0 && typeof stored.status !== 'string') return null;
  const running = stored.status === 'running';
  const status = running ? 'running' : derivedStatus(typeof stored.status === 'string' && stored.status ? stored.status : 'idle', entries);
  return { status, nativeId: typeof stored.nativeId === 'string' && stored.nativeId ? stored.nativeId : null, running, entries, transcript, updatedAt: Number.isFinite(stored.updatedAt) ? stored.updatedAt : null };
}

export function buildDisplayLanes({ snapshot = null, sessionId = null, multi = null, maxTranscriptChars = 200000 } = {}) {
  const sessions = Array.isArray(snapshot && snapshot.sessions) ? snapshot.sessions : [];
  const current = sessions.find(s => s && s.session_id === sessionId) || null;
  const tableSessions = Array.isArray(multi && multi.table && multi.table.sessions) ? multi.table.sessions : [];
  const v2 = tableSessions.find(s => s && s.sessionId === sessionId) || null;
  const lanes = {};
  for (const def of LANES) {
    let status = null; let nativeId = null; let entries = []; let transcript = ''; let running = false; let updatedAt = null;
    if (def.id === 'codex1' || def.id === 'agy1') {
      const stored = storedLaneView(v2 && v2.lanes ? v2.lanes[def.id] : null, maxTranscriptChars);
      if (stored) {
        ({ status, nativeId, entries, transcript, running, updatedAt } = stored);
      } else if (def.id === 'codex1') {
        if (current) {
          const codexEntries = entriesFor(current.entries);
          const codexTranscript = typeof current.transcript === 'string' ? clampText(current.transcript, maxTranscriptChars) : '';
          if (current.thread_id || codexEntries.length > 0 || codexTranscript.length > 0) {
            running = current.status === 'running' || Boolean(current.current_invocation_id);
            status = running ? 'running' : (typeof current.status === 'string' && current.status ? current.status : 'idle');
            nativeId = typeof current.thread_id === 'string' && current.thread_id ? current.thread_id : null;
            entries = codexEntries; transcript = codexTranscript; updatedAt = Number(current.updated_at) || null;
            if (!running && status === 'idle') status = derivedStatus(status, entries);
          }
        }
      } else if (current) {
        const agy = current.agy_session && typeof current.agy_session === 'object' ? current.agy_session : null;
        if (agy) {
          running = Boolean(agy.running || agy.status === 'running' || agy.current_invocation_id);
          status = running ? 'running' : (typeof agy.status === 'string' && agy.status ? agy.status : 'idle');
          nativeId = [agy.thread_id, agy.conversation_id, agy.session_id, agy.id].find(v => typeof v === 'string' && v.length > 0) || null;
          entries = entriesFor(agy.entries);
          transcript = typeof agy.transcript === 'string' ? clampText(agy.transcript, maxTranscriptChars) : '';
          updatedAt = Number(agy.updated_at) || null;
          if (!running && status === 'idle') status = derivedStatus(status, entries);
        }
      }
    } else {
      const stored = v2 && v2.lanes && typeof v2.lanes === 'object' ? v2.lanes[def.id] : null;
      const inv = activeFor(multi, def.id);
      const invRunning = Boolean(inv && inv.status === 'running' && inv.sid === sessionId);
      if (stored || invRunning) {
        running = invRunning;
        status = invRunning ? 'running' : (stored && typeof stored.status === 'string' && stored.status ? stored.status : 'idle');
        const activeId = invRunning && typeof inv.nativeId === 'string' && inv.nativeId ? inv.nativeId : null;
        nativeId = activeId || (stored && typeof stored.nativeId === 'string' && stored.nativeId ? stored.nativeId : null);
        entries = entriesFor(stored && stored.entries);
        transcript = stored && typeof stored.transcript === 'string' ? clampText(stored.transcript, maxTranscriptChars) : '';
        updatedAt = stored && Number.isFinite(stored.updatedAt) ? stored.updatedAt : null;
      }
    }
    lanes[def.id] = { cli: def.id, family: def.family, advisor: def.advisor, harness: def.terminal, auth_mode: def.authMode, quota_key: def.quotaKey || null, status, native_id: nativeId, running, entries, transcript, updated_at: updatedAt };
  }
  const cwd = (current && typeof current.cwd === 'string' && current.cwd) || (v2 && typeof v2.cwd === 'string' && v2.cwd) || null;
  return { lanes, session_cwd: cwd };
}
