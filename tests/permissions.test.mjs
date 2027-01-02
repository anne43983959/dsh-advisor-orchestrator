import test from 'node:test';
import assert from 'node:assert/strict';
import { CodexOfficialAdapter } from '../lib/codex-adapter.js';
import { ClaudeCodeAdapter } from '../lib/claude-adapter.js';

test('codex2 workspace-write uses MXC, never approvals, and excludes Temp/TMP on first turn and resume', () => {
  const adapter = new CodexOfficialAdapter({});
  const first = adapter._cliArgs(null);
  assert.deepEqual(first.slice(0, 2), ['exec', '--json']);
  assert.equal(first.includes('--approve-for-me'), false);
  assert.equal(first[first.indexOf('--sandbox') + 1], 'workspace-write');
  for (const flag of ['windows.sandbox="mxc"', 'windows.allow_mxc=true', 'approval_policy=never', 'sandbox_workspace_write.exclude_tmpdir_env_var=true', 'sandbox_workspace_write.exclude_slash_tmp=true']) assert.ok(first.includes(flag), flag);
  const thread = '11111111-1111-4111-8111-111111111111';
  const resume = adapter._cliArgs(thread);
  assert.deepEqual(resume.slice(0, 3), ['exec', 'resume', '--json']);
  assert.equal(resume.includes('--sandbox'), false);
  assert.equal(resume.includes('--approve-for-me'), false);
  assert.ok(resume.includes('sandbox_mode=workspace-write'));
  for (const flag of ['windows.sandbox="mxc"', 'windows.allow_mxc=true', 'approval_policy=never', 'sandbox_workspace_write.exclude_tmpdir_env_var=true', 'sandbox_workspace_write.exclude_slash_tmp=true']) assert.ok(resume.includes(flag), flag);
  assert.equal(resume.includes('approvals_reviewer=auto_review'), false);
  assert.equal(resume.at(-1), '-');
  assert.equal(resume.at(-2), thread);
});

test('Claude lanes keep workspace-only read by restricting built-in tools and denying prompts in print mode', () => {
  const adapter = new ClaudeCodeAdapter({ command: 'claude', mode: 'login' });
  const args = adapter._args(null, null);
  assert.ok(args.includes('--permission-prompts'));
  assert.equal(args[args.indexOf('--permission-prompts') + 1], 'none');
  assert.ok(args.includes('--tools'));
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Glob,Grep');
  assert.equal(args.includes('Bash'), false);
  const resumed = adapter._args('11111111-1111-4111-8111-111111111111', 'claude-sonnet');
  assert.equal(resumed[resumed.indexOf('--permission-prompts') + 1], 'none');
  assert.equal(resumed[resumed.indexOf('--tools') + 1], 'Read,Glob,Grep');
});
