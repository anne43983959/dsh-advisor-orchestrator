#!/usr/bin/env node
import path from 'node:path';
import { ClaudeQuotaMonitor } from '../lib/claude-quota.js';

function argValue(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }
const stateFile = argValue('--state') || (argValue('--dsh-home') ? path.join(argValue('--dsh-home'), 'advisor-orchestrator', 'quota-claude-code.json') : (process.env.DSH_HOME ? path.join(process.env.DSH_HOME, 'advisor-orchestrator', 'quota-claude-code.json') : null));
if (!stateFile) {
  process.stderr.write('Usage: node scripts/refresh-claude-quota.mjs --state <quota-claude-code.json> | --dsh-home <home> (or set DSH_HOME)\n');
  process.exitCode = 2;
} else {
  const monitor = new ClaudeQuotaMonitor({ stateFile });
  const snapshot = await monitor.refresh();
  process.stdout.write(JSON.stringify({ ok: snapshot.ok, provider: snapshot.provider, status: snapshot.status, error: snapshot.error || null, detail: snapshot.detail || null, fetched_at: snapshot.fetched_at, state_file: stateFile }, null, 2) + '\n');
}
