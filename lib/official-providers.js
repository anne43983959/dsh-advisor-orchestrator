/** Discover provider entries already configured in the active DSH profile. Read-only and secret-free. */
import fs from 'node:fs';
import path from 'node:path';

export const LANE_API_PROTOCOLS = Object.freeze({
  codex2: 'openai-responses',
  agy2: 'google-generative-ai',
  cc2: 'anthropic-messages',
});
export const PROVIDER_FAMILY_KEYWORDS = Object.freeze({
  codex: Object.freeze(['ChatGPT', 'GPT', 'OpenAI', 'Codex', 'Astra', 'Sol', 'Luna', 'Terra']),
  antigravity: Object.freeze(['Gemini', 'Google', 'Antigravity', 'AGY', 'Carbon', 'Neon', 'Hydrogen', 'Helium']),
  claude: Object.freeze(['Claude', 'Anthropic', 'Claude Code', 'Fable', 'Haiku', 'Opus', 'Sonnet']),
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

function parseModels(block, fieldIndent) {
  const out = [];
  const marker = new RegExp('^ {' + fieldIndent + '}models:\\s*$');
  let inModels = false;
  let modelIndent = null;
  let current = null;
  for (const line of block) {
    if (!inModels) { if (marker.test(line)) inModels = true; continue; }
    if (!line.trim()) continue;
    const leading = /^(\s*)/.exec(line)[1].length;
    if (leading <= fieldIndent) break;
    const item = /^(\s*)-\s+([A-Za-z][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
    if (item && (modelIndent === null || item[1].length === modelIndent)) {
      modelIndent = item[1].length;
      if (current) out.push(current);
      current = {};
      current[item[2]] = unquote(item[3]);
      continue;
    }
    const field = /^(\s+)([A-Za-z][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
    if (current && field && field[1].length > modelIndent && !(field[2] in current)) current[field[2]] = unquote(field[3]);
  }
  if (current) out.push(current);
  const seen = new Set();
  return out.flatMap(m => {
    const key = m && (m.id || m.name || m.displayName || m.display_name);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ ...(m.id ? { id: m.id } : {}), ...(m.name ? { name: m.name } : {}), ...(m.displayName ? { displayName: m.displayName } : {}), ...(m.display_name ? { display_name: m.display_name } : {}) }];
  });
}

/** Return families whose approved keyword table matches any registered model id or display name. Case-insensitive substring match; digits never act as keywords. */
export function providerFamilies(provider) {
  const texts = [];
  for (const model of Array.isArray(provider?.models) ? provider.models : []) {
    for (const value of [model?.id, model?.name, model?.displayName, model?.display_name]) if (typeof value === 'string' && value) texts.push(value);
  }
  if (!texts.length) return [];
  const haystack = texts.join('\n').toLowerCase();
  return Object.keys(PROVIDER_FAMILY_KEYWORDS).filter(family => PROVIDER_FAMILY_KEYWORDS[family].some(keyword => haystack.includes(keyword.toLowerCase())));
}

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
      models: parseModels(block, fieldIndent),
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
