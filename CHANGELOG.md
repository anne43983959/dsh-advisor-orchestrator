# Changelog

本项目遵循语义化版本；`1.0.0` 起功能集合闭合并进入正式发布。以下为面向公开发布的变更摘要，更早的 `0.1.0-dev.N` 条目保留为开发史。

## 3.1.1 — 六路磁盘读写边界统一（2027-01-02）

- **Codex 两条通道**：`CodexOfficialAdapter` 的 `workspace-write` 首轮不再使用 `--approve-for-me`（实测只落 `read-only`），改为显式 `--sandbox workspace-write`、`windows.sandbox="mxc"`、`windows.allow_mxc=true`、`approval_policy=never` 及 `sandbox_workspace_write.exclude_tmpdir_env_var/exclude_slash_tmp=true`，并在 `exec resume` 以 `-c` 携带同一组设置；隔离环境补充 `USERPROFILE/APPDATA/LOCALAPPDATA` 等标准 Windows 变量供 MXC 沙箱启动。`CodexAppServerAdapter` 的 `thread/start`／`thread/resume` 改为 `approvalPolicy=never` 并通过 `config.sandbox_workspace_write` 排除 `Temp/TMP`。实测工作区写入成功，工作区外与 `Temp` 写入被拒，`apply_patch` 越界被审批策略拒绝；首轮与续聊均验证。
- **Claude 两条通道**：`ClaudeCodeAdapter` 固定追加 `--permission-prompts none --tools Read,Glob,Grep`，保持仅工作区读，不提供写入与 Bash 工具；`cc2` 实测工作区可读、桌面读取自动拒绝、写入文件未落地（cc1 当前缺 `claude` 可执行文件，未实测）。
- **Antigravity 运行期配置**：文档与验收记录 Antigravity 共享 `userSettings.globalPermissionGrants` 方案：`read_file(<drive>:\)` 覆盖本机固定盘 `C/D/N`，`write_file(.)` 仅授权当前工作区，`agy1` 额外 deny 用户 `Temp` 并开启 `enableTerminalSandbox`，`agy2` 启用 `nonWorkspaceFileAccessPolicy: "deny"`；已实测 `agy1` 文件读写与终端沙箱、`agy2` 文件读写与命令拒绝。对应 CLI 配置文件位于各自 home，不由插件重写。
- **工具链说明**：`codex2` 工具链需与 `codex.exe`、`codex-code-mode-host.exe` 同批复制 `codex-command-runner.exe`、`codex-windows-sandbox-service.exe`、`codex-windows-sandbox-setup.exe`、`rg.exe`，否则 Windows 沙箱边界可能不可用；更新器仍未同步伴随文件，更新后需手动复核。
- **测试与文档**：新增 `tests/permissions.test.mjs`（Codex 首轮/续聊参数、Claude 只读工具参数），更新 `tests/run-tests.mjs` 的 Codex 权限断言；README 增加“六路磁盘权限”表并修订工具链清单与旧权限边界说明。`npm run check`、`git diff --check` 通过；`tests/permissions.test.mjs` 2/2、`tests/visible-journal.test.mjs` 12/12、非更新器 node:test 五套件 78/78 通过；`node tests/run-tests.mjs` 46/47，唯一失败仍是既有配额测试把 `2026-12-31` 写死导致的过期日期断言。
- **生效范围**：`agy1/agy2` 配置规则即时生效；`codex1/codex2/cc1/cc2` 适配器修改需在无活动 ADV 的维护窗口显式重载／重启 DSH 后生效。`cc1` 缺可执行文件、真实宿主重载 E2E 未验；Claude 工具被拒时文字仍可能假称成功（cc2 实测文件未落地），以文件系统结果为准。

## 3.1.0 — 六路终端可见日志对齐（2027-01-02）

- **统一六路可见会话**：新增 `lib/visible-journal.js`，`codex2`／`agy2`／`cc1`／`cc2` 的 `MultiLaneRuntime` 现在消费适配器 `onEvent`，在回合进行中记录并增量持久化 `operator`、族缀 `-thinking`、`-tool`（开始／完成／可见输出）、`-reply`、`-info`、`-warning`／`-error`；`transcript` 改为带标签的完整可见 journal，不再只保存最终回复。
- **补齐 legacy 缺口**：`agy1` 通过共享 Antigravity 事件提取器新增思考阶段与 `antigravity-tool`（含 `tool_info` 参数与输出）记录；原有 `codex1` 的 Operator 输入、思考阶段、工具调用和回复记录保持不变。
- **前端六路一致**：`lib/client.js` 新增 `claude-thinking`、`claude-tool`、`claude-warning`、`codex-warning` 标签与样式，并统一三族工具的 running／failed／输出状态展示；六个终端除账户余量条外共用同一套可见日志渲染。
- **六路历史配色统一**：`lib/client.js` 将 `agy1/agy2/cc1/cc2` 的 info、thinking、tool、reply、error、warning 选择器并入 `codex1` 对应色板规则（operator 与 advisor-consult/continue 亦保持同源）；`antigravity-info`／`claude-info` 改为与 `codex-info` 相同的灰色信息样式，`antigravity-thinking` 对齐 `codex-thinking` 紫色，工具、回复、错误、取消与 `codex1` 完全一致；cancelled 与 failed 合并为合法选择器声明块。
- **实时性**：v2 运行中 invocation 先在内存 journal 中更新并由显示投影读取，120ms 防抖写入 `sessions.v2.json`，终态及失败时强制落盘；停止/回收流程会清理待写定时器。
- **ADV 验收整改（三轮）**：统一所有持久化可见文本边界的 `redactVisible`（含回复、流式片段、旧 transcript、已有 entries、legacy AGY 累计 delta/最终回复、legacy 与 lane-runtime 错误）；`makeEntry` 构造时脱敏，`advisor-service` 改用共享 Codex/Antigravity 工具 formatter 并在写入时保留 `toolId`；v2 与 legacy 均按 `toolId` 结算，带 ID 的未知/不匹配完成项不回退 FIFO；失败/取消后无遗留 running；旧 v2 `entries=[]` 非空 transcript 首次写入前迁入 `legacy`；修复 legacy Codex1 非零退出码失败文案/状态；cancelled CSS 与 failed 合并为合法选择器块。
- **验证**：`tests/visible-journal.test.mjs` 12/12 通过，覆盖三族事件归一化、隐藏推理隔离、裸 token/键值脱敏、回复/旧 transcript/已有 entries/运行时错误边界脱敏、legacy AGY 流式分段与最终回复脱敏、旧 v2 历史保留、并发工具按 ID 乱序与正常顺序结算、Codex/Claude/Antigravity 显式未知 ID 不认领 pending、失败/取消状态收敛、非零退出码文案、legacy `agy1` 与 codex1 路径、实时刷新、`codex2`／`agy2`／`cc1`／`cc2` 持久化、前端标签与 CSS 选择器结构；`npm run check`、`git diff --check` 通过。不含 `cli-updater` 的 node:test 五套件 76/76 通过；`cli-updater` 本轮复跑在本机杀毒/同步环境创建伪 `claude.exe` 时挂起（此前完整轮次通过，更新器未改动），非断言失败；`node tests/run-tests.mjs` 46/47 通过，唯一失败是既有配额测试固定日期 `2026-12-31` 已过期，与本次日志改动无关。Astra 验收代理最终只读复验结论 PASS，独立重跑 `tests/visible-journal.test.mjs` 12/12、`git diff --check` 通过；真实 CLI 原始事件与宿主热载浏览器 UI E2E 仍未验。
- **版本范围**：新增可见日志模块与回归测试，修改 `lib/lane-runtime.js`、`lib/advisor-service.js`、`lib/client.js`、`package.json` 与自述；不改变六路调用协议、凭据处理和账户余量来源。

## 3.0.1 — 工具链自备与 codex2 伴随程序排障文档（2027-01-02）

- **文档修订**：补充三条隔离 CLI2 的自备来源、目标目录与完整文件清单，明确 `codex2` 必须同时复制 `codex.exe` 与 `codex-code-mode-host.exe`；增加缺失伴随程序的报错映射、最小验收标准与“每次 CLI 更新后重新同步伴随文件”的维护要求。
- **验收记录**：2027-01-02 实测在补齐 `codex-code-mode-host.exe` 后，`codex2` 自行读取测试文件并原样输出正文，原生 `exec` 工具返回 `exit_code=0`；`agy2`／`cc2` 可读取工作区内文件，但工作区外读取与工作区写入受非交互权限拦截，不属于工具链缺文件。`codex2` 首轮沙箱记录仍为 `read-only`，写入能力尚未验收。
- **版本范围**：仅修订 `README.md`、`CHANGELOG.md` 与版本号，从 `3.0.0` 升至 `3.0.1`；运行时代码、插件默认权限与更新器行为均未改动。

## 3.0.0 — 六 CLI／七方映射正式版（2026-12-31）

