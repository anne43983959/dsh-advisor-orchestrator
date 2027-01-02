import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { AdvisorError } from './contract.js';
const SESSION_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const delay=(ms)=>new Promise(r=>setTimeout(r,ms));
function redact(s){return String(s||'').replace(/(sk-ant-|sk-|Bearer\s+)[A-Za-z0-9._-]+/gi,'[redacted]').replace(/[\r\n]+/g,' | ').slice(-1200);}
function killTree(child){if(!child||child.exitCode!==null||child.signalCode!==null)return;if(process.platform==='win32'&&child.pid){try{spawnSync('taskkill',['/pid',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:5000});}catch{}}try{child.kill('SIGTERM');}catch{}}
function systemEnv(){const out={};for(const k of ['SystemRoot','WINDIR','PATH','PATHEXT','TEMP','TMP','COMSPEC','USERNAME','USERPROFILE','HOMEDRIVE','HOMEPATH','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE','PROCESSOR_IDENTIFIER','OS','LANG','LC_ALL']){if(process.env[k]!==undefined)out[k]=process.env[k];}return out;}
export function normalizeClaudeConfig(o={}){
  const mode=o.mode==='login'?'login':'custom-api3'; const command=o.command??process.env.DSH_ADVISOR_CC1_CLI??null;
  if(o.home!==undefined&&typeof o.home!=='string')throw new AdvisorError('INVALID_CONFIG','home must be a string');
  const maxOutputChars=o.maxOutputChars??256000; if(!Number.isInteger(maxOutputChars)||maxOutputChars<1024||maxOutputChars>4000000)throw new AdvisorError('INVALID_CONFIG','maxOutputChars out of range');
  if(o.baseArgs!==undefined&&(!Array.isArray(o.baseArgs)||o.baseArgs.some(v=>typeof v!=='string')))throw new AdvisorError('INVALID_CONFIG','baseArgs must be an array of strings');
  return {mode,command,baseArgs:Array.isArray(o.baseArgs)?[...o.baseArgs]:[],home:o.home??null,env:{...(o.env??{})},model:o.model??null,apiKey:o.apiKey??null,baseUrl:o.baseUrl??null,authMode:o.authMode??'bearer',inheritEnv:o.inheritEnv===true,maxOutputChars};
}
export class ClaudeCodeAdapter{
  constructor(overrides={}){this.config=normalizeClaudeConfig(overrides);this._activeChild=null;this._activeInterrupt=null;this._disposed=false;}
  _args(sessionId,model){
    const a=['--print','--input-format','text','--output-format','stream-json','--verbose','--include-partial-messages','--setting-sources','user','--permission-prompts','none','--tools','Read,Glob,Grep'];
    if(sessionId){if(typeof sessionId!=='string'||!SESSION_ID.test(sessionId))throw new AdvisorError('INVALID_SESSION_ID','Claude native session id is invalid');a.push('--resume',sessionId);}
    if(model){if(!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(model))throw new AdvisorError('INVALID_CONFIG','Claude model id is invalid');a.push('--model',model);}
    return a;
  }
  _env(){
    const c=this.config;
    if(c.mode==='login'){
      const env={...(c.inheritEnv?process.env:systemEnv())};
      for(const k of ['ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL','ANTHROPIC_MODEL','ANTHROPIC_DEFAULT_SONNET_MODEL','ANTHROPIC_DEFAULT_OPUS_MODEL'])delete env[k];
      for(const [k,v] of Object.entries(c.env))if(v===null)delete env[k];else if(v!==undefined)env[k]=v;
      return env;
    }
    const env={...systemEnv(),...(c.inheritEnv?process.env:{}),...(c.inheritEnv?{}:{})};
    for(const k of ['OPENAI_API_KEY','CODEX_API_KEY','GEMINI_API_KEY','GOOGLE_API_KEY','GOOGLE_GEMINI_BASE_URL','ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','ANTHROPIC_BASE_URL'])delete env[k];
    if(!c.home||!c.apiKey||!c.baseUrl)throw new AdvisorError('CLI_CONFIG_NOT_APPLIED','Claude API3 lane is not fully applied');
    env.CLAUDE_CONFIG_DIR=c.home;env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1';env.DISABLE_AUTOUPDATER='1';env.ANTHROPIC_BASE_URL=c.baseUrl;
    if(c.authMode==='x-api-key')env.ANTHROPIC_API_KEY=c.apiKey;else env.ANTHROPIC_AUTH_TOKEN=c.apiKey;
    for(const [k,v] of Object.entries(c.env))if(v!==undefined)env[k]=v;
    return env;
  }
  runTurn({sessionId=null,prompt,cwd,onEvent=()=>{},signal}={}){
    if(this._disposed)return Promise.reject(new AdvisorError('CANCELLED','Claude runtime was disposed'));
    if(typeof prompt!=='string'||!prompt.trim())return Promise.reject(new AdvisorError('INVALID_ARGUMENTS','prompt must be non-empty'));
    if(signal?.aborted)return Promise.reject(new AdvisorError('CANCELLED','Claude turn cancelled before start'));
    if(typeof cwd!=='string'||!cwd.trim())return Promise.reject(new AdvisorError('WORKSPACE_UNAVAILABLE','calling DSH session has no workspace cwd'));
    const c=this.config;let command=c.command;if(!command)return Promise.reject(new AdvisorError('CLAUDE_CLI_NOT_FOUND','Claude Code CLI is not configured in the plugin toolchain'));
    let args;try{args=[...c.baseArgs,...this._args(sessionId,c.mode==='custom-api3'?(c.model||null):null)];}catch(e){return Promise.reject(e);}
    if(process.platform==='win32'&&/\.(cmd|bat)$/i.test(command)){const line='"'+command+'" '+args.map(a=>'"'+String(a).replace(/"/g,'\\"')+'"').join(' ');args=['/d','/s','/c',line];command=process.env.ComSpec||'cmd.exe';}
    let env;try{env=this._env();}catch(e){return Promise.reject(e);}
    return new Promise((resolve,reject)=>{
      let child;try{child=spawn(command,args,{cwd,env,stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false});}catch(e){reject(new AdvisorError('CLAUDE_SPAWN_FAILED',redact(e.message)));return;}
      let settled=false,aborted=false,buffer='',stderrText='',nativeId=null,result=null,streamed='',eventCount=0,usage=null,lastAssistantText='';const errors=[];this._activeChild=child;this._activeInterrupt=()=>{aborted=true;};
      const cleanup=()=>{signal?.removeEventListener('abort',onAbort);if(this._activeChild===child){this._activeChild=null;this._activeInterrupt=null;}};const finish=(fn,v)=>{if(settled)return;settled=true;cleanup();fn(v);};const onAbort=()=>{aborted=true;killTree(child);};signal?.addEventListener('abort',onAbort,{once:true});const emit=e=>{try{onEvent(e);}catch{}};
      const handle=line=>{if(!line.trim())return;let ev;try{ev=JSON.parse(line);}catch{return;}if(!ev||typeof ev!=='object')return;eventCount++;emit(ev);
        if(ev.type==='system'&&ev.subtype==='init'&&typeof ev.session_id==='string')nativeId=ev.session_id;
        if(ev.type==='stream_event'&&ev.event?.type==='content_block_delta'&&ev.event.delta?.type==='text_delta'&&typeof ev.event.delta.text==='string')streamed+=ev.event.delta.text;
        if(ev.type==='assistant'&&Array.isArray(ev.message?.content)){const t=ev.message.content.filter(p=>p?.type==='text'&&typeof p.text==='string').map(p=>p.text).join('');if(t)lastAssistantText=t;}
        if(ev.type==='result'){result=ev;if(typeof ev.session_id==='string')nativeId=ev.session_id;if(ev.usage&&typeof ev.usage==='object')usage=ev.usage;if(ev.is_error===true||ev.subtype!=='success')errors.push(String(ev.result||ev.error||('Claude result '+ev.subtype||'error')));}
      };
      child.stdout?.setEncoding('utf8');child.stderr?.setEncoding('utf8');child.stderr?.on('data',ch=>{stderrText=(stderrText+ch).slice(-8000);});child.stdout?.on('data',ch=>{buffer+=ch;let i;while((i=buffer.indexOf('\n'))>=0){const l=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);handle(l);}if(buffer.length>1048576){buffer='';errors.push('Claude stdout line exceeded limit');}});
      child.on('error',e=>finish(reject,new AdvisorError('CLAUDE_SPAWN_FAILED',redact(e.message))));
      child.stdin?.on('error',()=>{});
      child.on('close',(code,sig)=>{if(buffer.trim()){handle(buffer.replace(/\r$/,'') );buffer='';}if(aborted||signal?.aborted){finish(reject,new AdvisorError('CANCELLED','Claude turn was cancelled'));return;}if(code!==0){const raw=stderrText||errors[0]||('exit '+(code??sig));const login=/not logged in|please run \/login|authentication/i.test(String(raw));finish(reject,new AdvisorError(login?'LOGIN_REQUIRED':'CLAUDE_FAILED',redact(raw)));return;}if(errors.length){const raw=errors.join(' | ');const login=/not logged in|please run \/login|authentication/i.test(raw);finish(reject,new AdvisorError(login?'LOGIN_REQUIRED':'CLAUDE_FAILED',redact(raw)));return;}const out=result&&typeof result.result==='string'&&result.result.length?result.result:(streamed||lastAssistantText);if(!out||!out.trim()){finish(reject,new AdvisorError('CLAUDE_EMPTY_ANSWER','Claude completed without visible final answer'));return;}if(!nativeId||!SESSION_ID.test(nativeId)){finish(reject,new AdvisorError('CLAUDE_PROTOCOL_ERROR','Claude did not report a valid native session id'));return;}if(out.length>c.maxOutputChars){finish(reject,new AdvisorError('CLAUDE_OUTPUT_LIMIT','Claude output exceeded limit'));return;}finish(resolve,{nativeId,output:out,usage,eventCount});});
      if(child.stdin)child.stdin.end(prompt,'utf8');
    });
  }
  dispose(){try{this._activeInterrupt?.();}catch{}const child=this._activeChild;if(child)killTree(child);}
  get childPid(){return this._activeChild?.pid??null;}
  async disposeAsync(){this._disposed=true;const child=this._activeChild;if(!child)return;try{this._activeInterrupt?.();}catch{}let closed;if(child.exitCode===null&&child.signalCode===null)closed=new Promise(r=>child.once('close',r));killTree(child);if(closed)await Promise.race([closed,delay(2500)]);if(child.exitCode===null&&child.signalCode===null)throw new AdvisorError('RUNTIME_REAP_FAILED','Claude process tree did not close after termination');}
}
