/* dsh-advisor-orchestrator client: one plugin-owned, read-only Advisor terminal tab per DSH session in the right sidebar. */
window.__ModuleLoader__.load({
  id: 'dsh-advisor-orchestrator',
  factory: function (require) {
    var React = require('react');
    var API = '/api/dsh-advisor-orchestrator/control';
    var QUOTA_API = '/api/dsh-advisor-orchestrator/quota';
    var IP_CHECK_API = '/api/dsh-advisor-orchestrator/ip-check';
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
      '.dao-ip-check.is-us{color:#4ade80;border-color:rgba(74,222,128,.55);background:rgba(34,197,94,.085)}',
      '.dao-ip-check.is-not-us{color:#f87171;border-color:rgba(248,113,113,.58);background:rgba(248,113,113,.08)}',
      '.dao-ip-check.is-compliant{color:#60a5fa;border-color:rgba(96,165,250,.72);background:rgba(59,130,246,.09)}',
      '.dao-ip-check.is-pending{color:#94a3b8;border-color:rgba(148,163,184,.35);background:rgba(148,163,184,.065)}',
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
      '.dao-entry--codex-tool[data-entry-state="failed"] .dao-tag,.dao-entry--codex-tool[data-entry-state="failed"] .dao-text{color:#fca5a5}',
      '.dao-entry--codex-reply{border-left-color:#f8fafc;background:linear-gradient(90deg,rgba(255,255,255,.055),rgba(255,255,255,.015));margin:6px 8px 8px 4px;border-radius:0 6px 6px 0;padding-top:7px;padding-bottom:7px}',
      '.dao-entry--codex-reply .dao-tag{color:#ffffff;font-weight:750}.dao-entry--codex-reply .dao-text{color:#ffffff;font-weight:500}',
      '.dao-entry--codex-error,.dao-entry--advisor-error{border-left-color:#f87171;background:rgba(248,113,113,.055)}',
      '.dao-entry--codex-error .dao-tag,.dao-entry--codex-error .dao-text,.dao-entry--advisor-error .dao-tag,.dao-entry--advisor-error .dao-text{color:#fca5a5}',
      '.dao-entry--advisor-warning{border-left-color:#fbbf24;background:rgba(251,191,36,.045)}.dao-entry--advisor-warning .dao-tag,.dao-entry--advisor-warning .dao-text{color:#f6d58a}',
      '.dao-entry--antigravity-consult,.dao-entry--antigravity-continue,.dao-entry--antigravity-info{border-left-color:rgba(45,212,191,.45)}',
      '.dao-entry--antigravity-consult .dao-tag,.dao-entry--antigravity-continue .dao-tag,.dao-entry--antigravity-info .dao-tag{color:#5eead4}',
      '.dao-entry--antigravity-consult .dao-text,.dao-entry--antigravity-continue .dao-text,.dao-entry--antigravity-info .dao-text{color:#aeb9c7;font-size:11px}',
      '.dao-entry--antigravity-thinking{border-left-color:#c084fc;background:rgba(192,132,252,.04)}.dao-entry--antigravity-thinking .dao-tag{color:#d8b4fe}.dao-entry--antigravity-thinking .dao-text{color:#a99cb8;font-style:italic}',
      '.dao-entry--antigravity-tool{border-left-color:rgba(251,191,36,.65)}.dao-entry--antigravity-tool .dao-tag{color:#fbbf24}.dao-entry--antigravity-tool .dao-text{color:#cbd5e1}',
      '.dao-entry--antigravity-reply{border-left-color:#f8fafc;background:linear-gradient(90deg,rgba(255,255,255,.055),rgba(255,255,255,.015));margin:6px 8px 8px 4px;border-radius:0 6px 6px 0;padding-top:7px;padding-bottom:7px}',
      '.dao-entry--antigravity-reply .dao-tag{color:#ffffff;font-weight:750}.dao-entry--antigravity-reply .dao-text{color:#ffffff;font-weight:500}',
      '.dao-entry--antigravity-warning{border-left-color:#fbbf24;background:rgba(251,191,36,.045)}.dao-entry--antigravity-warning .dao-tag,.dao-entry--antigravity-warning .dao-text{color:#f6d58a}',
      '.dao-entry--antigravity-error{border-left-color:#f87171;background:rgba(248,113,113,.055)}.dao-entry--antigravity-error .dao-tag,.dao-entry--antigravity-error .dao-text{color:#fca5a5}',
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
      var detail = 'Codex：' + (Number(c.processes) || 0) + ' 个进程／' + (Number(adv.codex) || 0) + ' 个回合；Antigravity：' + (Number(a.processes) || 0) + ' 个进程／' + (Number(adv.antigravity) || 0) + ' 个回合';
      var globalText = !activity ? '全局活跃状态正在检测；' : (uncertain ? '全局活跃状态检测失败，按仍有活跃 App／CLI Harness 处理；' : (active ? '全局仍有活跃的 Codex／Antigravity App、CLI Harness 或 Advisor 回合；' : '全局当前无活跃的 Codex／Antigravity App、CLI Harness 或 Advisor 回合；'));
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
          if (typeof props.ensureSidebarTab === 'function') { try { props.ensureSidebarTab(); } catch {} }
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
      'antigravity-warning': 'AGY·已取消', 'antigravity-error': 'AGY·失败', legacy: '历史·记录',
    };
    function switchViewLabel(viewMode) { return viewMode === 'agy' ? '切换到 Codex 终端' : '切换到 Antigravity 终端'; }
    function nextViewMode(viewMode) { return viewMode === 'agy' ? 'codex' : 'agy'; }
    function agySessionFor(current) { return current && current.agy_session && typeof current.agy_session === 'object' ? current.agy_session : null; }
    function codexAdvisorSessionId(current) { return current && typeof current.thread_id === 'string' && current.thread_id.length > 0 ? current.thread_id : null; }
    function antigravityAdvisorSessionId(session) { if (!session || typeof session !== 'object') return null; for (var key of ['thread_id', 'session_id', 'id']) { if (typeof session[key] === 'string' && session[key].length > 0) return session[key]; } return null; }
    function activeAdvisorIdLabel(viewMode) { return viewMode === 'agy' ? 'Antigravity Advisor 会话 ID' : 'Codex Advisor 会话 ID'; }
    function displaySessionId(value) { return value === null || value === undefined || value === '' ? 'null' : String(value); }
    function ipCheckPresentation(result) {
      if (!result) return { className: 'is-pending', text: 'IP 自检 · 检测中…', title: '正在观测实际外链出口归属；仅用于显示与手动检测，不阻断 CLI' };
      if (!result.ok) return { className: 'is-pending', text: 'IP 自检 · 暂不可判定', title: '无法确认实际外链归属；这不是服务不可用结论，也不会阻断 CLI' + (result.error ? '：' + result.error : '') };
      var country = String(result.country || '').toUpperCase(); var services = result.services; if (!services && /^[A-Z]{2}$/.test(country)) { var chatgptOff = ['BY','CN','CU','IR','KP','RU','SY','VE']; var geminiOff = ['AF','BY','CN','CU','IR','KP','RU','SY']; var legacyCg = chatgptOff.indexOf(country) < 0; var legacyGem = geminiOff.indexOf(country) < 0; services = { chatgpt: legacyCg, gemini: legacyGem, available: legacyCg || legacyGem, both_available: legacyCg && legacyGem, partial: legacyCg !== legacyGem }; } services = services || {}; var cg = services.chatgpt; var gem = services.gemini; var attribution = '实际外链归属 ' + (country || '未知');
      if (cg === null || gem === null || cg === undefined || gem === undefined) return { className: 'is-pending', text: 'IP 自检 · 暂不可判定', title: '归属信息不足以判断服务区域；不会标红，也不会阻断 CLI' };
      var source = result.source || 'IP geolocation'; var checked = result.checked_at || ''; var detail = attribution + '；ChatGPT ' + (cg ? '可用' : '不提供服务') + '，Gemini ' + (gem ? '可用' : '不提供服务') + '；来源 ' + source + '；检查时间 ' + checked;
      if (!cg && !gem) return { className: 'is-not-us', text: 'IP 自检 · ChatGPT/Gemini 不可用' + (country ? ' (' + country + ')' : ''), title: detail + '；这是唯一标红的条件，仅作显示，不阻断任何 CLI 或工具' };
      var label = cg && gem ? 'ChatGPT/Gemini 可用' : (cg ? 'ChatGPT 可用 · Gemini 不可用' : 'Gemini 可用 · ChatGPT 不可用');
      if (result.cli_state === 'stopped') return { className: 'is-compliant', text: 'IP 自检 · ' + label + ' · CLI 未启动', title: detail + '；当前未检测到已启动的 Codex／Antigravity CLI；不阻断 CLI' };
      return { className: 'is-us', text: 'IP 自检 · ' + label, title: detail + (result.cli_state === 'unknown' ? '；CLI 活跃检测暂不可用，不判定为未启动' : '；已检测到 Advisor CLI 活动') };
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
      var ipCheckState = React.useState(null); var ipCheck = ipCheckState[0]; var setIpCheck = ipCheckState[1];
      var atBottomState = React.useState(true); var atBottom = atBottomState[0]; var setAtBottom = atBottomState[1];
      var viewState = React.useState('codex'); var viewMode = viewState[0]; var setViewMode = viewState[1];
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

      function triggerIpCheck() {
        setIpCheck(null);
        return fetch(IP_CHECK_API, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'refresh' }) }).then(parseResponse).then(function (reply) { setIpCheck(reply || { ok: false, error: 'empty IP check response' }); }).catch(function (e) { setIpCheck({ ok: false, error: String((e && e.message) || e) }); });
      }

      React.useEffect(function () {
        var disposed = false;
        async function refreshIpCheck() {
          if (disposed) return;
          try { var reply = await fetch(IP_CHECK_API, { credentials: 'same-origin', cache: 'no-store' }).then(parseResponse); if (!disposed) setIpCheck(reply || { ok: false, error: 'empty IP check response' }); }
          catch (e) { if (!disposed) setIpCheck({ ok: false, error: String((e && e.message) || e) }); }
        }
        refreshIpCheck(); var ipTimer = setInterval(refreshIpCheck, 15000);
        return function () { disposed = true; clearInterval(ipTimer); };
      }, []);

      var sessions = (snapshot && snapshot.sessions) || [];
      var current = sessions.find(function (s) { return s.session_id === sessionId; }) || null;
      var running = current && (current.status === 'running' || current.current_invocation_id);
      var transcript = current && current.transcript ? current.transcript : '';
      var entries = normalizeEntries(current, transcript);
      var loading = !snapshot;
      var isAgy = viewMode === 'agy';
      var agySession = agySessionFor(current);
      var agyTranscript = agySession && typeof agySession.transcript === 'string' ? agySession.transcript : '';
      var agyEntries = agySession ? normalizeEntries(agySession, agyTranscript) : [];
      var agyRunning = Boolean(agySession && (agySession.status === 'running' || agySession.current_invocation_id || agySession.running));

      React.useLayoutEffect(function () {
        var signature = isAgy ? ('agy|' + agyTranscript) : ('codex|' + transcript);
        var following = followerRef.current.update(terminalRef.current, sessionId, tab.id, signature);
        if (following) setAtBottom(true);
      }, [transcript, agyTranscript, isAgy, sessionId, tab.id]);

      function reportScroll(event) { setAtBottom(followerRef.current.onScroll(event.currentTarget)); }
      function jumpToBottom() { followerRef.current.jump(terminalRef.current); setAtBottom(true); }

      var ipBadge = ipCheckPresentation(ipCheck);
      var controls = React.createElement('div', { className: 'dao-controls' },
        React.createElement('button', { type: 'button', className: 'dao-ip-check ' + ipBadge.className, onClick: triggerIpCheck, title: ipBadge.title + '；点击立即重新检测当前出口', 'aria-label': ipBadge.text + '，点击重新检测当前出口' }, React.createElement('span', { className: 'dao-ip-check-dot', 'aria-hidden': 'true' }), ipBadge.text),
        React.createElement('button', { type: 'button', className: 'dao-btn dao-btn-mode', onClick: function () { setViewMode(nextViewMode(viewMode)); }, title: isAgy ? '返回 Codex 的可见交互历史' : '在本页内查看当前会话对应的 Antigravity 终端' }, switchViewLabel(viewMode)),
        !isAgy && !atBottom && !loading ? React.createElement('button', { type: 'button', className: 'dao-btn', onClick: jumpToBottom, title: '回到最新可见输出并恢复自动跟随' }, '回到底部 ↓') : null,
        React.createElement('button', { type: 'button', className: 'dao-btn dao-btn-danger', disabled: !canStopTurn(viewMode, loading, running, agyRunning), title: canStopTurn(viewMode, loading, running, agyRunning) ? (isAgy ? '取消当前 Antigravity Advisor 运行中的回合' : '取消当前 Codex Advisor 运行中的回合') : (isAgy ? '当前没有可取消的 Antigravity 回合' : '当前没有运行中的回合'), onClick: function () { postControl({ action: 'cancel-current', sessionId: sessionId }).catch(function (e) { setError(String((e && e.message) || e)); }); } }, '停止本轮'));
      var statusbar;
      if (isAgy) {
        var antigravityId = displaySessionId(antigravityAdvisorSessionId(agySession));
        var antigravityStatus = agySession && agySession.status ? advisorStatusLabel(agySession.status) : '未启用';
        statusbar = React.createElement('div', { className: 'dao-statusbar' },
          React.createElement('span', { className: 'dao-pill', title: agyRunning ? 'Antigravity CLI 回合正在执行（显示来自本地会话日志）' : '当前无运行中的 Antigravity CLI 回合' }, React.createElement('span', { className: 'dao-dot ' + (agyRunning ? 'live' : (agySession ? 'idle' : '')) }), '状态=' + antigravityStatus),
          React.createElement('span', { className: 'dao-pill dao-pill-id', title: '当前 DSH 会话对应的 Antigravity Advisor 会话 ID；缺失时为 null' }, activeAdvisorIdLabel(viewMode) + '=' + antigravityId)
        );
      } else if (current) {
        var codexId = displaySessionId(codexAdvisorSessionId(current));
        statusbar = React.createElement('div', { className: 'dao-statusbar' },
          React.createElement('span', { className: 'dao-pill', title: running ? 'Codex CLI 回合正在执行（显示来自本地会话日志）' : '当前无运行中的 Codex CLI 回合' }, React.createElement('span', { className: 'dao-dot ' + (running ? 'live' : 'idle') }), running ? 'CLI 运行中' : 'CLI 空闲'),
          React.createElement('span', { className: 'dao-pill dao-pill-id', title: '当前 DSH 会话对应的 Codex Advisor 会话 ID；缺失时为 null' }, activeAdvisorIdLabel(viewMode) + '=' + codexId),
          React.createElement('span', { className: 'dao-pill', title: 'status=' + current.status }, '状态=' + advisorStatusLabel(current.status)),
          React.createElement('span', { className: 'dao-pill', title: current.actual_model || 'Codex' }, current.actual_model === 'Codex native Harness configuration' ? 'Codex 原生 Harness 配置' : (current.actual_model || 'Codex'))
        );
      } else statusbar = null;
      var quotaProviders = (quota && quota.ok && quota.providers) || {};
      var quotaKey = isAgy ? 'agy' : 'codex'; var quotaLabel = isAgy ? 'Antigravity' : 'Codex'; var activeQuota = quotaProviders[quotaKey] || null;
      function quotaHoverKey(shortLabel, bucket) { return quotaKey + ':' + shortLabel + ':' + String(bucket && bucket.resets_at || ''); }
      function onQuotaTrackEnter(shortLabel, bucket) { if (!bucket || !bucket.resets_at || quotaRefreshBusyRef.current) return; var resetMs = Date.parse(bucket.resets_at); if (!Number.isFinite(resetMs) || Date.now() <= resetMs) return; var key = quotaHoverKey(shortLabel, bucket); if (quotaHoverFiredRef.current[key]) return; quotaHoverFiredRef.current[key] = true; triggerQuotaRefresh({ reason: 'hover-refresh', provider: quotaKey }); }
      function onQuotaTrackLeave(shortLabel, bucket) { delete quotaHoverFiredRef.current[quotaHoverKey(shortLabel, bucket)]; }
      function quotaMeter(shortLabel, bucket) { var pct = quotaPercentValue(bucket); var empty = pct === null || !activeQuota || activeQuota.status !== 'ok'; var hoverTitle = shortLabel + '余量 ' + formatQuotaPercent(bucket) + ' · ' + formatResetEstimate(bucket && bucket.resets_at, Date.now()); return React.createElement('span', { className: 'dao-quota-meter', role: 'progressbar', 'aria-label': quotaLabel + ' ' + shortLabel + '余量', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': empty ? undefined : pct, title: hoverTitle }, React.createElement('span', { className: 'dao-quota-label' }, shortLabel), React.createElement('span', { className: 'dao-quota-track', title: hoverTitle, onMouseEnter: function () { onQuotaTrackEnter(shortLabel, bucket); }, onMouseLeave: function () { onQuotaTrackLeave(shortLabel, bucket); } }, React.createElement('span', { className: 'dao-quota-fill' + (empty ? ' is-empty' : ''), style: { width: quotaBarWidth(bucket) } })), React.createElement('span', { className: 'dao-quota-value' + (empty ? ' is-empty' : '') }, empty ? '—' : formatQuotaPercent(bucket))); }
      var quotaGap = function (size) { return React.createElement('span', { className: 'dao-quota-gap dao-quota-gap-' + size, 'aria-hidden': 'true' }); };
      var quotaRow = React.createElement('div', { className: 'dao-quota dao-quota-' + quotaKey, role: 'status', 'aria-label': quotaLabel + ' 官方账户余量', title: quotaProviderTitle(quotaLabel, activeQuota) + (quota && quota.fetched_at ? ('；拉取时间：' + quota.fetched_at) : '') + (quota && quota.ok === false ? ('；查询失败：' + (quota.error || 'unavailable')) : '') },
        React.createElement('span', { className: 'dao-quota-title' }, '余量 · ', React.createElement('span', { className: 'dao-quota-brand' }, quotaLabel)),
        quotaGap('sm'),
        React.createElement('span', { className: 'dao-quota-meters' }, quotaMeter('5 小时', activeQuota && activeQuota.five_hour), quotaGap('lg'), quotaMeter('周', activeQuota && activeQuota.weekly)),
        quotaGap('sm'),
        React.createElement('button', { type: 'button', className: 'dao-quota-refresh' + (quotaRefreshing ? ' is-refreshing' : ''), onClick: function () { return triggerQuotaRefresh({ reason: 'manual-refresh' }); }, disabled: quotaRefreshing, 'aria-label': '手动刷新官方余量', 'aria-busy': quotaRefreshing ? 'true' : 'false', title: quotaRefreshing ? '正在刷新官方余量…' : '手动刷新官方余量（立即查询并写入磁盘；10 秒自动轮询仍只读磁盘）' }, React.createElement('span', { className: 'dao-quota-refresh-glyph', 'aria-hidden': 'true' }, '↻')));
      var emptyText = loading ? '正在从本地会话日志重建 Advisor 显示…' : '尚无 Operator 与 Codex 的交互记录。主对话的 Operator 调用 codex_consult 或 codex_continue 后，这里会从本地持久日志按顺序回放双方输入、阶段、工具进度与正式回复；允许有轮询与落盘延迟。';
      var terminalClass = 'dao-terminal dao-log'; var terminalChildren; var terminalLabel;
      if (isAgy && !agySession) { terminalClass += ' dao-agy-pane'; terminalChildren = '当前会话无对应 Antigravity 会话'; terminalLabel = '当前 DSH 会话的 Antigravity 终端空态'; }
      else if (isAgy) { terminalChildren = agyEntries.length ? agyEntries.map(renderEntry).concat(agyRunning ? [React.createElement('div', { key: 'running-cursor', className: 'dao-cursor', 'aria-hidden': 'true' }, '▍')] : []) : React.createElement('span', { className: 'dao-empty' }, 'Antigravity 会话尚无可见输出。'); terminalLabel = '当前 DSH 会话对应的 Antigravity 可见输出'; }
      else { terminalChildren = entries.length ? entries.map(renderEntry).concat(running ? [React.createElement('div', { key: 'running-cursor', className: 'dao-cursor', 'aria-hidden': 'true' }, '▍')] : []) : React.createElement('span', { className: 'dao-empty' }, emptyText); terminalLabel = 'Operator 与 Codex Advisor 的流式可见交互历史'; }
      var viewTitle = isAgy ? 'Antigravity 专用终端' : 'Codex 专用终端';
      var viewDesc = isAgy ? 'Antigravity Advisor · 本地会话回放 · 仅当前 DSH 会话' : 'Operator ↔ Codex Advisor · 本地会话回放 · 仅当前 DSH 会话';
      return React.createElement('div', { className: 'dao-page', 'data-advisor-session': sessionId, 'data-view-mode': viewMode },
        React.createElement('style', null, CSS),
        React.createElement('div', { className: 'dao-inner' },
          React.createElement('div', { className: 'dao-head' },
            React.createElement('div', null, React.createElement('h1', { className: 'dao-title' }, viewTitle), React.createElement('p', { className: 'dao-desc' }, viewDesc)), controls),
          React.createElement('div', { className: 'dao-session', title: current && current.cwd ? ('工作区: ' + current.cwd) : '' }, 'DSH 会话 ' + sessionId + (current && current.cwd ? (' · ' + current.cwd) : '')),
          error ? React.createElement('div', { className: 'dao-error', role: 'alert' }, error) : null,
          statusbar,
          quotaRow,
          React.createElement('div', { ref: terminalRef, onScroll: reportScroll, className: terminalClass, role: 'log', 'aria-live': 'polite', 'aria-label': terminalLabel }, terminalChildren),
          React.createElement('div', { className: 'dao-note' }, '此页面仅是本地会话日志的只读显示 UI：打开、关闭或切换标签不会启动、保留或终止 Advisor CLI；流式输入输出由本地持久记录重建，允许轮询与落盘延迟。'),
          React.createElement('div', { className: 'dao-note' }, isAgy ? 'Antigravity 与 Codex 是同一页内的两个回放视图。未启用 Antigravity 时只显示空态，不新建 Antigravity 会话，也不借用 Codex 或其他 DSH 会话的输出。' : '从本地日志只读回放可见事件。Codex·思考仅显示阶段标记，不展示隐藏推理；正式回复以白色高亮。Advisor CLI 生命周期由宿主回合与外部 Harness 独立管理；「停止本轮」是用户显式取消动作。')));
    }

    function AdvisorTabTitle() {
      return React.createElement(React.Fragment, null, React.createElement(AdvisorIcon, { size: 16 }), React.createElement('span', { className: 'dao-tab-title' }, 'Advisor 终端'));
    }

    function registerEffect(ctx, fn, label) { if (ctx && typeof ctx.effect === 'function') return ctx.effect(fn, label); return fn(); }
    var inject = ['slots', 'sidebarRightTabs', 'sidebarRight'];
    function apply(ctx) {
      registerEffect(ctx, function () {
        return ctx.sidebarRightTabs.register({
          id: TAB_ID, kind: TAB_KIND, keepMounted: true,
          title: function () { return 'Advisor 终端'; },
          guide: [{ id: 'advisor-terminal', order: 25, title: function () { return 'Advisor 终端'; }, description: function () { return '当前会话专属的 Codex Advisor 与 Antigravity 只读终端'; }, icon: AdvisorIcon }],
        });
      }, 'advisor-orchestrator: right-sidebar Advisor tab type');
      ctx.slots.inject('sidebar.right.pane.tab', function () { return ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID, inject: function (sessionId) { return { sessionId: sessionId }; } }, AdvisorRightPanel); });
      ctx.slots.inject('sidebar.right.pane.tab.title', function () { return ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID }, AdvisorTabTitle); });
      ctx.slots.inject('conversation.input.left', function () { return ctx.slots.register({ name: 'conversation.input.left', id: ACTIVITY_SLOT_ID, order: 30, label: function () { return 'Advisor CLI 全局活跃状态'; }, inject: function (sessionId) { return { sessionId: sessionId, ensureSidebarTab: function () { try { var sr = ctx.sidebarRight; if (!sr || typeof sr.isExpanded !== 'function' || !sr.isExpanded() || typeof sr.tabsIn !== 'function' || typeof sr.openTabIn !== 'function') return; var tabs = sr.tabsIn(sessionId) || []; if (tabs.some(function (tab) { return tab && tab.kind === TAB_KIND; })) return; sr.openTabIn(sessionId, TAB_KIND); } catch {} } }; } }, AdvisorCliPill); });
    }
    return { apply: apply, inject: inject, components: { AdvisorIcon: AdvisorIcon, AdvisorCliPill: AdvisorCliPill, activityPresentation: activityPresentation, ACTIVITY_SLOT_ID: ACTIVITY_SLOT_ID, AdvisorTabTitle: AdvisorTabTitle, AdvisorRightPanel: AdvisorRightPanel, createScrollFollower: createScrollFollower, normalizeEntries: normalizeEntries, renderEntry: renderEntry, ENTRY_LABELS: ENTRY_LABELS, isNearBottom: isNearBottom, advisorStatusLabel: advisorStatusLabel, switchViewLabel: switchViewLabel, nextViewMode: nextViewMode, agySessionFor: agySessionFor, codexAdvisorSessionId: codexAdvisorSessionId, antigravityAdvisorSessionId: antigravityAdvisorSessionId, activeAdvisorIdLabel: activeAdvisorIdLabel, displaySessionId: displaySessionId, formatQuotaPercent: formatQuotaPercent, quotaPercentValue: quotaPercentValue, quotaBarWidth: quotaBarWidth, quotaProviderText: quotaProviderText, quotaProviderTitle: quotaProviderTitle, formatResetTime: formatResetTime, formatResetEstimate: formatResetEstimate, ipCheckPresentation: ipCheckPresentation, canStopTurn: canStopTurn, TAB_ID: TAB_ID, TAB_KIND: TAB_KIND } };
  }
});