- **网络与 CLI 状态按钮**：终端控制栏按钮由旧 IP 归属地徽标改为按六个 CLI 页面隔离的内存状态（不写盘、不写 localStorage）；格式 `网络<可用/不可用> · CLI<未启动/已启动>`。自检中灰色禁用并显示 `正在自检`；网络不可用红框红字（无论 CLI 是否启动）；网络可用但 CLI 未启动蓝框蓝字；网络可用且 CLI 已启动绿框绿字。更新触发：侧边栏打开／切换到对应 CLI 页面、CLI running 状态变更、用户点击按钮、当前页面按钮状态缓存缺失／不可用。
- **浏览器代理探测**：网络探测由浏览器端发起 `fetch(..., {method:'HEAD', mode:'no-cors', cache:'no-store', credentials:'omit'})`（带时间戳避开缓存，4 秒超时中止），走浏览器代理链路，不由宿主 Node 执行 ping。cli1 固定服务商轻量资源：`codex1`→`https://chatgpt.com/robots.txt`、`agy1`→`https://gemini.google.com/robots.txt`、`cc1`→`https://claude.ai/favicon.ico`（避开网页根路径的 Cloudflare 403 与 `Cross-Origin-Resource-Policy: same-origin`）。cli2 每次探测前通过同源 `GET /api/dsh-advisor-orchestrator/network-target?cli=codex2|agy2|cc2` 读取当前所选供应商 `baseURL` 的脱敏 origin（仅 scheme＋host＋port，不含路径／查询／凭据），再对该 origin 发起浏览器代理探测；未选供应商返回 `target:null` 并按不可用处理。旧的 `adv_ip_check` 仍保留为 agent 只读出口归属诊断工具，不驱动该按钮。
- **验证**：legacy 47/47 + av-multilane 44/44 + 其他非更新器 node 20/20（共 111/111）通过；`cli-updater` 9 项沿用此前通过，本轮未重跑以避免火绒假 Claude 弹窗；`npm run check`、`git diff --check` 通过。

## 3.0.0-dev.1 — 供应商下拉实时刷新与家族关键词过滤（2026-12-31）

- **设置页供应商下拉**：改为自定义 listbox；每次点击展开先以 `cache:no-store` 拉取最新 `/cli-settings`，再展示可选供应商；匹配列表为空时仍可展开刷新；保留未保存草稿，选择后仅更新 `provider_id`。
- **全供应商可选与协议归 CLI**：移除 UI 的协议过滤，以及 `SettingsStore._resolve`／`saveApi`／`apply`／`_materialize` 的 `API_PROTOCOL_MISMATCH` 拒绝；跨协议供应商可正常保存、应用与物化配置，实际协议／模型错误由 CLI 调用时返回。
- **家族关键词过滤**：`lib/official-providers.js` 解析官方配置中每个供应商的登记模型 `id`／`name`／`displayName`，`providerFamilies()` 按三家关键词表进行不区分大小写的子串匹配（数字与版本号不作为关键词）：ChatGPT：`ChatGPT`、`GPT`、`OpenAI`、`Codex`、`Astra`、`Sol`、`Luna`、`Terra`；Gemini：`Gemini`、`Google`、`Antigravity`、`AGY`、`Carbon`、`Neon`、`Hydrogen`、`Helium`；Claude：`Claude`、`Anthropic`、`Claude Code`、`Fable`、`Haiku`、`Opus`、`Sonnet`。任一登记模型命中任一关键词即显示；`providers` 只返回 `families`，不返回模型清单、地址或凭据。
- **技能同步**：`advisor-orchestrator-modes` 契约 `2026-12-30.5`，更新 API 配置口径（按家族关键词过滤、协议／模型不匹配由 CLI 报错）；五文件 89,997B，树哈希 `b5fccbdd2d4ac63dfed9c51aff94964f06f979de3c3dc3e3874a862934aa2e61`，审批哈希 `1fa75353…8486`，记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261231-035605.json`；同步 home／插件资产、工作区与 home `AGENTS.md`、`docs/CHANGELOG-agents.md`。
- **验证**：legacy 47/47 + av-multilane 42/42 + 其他非更新器 node 20/20（共 109/109）通过；`cli-updater` 9 项沿用此前通过，本轮未重跑以避免火绒假 Claude 弹窗；`npm run check`、`git diff --check` 通过。

## 3.0.0-dev.0 — 六 CLI／七方映射迭代开发首轮（2026-12-30）

- **范围**：新增 `lib/lanes.js`（六路身份/能力/余额键）、`lib/settings-store.js`（逐 Host local 作用域、官方供应商选择与原子保存并应用、CLI 配置物化）、`lib/official-providers.js`（只读发现官方 `cordis.patch.yml` 中已配置的 pi-ai 供应商）、`lib/migration-core.js`+`scripts/migrate-sessions.mjs`（plan/migrate --write/verify、严格 v1 识别、备份/哈希/原子写、verified 标记、分叉/未验证拒绝）、`lib/lane-runtime.js`（codex2/agy2/cc1/cc2 运行、v2 映射、同lane互斥、wait/get/cancel、cc1配额被动刷新）、`lib/claude-adapter.js`、`lib/claude-quota.js`。

- **API／模型口径**：API 路只接受官方供应商代号 `provider_id`，从已配置且协议匹配的官方供应商读取 Base URL、协议与 `apiKeyEnv`；不再自行配置新 API，不接受 Base URL、模型、写作模型、鉴权方式、凭据别名或原始 API Key（`apiKey`/`api_key` 返回 `RAW_SECRET_REJECTED`，其余独立字段返回 `INVALID_ARGUMENTS`）。CLI 配置不写入模型或写作模型：codex2 生成的 `config.toml` 不再含 `model =`，agy2 的 `settings.json` 仅为 `{modelProvider:"gemini"}`，cc2 不再写插件自有 `settings.json`/`ANTHROPIC_MODEL`；模型和可用模型清单由 CLI 侧处理。Codex exec 适配器支持与 CLI1 相同的按调用 `model`/`reasoning_effort` 参数，未传时使用 CLI 默认。

- **凭据卫生**：移除插件 `local/secrets/` 明文密钥模式。设置文件只保存 `provider_id` 与运行状态；运行时按官方供应商的 `apiKeyEnv` 从 `$DSH_HOME/.credentials.yaml` 的 `refs:` 只读解析，不修改中央文件；密钥仅在启动目标 CLI 时注入子进程环境，不持久化到插件目录、不返回前端、不写日志。官方供应商不存在、协议不匹配、中央凭据缺失分别报 `API_PROVIDER_NOT_FOUND`、`API_PROTOCOL_MISMATCH`、`CREDENTIAL_REF_MISSING`。

- **契约/UI**：19工具（新增 claude_consult、claude_quota、adv_lanes）；旧 codex_*/antigravity_consult 无参数保持旧形状；`claude_consult.cli` 必填；新增 `/api/dsh-advisor-orchestrator/cli-settings` GET/POST(save-api/save-api-and-apply/apply/set-login-enabled/clear-api-provider/clear-api-key)；登录开关切换立即保存并应用。设置页三张 API 卡只保留“供应商”下拉菜单，直接枚举官方设置中协议匹配的供应商，下拉选项仅显示展示名（不附供应商代号）；保存与应用合并为单一“保存并应用”按钮，不再有 Base URL、模型、写作模型、鉴权方式或凭据输入框。按用户截图删除了页面说明段、登录态说明、已选徽标与下拉说明段，新增“刷新状态”按钮；修复设置接口把 `lanes` 对象覆盖成数组导致全部显示“尚未读取”、开关不可操作的问题（运行时 lane 状态改放 `runtime_lanes`）。三路官方登录态保持右对齐胶囊滑动开关（36×20，圆角=高度半圆）并用 `corner-shape: round` 退出官方全局超椭圆圆角。

- **流式显示修复**：`displaySnapshot` 对 `state=streaming` 的 Antigravity 条目保留原始增量文本（不 trimEnd），修复流式快照与磁盘 journal 尾随空白不一致导致的契约测试失败。

- **工具链更新**：新增 `lib/cli-updater.js`；DSH 插件启动时后台检查三条 CLI2 工具链并持久化 `local/toolchains/update-state.json`；设置页“刷新状态”旁新增“检查更新／点击更新”按钮，按磁盘状态切换，悬浮提示列出待更新 CLI 与 `当前版本 → 目标版本`；更新完成后自动复检。支持 codex2／agy2 本地源二进制原子替换、cc2 npm 本地安装更新；运行中的 API 调用存在时拒绝更新（`UPDATE_BUSY`）。设置页修复 `cli-settings` 把运行时 `lanes` 数组覆盖设置 `lanes` 对象的缺陷，运行时状态改放 `runtime_lanes`；按截图精简设置页并新增刷新按钮与更新按钮。

- **随包技能投放**：`advisor-orchestrator-modes` 由用户审批后经 `deploy-skill.mjs` 投放至 rc2 home，契约升至 `2026-12-30.1`；五文件合计 89,993 字节（低于 90,000 上限）。新增六路工具与选路、API 路模型归 CLI 侧、子代理 ADV 仅临时替代且不得升格 ORC、CLI1 额度用完后优先切同品牌 CLI2、默认 ChatGPT 技术咨询、Gemini 写作审阅需用户显式要求且优先氢、Claude 中文场景前提/全英文/全文附送/无需自备等口径；同步插件随包 assets、workspace/home AGENTS 与 `docs/CHANGELOG-agents.md`，部署记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261230-133825.json`。

