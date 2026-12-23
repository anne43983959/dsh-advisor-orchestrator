import fs from 'node:fs';
import path from 'node:path';

/** Tiny atomic JSON store for non-secret logical Advisor session metadata and visible transcript cache. */
export class JsonSessionStore {
  constructor(directory) { this.directory = directory || null; this.file = directory ? path.join(directory, 'sessions.json') : null; }
  load() {
    if (!this.file || !fs.existsSync(this.file)) return { version: 1, sessions: [] };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.sessions)) return { version: 1, sessions: [] };
      return parsed;
    } catch { return { version: 1, sessions: [] }; }
  }
  save(data) {
    if (!this.file) return;
    fs.mkdirSync(this.directory, { recursive: true });
    const tmp = this.file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, this.file);
  }
}
