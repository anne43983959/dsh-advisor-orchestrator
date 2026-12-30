import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export const MIGRATION_TOOL_VERSION='3.0.0-dev.0';
export const V1_FILE='sessions.json', V2_FILE='sessions.v2.json', MARKER_FILE='sessions.v2.migration.json', V2_PENDING_FILE='sessions.v2.pending.json';
export const sha256Bytes=(b)=>crypto.createHash('sha256').update(b).digest('hex');
const validId=(x)=>typeof x==='string'&&x.length>0&&x.length<=256;
function writeJsonAtomic(file, obj) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp=file+'.tmp-'+process.pid+'-'+crypto.randomBytes(3).toString('hex'); fs.writeFileSync(tmp, JSON.stringify(obj,null,2)+'\n', { encoding:'utf8', mode:0o600 }); fs.renameSync(tmp,file); }
function readJson(file) { try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return null; } }
function removeQuiet(file) { try { fs.rmSync(file, { force: true }); } catch {} }
function writeMarkerCommit({ stateDir, marker, persistPending = true }) {
  const pendingFile=path.join(stateDir,V2_PENDING_FILE); const markerFile=path.join(stateDir,MARKER_FILE);
  if (persistPending) writeJsonAtomic(pendingFile, { version:1, marker });
  writeJsonAtomic(markerFile, marker);
  removeQuiet(pendingFile);
}
function validPendingFor(pending, { v2Sha, v1Exists, v1Sha }) {
  const m=pending && pending.version===1 ? pending.marker : null;
  if (!m || m.version!==1 || m.state!=='verified' || m.targetFile!==V2_FILE) return null;
  if (m.targetSha256!==v2Sha) return null;
  if (m.sourceSha256===null || m.sourceSha256===undefined) { if (v1Exists) return null; }
  else if (!v1Exists || m.sourceSha256!==v1Sha) return null;
  return m;
}
export function validateV1(raw){
  if(!raw||typeof raw!=='object'||raw.version!==1||!Array.isArray(raw.sessions)) throw Object.assign(new Error('source sessions.json is not a valid version-1 table'),{code:'MIGRATION_SOURCE_INVALID'});
  const seen=new Set();
  for(const s of raw.sessions){ if(!s||typeof s!=='object'||!validId(s.sessionId)||seen.has(s.sessionId)) throw Object.assign(new Error('invalid or duplicate sessionId in version-1 table'),{code:'MIGRATION_SOURCE_INVALID'}); seen.add(s.sessionId);
    if(s.lastStatus==='running'||s.currentInvocationId||s.antigravity?.running===true||s.antigravity?.status==='running') throw Object.assign(new Error('active ADV state detected; stop old DSH and retry offline'),{code:'MIGRATION_NOT_IDLE'});
  } return raw;
}
export function parseV1Bytes(buf){ let raw; try{raw=JSON.parse(buf.toString('utf8').replace(/^\uFEFF/,''));}catch{throw Object.assign(new Error('source sessions.json is not valid JSON'),{code:'MIGRATION_SOURCE_INVALID'});} return validateV1(raw); }
const stamp=(now)=>typeof now==='function'?now():Number(now);
export function buildV2(raw,{now=Date.now(),sourceSha256=null}={}){
  now=stamp(now);validateV1(raw); const sessions=[]; let codex=0,agy=0;
  for(const s of raw.sessions){ const lanes={}; const rawEntries=Array.isArray(s.entries)?s.entries:null; const transcript=typeof s.transcript==='string'?s.transcript:''; const hasThread=typeof s.codexThreadId==='string'&&s.codexThreadId.length>0;
    if(hasThread||rawEntries?.length||transcript.length){ codex++; lanes.codex1={family:'codex',nativeId:hasThread?s.codexThreadId:null,model:s.codexModel??null,reasoningEffort:s.codexReasoningEffort??null,promptVersion:s.codexPromptVersion??null,promptMode:s.codexPromptMode??null,firstTurnInjected:s.firstTurnInjected===true,entries:rawEntries??[],transcript,usage:null,status:'idle',updatedAt:Number(s.updatedAt)||null,configRevision:null}; }
    const a=s.antigravity&&typeof s.antigravity==='object'?s.antigravity:null; if(a&&(a.conversationId||a.transcript?.length||a.entries?.length||a.usage)){ agy++; lanes.agy1={family:'antigravity',nativeId:typeof a.conversationId==='string'?a.conversationId:null,model:a.model??null,promptVersion:a.promptVersion??null,promptMode:a.promptMode??null,entries:Array.isArray(a.entries)?a.entries:[],transcript:typeof a.transcript==='string'?a.transcript:'',usage:a.usage??null,status:'idle',updatedAt:Number(a.updatedAt)||null,configRevision:null}; }
    sessions.push({sessionId:s.sessionId,cwd:s.cwd??null,createdAt:Number(s.createdAt)||null,updatedAt:Number(s.updatedAt)||null,lanes});
  }
  return { table:{version:2,savedAt:new Date(now).toISOString(),migratedFrom:{format:'sessions.json',version:1,sourceSha256},sessions}, counts:{sessions:sessions.length,codex1:codex,agy1:agy,mappings:[...sessions.flatMap(s=>Object.entries(s.lanes).filter(([,v])=>v.nativeId).map(([lane,v])=>({sessionId:s.sessionId,lane,nativeId:v.nativeId})))]} };
}
export function canonicalTable(t){ return JSON.stringify(t,(k,v)=>k==='savedAt'||k==='toolVersion'||k==='verifiedAt'?undefined:v); }
export function serializeTable(t){ return JSON.stringify(t,null,2)+'\n'; }
export function planMigration({stateDir}){
  const src=path.join(stateDir,V1_FILE); if(!fs.existsSync(src)) throw Object.assign(new Error('legacy sessions.json not found'),{code:'MIGRATION_SOURCE_MISSING'});
  const buf=fs.readFileSync(src); const raw=parseV1Bytes(buf); const built=buildV2(raw,{sourceSha256:sha256Bytes(buf)}); return {sourceFile:src,sourceBytes:buf.length,sourceSha256:sha256Bytes(buf),raw,built};
}
export function verifyMigration({stateDir,writeMarker=true,now=Date.now}={}){
  now=stamp(now);const src=path.join(stateDir,V1_FILE),dst=path.join(stateDir,V2_FILE);
  if(!fs.existsSync(src)){
    if(!fs.existsSync(dst)) throw Object.assign(new Error('legacy sessions.json not found'),{code:'MIGRATION_SOURCE_MISSING'});
    const dstBuf=fs.readFileSync(dst); let actual; try{actual=JSON.parse(dstBuf.toString('utf8'));}catch{throw Object.assign(new Error('sessions.v2.json is not valid JSON'),{code:'MIGRATION_TARGET_INVALID'});}
    if(actual.migratedFrom) throw Object.assign(new Error('legacy sessions.json not found'),{code:'MIGRATION_SOURCE_MISSING'});
    const dstSha=sha256Bytes(dstBuf); const mf=path.join(stateDir,MARKER_FILE), pf=path.join(stateDir,V2_PENDING_FILE);
    const existing=readJson(mf); if(existing && existing.version===1 && existing.state==='verified' && existing.targetSha256===dstSha && (existing.sourceSha256===null||existing.sourceSha256===undefined)) return existing;
    const pending=readJson(pf); const recovered=validPendingFor(pending,{v2Sha:dstSha,v1Exists:false,v1Sha:null}); if(recovered){ if(writeMarker){ writeMarkerCommit({ stateDir, marker:recovered, persistPending:false }); } return recovered; }
    throw Object.assign(new Error('legacy sessions.json not found'),{code:'MIGRATION_SOURCE_MISSING'});
  }
  if(!fs.existsSync(dst)) throw Object.assign(new Error('sessions.v2.json not found; run migrate --write first'),{code:'MIGRATION_REQUIRED'});
  const srcBuf=fs.readFileSync(src),dstBuf=fs.readFileSync(dst); const raw=parseV1Bytes(srcBuf); let actual; try{actual=JSON.parse(dstBuf.toString('utf8'));}catch{throw Object.assign(new Error('sessions.v2.json is not valid JSON'),{code:'MIGRATION_TARGET_INVALID'});}
  if(actual.version!==2||!Array.isArray(actual.sessions)) throw Object.assign(new Error('sessions.v2.json is not version 2'),{code:'MIGRATION_TARGET_INVALID'});
  const srcSha=sha256Bytes(srcBuf), dstSha=sha256Bytes(dstBuf);
  if(actual.migratedFrom?.sourceSha256!==srcSha) throw Object.assign(new Error('legacy sessions.json changed after migration; refusing stale v2'),{code:'MIGRATION_DIVERGED'});
  const existing=readJson(path.join(stateDir,MARKER_FILE));
  if(existing && existing.version===1 && existing.state==='verified' && existing.targetSha256===dstSha && existing.sourceSha256===srcSha) return existing;
  const pending=readJson(path.join(stateDir,V2_PENDING_FILE));
  const pendingMarker=validPendingFor(pending,{v2Sha:dstSha,v1Exists:true,v1Sha:srcSha});
  if(pendingMarker){ if(writeMarker){ writeMarkerCommit({ stateDir, marker:pendingMarker, persistPending:false }); } return pendingMarker; }
  const expected=buildV2(raw,{sourceSha256:srcSha}).table; delete actual.savedAt; delete expected.savedAt; if(canonicalTable(actual)!==canonicalTable(expected)) throw Object.assign(new Error('migrated mapping verification failed'),{code:'MIGRATION_VERIFY_FAILED'});
  const counts={sessions:expected.sessions.length,codex1:0,agy1:0}; const mappings=[]; for(const s of expected.sessions){for(const [lane,v] of Object.entries(s.lanes)){if(lane==='codex1')counts.codex1++;if(lane==='agy1')counts.agy1++;if(v.nativeId)mappings.push({sessionId:s.sessionId,lane,nativeId:v.nativeId});}}
  const marker={version:1,state:'verified',toolVersion:MIGRATION_TOOL_VERSION,sourceFile:V1_FILE,sourceSha256:srcSha,targetFile:V2_FILE,targetSha256:dstSha,counts,mappings,verifiedAt:new Date(now).toISOString()};
  if(writeMarker){ writeMarkerCommit({ stateDir, marker }); }
  return marker;
}
export function migrateWrite({stateDir,backupDir=null,now=Date.now()}){
  now=stamp(now);const p=planMigration({stateDir}); const dst=path.join(stateDir,V2_FILE); if(fs.existsSync(dst)){ let ok=false; try{ const existing=verifyMigration({stateDir,writeMarker:true,now}); ok=true; return {alreadyMigrated:true,noop:true,marker:existing}; }catch{} if(!ok) throw Object.assign(new Error('sessions.v2.json already exists and differs; refusing overwrite'),{code:'MIGRATION_TARGET_EXISTS'}); }
  const bdir=backupDir?path.resolve(backupDir):path.join(stateDir,'migration-backups',new Date(now).toISOString().replace(/[:.]/g,'-')); fs.mkdirSync(bdir,{recursive:true}); const backup=path.join(bdir,V1_FILE); fs.writeFileSync(backup,fs.readFileSync(p.sourceFile),{mode:0o600});
  const table=p.built.table,text=serializeTable(table),tmp=dst+'.tmp-'+process.pid; fs.writeFileSync(tmp,text,{encoding:'utf8',mode:0o600}); fs.renameSync(tmp,dst);
  return {alreadyMigrated:false,backup,sourceSha256:p.sourceSha256,targetSha256:sha256Bytes(Buffer.from(text)),counts:p.built.counts,report:p.built.counts.mappings};
}
export function loadVerifiedV2({stateDir,now=Date.now(),initializeEmpty=true}={}){
  const v2=path.join(stateDir,V2_FILE),v1=path.join(stateDir,V1_FILE),mf=path.join(stateDir,MARKER_FILE),pf=path.join(stateDir,V2_PENDING_FILE);
  if(!fs.existsSync(v2)){
    if(fs.existsSync(v1)) throw Object.assign(new Error('legacy data requires offline sessions migration; run scripts/migrate-sessions.mjs plan/migrate --write/verify'),{code:'MIGRATION_REQUIRED'});
    if(fs.existsSync(mf)) throw Object.assign(new Error('v2 migration marker exists without sessions.v2.json'),{code:'MIGRATION_UNVERIFIED'});
    if(fs.existsSync(pf)){
      const orphanPending=readJson(pf); const om=orphanPending&&orphanPending.version===1?orphanPending.marker:null;
      const freshOrphan=om&&om.version===1&&om.state==='verified'&&(om.sourceSha256===null||om.sourceSha256===undefined)&&om.targetFile===V2_FILE;
      if(!freshOrphan) throw Object.assign(new Error('pending v2 commit exists without sessions.v2.json and cannot be recovered safely'),{code:'MIGRATION_RECOVERY_FAILED'});
      removeQuiet(pf);
    }
    if(!initializeEmpty) throw Object.assign(new Error('sessions.v2.json missing'),{code:'MIGRATION_REQUIRED'});
    const empty={version:2,savedAt:new Date(now).toISOString(),sessions:[]}; return {table:empty,marker:null,fresh:true};
  }
  const buf=fs.readFileSync(v2); let table; try{table=JSON.parse(buf.toString('utf8'));}catch{throw Object.assign(new Error('sessions.v2.json is corrupt'),{code:'STATE_CORRUPT'});} if(table.version!==2||!Array.isArray(table.sessions)) throw Object.assign(new Error('sessions.v2.json has unsupported version or shape'),{code:'STATE_UNSUPPORTED'});
  const v2Sha=sha256Bytes(buf); const v1Exists=fs.existsSync(v1); const v1Sha=v1Exists?sha256Bytes(fs.readFileSync(v1)):null; const marker=fs.existsSync(mf)?readJson(mf):null; const pending=fs.existsSync(pf)?readJson(pf):null;
  if(table.migratedFrom){
    if(!v1Exists) throw Object.assign(new Error('legacy sessions.json is missing for migrated v2 state'),{code:'MIGRATION_SOURCE_MISSING'});
    if(table.migratedFrom.sourceSha256 && table.migratedFrom.sourceSha256!==v1Sha) throw Object.assign(new Error('legacy v1 changed after verified migration; resolve history divergence'),{code:'MIGRATION_DIVERGED'});
  } else if(v1Exists) {
    throw Object.assign(new Error('legacy sessions.json appeared alongside a fresh v2 state; resolve history divergence'),{code:'MIGRATION_DIVERGED'});
  }
  if(marker && marker.sourceSha256 && v1Exists && marker.sourceSha256!==v1Sha) throw Object.assign(new Error('legacy v1 changed after verified migration; resolve history divergence'),{code:'MIGRATION_DIVERGED'});
  if(marker && !marker.sourceSha256 && marker.sourceSha256!==null && marker.sourceSha256!==undefined) throw Object.assign(new Error('v2 migration marker source is invalid'),{code:'MIGRATION_UNVERIFIED'});
  const markerMatches = marker && marker.version===1 && marker.state==='verified' && marker.targetSha256===v2Sha && ((marker.sourceSha256===null||marker.sourceSha256===undefined) ? !v1Exists : (v1Exists && marker.sourceSha256===v1Sha));
  if(markerMatches){ if(pending) removeQuiet(pf); return {table,marker,fresh:false}; }
  const recovered=validPendingFor(pending,{v2Sha,v1Exists,v1Sha});
  if(recovered){
    try{ writeMarkerCommit({ stateDir, marker:recovered, persistPending:false }); }
    catch(error){ throw Object.assign(new Error('pending v2 state is valid but marker repair failed: '+String(error?.message||error)),{code:'MIGRATION_UNVERIFIED'}); }
    return {table,marker:recovered,fresh:false,recovered:true};
  }
  if(!marker) throw Object.assign(new Error('v2 migration marker missing; run verify'),{code:'MIGRATION_UNVERIFIED'});
  if(marker.version!==1||marker.state!=='verified'||marker.targetSha256!==v2Sha) throw Object.assign(new Error('v2 bytes do not match verified migration marker'),{code:'MIGRATION_UNVERIFIED'});
  if(v1Exists&&marker.sourceSha256!==v1Sha) throw Object.assign(new Error('legacy v1 changed after verified migration; resolve history divergence'),{code:'MIGRATION_DIVERGED'});
  return {table,marker,fresh:false};
}
export function persistV2({stateDir,table,now=Date.now(),expectedSha256=undefined}){
  now=stamp(now);const file=path.join(stateDir,V2_FILE), mf=path.join(stateDir,MARKER_FILE), pf=path.join(stateDir,V2_PENDING_FILE);
  const v1=path.join(stateDir,V1_FILE); const v1Exists=fs.existsSync(v1); const v1Sha=v1Exists?sha256Bytes(fs.readFileSync(v1)):null;
  // Resolve any previous interrupted commit first; never overwrite the only pending recovery record.
  const priorPending=readJson(pf);
  if(fs.existsSync(pf) && priorPending){
    const fileExists=fs.existsSync(file); const diskSha=fileExists?sha256Bytes(fs.readFileSync(file)):null;
    if(!fileExists){
      const diskMarker=readJson(mf); const om=priorPending.marker;
      const freshOrphan=!v1Exists && !diskMarker && priorPending.version===1 && om && om.version===1 && om.state==='verified' && (om.sourceSha256===null||om.sourceSha256===undefined) && om.targetFile===V2_FILE;
      if(freshOrphan) removeQuiet(pf);
      else throw Object.assign(new Error('existing pending v2 commit has no target file and cannot be recovered safely'),{code:'MIGRATION_RECOVERY_FAILED'});
    } else {
      const priorMarker=validPendingFor(priorPending,{v2Sha:diskSha,v1Exists,v1Sha});
      if(priorMarker){
        try{ writeMarkerCommit({stateDir,marker:priorMarker,persistPending:false}); }
        catch(error){ throw Object.assign(new Error('previous pending v2 commit could not be repaired: '+String(error?.message||error)),{code:'MIGRATION_RECOVERY_FAILED'}); }
      } else {
        const diskMarker=readJson(mf); const diskMarkerOk=diskMarker&&diskMarker.version===1&&diskMarker.state==='verified'&&diskMarker.targetSha256===diskSha&&((diskMarker.sourceSha256===null||diskMarker.sourceSha256===undefined)?!v1Exists:(v1Exists&&diskMarker.sourceSha256===v1Sha));
        if(diskMarkerOk) removeQuiet(pf); else throw Object.assign(new Error('existing pending v2 commit is not recoverable; refusing new write'),{code:'MIGRATION_RECOVERY_FAILED'});
      }
    }
  }
  const currentSha=fs.existsSync(file)?sha256Bytes(fs.readFileSync(file)):null;
  if(expectedSha256!==undefined && currentSha!==expectedSha256) throw Object.assign(new Error('sessions.v2.json changed since this runtime loaded; refusing stale write'),{code:'STATE_CONFLICT'});
  const oldMarker=readJson(mf);
  if(oldMarker){ if(oldMarker.version!==1||oldMarker.state!=='verified') throw Object.assign(new Error('v2 migration marker is invalid'),{code:'MIGRATION_UNVERIFIED'}); if(oldMarker.sourceSha256&&v1Exists&&oldMarker.sourceSha256!==v1Sha) throw Object.assign(new Error('legacy v1 changed after verified migration; resolve divergence before writing v2'),{code:'MIGRATION_DIVERGED'}); }
  else if(v1Exists) throw Object.assign(new Error('legacy v1 exists without verified migration'),{code:'MIGRATION_REQUIRED'});
  table.version=2; table.savedAt=new Date(now).toISOString(); const text=serializeTable(table); const sha=sha256Bytes(Buffer.from(text));
  const marker = oldMarker ? { ...oldMarker, targetSha256:sha, updatedAt:new Date(now).toISOString() } : { version:1, state:'verified', toolVersion:MIGRATION_TOOL_VERSION, sourceFile:V1_FILE, sourceSha256:null, targetFile:V2_FILE, targetSha256:sha, counts:{sessions:table.sessions.length}, mappings:[], verifiedAt:new Date(now).toISOString() };
  writeJsonAtomic(pf, { version:1, marker });
  const tmp=file+'.tmp-'+process.pid+'-'+crypto.randomBytes(4).toString('hex');
  let replaced=false;
  try { fs.mkdirSync(stateDir,{recursive:true}); fs.writeFileSync(tmp,text,{encoding:'utf8',mode:0o600}); fs.renameSync(tmp,file); replaced=true; writeJsonAtomic(mf,marker); removeQuiet(pf); }
  catch(error){ removeQuiet(tmp); if(!replaced) removeQuiet(pf); if(replaced) { error.v2Replaced=true; error.targetSha256=sha; } throw error; }
  return sha;
}