- **六路侧栏统一与 cc1 额度条（2026-12-30）**：新增 `lib/display-lanes.js`，`/display` 附加六路 `lanes`（status／native_id／entries／transcript／running／quota_key）与 `session_cwd`；`lib/client.js` 的 `AdvisorRightPanel` 统一为 agy1 格式——标题 `<模型品牌> Advisor · <Harness名> <登录态/API>通道`、副标题与固定状态行（`状态=…` + `<模型品牌> Advisor 会话 ID=…`）、无当前 DSH 会话记录时居中显示 `当前会话无对应 <Harness> 会话`；`codex1`／`agy1`／`cc1` 显示各自额度条，`codex2`／`agy2`／`cc2` 不显示额度条且与同品牌 lane1 仅差标题和额度条；`stop-current` 支持带 `cli` 取消 v2 活动回合。新增 `lib/claude-quota.js` 原子持久化与 NaN／无效值清洗，重写 `claude_quota` 工具允许在 cc1 禁用时刷新不可用状态；`/quota` 合并 `providers['claude-code']`，手动刷新刷新三 provider、悬停支持 `claude-code`，新增 `scripts/refresh-claude-quota.mjs` 与 `npm run quota:claude`；cc1 真实登录余额未验，仅完成 NaN／不可用静态测试。\n\n- **legacy 历史桥接与失败错误行（2026-12-30 追加）**：新增 `lib/legacy-bridge.js`，在 v2 存在时把 legacy codex1/agy1 的 journal 写入桥接至 `sessions.v2.json` 的 `lanes.codex1/agy1`（不修改迁移源 `sessions.json`），`/display` 优先读取 v2 中 legacy lanes；修复 v2 存在时 `sessions.json` 保存被置空导致 codex1/agy1 页面不显示历史与当前消息的问题。`MultiLaneRuntime` 在适配器创建失败、调用失败或取消时也创建/更新 lane 记录并写入 `codex-error`／`antigravity-error`／`claude-error` 错误行，客户端补充 `claude-*` 条目样式。\n\n- **P0 整改第一批（对照 ADV 评审，2026-12-30 追加）**：① 六路每次 invocation 前统一授权检查（登录开关/自定义路 applied 状态与 revision），新四路每条调用创建新鲜适配器并重新解析当前配置与中央凭据，不复用旧凭据/旧供应商；主回合结束/冻结/退出清点与回收纳入 multi runtime，v2 取消按 `sessionId+cli` 精确归属；legacy 取消支持指定 lane。② legacy codex1/agy1 经 `createV2LegacyStore` 直接读写 v2 lanes（重启恢复映射与 journal，迁移源保持冻结）。③ 六路工具入口强制有效 DSH workspace cwd，codex2 传入 cwd，adapters 移除 `process.cwd()` 回退；Claude prompt 改由 stdin 传递（`--input-format text`），不再进入命令行参数。④ 新四路继承协作契约：codex2/agy2 使用 `composeTurnPrompt`，Claude 使用英文 `composeClaudeTurnPrompt`（记录 promptVersion/promptMode，首轮/升级全量、续聊增量），`codex_continue(cli:"codex2")` 无 native 会话拒绝 `NO_ADVISOR_SESSION`。⑤ 修复 running 快照 `ok`/`thread_id`，跨会话状态按会话归属；legacy/新路成功态显示统一。⑥ 迁移核心新增 pending commit 恢复与运行时已演进表的 verify 语义；更新器增加并发合并、失败非零退出传播、候选版本核对与旧二进制回滚保留。新增回归测试 12 项（node suites 41→51）。\n\n- **P0 整改第二批（ADV 复验意见，2026-12-30 追加）**：新增 `SettingsStore.verifyApplied()` 核对同 ID 官方配置漂移、物化配置篡改与公共 non-secret 元数据，调用后释放适配器引用并限制 invocation 历史；`apply()` 前移 SettingsStore/MultiLaneRuntime 预检，异常迁移使用只读阻塞存储并拒绝 legacy 调用，保持 v1 源冻结；`cwdFromExec` 校验绝对存在目录并拒绝相对/根/文件，适配器优先会话 cwd；新四路接入共享 ORC 生命周期事件；`shutdownForExit`/`dispose` 传播回收错误并等待回收，旧实例 dispose 后禁止 stale 写并校验磁盘摘要；`codex_status` 运行态按会话准确报告；Claude 取消渲染/终态状态按最后事件推导；迁移 pending 先修复再写、修复失败显式抛出、迁移源缺失一致报错；更新器等待检查前进入 busy、二次活动检查、恢复失败保留回滚副本、首装版本不符清理新文件；客户端 Codex 条目标签改为 `Codex·信息/思考/工具调用/正式回复/错误`；技能 `advisor-orchestrator-modes` API 卫生口径修订并重新投放（契约 `2026-12-30.1`，5 文件 89,984B，树哈希 `225a677c…ddc6a`，记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261230-145449.json`），同步 README 11 个工具与物化配置说明。新增 node 回归 10 项（51→61）。\n\n- **P0 整改第三批（ADV 第二轮复验意见，2026-12-30 追加）**：fresh pending 在无 v1/v2/marker 时安全回收、临时写失败清理 pending、fresh verify marker 修复失败显式抛出；`MultiLaneRuntime._save` 失败通过 `persisted:false`/`persist_error` 暴露并保留回复；历史 invocation 仅淘汰终态记录保护活动任务；非启动工具不依赖 cwd 校验；回收失败记录持久化不因后续成功清除；shutdown/disposeAsync 增加有界等待（默认 5s）；abort 后迟到成功按取消处理；agy2/Claude 取消渲染一致；cwdFromExec 在规范化后拒绝盘符根；updater 先建共享 Promise 再异步执行，busy 拒绝后同一实例可重试；README 精确限定 codex2 端点漂移/agy2 cc2 当前端点口径及成功态文案。新增 node 回归 4 项（61→65）。\n\n- **P0 整改第四批（ADV 第三轮复验剩余项，2026-12-30 追加）**：legacy 桥接返回保存结果并保留 `legacyDirty` 重试状态，`AdvisorService._persist()` 传播失败，codex1 `wait/get` 与 agy1 同步结果暴露 `persisted:false`/`persist_error` 并保留可见回复，双失败渲染区分“已取得回复但保存失败”与“调用失败且错误记录保存失败”；`pendingInvocations` 追踪尚未完成回收/lifecycle 的 Promise，退出有界等待并合并历史回收错误；Windows 下 `cwdFromExec` 要求完整盘符绝对或 UNC 路径并拒绝 `/synthetic`、`\\synthetic` 单根分隔符路径；running 快照 `persisted` 为 `null`。新增 node 回归 2 项（65→67）。\n\n- **验证**：`npm run check` 通过；`npm test` 通过：legacy47/47 + node suites67/67（共 114；含 P0 回归用例，覆盖官方供应商发现/去重、仅 `provider_id` 设置、拒绝原始密钥与独立字段、保存并应用路由、运行时 `lanes` 响应契约、Codex 参数透传与 CLI 默认模型、Antigravity `/v1beta` 路径归一、下拉与开关渲染契约、版本比较、启动检查去重、磁盘持久化、更新流与 `UPDATE_BUSY`）。rc2 实机三路改选官方供应商并重新应用：codex2→`scai-chatgpt`（4/4）、agy2→`scai-gemini`（5/5）、cc2→`scai-claude`（6/6），均 `applied`；生成的 codex2/agy2/cc2 配置不含模型或写作模型，插件设置不含 Base URL/模型/凭据别名/密钥，插件目录扫描无真实凭据值，中央凭据文件未改动。已在插件 `local/toolchains/` 部署隔离 CLIs：Codex `0.180.0-alpha.5.1`、Antigravity `1.6.5`、Claude Code `2.1.358`，并用“请只回复 hello world”实测：codex1 直接经官方 app-server 适配器返回 `hello world`（热载后主回合门禁导致工具入口暂报 `MAIN_TURN_UNKNOWN`）；codex2 经工具返回 `hello world`；agy2 经工具返回 `hello world`（修复了 Antigravity CLI 重复拼接 `/v1beta` 的 404）；cc2 经工具返回 `hello world`；agy1 官方登录 CLI 返回 `RESOURCE_EXHAUSTED`（429 个人额度耗尽，重置约 135h44m），本轮未取得回复；cc1 返回 `CLI_DISABLED`（预期内）。真实浏览器点击未复测；旧 codex1/agy1 仍由 legacy 服务执行，其新历史尚未桥接进 v2；新四路侧栏只显示状态占位；cc1 真实登录余额未验。

- **ADV 模型选择口径修订（契约 2026-12-30.2，2026-12-30 追加）**：ChatGPT 只用当时最新一代 Astra（最高旗舰），不再按任务降为 Sol／Luna；操作型任务（独立取证、执行操作、跑测试、产出实际工件、ORC模式以指挥／协调执行为主）思考强度可降至**中（medium）**，中强度足以让 5 小时限额支撑 Codex 以持续模式连续工作 1 小时；其余任务（独立研判、方案取舍、根因解释、风险评审、验收判断、规划修订、写作等）维持 **xhigh 或 max**，关键智力贡献、重要且复杂、大纲／结构级修改用 max。纯功能执行与写作任务均保持最新 Astra，分别用 medium、xhigh/max。技能五文件 89,943B，树哈希 `cde14ba4a0213e48552fe52da2bf0b7a0d9a3fd89762330c854abfcd43297c20`，审批哈希 `1b19e8f8…ffa6c`，记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261230-152605.json`；同步 home／插件资产、工作区与 home `AGENTS.md`、`docs/CHANGELOG-agents.md`。验证：`npm run check` 通过；`npm test` legacy 47/47 + node suites 67/67（共 114/114）通过；`git diff --check` 通过。

