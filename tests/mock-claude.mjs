let input='';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  const args = process.argv.slice(2);
  if (args.some(arg => arg.includes('SENSITIVE_PROMPT'))) { process.stderr.write('prompt leaked into argv\n'); process.exitCode = 2; return; }
  const sessionId = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : '77777777-7777-4777-8777-777777777777';
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) { process.stderr.write('bad session id\n'); process.exitCode = 2; return; }
  const emit = obj => process.stdout.write(JSON.stringify(obj) + '\n');
  const output = 'ECHO:' + input;
  emit({ type: 'system', subtype: 'init', session_id: sessionId });
  emit({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: output } } });
  emit({ type: 'assistant', message: { content: [{ type: 'text', text: output }] } });
  emit({ type: 'result', subtype: 'success', session_id: sessionId, result: output, usage: { input_tokens: 2, output_tokens: 3 } });
});
