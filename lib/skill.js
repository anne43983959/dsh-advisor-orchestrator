/** Bundled formal Advisor skill provider (DSH rc.4 skills.registerProvider contract).
 * The home-installed copy has precedence when present (same package bytes); bundled assets serve portable installs without that home copy. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUNDLED_SKILL_NAME = 'advisor-orchestrator-modes';
export const BUNDLED_SKILL_PROVIDER = 'dsh-advisor-orchestrator';
export const BUNDLED_SKILL_RANK = 600;
export const BUNDLED_SKILL_DESCRIPTION = "Advisor（顾问）协作及 Orchestrator（指挥）协作临时升格操作指南。操作员（Operator，OPE）、首席操作员（Chief Operator，cOPE）、秘书OPE（Secretary Operator，sOPE）、普通操作员（Normal Operator，nOPE）与 ADV／ORC 的共同入口：先定义角色、模式与责任边界，再说明证据、沟通、首轮、增量续聊与恢复校准。索引指向四份角色分卷。";
const DEFAULT_SKILL_PATH = fileURLToPath(new URL('../assets/advisor-orchestrator-modes/SKILL.md', import.meta.url));

function stripFrontmatter(raw) {
  const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!match) throw new Error('bundled Advisor skill is missing YAML frontmatter');
  return raw.slice(match[0].length).replace(/^\r?\n/, '');
}

async function homeSkillInstalled(options = {}) {
  const home = options.homeDir ?? process.env.DSH_HOME; if (typeof home !== 'string' || home.length === 0) return false;
  try { const stat = await fs.stat(path.join(home, 'skills', BUNDLED_SKILL_NAME, 'SKILL.md')); return stat.isFile(); } catch { return false; }
}

export function createAdvisorSkillProvider(options = {}) {
  const skillPath = options.skillPath ?? DEFAULT_SKILL_PATH; const directory = path.dirname(skillPath);
  const summary = Object.freeze({
    name: BUNDLED_SKILL_NAME, description: BUNDLED_SKILL_DESCRIPTION,
    invocation: Object.freeze({ modelInvocable: true, userInvocable: true }), provider: BUNDLED_SKILL_PROVIDER,
    source: 'bundled', resourceBase: Object.freeze({ kind: 'directory', path: directory.split(path.sep).join('/') }),
  });
  return {
    name: BUNDLED_SKILL_PROVIDER,
    async list() { if (await homeSkillInstalled(options)) return { candidates: [], complete: true }; await fs.access(skillPath); return { candidates: [{ ...summary, rank: BUNDLED_SKILL_RANK, locator: skillPath }], complete: true }; },
    async get(candidate, lookup = {}) {
      if (candidate && candidate.name && candidate.name !== BUNDLED_SKILL_NAME) throw new Error('unknown bundled skill: ' + String(candidate.name));
      const raw = await fs.readFile(skillPath, { encoding: 'utf8', signal: lookup.signal });
      return { ...summary, content: stripFrontmatter(raw) };
    },
  };
}

export function registerAdvisorSkill(ctx, options = {}) {
  if (!ctx || !ctx.skills || typeof ctx.skills.registerProvider !== 'function') throw new TypeError('skills service is unavailable');
  return ctx.skills.registerProvider(() => createAdvisorSkillProvider(options));
}