- **ADV 模型选择与任务分流修订（契约 2026-12-30.3，2026-12-30 追加）**：禁止请求 ADV 代为执行**纯操作型任务**（脚本／命令执行者、机械功能验收、抓取、格式变换、批量执行等）与**直接的纯文本生成任务**（句子／段落润色、措辞检查、改写表达、直接起草文字等）；原因是成本过于高昂、响应速度远不如 DeepSeek 模型。cOPE 执行此类任务按两种情况优先使用子代理：Pro 类型 cOPE 的重型、耗时或上下文密集型执行交常驻 sOPE（即使没有并发需求也优先使用）；需要并行／并发或符合§3.2条件时按需拉起普通操作员 nOPE，不是只有并发才用子代理。ADV 仅承接独立研判、评审、验收、规划、结构级修改等认知协作；混合载荷只把需独立判断的部分交 ADV。合规操作型咨询／取证可将思考强度降到 medium，其余任务维持 xhigh 或 max；ChatGPT 继续只用当时最新 Astra。技能五文件 89,980B，树哈希 `3c781fd80eec8d775d603408564441bebb9e6005b3b75d823a3d3b077511f1ed`，审批哈希 `de7b4449…f313c`，记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261230-153650.json`；同步 home／插件资产、工作区与 home `AGENTS.md`、`docs/CHANGELOG-agents.md`。验证：`npm run check` 通过；`npm test` legacy 47/47 + node suites 67/67（共 114/114）通过；`git diff --check` 通过。

- **纯文本生成与审阅操作边界澄清（契约 2026-12-30.4，2026-12-30 追加）**：纯文本生成仅指根据提示直接写作／从零起草成文，禁止请求 ADV 代写；段落润色、措辞检查／替换、改写表达等属于审阅任务的常规操作，不属于纯文本生成，允许按一般审阅交 ADV（Astra＋xhigh，重要且复杂时 max）。相应收紧禁止代做条款与写作分流说明，保留纯操作型任务禁止转交及 sOPE／nOPE 两种情况。技能五文件 89,997B，树哈希 `117937758889c241df99e9d1589847171bf98057a593887132937662e0fc0217`，审批哈希 `388795a0…89180`，记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261230-154053.json`；同步 home／插件资产、工作区与 home `AGENTS.md`、`docs/CHANGELOG-agents.md`。验证：`npm run check` 通过；`npm test` legacy 47/47 + node suites 67/67（共 114/114）通过；`git diff --check` 通过。

## 2.2.5 — 契约 2026-12-26.1：文件型材料以路径交接；每轮收尾双验收与可执行增量（2026-12-26）

