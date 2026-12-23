/** Persistent per-DSH-session Advisor permission switch. Defaults to allowed; only local session IDs and booleans are stored. */
import fs from 'node:fs'; import path from 'node:path'; import { randomUUID } from 'node:crypto';
export class SessionPolicyStore {
  constructor(file = null, { now = Date.now } = {}) { this.file = file; this.now = now; }
  _read() { const empty = { version: 1, sessions: {} }; if (!this.file) return empty; try { const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (!parsed || parsed.version !== 1 || !parsed.sessions || typeof parsed.sessions !== 'object' || Array.isArray(parsed.sessions)) return empty; return parsed; } catch { return empty; } }
  _write(data) { if (!this.file) return false; const dir = path.dirname(this.file); fs.mkdirSync(dir, { recursive: true }); const tmp = this.file + '.tmp-' + process.pid + '-' + randomUUID(); try { fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8'); fs.renameSync(tmp, this.file); return true; } catch (error) { try { fs.rmSync(tmp, { force: true }); } catch {} throw error; } }
  isAllowedAdv(sessionId) { if (typeof sessionId !== 'string' || !sessionId) return true; const data = this._read(); return data.sessions[sessionId]?.allowAdv !== false; }
  get(sessionId) { const data = this._read(); const entry = data.sessions[sessionId]; return { sessionId, allowAdv: entry?.allowAdv !== false, updatedAt: typeof entry?.updatedAt === 'string' ? entry.updatedAt : null }; }
  setAllowAdv(sessionId, allowAdv) { if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 512) throw new Error('A valid DSH session id is required'); if (typeof allowAdv !== 'boolean') throw new Error('allowAdv must be a boolean'); const data = this._read(); const updatedAt = new Date(this.now()).toISOString(); data.updatedAt = updatedAt; data.sessions[sessionId] = { allowAdv, updatedAt }; this._write(data); return { ok: true, ...this.get(sessionId) }; }
  snapshot() { const data = this._read(); return { version: 1, updatedAt: data.updatedAt || null, sessions: data.sessions }; }
}
