/** Resolve the official Codex CLI shipped inside the installed/current desktop app. No copy, shim, or stale LocalAppData clone. */
import fs from 'node:fs'; import path from 'node:path';
function versionParts(name) { const m=/^OpenAI\.Codex_(\d+(?:\.\d+)*)_/.exec(name); return m ? m[1].split('.').map(Number) : null; }
function newer(a,b) { const x=versionParts(a), y=versionParts(b); if(!x||!y)return 0; const n=Math.max(x.length,y.length); for(let i=0;i<n;i++){const d=(x[i]??0)-(y[i]??0);if(d)return d;} return a.localeCompare(b); }
/** Re-scan on each call so an app update that replaces the MSIX package redirects the next spawn automatically. */
export function discoverOfficialCodexExecutable({ env=process.env, platform=process.platform }={}) {
  if(platform!=='win32') return null;
  const roots=[]; for(const raw of [env.ProgramFiles,env.ProgramW6432,env['ProgramFiles(x86)']]) if(typeof raw==='string'&&raw.length>0&&!roots.includes(path.join(raw,'WindowsApps'))) roots.push(path.join(raw,'WindowsApps'));
  for(const root of roots){ let entries; try{ entries=fs.readdirSync(root,{withFileTypes:true}); }catch{ continue; } const packages=entries.filter(e=>e.isDirectory()&&versionParts(e.name)).map(e=>e.name).sort(newer).reverse(); for(const name of packages){const candidate=path.join(root,name,'app','resources','codex.exe');try{if(fs.statSync(candidate).isFile())return candidate;}catch{}} }
  return null;
}
export function resolveCodexExecutable(config={}) { if(typeof config.codexExecutable==='string'&&config.codexExecutable.trim()) return config.codexExecutable; return discoverOfficialCodexExecutable(); }
export const OFFICIAL_CODEX_MISSING = 'Official Codex desktop app CLI was not found under WindowsApps/OpenAI.Codex_*/app/resources/codex.exe. Install or update the official Codex app; no stale LocalAppData clone or PATH shim is used.';