- **投放**：用户批准审阅稿后，官方 deploy-skill 成功投放至活动 home，契约 `2026-12-26.1`，记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261226-050504.json`；仅从发布副本移除 `-草稿` 后缀，内容与已审阅草稿一致。五文件共89,983字节，仍低于现行90,000字节测试预算。
- **路径交接**：共同指南§3规定本已存为文件的文档评审、代码审阅、数据核对等材料以具体本机路径交接，禁止cOPE把正文、转写文本或成段摘录贴入提示词；ADV／ORC用自身工具读取具体文件，路径不可达时由cOPE在授权内改交可读或派生文件、其他本机访问方式，仍不退回贴原文。用户本人消息已有原文保持原样。操作员卷一模板新增`文件交接`字段；操作员卷二新增`文件材料（仅本机路径）`与`文件材料更新`，不把附件内容抄入用户原文；顾问两卷补自行读文件义务。
- **每轮收尾验收**：共同指南新增§8（原§8/§9顺延为§9/§10）。本轮实际邀请ADV参与即触发，不以已做中途评审替代；ADV模式由cOPE送核请ADV验收，ORC模式由ORC本人在最终回复前完成。验收同时覆盖交付物与总体进度；未达100%时须给出本轮仍可执行的增量并按贡献排序，逐项写具体做法、产出或证据位置、复核方法；确无可行事项须说明真实原因，不得凑进度。cOPE先推进可执行事项、回传新证据并请确认，达100%、无可行事项或真实限制才结束本轮。
- **同步与验证**：插件随包五文件、版本号2.2.5、README/CHANGELOG、契约与新增规则断言同步；`npm run check`通过，`npm test`67/67（主47、其余20）。本轮仍仅新增技能指引，未新增自动文件转换或验收调度工具。

## 2.2.4 — 契约 2026-12-25.1：cOPE／sOPE／nOPE 身份、Pro／Flash 分工、ADV质检与ORC责任接管（2026-12-25）

- **已获用户手工修订并批准投放**：官方 deploy-skill 成功投放至活动 home，契约 `2026-12-25.1`，记录 `.sandbox/hotdoc-records/advisor-orchestrator-modes-20261225-050241.json`。用户手改保留：共同指南将 Secretary Operator 的中文定义写为“秘书操作员；缩写 sOPE”（原文草案为“秘书OPE”）；其余四卷与草案哈希一致。
- **角色与模式**：Operator操作员/OPE，Advisor顾问/ADV，Orchestrator指挥/ORC；集群身份区分 Chief Operator cOPE、Secretary Operator sOPE、Normal Operator nOPE。删除暂缓的独立常驻ORC／MCP等插件说明。ORC模式定位为关键节点攻关的临时升格深度协作，只能由ADV和cOPE建议、用户授权或直接要求后启动；ADV可建议切换但不自行切换角色。
- **Pro／Flash与分工**：Pro为高参数、高成本、高跑分旗舰或次旗舰，Flash为参数较少、成本较低、速度较快；按实际模型判。Pro cOPE重型操作优先交由其专用常驻、可接续、可寻址Flash sOPE；Flash cOPE优先独立完成操作；并行触发时按需拉起多个nOPE。cOPE首轮报自身类型，两卷模板与校准同步。具体能力不可用时如实降级，本轮只写入指引，未新增自动配置子代理的插件机制。
- **责任与术语**：ADV不直接对交付结果负责，但承担交付质检、充分修订意见与方法之责；ORC接管用户接口与交付责任，自备与亲自取证围绕该责任。回复一律用“生成”，角色关系用“协作”；写作任务路由仅在操作员卷一，其余四卷清除非任务性的写作/撰写/润色等表述。
- **同步与验证**：随包五文件同步，技能描述与版本号2.2.4；契约解析与测试更新。总字节81081，测试预算由60000调至90000以容纳已批准内容。`npm run check`通过；`npm test`67/67（主47、其余20）。

## 2.2.3 — 移除侧栏强制打开；仅标签挂载时轮询；Codex额度超时放宽至60秒（2026-12-24）

- 撤销2.2.2自动打开：删除sidebarRight注入与ensureSidebarTab，不在侧栏展开时创建或聚焦Advisor标签。自动读盘/10秒轮询只在用户实际打开Advisor标签并挂载AdvisorRightPanel期间有效。
- Codex空值现场为09:22Z持久化unavailable，error=`Codex quota RPC timed out: account/read`。实测官方查询冷启动18.6–19.3秒超过原12秒预算。queryCodexQuota/queryAgyQuota/QuotaMonitor默认timeoutMs均提升至60000；真实生产Monitor强制刷新耗时19343ms返回ok，写回磁盘revision365：Codex 5小时60.0%、周83%，Agy保留ok。
- **投放完成补记**：此前因目录rename EPERM待投放的契约2026-12-24.8，现已由官方deploy-skill成功原子投放（记录 advisor-orchestrator-modes-20261224-095444.json）；线上home技能与draft/随包assets五文件逐字节一致，含ORC卷二§4集群/OPE卷二接收规则。
- `npm run check`通过；`npm test`67/67（主47、其余20）。

## 2.2.2 — 契约2026-12-24.8的ORC执行集群章节；右侧栏自动挂载额度面板（2026-12-24）

- **技能（已入随包资产，线上home投放待完成）**：Orchestrator卷二新增§4建立执行集群与使用自有子代理：ORC可向主OPE发送多段`【OPE集群派工｜批次…｜子任务…】`提示词，主OPE按实际委派能力使用ORC原提示词拉起OPE子代理并行；ORC自有子代理消耗ORC额度，OPE集群不占ORC额度，ORC据此决定拓扑。Operator卷二补接收、原样派工、失败如实回报与分任务回执。
- **侧边栏额度挂载**：额度面板始终无条件渲染磁盘快照；修复无CLI历史时无标签导致面板未挂载。常驻Advisor CLI胶囊在右侧栏展开且当前会话无Advisor标签时自动打开一次；已有不重复、不替换、折叠不强开；挂载即GET磁盘并10秒只读轮询。
- npm run check通过；npm test66/66（主46、其余20）。

## 2.2.1 — 模型档位策略仅归 OPE 附件，ADV 共识不再携带档位（契约 2026-12-24.7）

- 用户澄清：ADV 不需要知道为何按某级别拉起；共识只保留协作职责、证据、沟通、首轮与恢复。SKILL.md 删除整章智力档位并重排后续编号（附件索引§10→§9），description同步去除智力档位字样。
- 完整分层策略（Astra最高旗舰/Sol次旗舰/Luna轻量，每次按实际可用目录重判；任务型/非任务型/写作分流/Gemini优先）仅移到 Operator 卷一§3.1，并标明Operator自用；Operator卷二引用卷一§3.1。Advisor卷一与Orchestrator卷二清除档位理由与相关表述；测试断言共识与Advisor卷不含Astra/Sol/Luna/推理强度。
- 官方deploy-skill投放记录 advisor-orchestrator-modes-20261224-085931.json；npm run check通过，npm test66/66。

## 2.2.0 — 技能契约 2026-12-24.6：按载荷分层选模、写作 Gemini 优先（2026-12-24）

- 用户修订智力档位：技能只写原则性层级，不映射固定型号；Astra＝当时最高旗舰、Sol＝次旗舰、Luna＝轻量，OPE 每次按实际可用目录重新判定取各层最新可用代表。
- 任务型载荷（ADV独立取证／执行操作／产出工件或ORC模式）默认Sol：ADV轻任务可用max，ORC按难度high或medium，仅当前任务既重要又复杂才允许Astra＋max；非任务型但要求关键智力贡献仍Astra＋max。
- 写作任务按修改幅度分级：大纲／结构级Astra＋max、一般审阅Sol、具体段落表达与直接成文Luna以消弭DSH措辞偏好；另增写作后端优先Gemini顾问（文风抗干扰和文字质量远高于其他模型），仅Gemini无可用额度或不可用才回退ChatGPT并如实报告。
- 同步 SKILL.md、四份角色卷、插件随包assets、测试与指令；契约版本2026-12-24.5→2026-12-24.6，触发既有线程契约升级重新注入。npm run check通过；npm test66/66（主46、其余20）。

## 2.1.5 — 到期悬停作为一次性惰性强制刷新源（2026-12-24）

- 进度条 `onMouseEnter` 检查当前时间与自身持久化 `resets_at`：仅严格超期才触发一次 `POST {action:"refresh",reason:"hover-refresh",provider}`；同次连续悬停按守卫只请求一次，mouseleave清理守卫；未来/缺失/无效时间不请求、不设定时器。hover-refresh只强制刷新所属provider，不影响另一侧；手动↻仍即时双侧强制、已交付回复仅对应provider强制，均不受到期判断阻止。
- 服务端仅额外接受合法provider的hover-refresh，刷新原因独立；非法provider/无provider/其他reason返回400；退出冻结仍409。
- 测试：客户端真实调用到期track onMouseEnter，断言请求体、单次守卫、busy与结果写回；未来weekly track悬停零请求；真实QuotaMonitor验证hover仅增加目标provider并落盘。npm run check通过；npm test66/66（主46、其余20）。

## 2.1.4 — 修复过度到期门控：交付回复与手动刷新必须强制更新（2026-12-24）

- 现场根因：磁盘快照 fetched 07:28Z，Codex 5h reset 12:28Z，当前08:11Z，2.1.3把尚未到重置时间当作额度缓存有效而拒绝查询，导致手动↻和已交付ADV回复都不刷新。周期内已用额度会变化，重置时间只可作倒计时，不可阻止刷新。
- 修复：新增 QuotaMonitor.refreshProviders(force)逐provider强制；Codex成功回复只强制刷新Codex，Antigravity只强制Agy；手动↻强制刷新两个provider；codex_quota/antigravity_quota只强制刷新自身provider。保留逐provider inFlight、冷启动独立查询、合并落盘、不可用如实覆盖。refreshIfDue保留为诊断API，生产不再调用。
- 新回归quota production triggers：两侧重置均在未来时Codex回复只增Codex计数、Agy回复只增Agy、手动双侧均增并写回最新百分比。npm run check通过；npm test66/66（主46、其余20）。

## 2.1.3 — 逐 provider 到期隔离与启动源审计（2026-12-24）

- 整体审计所有 child_process 使用点后修复残留过度启动：此前任一 provider 到期会一起查询两个额度 CLI。现在 `QuotaMonitor._providerDue` / `_runDue` 逐 provider 判断，仅调用真正到期的 queryCodex 或 queryAgy，另一方原样沿用已保存快照不启动进程。
- 自动额度刷新由回复事件限定额度提供方：Codex 回复只检查 Codex，Antigravity 回复只检查 Antigravity；手动↻分别检查两者、仅查询到期者；`codex_quota`／`antigravity_quota`只处理各自provider。三个入口保持严格日期边界（now>resets_at）、不可用新周期如实落盘。
- ADV独立复审（max档）结论：狭义空闲惰性PASS、完整验收FAIL；OPE据其反例修复冷启动单provider空引用与逐provider inFlight并发合并，GET无内存回退、冻结时手动POST返回409。仍保留P1交付前触发可能被外层丢弃、P2在途辅助进程退出清单与Codex初始化取消竞态，详见审计报告，不宣称完整验收通过。
- `npm run check`通过；`npm test`65/65（主45、其余20）。

## 2.1.2 — 进度条悬停改为按当前时间估算重置倒计时（2026-12-24）

- 悬停进度条不再显示静态绝对日期，而是在渲染时读取一次 `Date.now()` 与持久化 `resets_at` 相减，按预计时长显示：`预计 X天Y小时Z分后重置`；无天时省略天为`预计 Y小时Z分后重置`；不足一小时为`预计 Z分后重置`。分钟向上取整，不设定时器或动态刷新；已到/超过显示`已到重置时间`，null或无效显示`重置时间未知`。
- `formatResetEstimate` 导出用于确定性验证；磁盘到期判断 `isRefreshDue` 仍按严格超过持久化重置时间，二者互不替代。计划重启后加载；版本2.1.2。

## 2.1.1 — 内联顺序余量行、固定 200px 进度条、重置时间悬停与磁盘到期刷新（2026-12-24）

- **布局重构**：不再用 flex 分栏/固定标签列/伸缩列。整行 `display:block;white-space:nowrap;overflow-x:auto`，标题、标签、百分比按文字固有宽度自然从左到右；两条进度条各固定 `width:200px`、高6px、圆角轨道，比原最大230px含标签与百分比的轨道更长且等长；百分比紧跟条尾。标题后/刷新前透明占位12px，两额度之间透明占位32px；`↻` 紧跟周百分比。极端窄宽仅横向滚动不拆行。
- **重置时间提示**：`resets_at` 已在磁盘快照的每个额度窗口持久化。进度条自身 title 悬停显示 `<窗口>余量 <百分比> · 重置于 YYYY-MM-DD HH:mm（本地时间）`；缺失/无效如实显示「重置于 未知」。客户端兼容旧宿主没有 services 字段的返回，按同一地区名单从 country 推导，避免误显示不可判定。
- **到期才请求**：QuotaMonitor `isRefreshDue` / `refreshIfDue`：无快照、provider 不可用或保存的重置时间无效时视为待更新；否则仅当当前系统时间严格大于已保存最早 `resets_at` 才发查询。恰好相等或未到期返回持久化快照且不启 CLI。回复交付自动刷新、手动 ↻、agent 额度工具统一走该规则。新周期若官方返回不可用（可能首条消息尚未发出），如实落盘 `unavailable`、空百分比、`resets_at:null`，不保留旧周期成功值，下次触发仍重试。
- 验证：npm run check通过；npm test 63/63（主43、其余20）；测试覆盖内联200px/透明间隔/无列规格、悬停本地格式化、严格到期边界、跨重载持久化、到期后不可用如实落盘。

## 2.1.0 — 余量行单行排版与紧跟周额度的手动刷新符号（2026-12-24）

- **布局**：余量行固定单行不换行；组容器取消撑满，5 小时与周额度间距由 12px 增加到 24px；百分比移除额外 min-width/gap 导致的外推空白，仅 3px 贴近各自进度条；进度条保持原先 flex:1 1 132px、min-width 120px、max-width 230px、轨道 min-width 38px 的规格；两组标签列统一34px、百分比列统一36px，确保两条轨道等长，不靠压短轨道适配单行。刷新符号紧跟周额度后面，不右推到行尾。
- **手动刷新**：行末周额度后新增 `↻` 按钮（aria-label「手动刷新官方余量」）。点击发送一次 POST `/quota {action:'refresh',reason:'manual-refresh'}`，后端显式刷新并写盘，按钮禁用并旋转，失败保留上一成功快照。仅接受该 reason；旧 sidebar-poll／其他 reason 返回400。
- **自动轮询不变**：侧边栏仍每10秒只读 GET `/quota` 直接读磁盘，不接受 `/display` 附带额度；只有点击手动刷新时才额外 POST。额度探针 PID 仍从 CLI 活跃灯排除。
- 验证：npm run check通过；npm test 62/62（主42、其余20），客户端测试真实点击刷新按钮并核对请求体、忙碌态、写回显示与结束复位。

## 2.0.0 — 撤销 IP 门控与自动切节点；额度仅随回复交付刷新，侧栏仅 10 秒只读磁盘（2026-12-24）

- **撤销 IP 门控**：删除 `NetworkGuard`、`adv_ensure_us_node`、rotate、服务端 `_requireUsNode`、指纹前置、额度前置及创建运行时的自动守卫；Codex／Antigravity／指纹／官方额度 CLI 不再检查 IP 或 Clash 状态，任何 IP 结果都不阻断工具。
- **显示与手动检测保留并改语义**：`lib/ip-check.js` 只观测三源实际外链归属，至少两个成功且一致即 ok；移除 Google／Gstatic 连通性门槛与 `external_probes`。按 2026-12-24 官方 ChatGPT／Gemini 区域名单返回 `services.chatgpt/gemini/available/partial`。只有两者都不提供服务的已确认归属（BY、CN、CU、IR、KP、RU、SY）标红；单方不可用不红并注明；非美国可用不红；失败／来源不足／矛盾为灰色暂不可判定。`isUS` 仅保留地理事实。
- **节点只由 agent 主动操作**：`lib/network-guard.js` 改为纯 `lib/clash-control.js`，仅含控制器读写。新工具 `adv_clash_nodes`（当前节点与候选）与 `adv_clash_select({node})`（显式选一个返回节点并回读）。无美国策略、无自动重试／轮换／回退；不受会话 ADV 开关限制，agent 可自由选择任一列出节点。工具总数 16，移除旧门控工具。
- **额度自动刷新收窄**：`AdvisorService.onReplyDelivered` 仅在成功、非空回复实际进入 DSH 工具上下文时每 invocation 触发一次；Antigravity 同步返回触发，Codex 首次 `codex_wait`／`codex_get` 取到成功回复触发。失败、取消、空输出、重复读取、池化 CLI 回收、宿主退出、HTTP 轮询均不自动刷新。`codex_quota`／`antigravity_quota` 作为 agent 显式查询仍可按需更新。
- **侧边栏只读磁盘**：移除挂载时强制刷新、30 秒 POST 与对 `/display` 附带 quota 的接收；仅保留专用每 10 秒 GET `/quota`，每轮直接 `readPersistedSnapshot()` 读盘，不启动 CLI、不写盘、不改内存。`POST /quota` 返回 405。
- **指南与文档**：技能契约 2026-12-24.5，Operator 卷一工具与终态章更新为新策略；README、全局／工作区指令与台账同步。验证：`npm run check` 通过，`npm test` 62/62（主42、其余20）；新宿主代码需重启加载。

## 1.0.0 — 首个正式版：完整 Advisor／Orchestrator 功能集合与发布面清理（2026-12-24）

- 将 Advisor／Orchestrator 插件从开发预览序列收口为 **1.0.0**：只读右栏终端、双后端 Advisor、服务端权限与工具锁、主回合 CLI 槽位与回收、优雅退出、OPE 待命闸门、官方账户余量、实际外链出口闸门、四份角色卷与共同指南均为发布内建功能。
- 发布面清理：未完成态独立 MCP 协议样本 `dsh-mcp-service-demo` 已从 `plugins/` 迁出并归档到 `docs/plans/dsh-mcp-service/dsh-mcp-service-demo/`；它不是本插件能力，不在 npm 打包文件内，也未安装于生产 profile。Advisor 源码本身无独立 MCP 服务模块；完整 DSH MCP 公共服务企划保持暂缓，不作为 1.0.0 的交付前置或已实现功能。
- 正式版纳入 dev.35 的全部收尾：第1章名词解释先全称后缩写、标题全称、ADV模式／ORC模式术语；三源真实外链归属共识加 Google／Gstatic 连通、Clash 仅作切换候选工具；额度查询自有子进程按 PID 从 CLI 活跃指示灯排除。
- 运行时自述版本同步为 1.0.0（Codex app-server 与官方额度客户端 initialize），不再把旧开发版号带入正式发布。发布验证：语法检查通过、全部离线回归通过、真实外链与实际额度探针 spawn→exit 已实测；npm pack 干跑确认只含正式运行所需文件。

## 0.1.0-dev.35 — 名词解释先行、实际外链 IP 归属、额度探针不误亮 CLI 指示灯

- **协作指南术语（契约 2026-12-24.4）**：`SKILL.md` 第 1 章改为角色与模式名词解释，先写 DeepSeek Harness（DSH）、Operator（执行者；缩写 OPE）、Advisor（顾问；缩写 ADV）、Orchestrator（总体编排者；缩写 ORC），再明确 ADV模式与 ORC模式。正文及四卷统一使用 OPE／ADV／ORC；所有标题保留角色全称（Advisor、Operator、Orchestrator）。宿主首轮提示词改为当前协作模式：ADV模式／ORC模式，续聊前缀改为 `模式=ADV模式`／`模式=ORC模式`；旧保留标记仍按协议字面识别，兼容旧线程。
- **IP 检测改为实际外链实测**：`lib/ip-check.js` 并行观测 country.is、ipwho.is、ipinfo.io 三个独立来源并检查 Google／Gstatic `generate_204`；至少两个成功归因、国家一致且外链连通才 ok，US 再要求共识为 US；成功缓存10秒、失败3秒。输出 attributions／external_probes 供核查，不落盘公网 IP。
- **Clash 只作切换工具**：`lib/network-guard.js` 先看真实外链，实际 US 且不轮换立即通过，不要求任何 Clash 名称或控制器；非 US 或 rotate 时才读选择器，按疑似美国名优先但遍历其余可切换节点，每次切换回读并重新实测。假美国名实际 JP 不放行；非美国名但实际 US 可轮换成功；全部失败 fail-closed。
- **闲置 CLI 指示灯误亮根因与修复**：侧栏挂载及每30秒额度刷新、Advisor 回合结束与池化 CLI 回收后刷新，都会启动官方 `codex app-server` 与 `agy usage --json` 短命子进程；旧活动监视只按进程镜像名统计，将插件自己的额度探针误报成真实 Advisor CLI 活跃，导致闲置时周期蓝闪。`queryCodexQuota`／`queryAgyQuota` 现登记 spawn/exit PID，`QuotaMonitor.getActiveProbePids()` 暴露在途探针；活动状态与 IP 徽标接口按 PID 排除这些插件自有 helper，真实用户 Codex／Agy 进程、活跃 Advisor 回合及检测失败偏亮不变。
- 真实验证：IpCheckMonitor 实查三源同一出口 US、Google/Gstatic 均204；真实额度探针回调捕获 spawn→exit。`npm run check` 通过；`npm test` 62/62（主套件42、其余20）。新宿主代码需重启加载；用户重启后未再现场捕获旧闪灯，因此实时视觉复现未确认，归因由当前代码调用链、真实进程钩子与回归测试支持。

## 0.1.0-dev.34 — 《Advisor协作及 Orchestrator协作临时升格操作指南》：一份指南＋四卷角色附件

- 标题按用户最终校正为「Advisor协作及 Orchestrator协作临时升格操作指南」（第一版的“写作”是错字，已替换为“协作”，不是新增职责名）。
- `SKILL.md` 现同时承载双方首轮必读的统一共识、命名标题、轻量索引与开头 PTC 自动装载区块；删除独立的 shared-consensus／agent-communication／adv-normal-methodology／tools 四份旧附件，并将全部共同规则只保留在指南正文。
- **PTC 区块纠错**：旧版把工具说明放在第一个 `##` 之后的编号章节，且用列表而非标准 banner，不符合自动装载提示的形态。新版在 frontmatter 与 H1 后、第一个 `##` 之前放入唯一的 `> 🧰 **工具装卸载（PTC · 开工前读）**` 引用块＋两列表（8 个精确工具）＋补载／释放／核对三行；只列本指南真正使用的 8 个 OPE 工具，常驻工具只在 banner 点名，ADV 明确不加载 DSH 工具。官方 skill-health 表列／front matter／围栏通过；现场 `tool_search` 查询命中全部 8 个精确工具。
- **严格四份角色附件**：OPE 卷一（常态读入，含 OPE 独有 OODA、工具与模型路由、普通首轮与增量模板、核对和降智处置）；OPE 卷二（仅升格按需，增量写透明转发、原文直通、工作包、内部回执、最终交付、闸门退出）；ADV 卷一（常态读入，仅普通咨询输出形状、自我查证、首答与续聊边界）；ADV 卷二（仅升格按需，增量写自备、工作包、证据与亲自撰写用户最终正文）。各附件只读自己的卷，不再有独立 tools／共同通信／方法论附件。
- 宿主注入更新：`lib/prompts.js` 从 `SKILL.md` 去 frontmatter 读取指南，并从 `references/advisor.md`／`references/orchestrator.md` 读取当前模式角色卷；初始化普通会话注入「指南＋ADV 卷一」，初始化升格或模式切换注入「指南＋ADV 卷二」，不附另一模式卷。健康续聊仍只加 ≤100 字模式前缀与原样增量。契约版本升至 2026-12-24.3。
- `lib/skill.js` 目录描述同步 133 字；`tests/run-tests.mjs` 更新为指南同源、PTC banner 位置／表格／命令、恰好四附件、角色卷隔离、双后端注入与失败重试等 41 项主回归。全量 `npm run check` 与 61/61 测试通过。
- 源码／随包资产需重启现役 DSH 加载新提示词；真实模型行为收益仍未实机验证。

