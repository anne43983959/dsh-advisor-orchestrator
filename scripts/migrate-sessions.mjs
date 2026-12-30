#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planMigration, migrateWrite, verifyMigration } from '../lib/migration-core.js';
function parse(argv){ const out={cmd:argv[0]||'plan',stateDir:process.env.DSH_HOME?path.join(process.env.DSH_HOME,'advisor-orchestrator'):path.join(os.homedir(),'.dsh','advisor-orchestrator'),write:false,report:null,backupDir:null}; for(let i=1;i<argv.length;i++){const a=argv[i];if(a==='--write')out.write=true;else if(a==='--state-dir')out.stateDir=path.resolve(argv[++i]);else if(a==='--report')out.report=path.resolve(argv[++i]);else if(a==='--backup-dir')out.backupDir=path.resolve(argv[++i]);else throw Object.assign(new Error('unknown option '+a),{code:'INVALID_OPTIONS'});} return out; }
try{ const o=parse(process.argv.slice(2)); let out;
  if(o.cmd==='plan'){ const p=planMigration({stateDir:o.stateDir}); out={ok:true,command:'plan',stateDir:o.stateDir,sourceFile:path.basename(p.sourceFile),sourceBytes:p.sourceBytes,sourceSha256:p.sourceSha256,counts:{sessions:p.built.counts.sessions,codex1:p.built.counts.codex1,agy1:p.built.counts.agy1},wouldWrite:path.join(o.stateDir,'sessions.v2.json')}; }
  else if(o.cmd==='migrate'){ if(!o.write) throw Object.assign(new Error('migrate requires explicit --write'),{code:'INVALID_OPTIONS'}); const r=migrateWrite({stateDir:o.stateDir,backupDir:o.backupDir}); out={ok:true,command:'migrate',alreadyMigrated:!!r.alreadyMigrated,...(r.backup?{backup:r.backup}:{}),...(r.counts?{counts:r.counts}:{}),...(r.alreadyMigrated?{marker:r.marker}:{})}; }
  else if(o.cmd==='verify'){ out={ok:true,command:'verify',...verifyMigration({stateDir:o.stateDir})}; }
  else throw Object.assign(new Error('command must be plan, migrate or verify'),{code:'INVALID_OPTIONS'});
  if(o.report){ if(!out.ok)throw Error('report only on ok'); const rpt=o.cmd==='plan'?out:{...out}; fs.writeFileSync(o.report,JSON.stringify(rpt,null,2)+'\n',{encoding:'utf8',mode:0o600}); }
  process.stdout.write(JSON.stringify(out,null,2)+'\n');
}catch(e){ process.stderr.write(JSON.stringify({ok:false,code:e.code||'MIGRATION_ERROR',message:String(e.message||e)})+'\n'); process.exitCode=1; }
