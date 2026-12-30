import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AdvisorError } from './contract.js';
import { LOGIN_LANES, CUSTOM_LANES } from './lanes.js';
import { discoverOfficialProviders, LANE_API_PROTOCOLS } from './official-providers.js';

const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_STATE = () => ({ version:1, revision:0, desiredRevision:0, login:{ codex1:{enabled:true}, agy1:{enabled:true}, cc1:{enabled:false} }, custom:{}, lanes:{} });
const cleanErr = (e) => String(e?.message || e || 'apply failed').replace(/(sk-|Bearer\s+)[A-Za-z0-9._-]+/gi,'[redacted]').slice(0,500);
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
function atomicWrite(file, text, mode=0o600){ fs.mkdirSync(path.dirname(file),{recursive:true}); const tmp=file+'.tmp-'+process.pid+'-'+randomBytes(3).toString('hex'); fs.writeFileSync(tmp,text,{encoding:'utf8',mode}); fs.renameSync(tmp,file); try{fs.chmodSync(file,mode);}catch{} }
function tomlString(v){ return JSON.stringify(String(v)); }
export function validateBaseUrl(raw){
  if(typeof raw!=='string'||raw.length<1||raw.length>2048||/[\u0000-\u001f\u007f\s]/.test(raw)) throw new AdvisorError('INVALID_ARGUMENTS','base_url is invalid');
  let u; try{u=new URL(raw);}catch{throw new AdvisorError('INVALID_ARGUMENTS','base_url must be an absolute URL');}
  if(!['https:','http:'].includes(u.protocol)) throw new AdvisorError('INVALID_ARGUMENTS','base_url must use https (http is allowed only for localhost)');
  if(u.username||u.password) throw new AdvisorError('INVALID_ARGUMENTS','base_url must not contain userinfo');
  const local=u.hostname==='localhost'||u.hostname==='127.0.0.1'||u.hostname==='[::1]';
  if(u.protocol==='http:'&&!local) throw new AdvisorError('INVALID_ARGUMENTS','http base_url is allowed only for localhost');
  if(/(api[_-]?key|secret|token|auth|password)=/i.test(u.search)) throw new AdvisorError('INVALID_ARGUMENTS','base_url must not contain credentials in query');
  return u;
}
export function claudeAuthModeFor(key){ return typeof key==='string'&&key.startsWith('sk-ant-oat')?'bearer':'x-api-key'; }
/** Read only a named credential value from DSH's central credentials file. Values never leave this module except to the target child environment. */
export function readCentralCredential(ref,{dshHome=process.env.DSH_HOME||null}={}){
  if(typeof ref!=='string'||!/^[A-Z][A-Z0-9_]{1,63}$/.test(ref)||!dshHome)return null;
  const file=path.join(dshHome,'.credentials.yaml'); let text; try{text=fs.readFileSync(file,'utf8');}catch{return null;}
  const lines=text.split(/\r?\n/); let inside=false,activeIndent=null;
  for(const line of lines){ if(/^refs:\s*$/.test(line)){inside=true;continue;} if(!inside)continue; if(/^\S/.test(line))break; const m=/^(\s+)([A-Z][A-Z0-9_]*):\s*(.*)$/.exec(line); if(!m)continue; if(activeIndent===null)activeIndent=m[1].length; if(m[1].length!==activeIndent)continue; if(m[2]!==ref)continue; let v=m[3].trim(); if(v.startsWith("'")&&v.endsWith("'"))v=v.slice(1,-1).replace(/''/g,"'"); else if(v.startsWith('"')&&v.endsWith('"')){try{v=JSON.parse(v);}catch{return null;}} return v.length>0?v:null; } return null;
}
export class SettingsStore {
  constructor({ pluginDir=PLUGIN_DIR, dshHome=process.env.DSH_HOME||null, profile=process.env.DSH_PROFILE||process.env.DSH_PROFILE_NAME||'web', hostKey=null, now=Date.now, providers=null }={}){
    this.pluginDir=pluginDir; this.dshHome=dshHome; this.profile=profile; this.now=now;
    const stableHome=path.resolve(String(dshHome||path.join(os.homedir(),'.dsh'))).toLowerCase();
    this.hostKey=hostKey||sha256(stableHome+'|'+profile).slice(0,12);
    this.root=path.join(pluginDir,'local','hosts',this.hostKey);
    this.file=path.join(this.root,'cli-settings.json');
    this.homesDir=path.join(this.root,'homes');
    this._injectedProviders=Array.isArray(providers)?providers:null;
    this.state=null; this._load();
  }
  _load(){ let d=null; try{d=JSON.parse(fs.readFileSync(this.file,'utf8'));}catch{} const base=DEFAULT_STATE(); if(d&&d.version===1&&typeof d.revision==='number'){ base.revision=d.revision; base.desiredRevision=d.desiredRevision??d.revision; base.login={...base.login,...(d.login||{})}; base.lanes=d.lanes||{}; base.custom={}; for(const id of CUSTOM_LANES){ const c=d.custom&&d.custom[id]; if(c&&typeof c.provider_id==='string'&&c.provider_id.trim()) base.custom[id]={provider_id:c.provider_id.trim()}; } } this.state=base; let normalized=false; for(const l of [...LOGIN_LANES,...CUSTOM_LANES]) if(!this.state.lanes[l]) { this.state.lanes[l]={desiredRevision:0,appliedRevision:0,configApplyState:LOGIN_LANES.includes(l)?'applied':'pending',generation:0,secretVersion:0,lastApplyError:null}; normalized=true; } for(const l of LOGIN_LANES){ const s=this.state.lanes[l]; if(s.desiredRevision===0&&s.appliedRevision===0&&s.configApplyState==='pending'&&!s.lastApplyError){s.configApplyState='applied';normalized=true;} } for(const l of CUSTOM_LANES){ const s=this.state.lanes[l]; if(!this.state.custom[l]&&s.configApplyState==='applied'){s.configApplyState='pending';s.lastApplyError='provider_selection_required';normalized=true;} } if(normalized) this._persist(); }
  _persist(){ atomicWrite(this.file,JSON.stringify(this.state,null,2)+'\n',0o600); }
  _discoverProviders(){ return this._injectedProviders ?? discoverOfficialProviders({dshHome:this.dshHome,profile:this.profile}); }
  listProviders(){ return this._discoverProviders().map(p=>({id:p.id,display_name:p.displayName||p.id,api:p.api})); }
  _providerFor(cli){ const id=this.state.custom[cli]&&this.state.custom[cli].provider_id; if(!id)return null; return this._discoverProviders().find(p=>p.id===id)||null; }
  _expectedProtocol(cli){ return LANE_API_PROTOCOLS[cli]||null; }
  _resolve(cli){ if(!CUSTOM_LANES.includes(cli))return {provider:null,key:null,error:'not_custom'}; const c=this.state.custom[cli]; if(!c||!c.provider_id)return {provider:null,key:null,error:'provider_not_selected'}; const p=this._providerFor(cli); if(!p)return {provider:null,key:null,error:'provider_not_found'}; if(p.api!==this._expectedProtocol(cli))return {provider:p,key:null,error:'provider_protocol_mismatch'}; const key=readCentralCredential(p.apiKeyEnv,{dshHome:this.dshHome}); if(!key)return {provider:p,key:null,error:'credential_ref_missing'}; return {provider:p,key,error:null}; }
  hostSummary(){ return { hostKey:this.hostKey, profile:this.profile, localRoot:this.root }; }
  _bump(cli){ const n=this.state.revision+1; this.state.revision=n; const s=this.state.lanes[cli]; s.desiredRevision=n; s.configApplyState='pending'; s.lastApplyError=null; }
  getApiKey(cli){ if(!CUSTOM_LANES.includes(cli))return null; return this._resolve(cli).key; }
  _publicCustom(cli){ const c=this.state.custom[cli]; if(!c||!c.provider_id)return null; const r=this._resolve(cli); return { provider_id:c.provider_id, provider:r.provider?{id:r.provider.id,display_name:r.provider.displayName||r.provider.id,api:r.provider.api}:null, configured:Boolean(r.key), ...(r.error?{reason:r.error}:{}) }; }
  publicState(extra={}){
    const lanes={}; for(const id of [...LOGIN_LANES,...CUSTOM_LANES]) { const s=this.state.lanes[id]; lanes[id]={ enabled:LOGIN_LANES.includes(id)?this.state.login[id]?.enabled===true:undefined, desiredRevision:s.desiredRevision, appliedRevision:s.appliedRevision, configApplyState:s.configApplyState, generation:s.generation, secretVersion:s.secretVersion, lastApplyError:s.lastApplyError||null, configured:CUSTOM_LANES.includes(id)?Boolean(this._resolve(id).key):undefined, config:CUSTOM_LANES.includes(id)?this._publicCustom(id):undefined }; }
    return { version:1, revision:this.state.revision, desiredRevision:this.state.desiredRevision??this.state.revision, host:this.hostSummary(), providers:this.listProviders(), login:{...this.state.login}, custom:Object.fromEntries(CUSTOM_LANES.map(id=>[id,this._publicCustom(id)])), lanes, ...extra };
  }
  setLoginEnabled(cli, enabled){ if(!LOGIN_LANES.includes(cli)) throw new AdvisorError('INVALID_ARGUMENTS','cli must be a login lane'); if(typeof enabled!=='boolean') throw new AdvisorError('INVALID_ARGUMENTS','enabled must be boolean'); this.state.login[cli]={enabled}; this._bump(cli); const s=this.state.lanes[cli]; s.appliedRevision=s.desiredRevision; s.generation+=1; s.configApplyState='applied'; s.lastApplyError=null; this._persist(); return this.publicState(); }
  saveApi(cli, input, { requireApply=false }={}){
    if(!CUSTOM_LANES.includes(cli)) throw new AdvisorError('INVALID_ARGUMENTS','cli must be a custom API lane');
    if(!input||typeof input!=='object'||Array.isArray(input)) throw new AdvisorError('INVALID_ARGUMENTS','body must be an object');
    if(Object.prototype.hasOwnProperty.call(input,'apiKey')||Object.prototype.hasOwnProperty.call(input,'api_key')) throw new AdvisorError('RAW_SECRET_REJECTED','API keys are managed by official DSH providers; raw keys are never accepted by this plugin');
    const allowed=['provider_id']; for(const k of Object.keys(input)) if(!allowed.includes(k)) throw new AdvisorError('INVALID_ARGUMENTS','unsupported field: '+k);
    const rawId=input.provider_id; if(typeof rawId!=='string'||!rawId.trim()) throw new AdvisorError('PROVIDER_REQUIRED','select a provider_id from the official DSH provider settings');
    const id=rawId.trim(); if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(id)) throw new AdvisorError('INVALID_ARGUMENTS','provider_id is invalid');
    const provider=this._discoverProviders().find(p=>p.id===id); if(!provider) throw new AdvisorError('API_PROVIDER_NOT_FOUND','provider_id is not configured in official DSH settings');
    if(provider.api!==this._expectedProtocol(cli)) throw new AdvisorError('API_PROTOCOL_MISMATCH','provider '+provider.id+' uses '+provider.api+'; '+cli+' requires '+this._expectedProtocol(cli));
    try{ validateBaseUrl(provider.baseURL); }catch{ throw new AdvisorError('API_PROVIDER_INVALID','official provider endpoint is invalid'); }
    if(!readCentralCredential(provider.apiKeyEnv,{dshHome:this.dshHome})) throw new AdvisorError('CREDENTIAL_REF_MISSING','the selected official provider has no configured central credential alias');
    const prev=this.state.custom[cli]||null; const s=this.state.lanes[cli];
    if(prev?.provider_id!==provider.id) s.secretVersion+=1;
    this.state.custom[cli]={provider_id:provider.id};
    this._bump(cli); s.configApplyState='pending'; s.lastApplyError=null; this._persist();
    if(requireApply) return this.apply(cli,this.state.lanes[cli].desiredRevision);
    return this.publicState();
  }
  clearApiProvider(cli){ if(!CUSTOM_LANES.includes(cli)) throw new AdvisorError('INVALID_ARGUMENTS','cli must be a custom API lane'); delete this.state.custom[cli]; this.state.lanes[cli].secretVersion=0; this._bump(cli); this.state.lanes[cli].configApplyState='failed'; this.state.lanes[cli].lastApplyError='provider_cleared'; this._persist(); return this.publicState(); }
  clearApiKey(cli){ return this.clearApiProvider(cli); }
  _codexConfigText(p){ return 'model_provider = "advisor_api1"\n\n[model_providers.advisor_api1]\nname = "Advisor API1"\nbase_url = '+tomlString(p.baseURL)+'\nwire_api = "responses"\nenv_key = "ADVISOR_CODEX2_API_KEY"\n'; }
  _appliedBase(cli,p){ const s=this.state.lanes[cli]; return {cli,revision:s.desiredRevision,providerId:p.id,providerApi:p.api,keyRef:p.apiKeyEnv,secretVersion:s.secretVersion}; }
  _expectedMaterialized(cli,r){
    const p=r.provider; const base=this._appliedBase(cli,p);
    if(cli==='codex2'){ const text=this._codexConfigText(p); const home=path.join(this.homesDir,'codex2'); return { appliedFile:path.join(home,'advisor-applied.json'), applied:{...base,sha256:sha256(text)}, file:path.join(home,'config.toml'), text }; }
    if(cli==='agy2'){ const home=path.join(this.homesDir,'agy2'); return { appliedFile:path.join(home,'.gemini','antigravity-cli','advisor-applied.json'), applied:base, file:path.join(home,'.gemini','antigravity-cli','settings.json'), text:JSON.stringify({modelProvider:'gemini'},null,2)+'\n' }; }
    const home=path.join(this.homesDir,'cc2'); return { appliedFile:path.join(home,'advisor-applied.json'), applied:{...base,auth_mode:claudeAuthModeFor(r.key)}, file:null, text:null };
  }
  _materialize(cli){
    const r=this._resolve(cli); const p=r.provider; if(!p) throw new AdvisorError('API_PROVIDER_NOT_FOUND','official API provider is not configured'); if(r.error==='provider_protocol_mismatch') throw new AdvisorError('API_PROTOCOL_MISMATCH','selected provider protocol does not match lane '+cli); if(!r.key) throw new AdvisorError('CREDENTIAL_REF_MISSING','central credential alias for provider is missing');
    const expected=this._expectedMaterialized(cli,r);
    if(cli==='codex2'){ atomicWrite(expected.file,expected.text,0o600); atomicWrite(expected.appliedFile,JSON.stringify(expected.applied),0o600); }
    else if(cli==='agy2'){ atomicWrite(expected.file,expected.text,0o600); atomicWrite(expected.appliedFile,JSON.stringify(expected.applied),0o600); }
    else if(cli==='cc2'){ atomicWrite(expected.appliedFile,JSON.stringify(expected.applied),0o600); }
  }
  verifyApplied(cli){
    if(!CUSTOM_LANES.includes(cli)) return;
    const s=this.state.lanes[cli]; if(!s||s.configApplyState!=='applied'||s.appliedRevision!==s.desiredRevision) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED',cli+' configuration is not applied; save/apply settings and retry');
    const r=this._resolve(cli); const p=r.provider; if(!p) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED',cli+' official API provider is no longer configured; re-apply settings'); if(r.error) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED',cli+' official API provider is not usable ('+r.error+'); re-apply settings'); if(!r.key) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED',cli+' central credential alias is missing; re-apply settings');
    const expected=this._expectedMaterialized(cli,r); let actualText=null;
    if(expected.file){ try{ actualText=fs.readFileSync(expected.file,'utf8'); }catch{} if(actualText!==expected.text) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED',cli+' materialized CLI configuration is missing or differs from the current official provider; re-apply settings'); }
    let applied=null; try{ applied=JSON.parse(fs.readFileSync(expected.appliedFile,'utf8')); }catch{}
    const want=expected.applied; const ok=Boolean(applied)&&applied.cli===want.cli&&applied.revision===want.revision&&applied.providerId===want.providerId&&applied.providerApi===want.providerApi&&applied.keyRef===want.keyRef&&applied.secretVersion===want.secretVersion&&(want.auth_mode===undefined||applied.auth_mode===want.auth_mode)&&(want.sha256===undefined||applied.sha256===want.sha256);
    if(!ok) throw new AdvisorError('CLI_CONFIG_NOT_APPLIED',cli+' applied configuration record is missing or stale; re-apply settings');
  }
  apply(cli, expectedRevision){ if(![...LOGIN_LANES,...CUSTOM_LANES].includes(cli)) throw new AdvisorError('INVALID_ARGUMENTS','unknown cli'); const s=this.state.lanes[cli]; if(!Number.isInteger(expectedRevision)||expectedRevision!==s.desiredRevision) throw new AdvisorError('REVISION_CONFLICT','expectedRevision does not match desiredRevision'); if(LOGIN_LANES.includes(cli)){ s.appliedRevision=s.desiredRevision; s.generation+=1; s.configApplyState='applied'; s.lastApplyError=null; this._persist(); return this.publicState(); } try{ const r=this._resolve(cli); if(!r.provider) throw new AdvisorError('API_PROVIDER_NOT_FOUND',r.error==='provider_not_selected'?'select an official API provider first':'selected official API provider is no longer configured'); if(r.error==='provider_protocol_mismatch') throw new AdvisorError('API_PROTOCOL_MISMATCH','selected provider protocol does not match lane '+cli); if(!r.key) throw new AdvisorError('CREDENTIAL_REF_MISSING','central credential alias for provider is missing'); this._materialize(cli); s.appliedRevision=s.desiredRevision; s.generation+=1; s.configApplyState='applied'; s.lastApplyError=null; this._persist(); return this.publicState(); }catch(e){ s.configApplyState='failed'; s.lastApplyError=cleanErr(e); this._persist(); if(e instanceof AdvisorError) throw e; throw new AdvisorError('CLI_CONFIG_NOT_APPLIED',cleanErr(e)); } }
  configFor(cli){ if(!CUSTOM_LANES.includes(cli)) return null; const r=this._resolve(cli); if(!r.provider||!r.key||r.error) return null; return {provider_id:r.provider.id,provider_api:r.provider.api,base_url:r.provider.baseURL,key_ref:r.provider.apiKeyEnv,apiKey:r.key,auth_mode:claudeAuthModeFor(r.key),home:path.join(this.homesDir,cli)}; }
  enabled(cli){ if(LOGIN_LANES.includes(cli)) return this.state.login[cli]?.enabled===true; const r=this._resolve(cli); return this.state.lanes[cli]?.configApplyState==='applied'&&Boolean(r.provider)&&!r.error; }
  runtimeStatus(cli, extra={}){ const l=this.state.lanes[cli]; const enabled=this.enabled(cli); let state=enabled?'ready':'disabled'; let reason=null; if(CUSTOM_LANES.includes(cli)){ const r=this._resolve(cli); if(!r.provider||r.error){state='unconfigured';reason=r.error||'provider_not_selected';} else if(l.configApplyState!=='applied'||l.appliedRevision!==l.desiredRevision){state='stale';reason='CLI_CONFIG_NOT_APPLIED';} } if(extra.binary===false){state='missing_binary';reason='CLI_NOT_INSTALLED';} if(extra.reason){state='unavailable';reason=extra.reason;} return { cli, ...this.publicState().lanes[cli], state, reason, ...extra }; }
}