## 0.1.0-dev.33 — 完整重订随包技能：OPE／ADV 共同共识、轻量索引与首轮／增量协议

- 根据近期实战重写随包技能而非叠加补丁：`SKILL.md` 仅为轻量索引；新增 `references/shared-consensus.md`（双方首轮必读的唯一共同规则源）与 `references/tools.md`（易变后端／型号／额度／UI 快照）。旧有六份参考全部重写为分卷：OPE 普通咨询卷一、OPE 常态化方法论、OPE 升格卷二、ADV 普通角色卡、ORC 履职卷、双方消息协议速查；九文件总计约 50 KB，原七文件约 91 KB。保留轻量分卷与角色增量，不再把长文堆进入口或把共同规则复制多份。
- 共同共识覆盖：AI agent 身份与共同责任；普通咨询／升格 ORC 两种真实模式；升格是常规可选真实攻关操作而非伪实现；最高档模型承担智力输出、luna 仅纯 CLI 功能验收；证据诚实与工具权限边界；agent 语域与精简输出；首轮一次建账直接产出；后续只发证据／假设／约束增量；约 300–600 字恢复校准；降智警觉。独立 ORC／MCP 暂缓作为边界背景，不是履职前置。
- 首轮与后续：OPE 普通首轮填目标、证据 ID、约束、真实未知、聚焦问题与期望产出，升格只给真实入口与用户原文；ADV 不在首轮复述规则、不另发纯确认，不打印完整内部任务账。同一后端线程后续仅增量，不重发身份／共识／背景；ORC 保留用户原文直通与内部回执信封，只有显式 `【给用户的最终回复】` 才走用户交付。上下文丢失、新线程、跨后端、模式切换或协议升级才发校准检查点。
- 宿主首轮注入：`lib/prompts.js` 从共同共识文件单源读取正文与契约版本 2026-12-24.2，取代旧“not the Orchestrator”普通角色模板；按首行保留标记判定普通／升格，禁止扫描正文引用误触发。`lib/advisor-service.js` 为 Codex 与 Antigravity 共用模式／版本判定，首次、失败重试、切模式、旧契约线程重新注入，成功完成后才持久化版本；健康续聊只包短模式前缀并原样保留 OPE 增量，不再每轮重发语言政策或完整背景。`lib/skill.js` 目录描述与索引同源，普通 ADV 角色卡不再是可选共识。
- 验证：`npm run check` 通过；`tests/run-tests.mjs` 41/41、其余 node --test 三文件 20/20，共 61 项通过。新增两后端首轮／续聊／模式切换／首轮失败重试／持久化协议回归、共同共识同源与链接／体积断言。
- 发布状态：源码与随包资产已修订；技能投放／生产重启验收另记，不声称模型行为已由离线提示词测试保证。

## 0.1.0-dev.32 — 余量强制刷新：侧栏30秒定时与池化CLI确认回收时触发

