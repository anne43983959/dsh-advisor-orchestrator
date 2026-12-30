/** Discover provider entries already configured in the active DSH profile. Read-only and secret-free. */
import fs from 'node:fs';
import path from 'node:path';

export const LANE_API_PROTOCOLS = Object.freeze({
  codex2: 'openai-responses',
  agy2: 'google-generative-ai',
  cc2: 'anthropic-messages',
});
const PROVIDER_MODULE = '@deepseek-ai/dsh-llm-pi-ai/provider';

function unquote(raw) {
  const v = String(raw ?? '').trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try { return JSON.parse(v); } catch { return v.slice(1, -1); }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}
function escapeRegex(text) { return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Parse pi-ai provider entries from a DSH cordis.patch.yml without touching credential values. */
export function parseOfficialProviders(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const found = new Map();
  const modulePattern = new RegExp('name:\\s*["\']?' + escapeRegex(PROVIDER_MODULE) + '["\']?\\s*$');
  for (let i = 0; i < lines.length; i++) {
    const start = /^(\s*)- id:\s*(.+?)\s*$/.exec(lines[i]);
    if (!start) continue;
    const indent = start[1].length;
    if (indent !== 0 && indent !== 4) continue;
    let end = lines.length;
    for (let j = i + 1; j < lines.length; j++) {
      const nextItem = /^(\s*)- /.exec(lines[j]);
      if (nextItem && nextItem[1].length <= indent) { end = j; break; }
      if (indent === 0 && /^\S/.test(lines[j]) && !/^-/.test(lines[j])) { end = j; break; }
    }
    const block = lines.slice(i, end);
    if (!block.some((line) => modulePattern.test(line.trim()))) continue;
    const fieldIndent = indent + 4;
    const fields = {};
    for (const line of block.slice(1)) {
      const m = new RegExp('^ {' + fieldIndent + '}([A-Za-z][A-Za-z0-9_]*):\\s*(.*)$').exec(line);
      if (m && !(m[1] in fields)) fields[m[1]] = unquote(m[2]);
    }
    const id = fields.provider;
    if (!id || !fields.api || !fields.apiKeyEnv || !fields.baseURL) continue;
    found.set(id, {
      entryId: unquote(start[2]),
      id,
      displayName: fields.displayName || id,
      api: fields.api,
      apiKeyEnv: fields.apiKeyEnv,
      baseURL: fields.baseURL,
    });
  }
  return [...found.values()];
}

export function discoverOfficialProviders({ dshHome = null, profile = 'web' } = {}) {
  if (!dshHome) return [];
  const file = path.join(dshHome, 'profiles', profile, 'cordis.patch.yml');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  return parseOfficialProviders(text);
}
