import fs from 'node:fs';
const args = process.argv.slice(2);
const argValue = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const printArg = args.find(a => a.startsWith('--print='));
const prompt = printArg ? printArg.slice('--print='.length) : '';
const model = argValue('--model') || 'gemini-helium-medium';
const conversationId = argValue('--conversation') || process.env.MOCK_AGY_CONVERSATION || '22222222-2222-4222-8222-222222222222';
const delay = Number(process.env.MOCK_AGY_DELAY_MS || 20);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const emit = event => process.stdout.write(JSON.stringify(event) + '\n');
async function main() {
  emit({ event: 'init', conversation_id: conversationId, init: { model, cwd: process.cwd(), tools: [], permission_mode: 'request-review' } });
  emit({ event: 'step_update', step_update: { conversation_id: conversationId, step_index: 2, state: 'DONE', step_type: 'user_input' } });
  await wait(delay);
  let response = '';
  if (prompt.includes('MOCK_AGY_HOLD')) { await wait(60000); return; }
  if (prompt.includes('RECALL_AGY')) {
    let remembered = '';
    try { if (process.env.MOCK_AGY_STATE && fs.existsSync(process.env.MOCK_AGY_STATE)) remembered = fs.readFileSync(process.env.MOCK_AGY_STATE, 'utf8'); } catch {}
    response = `AGY_RESUME:${remembered}`;
  } else {
    response = `HELIUM_OK:${model}:${prompt}`;
    try { if (process.env.MOCK_AGY_STATE) fs.writeFileSync(process.env.MOCK_AGY_STATE, prompt, 'utf8'); } catch {}
  }
  const mid = Math.ceil(response.length / 2);
  emit({ event: 'step_update', step_update: { conversation_id: conversationId, step_index: 4, state: 'ACTIVE', step_type: 'agent_response', text_delta: response.slice(0, mid) } });
  await wait(delay);
  emit({ event: 'step_update', step_update: { conversation_id: conversationId, step_index: 4, state: 'ACTIVE', step_type: 'agent_response', text_delta: response.slice(mid) } });
  await wait(delay);
  emit({ event: 'step_update', step_update: { conversation_id: conversationId, step_index: 4, state: 'DONE', step_type: 'agent_response', text_delta: '\n', duration_seconds: 0.12, usage: { input_tokens: 21, output_tokens: 10, thinking_tokens: 3, cache_read_tokens: 4, total_tokens: 31 } } });
  const failed = process.env.MOCK_AGY_STATUS === 'FAILED';
  const usage = { input_tokens: 21, output_tokens: 10, thinking_tokens: 3, cache_read_tokens: 4, total_tokens: 31 };
  emit({ event: 'result', result: { conversation_id: conversationId, status: failed ? 'FAILED' : 'SUCCESS', response: failed ? '' : response + '\n', duration_seconds: 0.25, num_turns: 1, usage, ...(failed ? { error: 'MOCK_AGY_FAILED' } : {}) } });
}
main().catch(error => { console.error(String(error)); process.exitCode = 1; });