- 侧边栏余量改为主动刷新：组件挂载及每 30 秒以 `POST /quota {action:'refresh',reason:'sidebar-poll'}` 绕过 TTL 查询官方余量并更新前端；打开/关闭/切换仍不启动、保留或终止任何 Advisor CLI，也不发送租约/心跳。
- 前端增加快照新旧比较：`/display` 600ms 只读回放附带的旧缓存，或迟到的旧响应，不能覆盖刚完成的强制刷新结果；刷新失败且已有成功快照时保留上次显示，避免清空两条进度条。
- 宿主 `/quota` 路由开放 `GET`（纯缓存）与 `POST`（强制刷新）；保留 in-flight 合并与 1.5 秒客户端突发去重，30 秒周期每次均触发真实上游刷新。
- 池化 CLI 生命周期：`SessionCliSlots` 仅在 adapter dispose 成功且句柄移除后通知 `onCliLifecycleEnd`；默认运行时据此以独立 `triggerId='cli:'+runtimeId` 强制刷新一次。原有 Advisor 回合结束刷新保留；宿主退出/host-dispose 清理不触发额度 CLI。回收失败不通知。
- 回归：新增 client quota 定时/防旧缓存覆盖、池化双 provider 回收刷新与退出静默测试；当前 `npm run check` 通过，`npm test` 共 60/60 通过（run-tests 40，node --test 三文件 20）。源码修改需重启 DSH 实例加载；本记录不声称已现行实例热载或重启验收。

## 0.1.0-dev.31 — 主回合槽位、OPE 待命闸门与优雅退出协作（合并前候选）

- 主回合生命周期：每 DSH 会话每 provider 唯一槽位，轮内复用同一进程；`turn/end` 后空闲立即回收、忙碌等 idle 或超时强回收；abort/error 先传播取消再回收；回收失败保留 FAILED 并阻断新代。新增并发去重、忙碌引用计数、创建期 turn/end tombstone、漏接 turn/start 时拒绝池化启动、更晚权威 turn/end 自愈；修复 Antigravity / Codex exec 无实际取消回收、Windows signalCode 已退出误判与超时原因区分。
- OPE 收尾闸门：新增升格义务台账与事件驱动 `agent/turn-stopping` 钩子。跟踪 Advisor 运行/最终回复/失败取消，成功回复须由主界面 assistant 输出规范化包含才清除；原生 jobs 与子代理活动作为义务；等待可被用户 steering/abort 唤醒，不轮询、不把空闲复用槽当阻塞、卸载释放 waiter。升格识别基于卷二模板前缀，另提供 promote/demote API。
- 退出协作：新增进程内 exit-control，冻结 Advisor 工具准入与自动额度刷新，暴露自有活跃槽位 PID，提供 await 完成的优雅回收；由当前生效的优雅退出协调器统一清点与回读。
- 验证边界：隔离副本原回归 39/39、新增槽位/OPE/硬化 19/19；真实 mock app-server 同轮同 PID、下轮新 PID 恢复线程；真实 mock Antigravity 子进程 abort/reap；独立沙箱 DSH 实例加载两插件并真 HTTP prepare/cancel/confirm/appExit(0)；真实自管 mock CLI 根+子进程经 OS 表回读消失；桌面 Codex app 是用户入口，不归退出流程管理，不进入清单也不报告。未在生产热载或公开推送。

## 0.1.0-dev.30 — 第三方 Dubias 模型指纹建议通道

- 新增第 15 个工具 `adv_model_fingerprint`：先过美国节点前置，再以官方 Dubias `lmfpd --codex-cli --json` 采样；默认低成本 `gpt-5.6-luna`／low／单样本／单轮／0 重试。
- 返回清洗后的官方得分／排名／样本诊断，不返回原始挑战或模型输出；无有效计分返回 `FINGERPRINT_UNSCORED`，不当作降智证据。正式技能入口与 Operator 卷一已同步‘第三方旁证’使用边界。
- 真实 gpt-5.6-luna 单样本测试：官方通道成功输出 `fpd-detection-v1` 报告，但该样本只给出 5 个数字、expected 332，`scored_rounds=0`，因此未获得有效排名；不将其解释为降智。模拟有效/无效报告与网络闸门仅离线验证。

- 临时生命周期止血（不是完整主回合方案）：默认 Codex app-server 每完成一次 `runTurn` 在 `finally` 中等待该轮进程树回收，下一次 consult／continue 重新 spawn 并恢复原生线程；不再跨调用永久保活。独立 Agent 注册表、主回合末尾延迟清理、OPE 收尾闸门尚未实现。

- CLI 解析改为动态跟随官方桌面 app：每次 spawn 重新扫描 `%ProgramFiles%\WindowsApps\OpenAI.Codex_*\app\resources\codex.exe` 并选择最高已安装版本；移除旧 LocalAppData 静态 clone 与 npm shim 回退。Codex app-server、exec 回退、额度探测与指纹采样统一使用该解析器；找不到时明确失败。真实热载调用 `gpt-6.3-astra` 成功返回 `APP_CLI_OK`（total_tokens 23779）。正式模型 ID 为 `gpt-6.3-astra`，口语 `6.3a`/`gpt-6.3a` 不是有效 ID。

## 0.1.0-dev.29 — 侧边栏纯显示回放与 IP 蓝色合规待机态

- 侧边栏生命周期与 Advisor CLI 完全解耦：客户端不再 acquire/heartbeat/release 租约、不发送关闭时 beacon、不在 running→结束触发额度刷新；仅每 600ms GET 只读 `/display` 并显示缓存余量。
- `AdvisorService` 引入约 120ms 节流的本地会话日志增量写盘；Codex 流式可见阶段／工具事件以及 Antigravity 的文本增量在运行期间即可落盘。新增 `displaySnapshot`／`GET /display` 只从磁盘重建状态、entries 与 transcript，不接触 CLI 句柄、实时 invocation 或租约；重开页面允许延迟并可回放。
- 状态栏只显示 CLI 运行中／空闲及回合状态，移除租约数、临时运行、持久运行、回收等页面绑定状态。`停止本轮`仍为用户显式取消动作，不是生命周期钩子。旧 `/control` 租约协议仅兼容保留，不影响 CLI。
- `GET /quota` 改为只读缓存，不再因页面轮询触发额度 CLI；宿主回合结束刷新与 Operator 额度工具主动刷新不变。
- IP 自检徽标新增蓝框蓝字「IP 自检 · 合规 · CLI 未启动」：公网出口 US 且确认没有已启动的 Codex／Antigravity CLI（已实测的 Antigravity 桌面壳不计为 CLI，Codex 以 codex.exe Harness 进程计）；US 且有 CLI 活动维持绿框绿字，非美国／失败红，检测中灰。CLI 活跃检测失败不冒称未启动。`/ip-check` 增加 `cli_state`、`cli_running`、`cli_processes` 元数据。
- 正式技能入口与 Operator 卷一同步新显示语义及 IP 四种颜色；测试增至 36 项。

## 0.1.0-dev.28 — OPE 对 ADV 降智的警觉

- 正式技能入口新增 OPE 对 ADV 降智的警觉规则，并在 Operator 卷一（普通咨询）与卷二（升格模式）同步操作细则。
- 要求区分明显降智特征与一般失误／任务困难／传输故障；出现明显特征时暂停继续调用或转发给该 ADV，不将可疑输出作为可靠结论；不静默改换后端。
- 要求如实向用户汇报具体观察、判断依据与不确定性、影响范围、暂停动作、仍有效进展与剩余任务；这是 OPE 的质量判断，不冒充程序自动检测。
- 技能随包资产与 home 正式副本逐文件哈希一致；本次官方投放脚本在目录替换阶段报 Windows `EPERM`（exit 4，回滚有效），随后按受控逐文件原子替换完成并留档，不伪记官方成功。

## 0.1.0-dev.27 — 标准半圆胶囊

- 发现 DSH 原生按钮继承 `corner-shape:superellipse(1.5)`，使 `border-radius:16px` 的 `Advisor CLI` 胶囊两端偏方。
- 为 `.dao-cli-pill` 显式设置 `corner-shape:round`，计算值 `superellipse(1)`；高 `32px`、四角 `16px`，标准半圆两端。

## 0.1.0-dev.25 – dev.26 — Advisor CLI 活跃胶囊与会话许可

- Composer 新增 `Advisor CLI` 胶囊，动态注册于原生 `conversation.input.left` 槽、排在权限行小齿轮右侧。
- 全局亮色由两部分并集决定：本机 Codex／Antigravity 桌面 app、CLI Harness 进程，以及任意 DSH 会话的运行中 Advisor 回合。蓝底浅蓝字表示有活跃项，灰底白字表示无活跃；进程检测失败按活跃处理。
- 新增每 DSH 会话持久许可 `allowAdv`，写入 `session-policy.json`；默认允许时胶囊有与文字同色的边框，悬停提示「允许当前会话使用ADV」，点击后边框消失并禁用该会话 Advisor 工具。
- 工具入口按会话持久许可锁定 Codex／Antigravity Advisor 工具，返回 `ADV_DISABLED`；共享网络工具和额度工具不受影响。

## 0.1.0-dev.23 – dev.24 — 美国节点强制前置与重试轮换

- 新增 `NetworkGuard` 和共用工具 `adv_ensure_us_node`。所有 Codex／Antigravity CLI 启动与额度探测前同时验证 Clash 选中节点明确为美国且公网出口为 US。
- 非美国或出口未确认时自动切到可用美国节点、回读控制器并复验；没有可用节点或复验失败则不启动 CLI。
- `rotate:true` 允许 CLI 重试失败时在美国节点间切到另一个候选并复验后重试，不降级到非美国节点。

