/** Six fixed Advisor lanes: three official-login CLIs and three isolated custom-API CLIs. */
export const LANES = Object.freeze([
  Object.freeze({ id:'codex1', family:'codex', authMode:'login', advisor:'ChatGPT Advisor', terminal:'Codex', short:'Codex', quotaKey:'codex', selectable:true, legacy:'codex' }),
  Object.freeze({ id:'codex2', family:'codex', authMode:'custom', advisor:'ChatGPT Advisor', terminal:'Codex', short:'Codex', quotaKey:null, selectable:true, api:'API1' }),
  Object.freeze({ id:'agy1', family:'antigravity', authMode:'login', advisor:'Gemini Advisor', terminal:'Antigravity', short:'AGY', quotaKey:'agy', selectable:true, legacy:'agy' }),
  Object.freeze({ id:'agy2', family:'antigravity', authMode:'custom', advisor:'Gemini Advisor', terminal:'Antigravity', short:'AGY', quotaKey:null, selectable:true, api:'API2' }),
  Object.freeze({ id:'cc1', family:'claude', authMode:'login', advisor:'Claude Advisor', terminal:'Claude Code', short:'CC', quotaKey:'claude-code', selectable:true }),
  Object.freeze({ id:'cc2', family:'claude', authMode:'custom', advisor:'Claude Advisor', terminal:'Claude Code', short:'CC', quotaKey:null, selectable:true, api:'API3' }),
]);
export const LANE_IDS = Object.freeze(LANES.map(l=>l.id));
export const LANE_BY_ID = Object.freeze(Object.fromEntries(LANES.map(l=>[l.id,l])));
export const LOGIN_LANES = Object.freeze(['codex1','agy1','cc1']);
export const CUSTOM_LANES = Object.freeze(['codex2','agy2','cc2']);
export function isLane(v){ return typeof v==='string' && Object.prototype.hasOwnProperty.call(LANE_BY_ID,v); }
export function getLane(v){ if(!isLane(v)) return null; return LANE_BY_ID[v]; }
export function lanesForFamily(family){ return LANES.filter(l=>l.family===family); }
export function publicLane(l){ return { cli:l.id, family:l.family, advisor:l.advisor, terminal:l.terminal, short:l.short, authMode:l.authMode, auth:l.authMode, quotaKey:l.quotaKey, api:l.api??null }; }
