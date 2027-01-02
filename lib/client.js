/* dsh-advisor-orchestrator client: one plugin-owned, read-only Advisor terminal tab per DSH session in the right sidebar. */
window.__ModuleLoader__.load({
  id: 'dsh-advisor-orchestrator',
  factory: function (require) {
    var React = require('react');
    var API = '/api/dsh-advisor-orchestrator/control';
    var QUOTA_API = '/api/dsh-advisor-orchestrator/quota';
    var NETWORK_TARGET_API = '/api/dsh-advisor-orchestrator/network-target';
    var NETWORK_PROBE_URLS = {
      codex1: ['https://chatgpt.com/robots.txt'],
      agy1: ['https://gemini.google.com/robots.txt'],
      cc1: ['https://claude.ai/favicon.ico'],
    };
    var ACTIVITY_API = '/api/dsh-advisor-orchestrator/activity';
    var POLICY_API = '/api/dsh-advisor-orchestrator/session-policy';
    var DISPLAY_API = '/api/dsh-advisor-orchestrator/display';
    var ACTIVITY_SLOT_ID = 'advisor-cli-activity';
    var TAB_ID = 'dsh-advisor-orchestrator';
    var TAB_KIND = 'advisor-terminal';
    var CSS = [
      '.dao-page{height:100%;min-height:0;overflow:hidden;display:flex;flex-direction:column;box-sizing:border-box;padding:12px 12px 14px;background:var(--dsw-alias-bg-base,#111317);color:var(--dsw-alias-label-primary,#eceff4);font-family:inherit}',
      '.dao-inner{width:100%;height:100%;min-height:0;flex:1 1 auto;overflow:hidden;box-sizing:border-box;display:flex;flex-direction:column;gap:10px}',
      '.dao-head,.dao-session,.dao-statusbar,.dao-quota,.dao-error,.dao-note{flex:0 0 auto}',
      '.dao-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.dao-title{margin:0;font-size:16px;line-height:24px;font-weight:600}',
      '.dao-desc{margin:2px 0 0;font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary,#a5adba)}',
      '.dao-controls{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.dao-btn{font-family:inherit;font-size:12px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));background:var(--dsw-alias-bg-layer-2,#1d2027);color:inherit;padding:5px 9px;min-height:30px;box-sizing:border-box;cursor:pointer}',
      '.dao-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,127,127,.18))}.dao-btn:disabled{opacity:.45;cursor:not-allowed}',
      '.dao-btn-danger{color:#ff9a9a;border-color:rgba(255,110,110,.38)}',
      '.dao-btn-mode{color:#93c5fd;border-color:rgba(125,211,252,.36);background:rgba(56,189,248,.075)}',
      '.dao-btn-mode:hover:not(:disabled){background:rgba(56,189,248,.15)}',
      '.dao-ip-check{appearance:none;display:inline-flex;align-items:center;gap:5px;cursor:pointer;user-select:none;font-family:inherit;font-size:12px;font-weight:600;line-height:16px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));background:var(--dsw-alias-bg-layer-2,#1d2027);color:var(--dsw-alias-label-secondary,#a5adba);padding:5px 9px;min-height:30px;box-sizing:border-box;white-space:nowrap}',
      '.dao-ip-check.is-network-running{color:#4ade80;border-color:rgba(74,222,128,.55);background:rgba(34,197,94,.085)}',
      '.dao-ip-check.is-network-down{color:#f87171;border-color:rgba(248,113,113,.58);background:rgba(248,113,113,.08)}',
      '.dao-ip-check.is-network-idle{color:#60a5fa;border-color:rgba(96,165,250,.72);background:rgba(59,130,246,.09)}',
      '.dao-ip-check.is-checking{color:#94a3b8;border-color:rgba(148,163,184,.35);background:rgba(148,163,184,.065)}',
      '.dao-ip-check:disabled{cursor:progress;opacity:.85}',
      '.dao-ip-check:hover{filter:brightness(1.15)}.dao-ip-check:active{transform:translateY(1px)}.dao-ip-check:focus-visible{outline:2px solid currentColor;outline-offset:2px}',
      '.dao-ip-check-dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:0 0 auto}',
      '.dao-statusbar{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-secondary,#a5adba)}',
      '.dao-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;line-height:15px}',
      '.dao-pill-id{max-width:100%;white-space:normal;overflow-wrap:anywhere;word-break:break-all;text-align:left;line-height:1.45}',
      '.dao-quota{display:block;white-space:nowrap;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;-ms-overflow-style:none;min-width:0;font-size:10px;line-height:15px;color:var(--dsw-alias-label-secondary,#a5adba)}',
      '.dao-quota::-webkit-scrollbar{display:none}',
      '.dao-quota-title{display:inline;color:var(--dsw-alias-label-tertiary,#7e8898);letter-spacing:.2px;white-space:nowrap}',
      '.dao-quota-brand{font-weight:750;color:#7dd3fc;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.dao-quota-agy .dao-quota-brand{color:#5eead4}',
      '.dao-quota-meters{display:inline}',
      '.dao-quota-meter{display:inline;white-space:nowrap}',
      '.dao-quota-label{display:inline;color:var(--dsw-alias-label-secondary,#a5adba);white-space:nowrap}',
      '.dao-quota-track{display:inline-block;width:200px;height:6px;margin:0 3px;vertical-align:middle;border-radius:999px;background:rgba(148,163,184,.18);overflow:hidden;box-shadow:inset 0 0 0 1px rgba(148,163,184,.12);box-sizing:content-box}',
      '.dao-quota-fill{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#38bdf8,#7dd3fc);transition:width .25s ease}',
      '.dao-quota-agy .dao-quota-fill{background:linear-gradient(90deg,#2dd4bf,#5eead4)}',
      '.dao-quota-claude-code .dao-quota-brand{color:#f0b49b}.dao-quota-claude-code .dao-quota-fill{background:linear-gradient(90deg,#d97757,#f0b49b)}',
      '.dao-quota-fill.is-empty{width:0!important;background:transparent}',
      '.dao-quota-value{display:inline;color:var(--dsw-alias-label-primary,#eceff4);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-variant-numeric:tabular-nums}',
      '.dao-quota-value.is-empty{color:#7e8898}',
      '.dao-quota-gap{display:inline-block;height:1px;background:transparent;vertical-align:middle;pointer-events:none}.dao-quota-gap-sm{width:12px}.dao-quota-gap-lg{width:32px}',
      '.dao-quota-refresh{appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;padding:0;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.3));background:var(--dsw-alias-bg-layer-2,#1d2027);color:var(--dsw-alias-label-secondary,#a5adba);cursor:pointer;font:inherit;font-size:16px;line-height:1;vertical-align:middle;transition:background .15s ease,color .15s ease}',
      '.dao-quota-refresh:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,127,127,.18));color:var(--dsw-alias-label-primary,#eceff4)}',
      '.dao-quota-refresh:active:not(:disabled){transform:translateY(1px)}.dao-quota-refresh:disabled{cursor:progress;opacity:.6}.dao-quota-refresh:focus-visible{outline:2px solid currentColor;outline-offset:2px}',
      '.dao-quota-refresh-glyph{display:inline-block}.dao-quota-refresh.is-refreshing .dao-quota-refresh-glyph{animation:dao-quota-spin .8s linear infinite}',
      '@keyframes dao-quota-spin{to{transform:rotate(360deg)}}',
      '@media (prefers-reduced-motion:reduce){.dao-quota-fill{transition:none}.dao-quota-refresh{transition:none}.dao-quota-refresh.is-refreshing .dao-quota-refresh-glyph{animation:none}}',
      '.dao-dot{width:6px;height:6px;border-radius:50%;background:#777}',
      '.dao-dot.live{background:#4ad295}.dao-dot.idle{background:#d4a84a}.dao-dot.fail{background:#ff7373}',
      '.dao-session{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;color:var(--dsw-alias-label-tertiary,#7e8898);word-break:break-all}',
      '.dao-terminal{margin:0;flex:1 1 0;min-height:160px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;box-sizing:border-box;padding:8px 0 12px;border-radius:10px;border:1px solid #232c3a;background:linear-gradient(180deg,#0b0f16 0%,#090c12 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.035);color:#c6ced9;font-family:ui-monospace,SFMono-Regular,Consolas,"Cascadia Mono",monospace;font-size:12px;line-height:1.65;overflow-wrap:anywhere;tab-size:2;scrollbar-color:#334155 #0b0f16;scrollbar-width:thin}',
      '.dao-terminal::-webkit-scrollbar{width:8px}.dao-terminal::-webkit-scrollbar-track{background:#0b0f16}.dao-terminal::-webkit-scrollbar-thumb{background:#2b3748;border-radius:8px;border:2px solid #0b0f16}.dao-terminal::-webkit-scrollbar-thumb:hover{background:#3d4f68}',
      '.dao-entry{display:flex;align-items:flex-start;gap:8px;margin:0;padding:4px 12px 4px 10px;border-left:2px solid transparent;transition:background .12s ease}',
      '.dao-entry:hover{background:rgba(255,255,255,.025)}',
      '.dao-tag{flex:0 0 auto;min-width:116px;font-weight:650;white-space:nowrap;user-select:none;letter-spacing:.1px}',
      '.dao-text{flex:1 1 auto;min-width:0;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.dao-entry--operator,.dao-entry--operator-interject{border-left-color:#38bdf8;background:rgba(56,189,248,.045);margin-top:6px}',
      '.dao-entry--operator .dao-tag,.dao-entry--operator-interject .dao-tag{color:#7dd3fc}.dao-entry--operator .dao-text,.dao-entry--operator-interject .dao-text{color:#d5e3f2}',
      '.dao-entry--advisor-consult,.dao-entry--advisor-continue,.dao-entry--advisor-info{border-left-color:rgba(94,234,212,.45)}',
      '.dao-entry--advisor-consult .dao-tag,.dao-entry--advisor-continue .dao-tag,.dao-entry--advisor-info .dao-tag{color:#5eead4}',
      '.dao-entry--advisor-consult .dao-text,.dao-entry--advisor-continue .dao-text,.dao-entry--advisor-info .dao-text{color:#aeb9c7;font-size:11px}',
      '.dao-entry--codex-info{border-left-color:rgba(148,163,184,.32)}.dao-entry--codex-info .dao-tag{color:#94a3b8}.dao-entry--codex-info .dao-text{color:#9da9b9;font-size:11px}',
      '.dao-entry--codex-thinking{border-left-color:#8b7bd8;background:rgba(139,123,216,.04)}.dao-entry--codex-thinking .dao-tag{color:#b9a8ff}.dao-entry--codex-thinking .dao-text{color:#949ab5;font-style:italic}',
      '.dao-entry--codex-tool{border-left-color:rgba(251,191,36,.65)}.dao-entry--codex-tool .dao-tag{color:#fbbf24}.dao-entry--codex-tool .dao-text{color:#cbd5e1}',
      '.dao-entry--codex-tool[data-entry-state="running"]{background:rgba(251,191,36,.04)}.dao-entry--codex-tool[data-entry-state="running"] .dao-tag::after{content:" ●";color:#fbbf24;font-size:9px;vertical-align:1px}',
      '.dao-entry--codex-tool[data-entry-state="failed"] .dao-tag,.dao-entry--codex-tool[data-entry-state="failed"] .dao-text,.dao-entry--codex-tool[data-entry-state="cancelled"] .dao-tag,.dao-entry--codex-tool[data-entry-state="cancelled"] .dao-text{color:#fca5a5}',
      '.dao-entry--codex-reply{border-left-color:#f8fafc;background:linear-gradient(90deg,rgba(255,255,255,.055),rgba(255,255,255,.015));margin:6px 8px 8px 4px;border-radius:0 6px 6px 0;padding-top:7px;padding-bottom:7px}',
      '.dao-entry--codex-reply .dao-tag{color:#ffffff;font-weight:750}.dao-entry--codex-reply .dao-text{color:#ffffff;font-weight:500}',
      '.dao-entry--codex-error,.dao-entry--advisor-error{border-left-color:#f87171;background:rgba(248,113,113,.055)}',
      '.dao-entry--codex-error .dao-tag,.dao-entry--codex-error .dao-text,.dao-entry--advisor-error .dao-tag,.dao-entry--advisor-error .dao-text{color:#fca5a5}',
      '.dao-entry--advisor-warning,.dao-entry--codex-warning,.dao-entry--claude-warning{border-left-color:#fbbf24;background:rgba(251,191,36,.045)}.dao-entry--advisor-warning .dao-tag,.dao-entry--advisor-warning .dao-text,.dao-entry--codex-warning .dao-tag,.dao-entry--codex-warning .dao-text,.dao-entry--claude-warning .dao-tag,.dao-entry--claude-warning .dao-text{color:#f6d58a}',
      '.dao-entry--antigravity-consult,.dao-entry--antigravity-continue,.dao-entry--antigravity-info{border-left-color:rgba(45,212,191,.45)}',
      '.dao-entry--antigravity-consult .dao-tag,.dao-entry--antigravity-continue .dao-tag,.dao-entry--antigravity-info .dao-tag{color:#5eead4}',
      '.dao-entry--antigravity-consult .dao-text,.dao-entry--antigravity-continue .dao-text,.dao-entry--antigravity-info .dao-text{color:#aeb9c7;font-size:11px}',
      '.dao-entry--antigravity-thinking{border-left-color:#c084fc;background:rgba(192,132,252,.04)}.dao-entry--antigravity-thinking .dao-tag{color:#d8b4fe}.dao-entry--antigravity-thinking .dao-text{color:#a99cb8;font-style:italic}',
      '.dao-entry--antigravity-tool{border-left-color:rgba(251,191,36,.65)}.dao-entry--antigravity-tool .dao-tag{color:#fbbf24}.dao-entry--antigravity-tool .dao-text{color:#cbd5e1}',
      '.dao-entry--antigravity-tool[data-entry-state="running"]{background:rgba(251,191,36,.04)}.dao-entry--antigravity-tool[data-entry-state="running"] .dao-tag::after{content:" ●";color:#fbbf24;font-size:9px;vertical-align:1px}',
      '.dao-entry--antigravity-tool[data-entry-state="failed"] .dao-tag,.dao-entry--antigravity-tool[data-entry-state="failed"] .dao-text,.dao-entry--antigravity-tool[data-entry-state="cancelled"] .dao-tag,.dao-entry--antigravity-tool[data-entry-state="cancelled"] .dao-text{color:#fca5a5}',
      '.dao-entry--antigravity-reply{border-left-color:#f8fafc;background:linear-gradient(90deg,rgba(255,255,255,.055),rgba(255,255,255,.015));margin:6px 8px 8px 4px;border-radius:0 6px 6px 0;padding-top:7px;padding-bottom:7px}',
      '.dao-entry--antigravity-reply .dao-tag{color:#ffffff;font-weight:750}.dao-entry--antigravity-reply .dao-text{color:#ffffff;font-weight:500}',
      '.dao-entry--antigravity-warning{border-left-color:#fbbf24;background:rgba(251,191,36,.045)}.dao-entry--antigravity-warning .dao-tag,.dao-entry--antigravity-warning .dao-text{color:#f6d58a}',
      '.dao-entry--antigravity-error{border-left-color:#f87171;background:rgba(248,113,113,.055)}.dao-entry--antigravity-error .dao-tag,.dao-entry--antigravity-error .dao-text{color:#fca5a5}',
      '.dao-entry--claude-info{border-left-color:rgba(240,180,155,.45)}.dao-entry--claude-info .dao-tag{color:#f0b49b}.dao-entry--claude-info .dao-text{color:#aeb9c7;font-size:11px}',
      '.dao-entry--claude-thinking{border-left-color:#8b7bd8;background:rgba(139,123,216,.04)}.dao-entry--claude-thinking .dao-tag{color:#b9a8ff}.dao-entry--claude-thinking .dao-text{color:#949ab5;font-style:italic}',
      '.dao-entry--claude-tool{border-left-color:rgba(251,191,36,.65)}.dao-entry--claude-tool .dao-tag{color:#fbbf24}.dao-entry--claude-tool .dao-text{color:#cbd5e1}',
      '.dao-entry--claude-tool[data-entry-state="running"]{background:rgba(251,191,36,.04)}.dao-entry--claude-tool[data-entry-state="running"] .dao-tag::after{content:" ●";color:#fbbf24;font-size:9px;vertical-align:1px}',
      '.dao-entry--claude-tool[data-entry-state="failed"] .dao-tag,.dao-entry--claude-tool[data-entry-state="failed"] .dao-text,.dao-entry--claude-tool[data-entry-state="cancelled"] .dao-tag,.dao-entry--claude-tool[data-entry-state="cancelled"] .dao-text{color:#fca5a5}',
      '.dao-entry--claude-reply{border-left-color:#f8fafc;background:linear-gradient(90deg,rgba(255,255,255,.055),rgba(255,255,255,.015));margin:6px 8px 8px 4px;border-radius:0 6px 6px 0;padding-top:7px;padding-bottom:7px}',
      '.dao-entry--claude-reply .dao-tag{color:#ffffff;font-weight:750}.dao-entry--claude-reply .dao-text{color:#ffffff;font-weight:500}',
      '.dao-entry--claude-error{border-left-color:#f87171;background:rgba(248,113,113,.055)}.dao-entry--claude-error .dao-tag,.dao-entry--claude-error .dao-text{color:#fca5a5}',
      '.dao-entry--legacy{border-left-color:rgba(148,163,184,.35)}.dao-entry--legacy .dao-tag{color:#94a3b8}.dao-entry--legacy .dao-text{color:#c6ced9}',
      '.dao-cursor{height:16px;margin:2px 12px 0;color:#5eead4;font-weight:700;animation:dao-blink 1.05s steps(1) infinite}',
      '@keyframes dao-blink{0%,49%{opacity:1}50%,100%{opacity:0}}',
      '@media (prefers-reduced-motion: reduce){.dao-cursor{animation:none}}',
      '.dao-empty{display:block;color:#8491a4;padding:4px 12px}',
      '.dao-terminal.dao-agy-pane{display:flex;align-items:center;justify-content:center;padding:24px;color:#9aa7b8;font-size:13px;text-align:center;letter-spacing:.25px;scrollbar-gutter:auto;user-select:text}',
      '.dao-error{padding:7px 10px;border-radius:7px;border:1px solid rgba(255,110,110,.35);background:rgba(255,90,90,.08);color:#ff9d9d;font-size:12px;line-height:18px}',
      '.dao-note{font-size:10px;line-height:16px;color:var(--dsw-alias-label-tertiary,#7e8898)}',
      '.dao-tab-title{display:inline-flex;align-items:center;gap:5px;min-width:0}',
    ].join('\n');

    var ACTIVITY_CSS = [
      '.dao-cli-pill{appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:none;height:32px;padding:0 12px;border-radius:16px;corner-shape:round;border:1px solid transparent;box-sizing:border-box;font-family:inherit;font-size:12px;font-weight:600;line-height:16px;letter-spacing:.1px;white-space:nowrap;cursor:pointer;user-select:none;outline:none;transition:background-color 140ms ease,color 140ms ease,border-color 140ms ease,box-shadow 140ms ease}',
      '.dao-cli-pill.is-active{background:rgba(56,189,248,.18);color:#93c5fd;box-shadow:inset 0 1px 0 rgba(186,230,253,.08)}',
      '.dao-cli-pill.is-idle{background:#6b7280;color:#ffffff}',
      '.dao-cli-pill.is-active.is-allowed{border-color:#93c5fd}',
      '.dao-cli-pill.is-idle.is-allowed{border-color:#ffffff}',
      '.dao-cli-pill.is-disallowed{border-color:transparent}',
      '.dao-cli-pill:hover:not(:disabled){filter:brightness(1.06)}',
      '.dao-cli-pill:focus-visible{outline:2px solid currentColor;outline-offset:2px}',
      '.dao-cli-pill:disabled{cursor:progress;opacity:.72}',
      '@media (prefers-reduced-motion:reduce){.dao-cli-pill{transition:none}}',
    ].join('\n');

    function activityPresentation(activity, allowAdv) {
      var allowed = allowAdv !== false;
      var active = Boolean(activity && activity.active === true);
      var uncertain = Boolean(activity && activity.uncertain === true);
      var c = (activity && activity.codex) || {}; var a = (activity && activity.antigravity) || {}; var adv = (activity && activity.advisors) || {};
      var detail = 'ChatGPT Advisor：' + (Number(c.processes) || 0) + ' 个进程／' + (Number(adv.codex) || 0) + ' 个回合；Gemini Advisor：' + (Number(a.processes) || 0) + ' 个进程／' + (Number(adv.antigravity) || 0) + ' 个回合';
      var globalText = !activity ? '全局活跃状态正在检测；' : (uncertain ? '全局活跃状态检测失败，按仍有活跃 App／CLI Harness 处理；' : (active ? '全局仍有活跃的 ChatGPT／Gemini／Claude App、CLI Harness 或 Advisor 回合；' : '全局当前无活跃的 ChatGPT／Gemini／Claude App、CLI Harness 或 Advisor 回合；'));
      var title = allowed ? '允许当前会话使用ADV' : '不允许当前会话使用ADV（点击允许使用）';
      var globalLabel = !activity ? 'Advisor CLI 当前未检测到活跃项' : (uncertain ? 'Advisor CLI 活跃（状态不确定）' : (active ? 'Advisor CLI 活跃' : 'Advisor CLI 无活跃项'));
      return { active: active, allowed: allowed, className: (active ? 'is-active' : 'is-idle') + (allowed ? ' is-allowed' : ' is-disallowed'), label: globalLabel + '，' + title, title: title, description: globalText + detail };
    }

    function AdvisorCliPill(props) {
      var sessionId = props && typeof props.sessionId === 'string' ? props.sessionId : null;
      var activityState = React.useState(null); var activity = activityState[0]; var setActivity = activityState[1];
      var allowState = React.useState(true); var allowAdv = allowState[0]; var setAllowAdv = allowState[1];
      var busyState = React.useState(false); var saving = busyState[0]; var setSaving = busyState[1];
      var savingRef = React.useRef(false); var policyRevisionRef = React.useRef(0);
      React.useEffect(function () {
        var disposed = false;
        if (!sessionId) { setActivity({ ok: false, active: true, uncertain: true }); return function () { disposed = true; }; }
        policyRevisionRef.current += 1; setActivity(null); setAllowAdv(true);
        var activityUrl = ACTIVITY_API + '?sessionId=' + encodeURIComponent(sessionId);
        async function refreshActivity() {
          if (disposed) return;
          var revisionAtStart = policyRevisionRef.current;
          try { var reply = await fetch(activityUrl, { credentials: 'same-origin', cache: 'no-store' }).then(parseResponse); if (!disposed) { setActivity(reply && typeof reply === 'object' ? reply : { ok: false, active: true, uncertain: true }); if (!savingRef.current && policyRevisionRef.current === revisionAtStart && reply && typeof reply.allowAdv === 'boolean') setAllowAdv(reply.allowAdv); } }
          catch (e) { if (!disposed) setActivity({ ok: false, active: true, uncertain: true, error: String((e && e.message) || e) }); }
        }
        refreshActivity(); var timer = setInterval(refreshActivity, 1000);
        return function () { disposed = true; clearInterval(timer); };
      }, [sessionId]);
      function toggleAdv() {
        if (!sessionId || savingRef.current) return;
        var previous = allowAdv; var next = !previous; policyRevisionRef.current += 1; savingRef.current = true; setSaving(true); setAllowAdv(next);
        fetch(POLICY_API, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: sessionId, allowAdv: next }) })
          .then(parseResponse).then(function (reply) { if (!reply || reply.ok !== true || reply.allowAdv !== next) throw new Error('策略保存失败'); setAllowAdv(reply.allowAdv); })
          .catch(function () { setAllowAdv(previous); }).finally(function () { savingRef.current = false; setSaving(false); });
      }
      var view = activityPresentation(activity, allowAdv);
      return React.createElement(React.Fragment, null, React.createElement('style', null, ACTIVITY_CSS), React.createElement('button', { type: 'button', className: 'dao-cli-pill ' + view.className, 'aria-pressed': allowAdv, disabled: saving || !sessionId, 'aria-label': view.label, 'aria-description': view.description, title: view.title, 'data-allow-adv': allowAdv ? 'true' : 'false', 'data-global-active': view.active ? 'true' : 'false', onClick: toggleAdv }, 'Advisor CLI'));
    }

    function AdvisorIcon(props) {
      var size = (props && props.size) || 16;
      return React.createElement('svg', { viewBox: '0 0 20 20', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', className: props && props.className },
        React.createElement('rect', { x: 2.2, y: 3.2, width: 15.6, height: 13.6, rx: 2.2 }),
        React.createElement('path', { d: 'M5.4 7.2l2.6 2.5-2.6 2.6M9.8 12.6h4.6' }));
    }

    async function parseResponse(response) {
      var data; try { data = await response.json(); } catch (e) { throw new Error('服务返回非 JSON 响应'); }
      if (!response.ok) throw new Error((data && data.error && data.error.message) || ('HTTP ' + response.status));
      return data;
    }
    function postControl(body) {
      return fetch(API, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(parseResponse);
    }
    function advisorStatusLabel(state) { return ({ idle: '空闲', running: '运行中', cancelled: '已取消', failed: '失败', succeeded: '已完成' })[state] || String(state || '未知'); }
    function isNearBottom(el, threshold) { if (!el) return true; return el.scrollHeight - el.scrollTop - el.clientHeight <= (threshold === undefined ? 28 : threshold); }
    function createScrollFollower(threshold) {
      var following = true; var key = ''; var text = null;
      return {
        onScroll: function (el) { following = isNearBottom(el, threshold); return following; },
        update: function (el, sessionId, tabId, transcript) {
          var nextKey = String(sessionId) + '|' + String(tabId); var first = key !== nextKey || text === null;
          if (first) following = true;
          if (el && following) el.scrollTop = el.scrollHeight;
          key = nextKey; text = transcript; return following;
        },
        jump: function (el) { following = true; if (el) el.scrollTop = el.scrollHeight; },
        isFollowing: function () { return following; },
      };
    }

    var ENTRY_LABELS = {
      operator: 'Operator·输入', 'operator-interject': 'Operator·插话', 'advisor-consult': 'Advisor·咨询', 'advisor-continue': 'Advisor·续聊', 'advisor-info': 'Advisor·信息',
      'advisor-warning': 'Advisor·已取消', 'advisor-error': 'Advisor·失败', 'codex-info': 'Codex·信息', 'codex-thinking': 'Codex·思考',
      'codex-tool': 'Codex·工具调用', 'codex-reply': 'Codex·正式回复', 'codex-error': 'Codex·错误',
      'antigravity-consult': 'AGY·咨询', 'antigravity-continue': 'AGY·续聊', 'antigravity-info': 'AGY·信息',
      'antigravity-thinking': 'AGY·思考', 'antigravity-tool': 'AGY·工具调用', 'antigravity-reply': 'AGY·正式回复',
      'antigravity-warning': 'AGY·已取消', 'antigravity-error': 'AGY·失败', 'claude-info': 'CC·信息', 'claude-thinking': 'CC·思考', 'claude-tool': 'CC·工具调用', 'claude-reply': 'CC·正式回复', 'claude-warning': 'CC·已取消', 'claude-error': 'CC·失败', 'codex-warning': 'Codex·已取消', legacy: '历史·记录',
    };
    var SIX_LANES = Object.freeze([
      { id:'codex1', family:'codex', label:'ChatGPT Advisor', detail:'codex1 · 官方登录', terminal:'Codex', authMode:'login', quotaKey:'codex' },
      { id:'codex2', family:'codex', label:'ChatGPT Advisor', detail:'codex2 · 自定义 API1', terminal:'Codex', authMode:'custom', quotaKey:null },
      { id:'agy1', family:'antigravity', label:'Gemini Advisor', detail:'agy1 · 官方登录', terminal:'Antigravity', authMode:'login', quotaKey:'agy' },
      { id:'agy2', family:'antigravity', label:'Gemini Advisor', detail:'agy2 · 自定义 API2', terminal:'Antigravity', authMode:'custom', quotaKey:null },
      { id:'cc1', family:'claude', label:'Claude Advisor', detail:'cc1 · 官方登录', terminal:'Claude Code', authMode:'login', quotaKey:'claude-code' },
      { id:'cc2', family:'claude', label:'Claude Advisor', detail:'cc2 · 自定义 API3', terminal:'Claude Code', authMode:'custom', quotaKey:null },
    ]);
    function laneMeta(id){ return SIX_LANES.find(function(l){ return l.id === id; }) || SIX_LANES[0]; }
    function switchViewLabel(viewMode) { return viewMode === 'agy' ? '切换到 ChatGPT Advisor 终端' : '切换到 Gemini Advisor 终端'; }
    function nextViewMode(viewMode) { return viewMode === 'agy' ? 'codex' : 'agy'; }
    function agySessionFor(current) { return current && current.agy_session && typeof current.agy_session === 'object' ? current.agy_session : null; }
    function codexAdvisorSessionId(current) { return current && typeof current.thread_id === 'string' && current.thread_id.length > 0 ? current.thread_id : null; }
    function antigravityAdvisorSessionId(session) { if (!session || typeof session !== 'object') return null; for (var key of ['thread_id', 'session_id', 'id']) { if (typeof session[key] === 'string' && session[key].length > 0) return session[key]; } return null; }
    function activeAdvisorIdLabel(viewMode) { return viewMode === 'agy' ? 'Gemini Advisor 会话 ID' : 'ChatGPT Advisor 会话 ID'; }
    function displaySessionId(value) { return value === null || value === undefined || value === '' ? 'null' : String(value); }
    function laneTitle(meta) { return meta.label + ' · ' + meta.terminal + ' ' + (meta.authMode === 'login' ? '登录态' : 'API') + '通道'; }
    function laneSubtitle(meta) { return meta.label + ' · 本地会话回放 · 仅当前 DSH 会话'; }
    function laneViewMode(meta) { return meta.family === 'antigravity' ? 'agy' : meta.family; }
    function resolveLaneData(snapshot, sessionId, selectedLane) {
      var lanes = snapshot && snapshot.lanes;
      if (lanes && typeof lanes === 'object' && lanes[selectedLane] && typeof lanes[selectedLane] === 'object') {
        var server = lanes[selectedLane];
        var serverHasSession = Boolean((typeof server.status === 'string' && server.status) || server.native_id || server.nativeId || server.running || (Array.isArray(server.entries) && server.entries.length > 0) || (typeof server.transcript === 'string' && server.transcript.length > 0));
        if (!serverHasSession) return null;
        return {
          status: typeof server.status === 'string' && server.status ? server.status : null,
          nativeId: server.native_id !== undefined ? server.native_id : (server.nativeId !== undefined ? server.nativeId : null),
          running: Boolean(server.running || server.status === 'running'),
          entries: Array.isArray(server.entries) ? server.entries : [],
          transcript: typeof server.transcript === 'string' ? server.transcript : '',
        };
      }
      var sessions = (snapshot && snapshot.sessions) || [];
      var current = sessions.find(function (entry) { return entry && entry.session_id === sessionId; }) || null;
      if (!current) return null;
      if (selectedLane === 'agy1') {
        var agy = agySessionFor(current); if (!agy) return null;
        return { status: agy.status || 'idle', nativeId: antigravityAdvisorSessionId(agy), running: Boolean(agy.running || agy.status === 'running' || agy.current_invocation_id), entries: Array.isArray(agy.entries) ? agy.entries : [], transcript: typeof agy.transcript === 'string' ? agy.transcript : '' };
      }
      if (selectedLane === 'codex1') {
        var codexEntries = Array.isArray(current.entries) ? current.entries : [];
        var codexTranscript = typeof current.transcript === 'string' ? current.transcript : '';
        if (!current.thread_id && codexEntries.length === 0 && codexTranscript.length === 0) return null;
        return { status: current.status || 'idle', nativeId: codexAdvisorSessionId(current), running: Boolean(current.status === 'running' || current.current_invocation_id), entries: codexEntries, transcript: codexTranscript };
      }
      return null;
    }
    function networkCheckPresentation(entry, cliRunning) {
      if (!entry || entry.checking === true || typeof entry.networkAvailable !== 'boolean') {
        return { className: 'is-checking', text: '正在自检', title: '正在执行真实 ping 自检；仅作显示，不阻断 CLI' };
      }
      var networkText = entry.networkAvailable ? '可用' : '不可用';
      var cliText = cliRunning ? '已启动' : '未启动';
      var text = '网络' + networkText + ' · CLI' + cliText;
      var detail = '浏览器代理 ping 探测 ' + (entry.targets || 'generate_204') + (entry.checkedAt ? '；检查时间 ' + entry.checkedAt : '') + (entry.error ? '；' + entry.error : '') + '；仅作显示，不阻断 CLI';
      if (!entry.networkAvailable) return { className: 'is-network-down', text: text, title: detail };
      return { className: cliRunning ? 'is-network-running' : 'is-network-idle', text: text, title: detail + (cliRunning ? '；当前 CLI 已启动' : '；当前 CLI 未启动') };
    }
    function quotaPercentValue(bucket) { var value = bucket && bucket.remaining_percent; return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null; }
    function formatQuotaPercent(bucket) { var value = quotaPercentValue(bucket); return value === null ? '—' : (Math.round(value * 10) / 10) + '%'; }
    function quotaBarWidth(bucket) { var value = quotaPercentValue(bucket); return value === null ? '0%' : value + '%'; }
    function quotaProviderText(provider) { if (!provider) return '5 小时 … · 周 …'; if (provider.status !== 'ok') return '5 小时 — · 周 —'; return '5 小时 ' + formatQuotaPercent(provider.five_hour) + ' · 周 ' + formatQuotaPercent(provider.weekly); }
    function pad2(value) { return String(value).padStart(2, '0'); }
    function formatResetTime(value) { if (!value) return '未知'; var d = new Date(value); if (!Number.isFinite(d.getTime())) return '未知'; return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
    function formatResetEstimate(value, nowMs) { if (!value) return '重置时间未知'; var resetMs = Date.parse(value); if (!Number.isFinite(resetMs)) return '重置时间未知'; var now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now(); var diff = resetMs - now; if (diff <= 0) return '已到重置时间'; var totalMinutes = Math.ceil(diff / 60000); var days = Math.floor(totalMinutes / 1440); var hours = Math.floor((totalMinutes % 1440) / 60); var minutes = totalMinutes % 60; if (days > 0) return '预计 ' + days + '天' + hours + '小时' + minutes + '分后重置'; if (hours > 0) return '预计 ' + hours + '小时' + minutes + '分后重置'; return '预计 ' + minutes + '分后重置'; }
    function quotaProviderTitle(label, provider) { if (!provider) return label + ' 官方余量读取中'; if (provider.status !== 'ok') return label + ' 官方余量暂不可用' + (provider.error ? '：' + provider.error : ''); var f = provider.five_hour || {}; var w = provider.weekly || {}; return label + ' 官方余量' + (provider.plan ? '（' + provider.plan + '）' : '') + '；5小时重置：' + formatResetTime(f.resets_at) + '；周重置：' + formatResetTime(w.resets_at) + '；进度条按剩余百分比填充，缺失窗口留空，时间为本地时间'; }
    function canStopTurn(viewMode, loading, running, antigravityRunning) { return !loading && Boolean(viewMode === 'agy' ? antigravityRunning : running); }
    function normalizeEntries(current, transcript) {
      var source = current && Array.isArray(current.entries) ? current.entries : []; var out = [];
      for (var i = 0; i < source.length; i++) {
        var e = source[i]; if (!e || typeof e.text !== 'string' || !ENTRY_LABELS[e.kind]) continue;
        out.push({ kind: e.kind, label: ENTRY_LABELS[e.kind], text: e.text, state: e.state });
      }
      if (out.length === 0 && transcript) out.push({ kind: 'legacy', label: ENTRY_LABELS.legacy, text: transcript });
      return out;
    }
    function renderEntry(entry, index) {
      return React.createElement('div', { key: index, className: 'dao-entry dao-entry--' + entry.kind, 'data-entry-kind': entry.kind, 'data-entry-state': entry.state || undefined },
        React.createElement('span', { className: 'dao-tag' }, '[' + (ENTRY_LABELS[entry.kind] || entry.label) + ']'),
        React.createElement('span', { className: 'dao-text' }, entry.text));
    }

    function AdvisorRightPanel(props) {
      var sessionId = props.sessionId;
      var tabInfo = props.useTabInfo();
      var tab = tabInfo.tab;
      var snapshotState = React.useState(null); var snapshot = snapshotState[0]; var setSnapshot = snapshotState[1];
      var errorState = React.useState(''); var error = errorState[0]; var setError = errorState[1];
      var quotaState = React.useState(null); var quota = quotaState[0]; var setQuota = quotaState[1];
      var quotaRefreshingState = React.useState(false); var quotaRefreshing = quotaRefreshingState[0]; var setQuotaRefreshing = quotaRefreshingState[1];
      var quotaRef = React.useRef(null); var quotaRefreshBusyRef = React.useRef(false); var quotaHoverFiredRef = React.useRef({});
      var pingInFlightRef = React.useRef({}); var pingMountedRef = React.useRef(true); var pingCliStateRef = React.useRef({});
      // Quota is global. Only the dedicated 10s GET reads the disk snapshot; /display never supplies quota.
      function acceptQuota(reply) {
        if (!reply || reply.ok !== true) {
          var held = quotaRef.current;
          if (held && held.ok === true) return;
          var failure = { ok: false, error: (reply && reply.error && reply.error.message) || (reply && typeof reply.error === 'string' && reply.error) || 'unavailable' };
          quotaRef.current = failure; setQuota(failure); return;
        }
        var previous = quotaRef.current;
        if (previous && previous.ok === true) {
          var previousAt = Date.parse(previous.fetched_at); var replyAt = Date.parse(reply.fetched_at);
          if (Number.isFinite(previousAt) && (!Number.isFinite(replyAt) || replyAt < previousAt)) return;
        }
        quotaRef.current = reply; setQuota(reply);
      }
      var pingStatesState = React.useState({}); var pingStates = pingStatesState[0]; var setPingStates = pingStatesState[1];
      var atBottomState = React.useState(true); var atBottom = atBottomState[0]; var setAtBottom = atBottomState[1];
      var viewState = React.useState('codex'); var viewMode = viewState[0]; var setViewMode = viewState[1];
      var laneState = React.useState('codex1'); var selectedLane = laneState[0]; var setSelectedLane = laneState[1];
      var terminalRef = React.useRef(null);
      var followerRef = React.useRef(null); if (!followerRef.current) followerRef.current = createScrollFollower();

      React.useEffect(function () {
        var disposed = false;
        var displayUrl = DISPLAY_API + '?sessionId=' + encodeURIComponent(sessionId);
        async function tick() {
          if (disposed) return;
          try {
            var reply = await fetch(displayUrl, { credentials: 'same-origin', cache: 'no-store' }).then(parseResponse);
            if (disposed) return;
            setSnapshot(reply);
            setError('');
          } catch (e) { if (!disposed) setError('本地会话回放暂不可用：' + String((e && e.message) || e)); }
        }
        tick(); var timer = setInterval(tick, 600);
        return function () { disposed = true; clearInterval(timer); };
      }, [sessionId]);

      React.useEffect(function () {
        var disposed = false;
        async function refreshQuota() {
          if (disposed) return;
          try {
            var reply = await fetch(QUOTA_API, { credentials: 'same-origin', cache: 'no-store' }).then(parseResponse);
            if (!disposed) acceptQuota(reply);
          } catch (e) { if (!disposed) acceptQuota({ ok: false, error: String((e && e.message) || e) }); }
        }
        refreshQuota(); var quotaTimer = setInterval(refreshQuota, 10000);
        return function () { disposed = true; clearInterval(quotaTimer); };
      }, [sessionId]);

      async function triggerQuotaRefresh(request) {
        if (quotaRefreshBusyRef.current) return; quotaRefreshBusyRef.current = true;
        setQuotaRefreshing(true);
        var payload = request && (request.reason === 'manual-refresh' || request.reason === 'hover-refresh') ? request : { reason: 'manual-refresh' };
        try {
          var reply = await fetch(QUOTA_API, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'refresh', reason: payload.reason, ...(payload.reason === 'hover-refresh' ? { provider: payload.provider } : {}) }) }).then(parseResponse);
          if (reply && reply.ok === false) acceptQuota({ ok: false, error: (reply.error && reply.error.message) || reply.error || 'quota refresh failed' }); else acceptQuota(reply);
        } catch (e) { acceptQuota({ ok: false, error: String((e && e.message) || e) }); }
        finally { quotaRefreshBusyRef.current = false; setQuotaRefreshing(false); }
      }

      function updatePingState(lane, patch) { setPingStates(function(prev) { var next = Object.assign({}, prev); next[lane] = Object.assign({}, prev[lane], patch); return next; }); }
      function browserProbe(url) {
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = null;
        if (controller) timer = setTimeout(function() { try { controller.abort(); } catch (_) {} }, 4000);
        var requestUrl = url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now();
        var options = { method: 'HEAD', mode: 'no-cors', cache: 'no-store', credentials: 'omit', redirect: 'follow' };
        if (controller) options.signal = controller.signal;
        return fetch(requestUrl, options).then(function() { return { url: url, ok: true }; }).catch(function(error) { return { url: url, ok: false, error: String((error && error.message) || error).slice(0, 80) }; }).then(function(result) { if (timer) clearTimeout(timer); return result; });
      }
      function probeUrlPlan(lane) {
        if (NETWORK_PROBE_URLS[lane]) return Promise.resolve({ targets: NETWORK_PROBE_URLS[lane], error: '' });
        return fetch(NETWORK_TARGET_API + '?cli=' + encodeURIComponent(lane), { credentials: 'same-origin', cache: 'no-store' }).then(parseResponse).then(function(reply) {
          var target = reply && reply.ok === true && typeof reply.target === 'string' ? reply.target : '';
          if (!target) return { targets: [], error: '当前供应商未配置探测目标' };
          return { targets: [target.replace(/\/+$/, '') + '/'], error: '' };
        }).catch(function(e) { return { targets: [], error: String((e && e.message) || e) }; });
      }
      function runPingCheck(lane) {
        if (!lane) return Promise.resolve(null);
        if (pingInFlightRef.current[lane]) return pingInFlightRef.current[lane];
        updatePingState(lane, { checking: true, error: '' });
        var req = probeUrlPlan(lane).then(function(plan) {
          if (!plan.targets.length) {
            if (!pingMountedRef.current) return null;
            updatePingState(lane, { checking: false, networkAvailable: false, checkedAt: new Date().toISOString(), targets: '', error: plan.error || 'provider target unavailable' });
            return null;
          }
          return Promise.all(plan.targets.map(browserProbe)).then(function(results) {
            if (!pingMountedRef.current) return null;
            var reachable = results.some(function(r) { return r.ok === true; });
            var summary = results.map(function(r) { var host = r.url; try { host = new URL(r.url).host; } catch (_) {} return host + (r.ok ? ':ok' : ':fail'); }).join(' / ');
            var errors = results.filter(function(r) { return r.ok !== true && r.error; }).map(function(r) { return r.error; });
            updatePingState(lane, { checking: false, networkAvailable: reachable, checkedAt: new Date().toISOString(), targets: summary, error: reachable ? '' : (errors.join(' | ') || 'provider probe failed') });
            return { ok: true, network_available: reachable, available: reachable, targets: results };
          });
        }).catch(function(e) {
          if (!pingMountedRef.current) return null;
          updatePingState(lane, { checking: false, networkAvailable: false, checkedAt: new Date().toISOString(), targets: '', error: String((e && e.message) || e) });
          return null;
        }).finally(function() { if (pingInFlightRef.current[lane] === req) delete pingInFlightRef.current[lane]; });
        pingInFlightRef.current[lane] = req;
        return req;
      }
      React.useEffect(function() { pingMountedRef.current = true; return function() { pingMountedRef.current = false; }; }, []);
      React.useEffect(function() { runPingCheck(selectedLane); }, [selectedLane]);
      React.useEffect(function() {
        var entry = pingStates[selectedLane];
        if (!entry || entry.checking === true || typeof entry.networkAvailable !== 'boolean') {
          if (!pingInFlightRef.current[selectedLane]) runPingCheck(selectedLane);
        }
      }, [selectedLane, pingStates]);
      var sessions = (snapshot && snapshot.sessions) || [];
      var current = sessions.find(function (s) { return s && s.session_id === sessionId; }) || null;
      var loading = !snapshot;
      var activeLane = laneMeta(selectedLane);
      var laneData = resolveLaneData(snapshot, sessionId, selectedLane);
      var hasSession = Boolean(laneData);
      var laneStatus = hasSession ? (laneData.status || 'idle') : null;
      var running = Boolean(laneData && (laneData.running || laneData.status === 'running'));
      React.useEffect(function() {
        if (loading) return;
        var previous = pingCliStateRef.current[selectedLane];
        if (previous !== running) {
          pingCliStateRef.current[selectedLane] = running;
          if (previous !== undefined) runPingCheck(selectedLane);
        }
      }, [selectedLane, running, loading]);
      var transcript = laneData && typeof laneData.transcript === 'string' ? laneData.transcript : '';
      var entries = laneData ? normalizeEntries(laneData, transcript) : [];
      var laneStatusText = hasSession ? advisorStatusLabel(laneStatus) : '未启用';
      var laneNativeId = hasSession ? laneData.nativeId : null;

      React.useLayoutEffect(function () {
        var signature = selectedLane + '|' + transcript;
        var following = followerRef.current.update(terminalRef.current, sessionId, tab.id, signature);
        if (following) setAtBottom(true);
      }, [transcript, selectedLane, sessionId, tab.id]);

      function reportScroll(event) { setAtBottom(followerRef.current.onScroll(event.currentTarget)); }
      function jumpToBottom() { followerRef.current.jump(terminalRef.current); setAtBottom(true); }
      function stopCurrentTurn() {
        var body = { action: 'cancel-current', sessionId: sessionId, cli: selectedLane };
        postControl(body).catch(function (e) { setError(String((e && e.message) || e)); });
      }

      var pingEntry = pingStates[selectedLane] || null;
      var pingChecking = !pingEntry || pingEntry.checking === true || typeof pingEntry.networkAvailable !== 'boolean';
      var ipBadge = networkCheckPresentation(pingEntry, running);
      var controls = React.createElement('div', { className: 'dao-controls' },
        React.createElement('button', { type: 'button', className: 'dao-ip-check ' + ipBadge.className, onClick: function() { return runPingCheck(selectedLane); }, disabled: pingChecking, 'aria-busy': pingChecking ? 'true' : 'false', title: ipBadge.title + '；点击重新执行浏览器代理 ping 自检', 'aria-label': ipBadge.text + '，点击重新自检' }, React.createElement('span', { className: 'dao-ip-check-dot', 'aria-hidden': 'true' }), ipBadge.text),
        React.createElement('select', { className: 'dao-btn dao-btn-mode', value: selectedLane, 'aria-label': '选择 Advisor CLI lane（仅切换查看视图，不改变 Agent 路由）', title: '六路视图选择；仅改变本页查看，不改变 Agent 调用路由', onChange: function (ev) { var id = ev.target.value; setSelectedLane(id); setViewMode(laneViewMode(laneMeta(id))); } }, SIX_LANES.map(function (l) { return React.createElement('option', { key: l.id, value: l.id }, l.label + ' · ' + l.detail); })),
        !atBottom && !loading ? React.createElement('button', { type: 'button', className: 'dao-btn', onClick: jumpToBottom, title: '回到最新可见输出并恢复自动跟随' }, '回到底部 ↓') : null,
        React.createElement('button', { type: 'button', className: 'dao-btn dao-btn-danger', disabled: loading || !running, title: running ? ('取消当前 ' + activeLane.label + ' 运行中的回合') : ('当前没有可取消的 ' + activeLane.label + ' 回合'), onClick: stopCurrentTurn }, '停止本轮'));

      var statusTitle = running ? (activeLane.terminal + ' CLI 回合正在执行（显示来自本地会话日志）') : ('当前无运行中的 ' + activeLane.terminal + ' CLI 回合');
      var idTitle = '当前 DSH 会话对应的 ' + activeLane.label + ' 会话 ID；缺失时为 null';
      var statusDot = running ? 'live' : (hasSession ? (laneStatus === 'failed' ? 'fail' : 'idle') : '');
      var statusbar = React.createElement('div', { className: 'dao-statusbar' },
        React.createElement('span', { className: 'dao-pill', title: statusTitle }, React.createElement('span', { className: 'dao-dot ' + statusDot }), '状态=' + laneStatusText),
        React.createElement('span', { className: 'dao-pill dao-pill-id', title: idTitle }, activeLane.label + ' 会话 ID=' + displaySessionId(laneNativeId)));

      var quotaKey = activeLane.quotaKey || null;
      var quotaLabel = quotaKey === 'agy' ? 'Antigravity' : (quotaKey === 'codex' ? 'Codex' : (quotaKey === 'claude-code' ? 'Claude Code' : ''));
      var quotaProviders = (quota && quota.ok && quota.providers) || {};
      var activeQuota = quotaKey ? (quotaProviders[quotaKey] || null) : null;
      function quotaHoverKey(shortLabel, bucket) { return quotaKey + ':' + shortLabel + ':' + String(bucket && bucket.resets_at || ''); }
      function onQuotaTrackEnter(shortLabel, bucket) { if (!quotaKey || !bucket || !bucket.resets_at || quotaRefreshBusyRef.current) return; var resetMs = Date.parse(bucket.resets_at); if (!Number.isFinite(resetMs) || Date.now() <= resetMs) return; var key = quotaHoverKey(shortLabel, bucket); if (quotaHoverFiredRef.current[key]) return; quotaHoverFiredRef.current[key] = true; triggerQuotaRefresh({ reason: 'hover-refresh', provider: quotaKey }); }
      function onQuotaTrackLeave(shortLabel, bucket) { delete quotaHoverFiredRef.current[quotaHoverKey(shortLabel, bucket)]; }
      function quotaMeter(shortLabel, bucket) { var pct = quotaPercentValue(bucket); var empty = pct === null || !activeQuota || activeQuota.status !== 'ok'; var hoverTitle = shortLabel + '余量 ' + formatQuotaPercent(bucket) + ' · ' + formatResetEstimate(bucket && bucket.resets_at, Date.now()); return React.createElement('span', { className: 'dao-quota-meter', role: 'progressbar', 'aria-label': quotaLabel + ' ' + shortLabel + '余量', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': empty ? undefined : pct, title: hoverTitle }, React.createElement('span', { className: 'dao-quota-label' }, shortLabel), React.createElement('span', { className: 'dao-quota-track', title: hoverTitle, onMouseEnter: function () { onQuotaTrackEnter(shortLabel, bucket); }, onMouseLeave: function () { onQuotaTrackLeave(shortLabel, bucket); } }, React.createElement('span', { className: 'dao-quota-fill' + (empty ? ' is-empty' : ''), style: { width: quotaBarWidth(bucket) } })), React.createElement('span', { className: 'dao-quota-value' + (empty ? ' is-empty' : '') }, empty ? '—' : formatQuotaPercent(bucket))); }
      var quotaGap = function (size) { return React.createElement('span', { className: 'dao-quota-gap dao-quota-gap-' + size, 'aria-hidden': 'true' }); };
      var quotaRow = quotaKey ? React.createElement('div', { className: 'dao-quota dao-quota-' + quotaKey, role: 'status', 'aria-label': quotaLabel + ' 官方账户余量', title: quotaProviderTitle(quotaLabel, activeQuota) + (quota && quota.fetched_at ? ('；拉取时间：' + quota.fetched_at) : '') + (quota && quota.ok === false ? ('；查询失败：' + (quota.error || 'unavailable')) : '') },
        React.createElement('span', { className: 'dao-quota-title' }, '余量 · ', React.createElement('span', { className: 'dao-quota-brand' }, quotaLabel)),
        quotaGap('sm'),
        React.createElement('span', { className: 'dao-quota-meters' }, quotaMeter('5 小时', activeQuota && activeQuota.five_hour), quotaGap('lg'), quotaMeter('周', activeQuota && activeQuota.weekly)),
        quotaGap('sm'),
        React.createElement('button', { type: 'button', className: 'dao-quota-refresh' + (quotaRefreshing ? ' is-refreshing' : ''), onClick: function () { return triggerQuotaRefresh({ reason: 'manual-refresh' }); }, disabled: quotaRefreshing, 'aria-label': '手动刷新官方余量', 'aria-busy': quotaRefreshing ? 'true' : 'false', title: quotaRefreshing ? '正在刷新官方余量…' : '手动刷新官方余量（立即查询并写入磁盘；10 秒自动轮询仍只读磁盘）' }, React.createElement('span', { className: 'dao-quota-refresh-glyph', 'aria-hidden': 'true' }, '↻'))) : null;

      var terminalClass = 'dao-terminal dao-log'; var terminalChildren; var terminalLabel;
      if (!laneData) {
        terminalClass += ' dao-agy-pane';
        terminalChildren = '当前会话无对应 ' + activeLane.terminal + ' 会话';
        terminalLabel = '当前 DSH 会话的 ' + activeLane.terminal + ' 终端空态';
      } else {
        terminalChildren = entries.length ? entries.map(renderEntry).concat(running ? [React.createElement('div', { key: 'running-cursor', className: 'dao-cursor', 'aria-hidden': 'true' }, '▍')] : []) : React.createElement('span', { className: 'dao-empty' }, activeLane.label + ' 尚无可见输出。');
        terminalLabel = '当前 DSH 会话对应的 ' + activeLane.label + ' 可见输出';
      }
      var viewTitle = laneTitle(activeLane);
      var viewDesc = laneSubtitle(activeLane);
      var cwd = (snapshot && snapshot.session_cwd) || (current && current.cwd) || '';
      return React.createElement('div', { className: 'dao-page', 'data-advisor-session': sessionId, 'data-view-mode': viewMode, 'data-lane': selectedLane },
        React.createElement('style', null, CSS),
        React.createElement('div', { className: 'dao-inner' },
          React.createElement('div', { className: 'dao-head' },
            React.createElement('div', null, React.createElement('h1', { className: 'dao-title' }, viewTitle), React.createElement('p', { className: 'dao-desc' }, viewDesc)), controls),
          React.createElement('div', { className: 'dao-session', title: cwd ? ('工作区: ' + cwd) : '' }, 'DSH 会话 ' + sessionId + (cwd ? (' · ' + cwd) : '')),
          error ? React.createElement('div', { className: 'dao-error', role: 'alert' }, error) : null,
          statusbar,
          quotaRow,
          React.createElement('div', { ref: terminalRef, onScroll: reportScroll, className: terminalClass, role: 'log', 'aria-live': 'polite', 'aria-label': terminalLabel }, terminalChildren),
          React.createElement('div', { className: 'dao-note' }, '此页面仅是本地会话日志的只读显示 UI：打开、关闭或切换标签不会启动、保留或终止 Advisor CLI；流式输入输出由本地持久记录重建，允许轮询与落盘延迟。'),
          React.createElement('div', { className: 'dao-note' }, '六路 Advisor 共用同一页内的只读回放视图；各 lane 的历史、native ID 与运行状态严格隔离，不借用其他 DSH 会话或 lane 的输出。')));
    }

    var CLI_SETTINGS = '/api/dsh-advisor-orchestrator/cli-settings';
    var SETTINGS_LOGIN = [
      { id:'codex1', title:'ChatGPT Advisor', meta:'codex1 · 官方登录 Codex CLI 1' },
      { id:'agy1', title:'Gemini Advisor', meta:'agy1 · 官方登录 Antigravity CLI 1' },
      { id:'cc1', title:'Claude Advisor', meta:'cc1 · 官方登录 Claude Code 1' },
    ];
    var SETTINGS_API = [
      { id:'codex2', title:'ChatGPT Advisor · 自定义 API1', cliLabel:'Codex CLI 2', family:'codex', protocol:'openai-responses', protocolLabel:'Responses API' },
      { id:'agy2', title:'Gemini Advisor · 自定义 API2', cliLabel:'Antigravity CLI 2', family:'antigravity', protocol:'google-generative-ai', protocolLabel:'Gemini-compatible' },
      { id:'cc2', title:'Claude Advisor · 自定义 API3', cliLabel:'Claude Code 2', family:'claude', protocol:'anthropic-messages', protocolLabel:'Anthropic-compatible' },
    ];
    var SETTINGS_CSS = [
      '.dao-settings{display:flex;flex-direction:column;gap:10px;padding:8px 0 16px;font-size:13px;line-height:1.55;color:var(--dsw-alias-label-primary,#eceff4)}',
      '.dao-settings,.dao-settings *{corner-shape:round}',
      '.dao-set-header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.dao-set-header-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.dao-set-title{margin:0;font-size:18px;line-height:28px;font-weight:500}',
      '.dao-set-meta{margin:0;font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary,#7e8898);overflow-wrap:anywhere}',
      '.dao-set-card{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:1px solid var(--dsw-alias-settings-card-stroke,rgba(127,127,127,.26));border-radius:12px;background:var(--dsw-alias-settings-card-fill,transparent);box-sizing:border-box;min-width:0}',
      '.dao-set-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.dao-set-card-title{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.dao-set-card-title strong{font-size:13px;line-height:20px;font-weight:600}',
      '.dao-set-sub{font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary,#a5adba)}',
      '.dao-set-login-row{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;padding:9px 0;border-top:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.16));box-sizing:border-box}',
      '.dao-set-login-row:first-of-type{border-top:0;padding-top:2px}',
      '.dao-set-login-row:last-of-type{padding-bottom:0}',
      '.dao-set-login-copy{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.dao-set-login-copy strong{font-size:13px;line-height:20px;font-weight:500}',
      '.dao-set-error-inline{font-size:11px;line-height:17px;color:#ff9a9a;overflow-wrap:anywhere}',
      '.dao-set-switch{appearance:none;-webkit-appearance:none;box-sizing:border-box;position:relative;flex:0 0 auto;width:36px;height:20px;margin:0 0 0 auto;padding:2px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3,#5c6370);cursor:pointer;transition:background-color 120ms ease}',
      '.dao-set-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary,#4d6bfe)}',
      '.dao-set-switch:disabled{cursor:default;opacity:.5}',
      '.dao-set-switch:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#60a5fa));outline-offset:2px}',
      '.dao-set-thumb{display:block;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-primary-foreground,#fff);transition:transform 120ms ease}',
      '.dao-set-switch[aria-checked="false"] .dao-set-thumb{background:var(--dsw-alias-switch-thumb,#cfd5df)}',
      '.dao-set-switch[aria-checked="true"] .dao-set-thumb{transform:translateX(16px)}',
      '@media (prefers-reduced-motion:reduce){.dao-set-switch,.dao-set-thumb{transition:none}}',
      '.dao-set-field{display:grid;grid-template-columns:minmax(92px,136px) minmax(0,1fr);align-items:center;gap:6px 12px;font-size:12px}',
      '.dao-set-field-label{color:var(--dsw-alias-label-secondary,#a5adba);line-height:18px}',
      '.dao-set-input{width:100%;min-width:0;box-sizing:border-box;font-family:inherit;font-size:12px;line-height:18px;padding:6px 8px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));background:transparent;color:inherit}',
      '.dao-set-input:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#60a5fa));outline-offset:1px}',
      '.dao-set-input:disabled{opacity:.55}',
      '.dao-set-hint{font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary,#7e8898)}',
      '.dao-set-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:2px}',
      '.dao-set-btn{appearance:none;font-family:inherit;font-size:12px;line-height:18px;min-height:30px;padding:5px 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));background:var(--dsw-alias-bg-layer-2,#1d2027);color:inherit;cursor:pointer}',
      '.dao-set-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,127,127,.18))}',
      '.dao-set-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#60a5fa));outline-offset:2px}',
      '.dao-set-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.dao-set-btn-primary{border-color:var(--dsw-alias-brand-primary,#4d6bfe);background:var(--dsw-alias-brand-primary,#4d6bfe);color:var(--dsw-alias-label-primary-foreground,#fff)}',
      '.dao-set-btn-primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary-hover,#5d79ff)}',
      '.dao-set-status{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;line-height:17px;color:var(--dsw-alias-label-secondary,#a5adba);overflow-wrap:anywhere}',
      '.dao-set-alert{padding:7px 10px;border-radius:8px;border:1px solid rgba(255,110,110,.35);background:rgba(255,90,90,.08);color:#ff9d9d;font-size:12px;line-height:18px}',
      '.dao-set-ok{padding:7px 10px;border-radius:8px;border:1px solid rgba(45,212,191,.28);background:rgba(45,212,191,.07);color:#5eead4;font-size:12px;line-height:18px}',
      '@media (max-width:560px){.dao-set-field{grid-template-columns:1fr;gap:3px}}',
      '.dao-set-select-wrap{position:relative;min-width:0}',
      '.dao-set-select-trigger{appearance:none;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;cursor:pointer}',
      '.dao-set-select-trigger:disabled{cursor:not-allowed}',
      '.dao-set-select-arrow{flex:none;font-size:10px;line-height:1;opacity:.75}',
      '.dao-set-menu{position:absolute;z-index:30;left:0;right:0;top:calc(100% + 4px);max-height:220px;overflow:auto;padding:4px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.35));border-radius:8px;background:var(--dsw-alias-bg-layer-1,#171a21);box-shadow:0 8px 24px rgba(0,0,0,.28);box-sizing:border-box}',
      '.dao-set-option{display:block;width:100%;appearance:none;border:0;border-radius:6px;padding:6px 8px;background:transparent;color:inherit;font:inherit;line-height:18px;text-align:left;cursor:pointer}',
      '.dao-set-option:hover,.dao-set-option:focus-visible{background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,127,127,.18));outline:none}',
      '.dao-set-option.is-selected{background:var(--dsw-alias-interactive-bg-hover-solid,rgba(127,127,127,.22));font-weight:600}',
      '.dao-set-menu-empty{padding:6px 8px;color:var(--dsw-alias-label-tertiary,#7e8898);font-size:12px;line-height:18px}',
    ].join('\n');
    function settingsDraftFor(cfg) {
      var c = cfg || {};
      return { provider_id:c.provider_id || '' };
    }
    function settingsDraftFromState(r) {
      var out = {};
      SETTINGS_API.forEach(function(item) { out[item.id] = settingsDraftFor(r && r.custom ? r.custom[item.id] : null); });
      return out;
    }
    function AdvisorSettingsPage() {
      var dataState = React.useState(null); var data = dataState[0]; var setData = dataState[1];
      var errState = React.useState(''); var error = errState[0]; var setError = errState[1];
      var msgState = React.useState(''); var message = msgState[0]; var setMessage = msgState[1];
      var draftState = React.useState(settingsDraftFromState(null)); var draft = draftState[0]; var setDraft = draftState[1];
      var busyState = React.useState(false); var busy = busyState[0]; var setBusy = busyState[1];
      var updateBusyState = React.useState(''); var updateBusy = updateBusyState[0]; var setUpdateBusy = updateBusyState[1];
      var providerOpenState = React.useState(''); var providerOpen = providerOpenState[0]; var setProviderOpen = providerOpenState[1];
      var providerLoadingState = React.useState(false); var providerLoading = providerLoadingState[0]; var setProviderLoading = providerLoadingState[1];
      var providerRefreshRef = React.useRef(null);
      function syncDraft(r, onlyCli) {
        setDraft(function(prev) {
          var next = Object.assign({}, prev);
          SETTINGS_API.forEach(function(item) {
            if (onlyCli && item.id !== onlyCli) return;
            next[item.id] = settingsDraftFor(r && r.custom ? r.custom[item.id] : null);
          });
          return next;
        });
      }
      async function reload(seedDraft) {
        try {
          var r = await fetch(CLI_SETTINGS, { credentials:'same-origin', cache:'no-store' }).then(parseResponse);
          if (r && r.ok) { setData(r); setError(''); if (seedDraft) syncDraft(r, null); }
          else setError((r && r.error && r.error.message) || '设置读取失败');
        } catch (e) { setError(String((e && e.message) || e)); }
      }
      React.useEffect(function() { reload(true); }, []);
      async function refreshProviders() {
        if (providerRefreshRef.current) return providerRefreshRef.current;
        var pending = (async function() {
          try {
            var r = await fetch(CLI_SETTINGS, { credentials:'same-origin', cache:'no-store' }).then(parseResponse);
            if (r && r.ok) { setData(r); setError(''); }
            else setError((r && r.error && r.error.message) || '设置读取失败');
          } catch (e) { setError(String((e && e.message) || e)); }
        })();
        providerRefreshRef.current = pending;
        try { await pending; } finally { if (providerRefreshRef.current === pending) providerRefreshRef.current = null; }
        return pending;
      }
      async function toggleProviderMenu(cli) {
        if (busy || !data) return;
        if (providerOpen === cli) { setProviderOpen(''); return; }
        setProviderOpen(cli); setProviderLoading(true);
        try { await refreshProviders(); } finally { setProviderLoading(false); }
      }
      function chooseProvider(cli, providerId) { setProviderOpen(''); changeDraft(cli, 'provider_id', providerId); }
      React.useEffect(function() {
        if (!providerOpen || typeof document === 'undefined') return undefined;
        function onDocDown(e) { if (!e.target || typeof e.target.closest !== 'function' || !e.target.closest('.dao-set-select-wrap')) setProviderOpen(''); }
        document.addEventListener('mousedown', onDocDown);
        return function() { document.removeEventListener('mousedown', onDocDown); };
      }, [providerOpen]);
      React.useEffect(function() {
        if (!data || !data.updates || !data.updates.checking) return undefined;
        var timer = setTimeout(function() { reload(false); }, 1500);
        return function() { clearTimeout(timer); };
      }, [data]);
      async function post(body, okText, syncCli) {
        setBusy(true); setMessage('');
        try {
          var r = await fetch(CLI_SETTINGS, { method:'POST', credentials:'same-origin', cache:'no-store', headers:{'content-type':'application/json'}, body:JSON.stringify(body) }).then(parseResponse);
          if (r && r.ok) { setData(r); setError(''); setMessage(okText); if (syncCli) syncDraft(r, syncCli); return r; }
          setError((r && r.error && r.error.message) || '操作失败');
        } catch (e) {
          setError(String((e && e.message) || e));
          try { var fresh = await fetch(CLI_SETTINGS, { credentials:'same-origin', cache:'no-store' }).then(parseResponse); if (fresh && fresh.ok) setData(fresh); } catch (_) {}
        } finally { setBusy(false); }
        return null;
      }
      async function refreshStatus() { setBusy(true); setMessage(''); try { await reload(false); } finally { setBusy(false); } }
      async function handleUpdateClick() {
        if (updateBusy) return;
        var has = Boolean(data && data.updates && data.updates.hasUpdates);
        var mode = has ? 'updating' : 'checking';
        setUpdateBusy(mode); setMessage('');
        try { await post({ action: has ? 'update-clis' : 'check-cli-updates' }, has ? 'CLI 更新完成' : '更新检查完成'); }
        finally { setUpdateBusy(''); }
      }
      function changeDraft(cli, field, value) {
        setDraft(function(prev) {
          var next = Object.assign({}, prev); next[cli] = Object.assign({}, prev[cli]); next[cli][field] = value; return next;
        });
      }
      async function saveAndApply(item) {
        var d = draft[item.id];
        await post({ action:'save-api-and-apply', cli:item.id, provider_id:d.provider_id }, item.title + ' 已保存并应用到 CLI', item.id);
      }
      function toggleLogin(item) {
        var lane = data && data.lanes && data.lanes[item.id];
        if (!lane) return;
        var nextEnabled = !lane.enabled;
        post({ action:'set-login-enabled', cli:item.id, enabled:nextEnabled }, item.title + '（' + item.id + '）登录态已' + (nextEnabled ? '开启' : '关闭'));
      }
      async function clearProvider(item) {
        await post({ action:'clear-api-provider', cli:item.id }, item.title + ' 的供应商关联已清除', item.id);
      }
      var loginRows = SETTINGS_LOGIN.map(function(l) {
        var lane = data && data.lanes && data.lanes[l.id];
        var enabled = Boolean(lane && lane.enabled);
        var status = lane ? (enabled ? '已开启' : '已关闭') + ' · ' + lane.configApplyState : '尚未读取';
        return React.createElement('div', { key:l.id, className:'dao-set-login-row' },
          React.createElement('div', { className:'dao-set-login-copy' },
            React.createElement('strong', null, l.title),
            React.createElement('span', { className:'dao-set-sub' }, l.meta + ' · ' + status),
            lane && lane.lastApplyError ? React.createElement('span', { className:'dao-set-error-inline' }, lane.lastApplyError) : null),
          React.createElement('button', {
            type:'button', role:'switch', 'aria-checked':enabled, 'aria-label':l.title + '（' + l.id + '）官方登录态',
            className:'dao-set-switch', disabled:busy || !lane,
            title:(enabled ? '点击关闭 ' : '点击开启 ') + l.id + ' 官方登录态',
            onClick:function() { toggleLogin(l); },
          }, React.createElement('span', { className:'dao-set-thumb', 'aria-hidden':'true' }))
        );
      });
      var pendingUpdates = (data && data.updates && Array.isArray(data.updates.items)) ? data.updates.items.filter(function(x) { return x.updateAvailable; }) : [];
      var hasUpdates = pendingUpdates.length > 0;
      var updateLabel = updateBusy === 'checking' ? '检查中…' : (updateBusy === 'updating' ? '更新中…' : (hasUpdates ? '点击更新' : '检查更新'));
      var updateTitle = pendingUpdates.length ? ('可更新：' + pendingUpdates.map(function(x) { return (x.name || x.cli) + '（' + x.cli + '）：' + (x.currentVersion || '未安装') + ' → ' + x.latestVersion; }).join(String.fromCharCode(10))) : ((data && data.updates && data.updates.checkedAt) ? '检查 CLI2 工具链更新（上次检查：' + data.updates.checkedAt + '）' : '检查 CLI2 工具链更新');
      var apiCards = SETTINGS_API.map(function(item) {
        var d = draft[item.id];
        var lane = data && data.lanes && data.lanes[item.id];
        var cfg = data && data.custom && data.custom[item.id];
        var providers = ((data && data.providers) || []).filter(function(p) { return Array.isArray(p.families) && p.families.indexOf(item.family) !== -1; });
        var known = providers.some(function(p) { return p.id === d.provider_id; });
        var chosen = providers.find(function(p) { return p.id === d.provider_id; }) || null;
        var triggerText = chosen ? (chosen.display_name || chosen.id) : (d.provider_id ? '当前官方设置未找到（请重新选择）' : (providers.length ? '请选择官方已配置的供应商' : '官方设置中暂无匹配的供应商'));
        var menuItems = [];
        if (providerLoading) menuItems.push(React.createElement('div', { key:'loading', className:'dao-set-menu-empty' }, '正在刷新可用供应商…'));
        else if (providers.length) {
          providers.forEach(function(p) { menuItems.push(React.createElement('button', { type:'button', key:p.id, role:'option', 'aria-selected':p.id === d.provider_id, className:'dao-set-option' + (p.id === d.provider_id ? ' is-selected' : ''), onClick:function() { chooseProvider(item.id, p.id); } }, p.display_name || p.id)); });
          if (d.provider_id && !known) menuItems.push(React.createElement('div', { key:'stale', className:'dao-set-menu-empty' }, '当前官方设置未找到（请重新选择）'));
        } else menuItems.push(React.createElement('div', { key:'empty', className:'dao-set-menu-empty' }, '官方设置中暂无匹配的供应商'));
        var selectedProvider = cfg && cfg.provider ? cfg.provider : chosen;
        var providerText = selectedProvider ? ('官方供应商：' + (selectedProvider.display_name || '已配置供应商')) : '尚未关联官方供应商';
        var status = lane ? ('状态 ' + lane.configApplyState + ' · desired ' + lane.desiredRevision + ' / applied ' + lane.appliedRevision + (lane.lastApplyError ? ' · ' + lane.lastApplyError : '')) : '尚未读取';
        return React.createElement('div', { key:item.id, className:'dao-set-card' },
          React.createElement('div', { className:'dao-set-card-head' },
            React.createElement('div', { className:'dao-set-card-title' },
              React.createElement('strong', null, item.title),
              React.createElement('span', { className:'dao-set-sub' }, item.cliLabel + ' · ' + item.protocolLabel))),
          React.createElement('div', { className:'dao-set-field' },
            React.createElement('span', { className:'dao-set-field-label' }, '供应商'),
            React.createElement('div', { className:'dao-set-select-wrap' },
              React.createElement('button', { type:'button', className:'dao-set-input dao-set-select-trigger', disabled:busy || !data, 'aria-label':item.title + ' 官方供应商', 'aria-haspopup':'listbox', 'aria-expanded':providerOpen === item.id ? 'true' : 'false', onClick:function() { return toggleProviderMenu(item.id); } },
                React.createElement('span', null, triggerText),
                React.createElement('span', { className:'dao-set-select-arrow', 'aria-hidden':'true' }, '▾')),
              providerOpen === item.id ? React.createElement('div', { className:'dao-set-menu', role:'listbox', 'aria-label':item.title + ' 可用供应商' }, menuItems) : null)),
          React.createElement('div', { className:'dao-set-hint' }, '模型与写作模型不在插件设置中配置，由 CLI 按自身默认配置和可用模型自行处理。'),
          React.createElement('div', { className:'dao-set-actions' },
            React.createElement('button', { type:'button', className:'dao-set-btn dao-set-btn-primary', disabled:busy || !data || !d.provider_id, onClick:function() { saveAndApply(item); } }, '保存并应用'),
            React.createElement('button', { type:'button', className:'dao-set-btn', disabled:busy || !data, onClick:function() { clearProvider(item); } }, '清除关联')),
          React.createElement('div', { className:'dao-set-status' }, status + ' · ' + providerText + (cfg && cfg.configured ? ' · 关联已就绪' : cfg && cfg.provider_id ? ' · 关联未就绪' : ''))
        );
      });
      return React.createElement('section', { className:'dao-settings', 'data-advisor-settings': data && data.host ? data.host.hostKey : '' },
        React.createElement('style', null, SETTINGS_CSS),
        React.createElement('div', { className:'dao-set-header' },
          React.createElement('h2', { className:'dao-set-title' }, 'Advisor CLI 设置'),
          React.createElement('div', { className:'dao-set-header-actions' },
            React.createElement('button', { type:'button', className:'dao-set-btn', disabled:busy, onClick:function() { refreshStatus(); }, title:'重新读取设置与各路状态' }, '刷新状态'),
            React.createElement('button', { type:'button', className:'dao-set-btn', disabled:busy || Boolean(updateBusy) || !data, onClick:function() { handleUpdateClick(); }, title:updateTitle }, updateLabel))),
        data && data.host ? React.createElement('p', { className:'dao-set-meta' }, 'Host 作用域 ' + data.host.hostKey + ' · profile ' + data.host.profile + ' · 设置 revision ' + data.revision) : null,
        error ? React.createElement('div', { role:'alert', className:'dao-set-alert' }, error) : null,
        message ? React.createElement('div', { role:'status', className:'dao-set-ok' }, message) : null,
        React.createElement('div', { className:'dao-set-card' },
          React.createElement('div', { className:'dao-set-card-head' },
            React.createElement('div', { className:'dao-set-card-title' },
              React.createElement('strong', null, '官方登录态'))),
          loginRows),
        apiCards
      );
    }

    function AdvisorTabTitle() {
      return React.createElement(React.Fragment, null, React.createElement(AdvisorIcon, { size: 16 }), React.createElement('span', { className: 'dao-tab-title' }, 'Advisor 终端'));
    }

    function registerEffect(ctx, fn, label) { if (ctx && typeof ctx.effect === 'function') return ctx.effect(fn, label); return fn(); }
    var inject = ['slots', 'sidebarRightTabs'];
    function apply(ctx) {
      registerEffect(ctx, function () {
        return ctx.sidebarRightTabs.register({
          id: TAB_ID, kind: TAB_KIND, keepMounted: true,
          title: function () { return 'Advisor 终端'; },
          guide: [{ id: 'advisor-terminal', order: 25, title: function () { return 'Advisor 终端'; }, description: function () { return '当前会话专属的 ChatGPT Advisor、Gemini Advisor 与 Claude Advisor 只读终端'; }, icon: AdvisorIcon }],
        });
      }, 'advisor-orchestrator: right-sidebar Advisor tab type');
      ctx.slots.inject('sidebar.right.pane.tab', function () { return ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID, inject: function (sessionId) { return { sessionId: sessionId }; } }, AdvisorRightPanel); });
      ctx.slots.inject('sidebar.right.pane.tab.title', function () { return ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID }, AdvisorTabTitle); });
      ctx.slots.inject('conversation.input.left', function () { return ctx.slots.register({ name: 'conversation.input.left', id: ACTIVITY_SLOT_ID, order: 30, label: function () { return 'Advisor CLI 全局活跃状态'; } }, AdvisorCliPill); });
      ctx.slots.inject('settings.section', function () { return ctx.slots.register({ name: 'settings.section', id: 'advisor-orchestrator-settings', order: 130, label: function () { return 'Advisor CLI 设置'; } }, AdvisorSettingsPage); });
    }
    return { apply: apply, inject: inject, components: { AdvisorIcon: AdvisorIcon, AdvisorSettingsPage: AdvisorSettingsPage, SIX_LANES: SIX_LANES, laneMeta: laneMeta, AdvisorCliPill: AdvisorCliPill, activityPresentation: activityPresentation, ACTIVITY_SLOT_ID: ACTIVITY_SLOT_ID, AdvisorTabTitle: AdvisorTabTitle, AdvisorRightPanel: AdvisorRightPanel, createScrollFollower: createScrollFollower, normalizeEntries: normalizeEntries, renderEntry: renderEntry, ENTRY_LABELS: ENTRY_LABELS, isNearBottom: isNearBottom, advisorStatusLabel: advisorStatusLabel, switchViewLabel: switchViewLabel, nextViewMode: nextViewMode, agySessionFor: agySessionFor, codexAdvisorSessionId: codexAdvisorSessionId, antigravityAdvisorSessionId: antigravityAdvisorSessionId, activeAdvisorIdLabel: activeAdvisorIdLabel, displaySessionId: displaySessionId, laneTitle: laneTitle, laneSubtitle: laneSubtitle, resolveLaneData: resolveLaneData, formatQuotaPercent: formatQuotaPercent, quotaPercentValue: quotaPercentValue, quotaBarWidth: quotaBarWidth, quotaProviderText: quotaProviderText, quotaProviderTitle: quotaProviderTitle, formatResetTime: formatResetTime, formatResetEstimate: formatResetEstimate, networkCheckPresentation: networkCheckPresentation, canStopTurn: canStopTurn, TAB_ID: TAB_ID, TAB_KIND: TAB_KIND } };
  }
});