## 0.1.0-dev.19 – dev.22 — 持久余量、出口自检与 UI 精简

- 新增 Codex／Antigravity 官方余量采集、共享原子快照 `quota.json`、终端 5 小时／周进度条与 `codex_quota`／`antigravity_quota` 工具。
- 每轮 Advisor 结束由宿主主动刷新共享快照；后续 dev.29 将页面改为纯读缓存。
- 终端按钮栏新增可点击 IP 自检徽标与共用 `adv_ip_check`；显示美国绿、非美国红、失败红、检测中灰，不落盘 IP。
- 移除状态栏冗余的 `视图=Codex`／`视图=Antigravity` 标签，保留状态、会话 ID、模型与余量。

## 0.1.0-dev.11 – dev.18 — 模型／思考档路由与官方账号配置

- Antigravity 默认推荐采用当前高性能档；`writing` 路由优先 Gemini Helium，`advice` 使用 Gemini Hydrogen 当前最高实际档。
- Codex `codex_consult` 支持可选 `model`、`reasoning_effort`、`fresh:true`；新线程成功后替换该 DSH 会话映射，选定模型与档位随映射持久化。
- 默认使用官方 bundled Codex 可执行文件与 `~/.codex` 配置；旧自定义配置仅由部署方显式覆盖。
- 新增 `codex_interject`，通过官方 app-server `turn/steer` 向活动 Codex 回合注入 Operator 文本；同 invocation 继续并保留最后可见回复。

## 0.1.0-dev.9 – dev.10 — Antigravity 官方后端

- 新增官方 `agy` stream-json 适配器：增量可见回复、官方 conversation 续聊、模型与 usage 解析、取消、错误状态和独立转录。
- 右侧 Advisor 终端可在 Codex／Antigravity 两视图切换，各自只显示当前 DSH 会话对应的记录。

## 0.1.0-dev.1 – dev.8 — Advisor 核心与显示终端

- 首批有限语义 `codex_*` 工具：咨询、续聊、等待、取回、取消、状态、可见历史与用量。
- Codex 官方 app-server 持久 JSON-RPC 通道成为默认，显式 `exec` 回退保留。
- 按 DSH 会话隔离原生线程映射、可见输出、invocation 与终端租约；后续 dev.29 已将侧边栏改为不参与 CLI 生命周期的本地日志回放。
- typed interactive journal 区分 Operator、Advisor、思考阶段、工具、回复、错误与取消；隐藏 reasoning 永不进入日志或界面。

## 更早的预览迭代

仓库首个公开提交对应 `0.1.0-dev.27`；更早的本地实验记录不随公开历史发布。
 — 侧边栏纯显示回放与 IP 蓝色合规待机态

- 侧边栏生命周期与 Advisor CLI 完全解耦：客户端不再 acquire/heartbeat/release 租约、不发送关闭时 beacon、不在 running→结束触发额度刷新；仅每 600ms GET 只读 `/display` 并显示缓存余量。
- `AdvisorService` 引入约 120ms 节流的本地会话日志增量写盘；Codex 流式可见阶段／工具事件以及 Antigravity 的文本增量在运行期间即可落盘。新增 `displaySnapshot`／`GET /display` 只从磁盘重建状态、entries 与 transcript，不接触 CLI 句柄、实时 invocation 或租约；重开页面允许延迟并可回放。
- 状态栏只显示 CLI 运行中／空闲及回合状态，移除租约数、临时运行、持久运行、回收等页面绑定状态。`停止本轮`仍为用户显式取消动作，不是生命周期钩子。旧 `/control` 租约协议仅兼容保留，不影响 CLI。
- `GET /quota` 改为只读缓存，不再因页面轮询触发额度 CLI；宿主回合结束刷新与 Operator 额度工具主动刷新不变。
- IP 自检徽标新增蓝框蓝字「IP 自检 · 合规 · CLI 未启动」：公网出口 US 且确认没有已启动的 Codex／Antigravity CLI（已实测的 Antigravity 桌面壳不计为 CLI，Codex 以 codex.exe Harness 进程计）；US 且有 CLI 活动维持绿框绿字，非美国／失败红，检测中灰。CLI 活跃检测失败不冒称未启动。`/ip-check` 增加 `cli_state`、`cli_running`、`cli_processes` 元数据。
- 正式技能入口与 Operator 卷一同步新显示语义及 IP 四种颜色；测试增至 36 项。

## 0.1.0-dev.28 — OPE 对 ADV 降智的警觉

- 正式技能入口新增 OPE 对 ADV 降智的警觉规则，并在 Operator 卷一（普通咨询）与卷二（升格模式）同步操作细则。
- 要求区分明显降智特征与一般失误／任务困难／传输故障；出现明显特征时暂停继续调用或转发给该 ADV，不将可疑输出作为可靠结论；不静默改换后端。
- 要求如实向用户汇报具体观察、判断依据与不确定性、影响范围、暂停动作、仍有效进展与剩余任务；这是 OPE 的质量判断，不冒充程序自动检测。
- 技能随包资产与 home 正式副本逐文件哈希一致；本次官方投放脚本在目录替换阶段报 Windows `EPERM`（exit 4，回滚有效），随后按受控逐文件原子替换完成并留档，不伪记官方成功。

## 0.1.0-dev.27 — 标准半圆胶囊

- 发现 DSH 原生按钮继承 `corner-shape:superellipse(1.5)`，使 `border-radius:16px` 的 `Advisor CLI` 胶囊两端偏方。
- 为 `.dao-cli-pill` 显式设置 `corner-shape:round`，计算值 `superellipse(1)`；高 `32px`、四角 `16px`，标准半圆两端。

## 0.1.0-dev.25 – dev.26 — Advisor CLI 活跃胶囊与会话许可

- Composer 新增 `Advisor CLI` 胶囊，动态注册于原生 `conversation.input.left` 槽、排在权限行小齿轮右侧。
- 全局亮色由两部分并集决定：本机 Codex／Antigravity 桌面 app、CLI Harness 进程，以及任意 DSH 会话的运行中 Advisor 回合。蓝底浅蓝字表示有活跃项，灰底白字表示无活跃；进程检测失败按活跃处理。
- 新增每 DSH 会话持久许可 `allowAdv`，写入 `session-policy.json`；默认允许时胶囊有与文字同色的边框，悬停提示「允许当前会话使用ADV」，点击后边框消失并禁用该会话 Advisor 工具。
- 工具入口按会话持久许可锁定 Codex／Antigravity Advisor 工具，返回 `ADV_DISABLED`；共享网络工具和额度工具不受影响。

## 0.1.0-dev.23 – dev.24 — 美国节点强制前置与重试轮换

- 新增 `NetworkGuard` 和共用工具 `adv_ensure_us_node`。所有 Codex／Antigravity CLI 启动与额度探测前同时验证 Clash 选中节点明确为美国且公网出口为 US。
- 非美国或出口未确认时自动切到可用美国节点、回读控制器并复验；没有可用节点或复验失败则不启动 CLI。
- `rotate:true` 允许 CLI 重试失败时在美国节点间切到另一个候选并复验后重试，不降级到非美国节点。

## 0.1.0-dev.19 – dev.22 — 持久余量、出口自检与 UI 精简

- 新增 Codex／Antigravity 官方余量采集、共享原子快照 `quota.json`、终端 5 小时／周进度条与 `codex_quota`／`antigravity_quota` 工具。
- 每轮 Advisor 结束由宿主主动刷新共享快照；后续 dev.29 将页面改为纯读缓存。
- 终端按钮栏新增可点击 IP 自检徽标与共用 `adv_ip_check`；显示美国绿、非美国红、失败红、检测中灰，不落盘 IP。
- 移除状态栏冗余的 `视图=Codex`／`视图=Antigravity` 标签，保留状态、会话 ID、模型与余量。

## 0.1.0-dev.11 – dev.18 — 模型／思考档路由与官方账号配置

- Antigravity 默认推荐采用当前高性能档；`writing` 路由优先 Gemini Helium，`advice` 使用 Gemini Hydrogen 当前最高实际档。
- Codex `codex_consult` 支持可选 `model`、`reasoning_effort`、`fresh:true`；新线程成功后替换该 DSH 会话映射，选定模型与档位随映射持久化。
- 默认使用官方 bundled Codex 可执行文件与 `~/.codex` 配置；旧自定义配置仅由部署方显式覆盖。
- 新增 `codex_interject`，通过官方 app-server `turn/steer` 向活动 Codex 回合注入 Operator 文本；同 invocation 继续并保留最后可见回复。

## 0.1.0-dev.9 – dev.10 — Antigravity 官方后端

- 新增官方 `agy` stream-json 适配器：增量可见回复、官方 conversation 续聊、模型与 usage 解析、取消、错误状态和独立转录。
- 右侧 Advisor 终端可在 Codex／Antigravity 两视图切换，各自只显示当前 DSH 会话对应的记录。

## 0.1.0-dev.1 – dev.8 — Advisor 核心与显示终端

- 首批有限语义 `codex_*` 工具：咨询、续聊、等待、取回、取消、状态、可见历史与用量。
- Codex 官方 app-server 持久 JSON-RPC 通道成为默认，显式 `exec` 回退保留。
- 按 DSH 会话隔离原生线程映射、可见输出、invocation 与终端租约；后续 dev.29 已将侧边栏改为不参与 CLI 生命周期的本地日志回放。
- typed interactive journal 区分 Operator、Advisor、思考阶段、工具、回复、错误与取消；隐藏 reasoning 永不进入日志或界面。

## 更早的预览迭代

仓库首个公开提交对应 `0.1.0-dev.27`；更早的本地实验记录不随公开历史发布。
