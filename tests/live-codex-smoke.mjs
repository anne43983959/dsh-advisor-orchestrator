import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CodexOfficialAdapter } from '../lib/codex-adapter.js';
import { AdvisorService } from '../lib/advisor-service.js';
import { JsonSessionStore } from '../lib/state-store.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advisor-live-'));
const adapter = new CodexOfficialAdapter({});
const service = new AdvisorService({ adapter, stateStore: new JsonSessionStore(dir), leaseTtlMs: 15000 });
const sid = 'live-codex-advisor-smoke';
function summary(record) { return { invocation_id: record.invocation_id, status: record.status, thread_id: record.thread_id, output_chars: record.final_output?.length ?? 0, usage: record.usage, error: record.error }; }
try {
  service.acquireLease(sid, 'live-view-1');
  const ask = service.consult(sid, { taskKind: 'advice', prompt: 'This is a Codex Advisor continuity smoke test using the default official workspace-write mode. You may maintain work notes in your workspace when useful, but for this smoke test do not call any tools. Reply with exactly two lines: line 1 ADVISOR_READY; line 2 a random six-character uppercase alphanumeric token. Remember the token for my next message.' });
  console.log('ASK_ACCEPTED', JSON.stringify({ invocation_id: ask.invocation_id, terminal: ask.terminal }));
  const first = await service.wait(sid, ask.invocation_id, 115000);
  console.log('ASK_RESULT', JSON.stringify(summary(first)));
  if (first.status !== 'succeeded') throw new Error('first turn failed: ' + JSON.stringify(first.error));
  console.log('VISIBLE_FIRST', JSON.stringify(first.final_output));
  const lines = first.final_output.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const token = lines[lines.length - 1];
  if (!/^[A-Z0-9]{6}$/.test(token)) throw new Error('Advisor did not return a six-character token');
  const afterFirst = service.status(sid);
  console.log('AFTER_ASK_TERMINAL', afterFirst.terminal.state);
  if (afterFirst.terminal.state !== 'persistent_idle') throw new Error('leased terminal should stay persistent after first turn');
  console.log('RELEASE_TERMINAL', service.releaseLease(sid, 'live-view-1').state);
  const cont = service.continueSession(sid, { prompt: 'Reply with exactly CONTINUATION_OK:' + token + ' and nothing else.' });
  console.log('CONTINUE_ACCEPTED', JSON.stringify({ invocation_id: cont.invocation_id, terminal: cont.terminal }));
  const second = await service.wait(sid, cont.invocation_id, 115000);
  console.log('CONTINUE_RESULT', JSON.stringify(summary(second)));
  console.log('VISIBLE_SECOND', JSON.stringify(second.final_output));
  if (second.status !== 'succeeded') throw new Error('second turn failed: ' + JSON.stringify(second.error));
  if (second.thread_id !== first.thread_id) throw new Error('native thread id changed across CONTINUE');
  if (!second.final_output.includes('CONTINUATION_OK:' + token)) throw new Error('continued turn did not recall the first-turn token');
  const afterSecond = service.status(sid);
  console.log('AFTER_CONTINUE_TERMINAL', afterSecond.terminal.state);
  if (afterSecond.terminal.state !== 'absent') throw new Error('ephemeral terminal should be recycled after turn');
  console.log('LIVE_CODEX_ADVISOR_SMOKE_OK');
} finally {
  service.dispose();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
}
