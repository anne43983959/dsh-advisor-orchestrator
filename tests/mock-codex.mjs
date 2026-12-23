import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2);
const resumeAt = args.indexOf('resume');
const isResume = resumeAt >= 0;
const threadId = isResume ? (args.slice(resumeAt + 1).find(a => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a)) || '') : randomUUID();
const prompt = fs.readFileSync(0, 'utf8');
const emit = value => process.stdout.write(JSON.stringify(value) + '\n');
emit({ type: 'thread.started', thread_id: threadId });
emit({ type: 'turn.started' });
const tokenMatch = prompt.match(/TOKEN=([A-Za-z0-9_-]+)/);
const stateFile = process.env.MOCK_CODEX_STATE;
if (prompt.includes('MOCK_HOLD')) { setInterval(() => {}, 1000); }
else if (prompt.includes('MOCK_REPORT_ERROR')) { emit({ type: 'error', message: 'mock provider rejected the turn' }); process.exitCode = 1; }
else if (prompt.includes('MOCK_EMPTY_ANSWER')) { emit({ type: 'turn.completed', usage: { input_tokens: 4, output_tokens: 0 } }); process.exitCode = 0; }
else if (prompt.includes('MOCK_EXIT_WITHOUT_TERMINAL')) { process.exitCode = 0; }
else {
  let text;
  const threadMemory = stateFile ? `${stateFile}.${threadId}` : null;
  if (!isResume && tokenMatch) { if (threadMemory) fs.writeFileSync(threadMemory, tokenMatch[1], 'utf8'); text = 'ACK:' + tokenMatch[1]; }
  else if (isResume && threadMemory && fs.existsSync(threadMemory)) text = 'RECALL:' + fs.readFileSync(threadMemory, 'utf8') + ':TURN2';
  else if (isResume) text = 'RECALL:MISSING:TURN2';
  else text = 'FIRST:ECHO';
  setTimeout(() => {
    emit({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text } });
    emit({ type: 'turn.completed', usage: { input_tokens: prompt.length, cached_input_tokens: 0, output_tokens: text.length, reasoning_output_tokens: 0 } });
    process.exitCode = 0;
  }, Number(process.env.MOCK_CODEX_DELAY_MS || 15));
}
