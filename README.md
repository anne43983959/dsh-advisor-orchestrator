# dsh-advisor-orchestrator

## v3.1.1 · 六路磁盘读写边界统一（2027-01-02）

> 当前版本：`3.1.1`。声明支持 DSH `>=0.3.0-rc.4 <0.5.0-0`、Node.js `>=22`。`3.0.0` 落地六路运行时、逐 Host 设置事务、离线迁移工具、设置页与插件本地隔离 CLI 工具链；三路 API 已按官方已配置供应商运行并通过真实调用，cc1 官方登录仍缺可启动的 `claude` 可执行文件。
>
> `3.1.1` 在 `3.1.0` 六路可见会话日志与历史配色对齐基础上，统一磁盘边界：`codex1/codex2/agy1/agy2` 为**全盘读、仅当前工作区写**（排除 `Temp/TMP`）；`cc1/cc2` 为**仅工作区读**（不提供写入/命令工具）。`3.0.1` 的工具链自备清单、`codex2` 伴随程序排障说明继续有效；CLI 二进制与运行期 `local/` 不随仓库分发，由安装者或排障 agent 按本自述准备并核验。

### 六路与 Advisor 称呼

| lane | Advisor | 底层 CLI | 认证／API 来源 | 官方余量 |
| --- | --- | --- | --- | --- |
| codex1 | ChatGPT Advisor | 官方 Codex（App 内置 CLI） | 官方登录 | Codex 官方查询 |
| codex2 | ChatGPT Advisor | 插件 `local/toolchains/codex2/current/codex.exe` | 官方供应商下拉选择的 API1（Responses 兼容） | 无 |
| agy1 | Gemini Advisor | 第一份 agy（本机官方登录环境） | 官方登录 | Antigravity 官方查询 |
| agy2 | Gemini Advisor | 插件 `local/toolchains/agy2/current/agy.exe` | 官方供应商下拉选择的 API2（Gemini-compatible，隔离假用户目录） | 无 |
| cc1 | Claude Advisor | 官方 Claude Code（`PATH` / `DSH_ADVISOR_CC1_CLI`） | 官方登录环境 | Claude Code 余量（当前未认证可 unavailable，不阻断） |
| cc2 | Claude Advisor | 插件 `local/toolchains/cc2/current/claude.exe` | 官方供应商下拉选择的 API3（Anthropic-compatible） | 无 |

侧栏缩写：Antigravity → **AGY**，Claude Code → **CC**（不用 Claude 当作缩写）。回放标题不带 `Operator ↔ ` 前缀；界面使用 ChatGPT Advisor／Gemini Advisor／Claude Advisor。工具共 19 个：旧 16 个加 `claude_consult`、`claude_quota`、`adv_lanes`。旧 codex_* 无参数仍用 codex1，旧 `antigravity_consult` 无参数仍用 agy1；`claude_consult.cli` 必须显式传 cc1 或 cc2。不可用/禁用/配置未应用时明确报错，不静默换 lane。

### 工具链与模型口径

- **不再由插件配置模型**：API 卡只选择官方已配置的供应商；不再填写 Base URL、模型、写作模型、鉴权方式或中央凭据代号。模型与可用模型清单由各 CLI 侧处理。Codex 工具（codex1／codex2）仍可按调用传 `model`、`reasoning_effort`，未传时由 CLI 默认决定；其余自定义 API 路不向 CLI 注入模型或 `ANTHROPIC_MODEL`。
- **三条隔离 CLI 的已验证版本基线**：codex2 为官方 Codex CLI `0.180.0-alpha.5.1`；agy2 为 Antigravity CLI `1.6.6` 的隔离副本；cc2 为 npm `@anthropic-ai/claude-code@2.1.358` 的本地安装（`claude.exe` `2.1.358`）。这些二进制不随仓库分发，全新安装或排障时按下文“隔离 CLI 自备清单”准备；官方登录路沿用各自官方环境。
- **cc1 登录态**：目前 `cc1` 启用后调用返回 `CLAUDE_SPAWN_FAILED: spawn claude ENOENT`，因为 `PATH` 尚无 `claude` 可执行文件，或未设置 `DSH_ADVISOR_CC1_CLI`；需先让 cc1 找到官方 Claude Code CLI，才能继续验证真正的登录异常。

### 六路终端可见日志

- **统一模型**：`codex1`、`agy1`、`codex2`、`agy2`、`cc1`、`cc2` 除登录路专属的账户余量条外，共用同一套可见会话日志：Operator 输入、咨询／受理信息、思考阶段提示、工具开始／完成／可见输出、正式回复、回合完成与错误／取消。
- **采集链路**：`codex1` 与 `agy1` 经 legacy 采集器写入并桥接到 v2；`codex2`、`agy2`、`cc1`、`cc2` 经 `lib/visible-journal.js` 消费适配器 `onEvent`，在回合进行中更新内存 journal（防抖落盘）并在终态同步持久化，因此运行中也能看到 Operator 输入与工具进度。
- **隐私与长度**：隐藏推理正文永不写入日志；只写“思考阶段”提示。所有持久化可见文本（Operator 输入、工具参数/输出、正式回复、流式回复、迁移的旧 transcript／已有 typed entries、运行时错误）在 `makeEntry`／journal 写入边界统一按常见明文凭据形态脱敏：`sk-`／Stripe、GitHub PAT、Slack token、Google API key、AWS Access Key、JWT、裸 `Bearer` 与 `Authorization: Bearer`、`api_key`／`token`／`password` 等键值字段；脱敏为模式匹配，不保证覆盖编码、拆分或其他未知格式的凭据，真实密钥仍不得进入提示词或工具输出。工具输出保留尾部 2000 字符；单 lane 可见日志与 transcript 受 200000 字符预算约束。
- **transcript 口径**：六路的 `transcript` 都是带标签的完整可见 journal（如 `[Operator·输入] …`、`[CC·工具调用] …`、`[Codex·正式回复] …`），不再只拼接最终回复；`codex_history` 与旧记录兼容解析继续可用。旧 v2 lane 若 `entries=[]` 但 `transcript` 非空，首次写入 typed entry 前先把旧文本迁入 `legacy` 条目，避免覆盖历史。
- **前端与状态收敛**：`claude-thinking`／`claude-tool`／`claude-warning` 已补齐标签与样式；`codex1/agy1/codex2/agy2/cc1/cc2` 的历史渲染统一采用 `codex1` 色板——Operator 蓝色、咨询／继续青绿、信息灰、思考紫、工具琥珀、正式回复白底高亮、错误红、取消琥珀；Antigravity/Claude 的 info、thinking、tool、reply、error、warning 与对应 `codex1` 规则声明逐项一致。三族工具条目统一支持运行中、完成、失败与输出状态。工具条目保留调用 ID 并按 ID 结算开始项（并发乱序完成不会配错；三族适配器的带 ID 完成项找不到匹配开始项时都不会退化到 FIFO 或按名称认领 pending 工具），完成/失败/取消后不再残留 running 标记；`codex1` 与 v2 Codex 共用同一共享 formatter，非零退出码的失败文案与状态一致；cancelled 选择器合并到合法的 CSS 声明块。六路的状态行、会话 ID、停止本轮、网络/CLI 自检、滚动跟随和视图切换行为保持一致。

### 六路磁盘权限（2027-01-02）

| lane | 读取 | 写入／工具边界 | 实现 |
| --- | --- | --- | --- |
| `codex1` | 全盘 | 仅当前工作区（排除 `Temp/TMP`）；命令在沙箱内执行 | app-server `thread/start`／`thread/resume` 固定 `sandbox=workspace-write`、`approvalPolicy=never`、`sandbox_workspace_write.exclude_tmpdir_env_var=true`、`exclude_slash_tmp=true` |
| `codex2` | 全盘 | 仅当前工作区（排除 `Temp/TMP`）；`apply_patch` 越界被拒 | `exec` 首轮与 `exec resume` 显式 `windows.sandbox="mxc"`、`windows.allow_mxc=true`、`approval_policy=never` 与临时目录排除；工具链同批包含 `codex-command-runner.exe`、`codex-windows-sandbox-service.exe`、`codex-windows-sandbox-setup.exe`、`rg.exe` |
| `agy1` | 全盘（当前盘符 `C/D/N` 根目录） | 仅当前工作区；终端命令启用沙箱且不能写工作区外 | Antigravity 共享 `config.json` 的 `userSettings.globalPermissionGrants`：`read_file(<drive>:\)`、`write_file(.)`，并 deny `write_file(<用户 Temp>)`；`antigravity-cli/settings.json` 开启 `enableTerminalSandbox` |
| `agy2` | 全盘（当前盘符 `C/D/N` 根目录） | 仅当前工作区；非交互 print 模式下终端命令需审批并自动拒绝 | 隔离 `config.json` 的 `userSettings.globalPermissionGrants` 同上，并设 `nonWorkspaceFileAccessPolicy: "deny"` |
| `cc1` | 仅当前工作区 | 仅工作区读；无写入／Bash 工具 | `--permission-prompts none --tools Read,Glob,Grep`（当前缺少 `claude` 可执行文件，尚未实测） |
| `cc2` | 仅当前工作区 | 仅工作区读；无写入／Bash 工具 | 同上；已实测工作区可读、桌面读取被自动拒绝、写入未落地 |

说明：Antigravity 权限存放在各自 CLI 的 `config/config.json`（共享设置）与 `antigravity-cli/settings.json`，不由插件每次重写；清理或重建对应 home 后需重新应用。盘符规则目前覆盖本机固定盘 `C:`、`D:`、`N:`，新增盘符时需补充对应 `read_file(<drive>:\)`。`codex1/codex2/cc1/cc2` 的适配器修改需在无活动 ADV 的维护窗口显式重载／重启 DSH 后生效；`agy1/agy2` 的共享配置规则即时生效。Claude 工具被拒时模型文字仍可能声称已写入（cc2 实测文件未落地），应以文件系统结果为准。

### 隔离 CLI 自备清单（全新安装与排障共用）

自定义 API 路不随仓库发布 CLI 二进制；安装者或排障 agent 按下表自备，并放入插件运行期目录 `local/`（Git 忽略）。以下路径均以 `<插件目录>` 为根：

| lane | 目标位置 | 自备内容 |
| --- | --- | --- |
| `codex2` | `<插件目录>/local/toolchains/codex2/current/` | 从**同一版本**官方 Codex 桌面应用安装包的 `app\resources\` 同批复制 `codex.exe`、`codex-code-mode-host.exe`、`codex-command-runner.exe`、`codex-windows-sandbox-service.exe`、`codex-windows-sandbox-setup.exe`、`rg.exe`（不与旧版本混搭；缺少后四项会影响沙箱边界）。 |
| `agy2` | `<插件目录>/local/toolchains/agy2/current/agy.exe` | 复制本机已安装的 Antigravity CLI `agy.exe`（当前实测 `1.6.6`）。 |
| `cc2` | `<插件目录>/local/toolchains/cc2/current/` | 在该目录用 npm 本地安装 `@anthropic-ai/claude-code`（当前实测 `2.1.358`），保留 `node_modules/`，并把 Windows x64 包内 `claude.exe` 放到 `current/claude.exe`；不要只复制一个脱离依赖树的二进制。 |

**`codex2` 必须成套复制。** 当前 Codex CLI `0.180.0-alpha.5.1` 的 `exec` 工具（code mode）会在运行时从 `codex.exe` 同目录启动 `codex-code-mode-host.exe`。只复制 `codex.exe` 时，`codex.exe --version` 与 `adv_lanes=ready` 仍可通过，但第一次真实文件或命令工具调用就会失败：

```text
failed to spawn code-mode host <插件目录>\local\toolchains\codex2\current\codex-code-mode-host.exe: host executable was not found
```

最小自备命令（PowerShell；把两个占位符替换为本机实际目录）：

```powershell
$pluginDir = '<插件源码目录>'
$codexResources = '<官方 Codex 桌面应用安装目录>\app\resources'
$dst = Join-Path $pluginDir 'local\toolchains\codex2\current'
New-Item -ItemType Directory -Force -Path $dst | Out-Null
$required = @('codex.exe', 'codex-code-mode-host.exe', 'codex-command-runner.exe', 'codex-windows-sandbox-service.exe', 'codex-windows-sandbox-setup.exe', 'rg.exe')
foreach ($name in $required) {
  $src = Join-Path $codexResources $name
  if (-not (Test-Path -LiteralPath $src)) { throw "missing source $name" }
  Copy-Item -LiteralPath $src -Destination (Join-Path $dst $name) -Force
}
foreach ($name in $required) {
  if (-not (Test-Path -LiteralPath (Join-Path $dst $name))) { throw "missing $name" }
}
```

**验收标准（`ready` 不等于完整）：** `adv_lanes` 返回 `codex2 ready` 只表示主程序和配置可用，不检查伴随程序。配置完成后必须让 `codex2` **真实读取一个内容已知的测试文件并原样输出正文**，同时核对：

1. `codex2` 的可见最终回答与测试文件正文一致；
2. `codex2` 原生会话记录中该轮存在自己的工具调用（如 `custom_tool_call` → `exec`）且执行成功（`exit_code=0`），不能只检查 `--version`、普通问答或“已受理”。

**排障映射：** 老用户看到上述 `host executable was not found`，直接判定为伴随程序缺失：从同版本官方 Codex 包 `app\resources` 复制 `codex-code-mode-host.exe` 到 `local\toolchains\codex2\current\`，再重跑真实读取验收；不要先重复重启、重装或更换供应商。

**更新后复核：** 当前更新器仍只替换 `codex.exe`，未同步伴随程序（`lib/cli-updater.js` 未改）。每次 CLI 更新后，安装者或排障 agent 必须按同一官方来源重新同步同批伴随文件，并重跑读取与工作区写／越界写验收。

**`agy2`／`cc2` 的权限边界（2027-01-02）：** `agy2` 已通过 Antigravity 共享权限规则读取工作区外测试文件并写入工作区，工作区外写入被拒；`cc2` 固定为仅工作区读，工作区外读取被自动拒绝、写入工具不可用且文件未落地。`codex2` 的 `--approve-for-me` 首轮曾实际记录为 `read-only`，3.1.1 起已改为显式 MXC `workspace-write`、`approval_policy=never` 并排除 `Temp/TMP`；`codex1` 同步收紧为 `approvalPolicy=never` 与 `Temp/TMP` 排除。详细边界见“六路磁盘权限”。

### CLI 工具链更新

- DSH 启动时插件自动执行一次后台更新检查，结果持久化到 `local/toolchains/update-state.json`；设置页“刷新状态”右侧按钮依据持久化内容显示“检查更新”或“点击更新”。
- 按钮为“检查更新”时，点击后重新探测三条 CLI2 工具链并写回磁盘；发现可用更新后按钮变为“点击更新”，鼠标悬停的提示列出待更新 CLI 及 `当前版本 → 目标版本`（例如 `Antigravity CLI 2（agy2）：1.6.5 → 1.6.6`）。
- “点击更新”只更新有更新的 CLI2 工具链；存在运行中的 API 路 invocation 时返回 `UPDATE_BUSY`，不执行更新。完成后自动重新检查并持久化，按钮回到“检查更新”。
- 更新源：codex2 复用本机官方 Codex 桌面应用内置 CLI；agy2 复用本机已安装的 Antigravity CLI；cc2 从 npm `@anthropic-ai/claude-code` 获取最新正式版。不更新官方登录态 CLI，也不更新插件本身。
- 当前 rc2 启动检查（2026-12-30）：codex2 `0.180.0-alpha.5.1`（最新）、agy2 `1.6.6`（最新，此前待更新项已应用）、cc2 `2.1.358`（最新）；`update-state.json` 的 `hasUpdates=false`。

### 安装步骤（全新安装或升级）

1. 确认当前 DSH profile 指向本插件并保留备份；设置位于插件目录 `local/hosts/<hostKey>/`，按 DSH home/profile 分区，不跨 Host 共用运行配置。API 密钥不写入插件目录：插件只读官方供应商已引用的 DSH 中央凭据文件（如 `$DSH_HOME/.credentials.yaml` 的 `refs:`）。插件设置文件只保存官方供应商代号 `provider_id`，不保存密钥、Base URL、模型、写作模型或凭据别名；`local/` 被 Git 忽略，但不是访问控制。
2. 自定义 API 路按上文“隔离 CLI 自备清单（全新安装与排障共用）”准备到 `local/toolchains/codex2/current/`、`local/toolchains/agy2/current/`、`local/toolchains/cc2/current/`（或宿主支持的覆写路径），特别是 `codex2` 必须同时具备 `codex.exe`、`codex-code-mode-host.exe` 及沙箱伴随程序，并通过真实读取与工作区写／越界写验收；官方登录路沿用官方环境，插件不复制 token。cc1 与 cc2 不共享配置目录。
3. **从 2.2.5 升级且已有在役 codex1／agy1**：先结束两个现有 ADV 当前回合并停止新调用，确认没有运行中 invocation；**建议正常停止旧 DSH 形成离线停写窗口**。在线热迁移尚未开放。
   - `node scripts/migrate-sessions.mjs plan --state-dir "<实际 DSH_HOME>\advisor-orchestrator"`：只读检查旧 v1 `sessions.json`；运行中标志、重复/损坏记录会拒绝。
   - `node scripts/migrate-sessions.mjs migrate --write --state-dir "<实际 DSH_HOME>\advisor-orchestrator"`：自动备份旧表，原子生成 `sessions.v2.json`，不改旧 v1。
   - `node scripts/migrate-sessions.mjs verify --state-dir "<实际 DSH_HOME>\advisor-orchestrator"`：逐项核对旧 `codexThreadId`→`lanes.codex1.nativeId`、旧 `antigravity.conversationId`→`lanes.agy1.nativeId`，写入已验证标记；新四路必须为空。
   - 只有 verify 通过才启动/显式重载新版本；用原 `codex_continue`、`antigravity_consult` 确认仍续到各自旧 native 会话。verify 失败不启动新版本、不删除备份。新版本发现未迁移旧表返回 `MIGRATION_REQUIRED`；回滚后旧表又变或目标哈希不符返回 `MIGRATION_DIVERGED`／`MIGRATION_UNVERIFIED`，不静默覆盖。
4. 启动后打开“Advisor CLI 设置”：三条官方登录态（codex1、agy1、cc1）使用右对齐胶囊开关，切换后立即保存并应用；三张 API 卡只显示“供应商”下拉菜单与“保存并应用”按钮。下拉枚举官方 DSH 设置中已配置、且按当前登记模型 ID／显示名命中该家族关键词的供应商（ChatGPT：`ChatGPT`／`GPT`／`OpenAI`／`Codex`／`Astra`／`Sol`／`Luna`／`Terra`；Gemini：`Gemini`／`Google`／`Antigravity`／`AGY`／`Carbon`／`Neon`／`Hydrogen`／`Helium`；Claude：`Claude`／`Anthropic`／`Claude Code`／`Fable`／`Haiku`／`Opus`／`Sonnet`；不区分大小写，数字与版本号不作为关键词；任一登记模型命中任一关键词即显示，选项只显示展示名；每次展开下拉会重新读取官方配置），插件从所选供应商读取 API 地址、协议和 `apiKeyEnv` 别名，解析中央凭据并物化到目标 CLI；协议或模型不匹配由 CLI 侧在调用时报错；只有 `configApplyState=applied` 且 `appliedRevision=desiredRevision` 才算已应用。页面不显示模型、写作模型、Base URL、鉴权方式或凭据输入框，并提供“刷新状态”按钮。
5. 回滚：旧 2.2.5 仍读未变的 `sessions.json`；新版本写到 v2 的新历史旧版看不到，回滚前备份 v2。回滚旧版继续产生新 v1 历史后，再次升级必须处理分叉，不能直接套用旧 v2。

### 中央凭据、官方供应商与 API 卫生

- 官方供应商配置（`$DSH_HOME/profiles/<profile>/cordis.patch.yml` 中 `@deepseek-ai/dsh-llm-pi-ai/provider` 条目）是 API 地址、协议与凭据别名的唯一来源；插件只读并枚举 `provider`、展示名、`api`、`baseURL`、`apiKeyEnv`，不修改该配置。
- DSH 中央凭据文件 `refs:` 是唯一密钥来源；插件只读选中供应商 `apiKeyEnv` 对应的值，不修改中央文件，也不改变其他 profile 或 provider 配置。
- 插件设置文件（`local/hosts/<hostKey>/cli-settings.json`）只持久化所选官方 `provider_id` 和运行状态，不保存 Base URL、模型、写作模型、鉴权方式、凭据别名或密钥。运行自定义 API 路时，插件才在内存中解析中央凭据别名，并仅注入目标 CLI 子进程环境变量。**物化到 `local/hosts/<hostKey>/homes/` 的 CLI 配置文件**按各 CLI 需要保存非密钥运行参数：codex2 的 `config.toml` 含官方供应商的 `base_url` 与环境变量名；三个自定义 API lane 都会写入 `advisor-applied.json`（含 `providerId`、`providerApi`、`keyRef`、`secretVersion`、revision 等非密钥元数据）；codex2 另写 `config.toml` 与配置 `sha256`，cc2 另含 `auth_mode`，agy2 的 `settings.json` 只写 `{modelProvider:"gemini"}`。这些文件不写入任何原始密钥值；错误消息脱敏仅覆盖常见明文密钥格式，不保证覆盖所有供应商凭据格式，不得将原始错误粘贴到报告或聊天。
- 插件目录运行期不需要 `local/secrets/` 明文密钥目录；若历史构建曾把密钥写入插件目录，升级后应清除旧产物并在新“供应商”下拉中重新选择官方供应商。中央凭据轮换时只需更新对应 `refs` 值，插件设置无需改动；下一次调用会按当前配置创建新适配器读取轮换后的凭据，不复用旧适配器。 配置变更/凭据轮换时，已在运行的 invocation 按其启动时已创建的适配器继续到终态；之后的新调用一律使用最新已应用配置（新路由/新凭据），不会中途换供应商。
- 不要输出或提交中央凭据文件；不要把真实密钥粘贴进设置页、命令参数、报告或聊天。

### P0 整改要点（对照 ADV 评审）

- 配置漂移：每次新调用除检查启用／appliedRevision 外，`SettingsStore.verifyApplied()` 核对当前官方供应商与实际物化文件（codex2 `config.toml` 与当前官方端点精确匹配及 `sha256`、三路 `advisor-applied.json` 的 `keyRef`／`providerApi`／`secretVersion`、cc2 `auth_mode`）；codex2 同 ID 端点变化、删除或篡改物化文件会返回 `CLI_CONFIG_NOT_APPLIED`，重新“保存并应用”后生效；agy2／cc2 每次使用当前官方端点，应用记录或物化文件字段不匹配时同样拒绝调用。每次调用新建适配器，终态后释放 `r.adapter` 引用；历史 invocation 上限 200 仅淘汰已终结记录，活动 invocation 的所有权索引始终保留。
- 持久化预检：legacy codex1/agy1 的 `_persist()` 经桥接传播保存结果，失败时 `codex_wait/get` 快照或 `antigravity_consult` 同步结果返回 `persisted:false`/`persist_error` 并保留可见回复，桥接保留 `legacyDirty` 待提交状态使 `flushJournal()`/dispose 能重试恢复；调用本身失败且错误记录也保存失败时渲染会同时标明失败与持久化失败。`apply()` 在构造 service 前完成 SettingsStore 与 MultiLaneRuntime 预检；有 v1/v2 但运行时不可用时使用只读阻塞存储，阻止 legacy 调用并保持 `sessions.json` 字节不变。legacy codex1/agy1 通过 v2 读写适配层恢复 native 映射与 journal；旧实例 `dispose()` 后禁止提交旧表，并校验磁盘 v2 摘要防并发覆盖。首次提交遗留的 fresh pending 在确认无 v1/v2/marker 时自动回滚为空态；临时文件写失败清理 pending；持久化失败在调用结果中以 `persisted:false`／`persist_error` 暴露并保留可见回复；`get/wait/cancel` 不依赖工作区仍可用，退出回收有界等待（默认 5s）且未解决回收失败持续上报；`pendingInvocations` 追踪所有尚未完成回收/lifecycle 的 invocation Promise，退出会一并等待，同 lane 新调用覆盖 active 也不会漏管旧回收。
- 工作区：`cwdFromExec()` 只接受已存在目录的完整限定绝对路径（Windows 要求盘符绝对或 UNC，拒绝 `/synthetic`、`\\synthetic` 等依赖宿主盘符的单根分隔符输入），规范化后再次拒绝盘符根，并拒绝相对路径、`.`／`..`、普通文件；适配器优先使用已确认的会话 cwd，不再回退 `process.cwd()`。
- 生命周期：codex2/agy2/cc1/cc2 通过 `MultiLaneRuntime` 向共享 `OpeStandbyLedger/Gate` 发送 escalation／advisor-started／advisor-finished 事件；`running` 快照 `ok=true` 且返回 `thread_id`，跨会话状态按会话归属，Claude 取消渲染为“已取消”，退出回收等待并传播适配器 `disposeAsync` 失败，`apply().dispose()` 同时中止 multi 任务。
- 迁移与更新器：迁移使用 `sessions.v2.pending.json` 提交记录，连续故障前先修复旧 pending；marker 修复失败不再伪装成功；迁移态缺失 v1 源返回 `MIGRATION_SOURCE_MISSING`，fresh 与迁移态严格区分。更新器在等待 check 前即进入 busy 并合并并发 update，结束检查后二次确认无活动 invocation；更新后核对版本，失败恢复保留回滚副本；cc2 回滚失败保留 `.rollback-*` 并返回明确错误。

### 调用失败先检查“插件配置是否已应用到 CLI”

任何 Advisor 工具调用失败时，先不要连续重试或自行换 CLI：

1. 记录工具名、显式 `cli`、错误码与 invocation ID；不要粘贴 API Key/token 或中央凭据值。
2. 打开设置页或只读调用 `adv_lanes`，检查目标 lane 的 `enabled`、`status`、`desiredRevision`、`appliedRevision`、`configApplyState`、`lastApplyError`，以及官方供应商关联与中央凭据引用是否已就绪。只有 `applied` 且两个 revision 相等才是已应用；仅有“已保存”不算。
3. 若 `pending/stale/failed`：在设置页重新选择官方供应商并点击“保存并应用”。若 `API_PROVIDER_NOT_FOUND`，该供应商不在官方配置中；若 `CREDENTIAL_REF_MISSING`，确认供应商的 `apiKeyEnv` 别名在中央凭据 `refs:` 中存在；供应商协议或模型不匹配时由 CLI 侧在调用时报错，插件不在选择或应用阶段按协议拦截；若模型不可用，由 CLI 侧选择可用模型或在调用时传入 CLI 支持的模型参数，插件不保存模型设置。缺 CLI 先准备工具链；刚热载宿主代码则在无在跑 ADV 的维护窗口显式重载/重启，再检查并应用。
4. 若 `LOGIN_REQUIRED/未认证` 或 `CLAUDE_SPAWN_FAILED`：分别属于登录态 lane 的认证或可执行文件问题，不要当 API 路，也不要偷偷切到同品牌另一 lane。cc1 当前登录态未验证或找不到 `claude` 时，`claude_quota` 返回 unavailable／`LOGIN_REQUIRED` 属预期，不阻断其他路；cc1 侧栏仍固定显示额度条，刷新结果原子写入 `quota-claude-code.json`。
5. 应用成功后再调用原工具一次；仍失败则保留脱敏状态交给维护者，不循环轰炸。

### 验证与边界

- 2027-01-02 本地验证：`npm run check`、`git diff --check` 通过；`tests/visible-journal.test.mjs` 12/12、`tests/permissions.test.mjs` 2/2、非 `cli-updater` 的 node:test 五套件合计 78/78 通过；`node tests/run-tests.mjs` 46/47，唯一失败是既有配额测试把 `2026-12-31` 写死为“未到期周余量”的过期日期断言。`cli-updater` 本轮未重跑（本机杀毒/同步环境创建伪 `claude.exe` 时挂起，非断言失败）。离线回归覆盖六路显示投影、可见日志与脱敏、历史配色一致、额度解析/刷新/悬停、六路 cwd 与权限参数、物化配置漂移、legacy→v2 桥接、持久化失败可见性、取消/回收/迁移/更新器并发保护等；设置文件与插件目录扫描无真实凭据值。
- 权限实测（2027-01-02）：`codex1`／`codex2`（首轮与续聊）和 `agy1`／`agy2` 可读取工作区外测试文件，仅允许当前工作区写入并排除 `Temp/TMP`；工作区外写入与 `apply_patch` 越界被拒；`agy1` 终端沙箱拒绝工作区外写、`agy2` 命令被拒；`cc2` 可读工作区，桌面读取被自动拒绝且写入未落地；`cc1` 缺 `claude` 可执行文件，未实测。四路适配器改动需在无活动 ADV 的窗口重载/重启宿主后在线生效；`agy1/agy2` 配置规则即时生效。桌面测试文件未被修改。
- 随包技能为契约 **2026-12-30.5**（`assets/advisor-orchestrator-modes/` 随仓库分发；home 已装同名技能时让位），含六路工具、ADV／ORC 角色边界、子代理 ADV 仅临时替代且不得升格 ORC、CLI1 额度用完后优先切 CLI2、选模与写作分层、Gemini 写作审阅需用户显式要求、Claude 中文场景等规则；API 路按登记模型家族关键词过滤（协议不匹配由 CLI 报错）。
- 六路侧栏均已接入 `/display` 的 `lanes` 投影：legacy codex1/agy1 的持久化读写经 `lib/legacy-bridge.js` 使用 `sessions.v2.json` 的 `lanes.codex1/agy1`（不改迁移源 `sessions.json`），重启后恢复 native 映射与 journal 并继续原会话；`/display` 优先读取 v2 的 legacy lanes，修复 v2 存在时 legacy 页面空白与当前消息不显示的问题。v2 codex2/agy2/cc1/cc2 来自 `sessions.v2.json` 与运行时活动状态，失败/取消时也写入 lane 记录与错误行。cc1 真实登录余额未验，当前额度刷新写 unavailable／`LOGIN_REQUIRED`，只通过 NaN／不可用静态测试；Claude 额度默认未注入真实 `queryClaude`，真实官方查询未接入。设置页与六路侧栏通过渲染级契约测试，未做浏览器截图复验。
- 热载：修改 `lib/client.js` 后需确保客户端插件 HMR 接收器与 `pnpm run dev:web` 可用；修改宿主端/适配器文件需在无活动 ADV 的维护窗口显式重载/重启 DSH，不能假设保存即生效。


---

## 详细说明

以下章节描述当前 v3.1.1 六路实现；历史版本变更见 [CHANGELOG.md](CHANGELOG.md)。本插件与 OpenAI、Google、DeepSeek 官方无隶属关系；Codex、Antigravity、Claude 等名称仅用于说明兼容的外部产品。

## 随包技能：路径交接、收尾验收与协作分工（契约 2026-12-30.5；选模策略仅在操作员卷一）

- **角色与缩写**：Advisor（顾问，ADV）、Orchestrator（指挥，ORC）、Operator（操作员，OPE）、Chief Operator（首席操作员，cOPE）、Secretary Operator（秘书操作员，sOPE）、Normal Operator（普通操作员，nOPE）。cOPE 直接对接用户与 ADV／ORC；OPE 集群由 cOPE 与其子代理共同构成。
- **ADV 与 ORC**：ADV 不接管 cOPE 的用户接口，不直接对交付结果负责，但应尽交付质检与充分修订意见、方法之责。ORC 是临时升格的深度协作，可由 ADV 和 cOPE 在关键任务节点建议、须用户授权或直接要求时启用；ORC 接管用户接口与交付责任，亲自自备、取证、判断并生成最终回复。ADV 可建议切换模式但不能自行切换角色。
- **Pro／Flash 与操作分工**：Pro 是参数较多、成本较高的旗舰或次旗舰，Flash 是较少参数、低成本、较快的轻量快速型；按实际可用模型判断，不绑定具体型号。Pro cOPE 的重型操作任务优先交给专用常驻可续的 Flash sOPE；Flash cOPE 优先独立完成操作任务；ADV 建议、ORC 要求或 cOPE 判断适合并行时拉起多个 nOPE。
- **ORC 直接指挥集群**：ORC 可为 cOPE、sOPE、任一 nOPE 直接拟定提示词下达指令；对 sOPE／nOPE 的指令由 cOPE 原样转发，异常如实回报。cOPE 自有子代理消耗 ORC 自身额度，OPE 集群不占 ORC 额度。上述为技能指引；sOPE 的实际建立与可续寻址取决于运行环境真实能力，不能虚称。
- **文件材料按路径交接**：文档评审、源码审阅、数据检查等原本保存在文件中的材料，cOPE 为 ADV／ORC 提供定位到具体文件的本机路径及用途、范围与期望输出，不把正文、OCR 或转写文本贴入提示词；ADV／ORC 自行读取。路径不可达时改交可读或派生文件、提供其他本机访问方式，仍不退回回贴原文；用户本人原文保持原样。
- **每轮收尾验收**：凡本轮实际邀请 ADV 参与，不论其以 ADV 或 ORC 身份履职，均须在结束本轮前同时核验交付物与总体进度。未达 100% 时，ADV／ORC 必须给出本轮结束前仍可执行的事项，按贡献排序并说明做法、产出与复核方式；确无可行事项须说明原因。cOPE 先落实可执行增量、回传证据并请同一 ADV／ORC 确认，再生成最终用户回复；ORC模式由 ORC 本人验收后再发最终回复。
- 下列模型层级、任务型策略与写作任务路由只在操作员卷一：

- 共同指南与 Advisor／Orc 角色卷不携带选模层级或理由；策略只在 OPE 的 Operator 卷一中。层级原则：**Astra＝最高旗舰、Sol＝次旗舰、Luna＝轻量**，不是固定模型 ID。OPE 每次调用前按当时实际可用模型目录重新判定，取该层最新一代可用代表；插件默认和旧会话快照不替代当前选择。
- **任务型载荷**（ADV 独立取证、执行操作、跑测试、产出工件，或 ORC模式任务）：默认最新 Sol。ADV 轻任务可用 max；ORC 按难度用 high 或 medium；仅当前任务**重要且复杂**时允许 Astra＋max。
- **非任务型但要求关键智力贡献**：仍用最新 Astra＋max。
- **写作任务**：优先 Gemini 顾问（`antigravity_consult` 写作路由），因 Gemini 文风抗干扰能力和文字质量远高于其他模型；仅 Gemini 无可用额度或不可用时回退 ChatGPT 顾问并如实报告。写作分层按修改幅度：大纲／结构级 Astra＋max；一般审阅 Sol；具体段落表达、措辞检查与直接文字生成用 Luna，用于消弭 DSH 的措辞偏好。
- 纯机械 CLI 功能执行可用 Luna 轻量档；若要求独立判断质量、设计测试或修复方案，按实际载荷回到相应更高层。

## 功能总览

- **六路 Advisor**：`codex1`（官方 app-server 持久 JSON-RPC，保留原生线程并支持中途插话）、`codex2`（隔离 API1，`exec` 首轮与 `resume`）、`agy1`／`agy2`（官方 Antigravity `stream-json` print，同一 DSH 会话自动续聊原生会话）、`cc1`／`cc2`（官方登录／隔离 API3 的 Claude Code）；各路互不静默回退。
- **模型与写作路由**：`antigravity_consult` 默认 `advice` 使用当前高性能档 `gemini-4-hydrogen-xhigh`；`writing` 按需优先 `gemini-helium-xhigh`。Codex 可在首次咨询时选择 `model` 与 `reasoning_effort`，`fresh:true` 新建原生线程并替换该 DSH 会话的映射。具体型号以当前官方 CLI 可用列表为准。
- **会话隔离**：每个 DSH 会话拥有独立的逻辑线程映射、运行中 invocation、可见输出缓存、本地持久日志与许可开关；工具不能读取或控制其他 DSH 会话的 Advisor。
- **右侧只读 Advisor 终端**：原生右侧边栏标签，只作为本地会话日志的显示 UI，与 CLI 生命周期解耦；可在六个 CLI 只读视图间切换，从增量落盘的本地会话记录重建可见交互历史、运行阶段、工具进度与最终回复，允许轮询与落盘延迟；不输出隐藏推理，不冒充 OS PTY。
- **Advisor／Orchestrator 协作指南与四份角色卷**：`SKILL.md` 含共同共识、角色全称→缩写名词解释、ADV模式／ORC模式、合规 PTC banner 与四卷索引；附件严格四份（Operator／Advisor 各卷一常态、卷二仅 ORC模式按需）。
- **持久账户余量**：Codex／Antigravity 各两条进度条（5 小时、周），来自官方返回值，快照原子写盘并共享。自动后台刷新只在成功 CLI 回复实际进入 DSH 工具上下文时发生；失败、取消、池化 CLI 回收、宿主退出、侧边栏轮询都不刷新。`codex_quota`／`antigravity_quota` 是 agent 显式查询，可按需更新。额度探针的短命 PID 仍从 CLI 活跃指示灯排除。
- **网络与 CLI 状态按钮（仅显示，不是闸门）**：终端按钮栏按六个 CLI 页面分别在内存中保存状态，浏览器通过代理探测服务商（cli1 固定官方入口，cli2 通过同源 `/network-target` 读取当前所选供应商的脱敏 origin；`fetch` `no-cors` HEAD），不落盘；显示 `网络可用/不可用 · CLI未启动/已启动`，自检中灰色“正在自检”，网络不可用红框红字（无论 CLI 是否启动），可用但未启动蓝框蓝字，可用且已启动绿框绿字。触发时机：侧边栏打开／切到对应 CLI 页、CLI 状态变更、点击按钮、按钮状态缓存不可用。任何结果都不阻断或自动切换 CLI。旧的 `adv_ip_check` 仍保留为 agent 只读出口归属诊断工具，不再驱动该按钮。
- **Composer `Advisor CLI` 胶囊**：显示全局是否存在活跃的 Codex／Antigravity app、CLI Harness 或 Advisor 回合；同时可点击切换当前 DSH 会话是否允许使用 ADV，状态持久化并锁定对应工具。
- **主回合级 CLI 槽位**：每个 DSH 会话每 provider 唯一进程；同一主回合内复用、轮末空闲立即回收，忙碌延迟到空闲或超时强清；取消/错误传播给在途工作，回收无法确认时阻断下一代。回收不触发额度 CLI。
- **升格 OPE 待命闸门**：对升格会话，在 ORC 最终回复未取得/未转发、自有 Advisor 或原生后台任务/子代理未清时延迟自然收尾；事件驱动、不轮询，可与用户 steering/取消交互。
- **优雅退出协作**：只清点并回收本插件自有 CLI 进程树；桌面 Codex/Antigravity app 是用户入口，不登记、不报告、不终止。退出成功才调用宿主 appExit；无自有 CLI 时正常退出，清理失败或用户取消保留应用。

## 环境要求

| 组件 | 要求 |
| --- | --- |
| 操作系统 | 当前在 Windows 上实测；进程枚举与取消路径含 Windows 专属实现 |
| DSH | 实测 DSH `0.4.0-rc.2`；manifest 声明 `>=0.3.0-rc.4 <0.5.0-0` |
| Node.js | `>=22` |
| Codex | 已安装并登录的官方桌面 Codex；插件每次 spawn 动态选择 `%ProgramFiles%\WindowsApps\OpenAI.Codex_*\app\resources\codex.exe` 最高版本，默认配置目录 `~/.codex`；显式 `codexExecutable` 仅作高级覆盖 |
| Antigravity | 官方 `agy.exe`（默认 `%LOCALAPPDATA%/agy/bin/agy.exe`）及可用的官方账号 |
| 节点操作（可选） | Windows 上的 Clash Verge，仅在 agent 主动调用 `adv_clash_nodes`／`adv_clash_select` 时需要；控制器默认 `http://127.0.0.1:9097`，选择器默认 `🔰 选择节点`。没有节点策略、自动选择、重试、轮换或回退；不使用 Clash 也可完整运行全部 Advisor 与额度功能 |

CLI 的登录、计费、原生权限和账号配置由各自官方客户端管理；本插件不复制、也不读取其凭据文件。

## 安装与启用

本仓库是 DSH 本地插件源码（`private: true`，不发布到 npm）。克隆后，在目标 DSH profile 中通过对应 DSH 版本的插件安装流程以本地 `link:` 方式安装本目录，例如概念上：

```text
git clone https://github.com/anne43983959/dsh-advisor-orchestrator.git
# 在目标 DSH profile 中把插件依赖指向该本地目录，例如：
# "dsh-advisor-orchestrator": "link:<absolute-path-to-repository>"
```

具体追加依赖、安装与重载命令随 DSH 版本而变，请使用与你的 DSH 实例匹配的 `dsh plugin` 帮助或插件管理页。安装后，Host 半提供 Operator 工具与 HTTP 路由，客户端半在对话 Composer 和右侧边栏注册 UI。`cordis.patch.yml` 只声明插件 bundle，不内嵌个人配置。

## Operator 工具（19 个）

工具属于 DSH Operator；Advisor 输出仅作为外部建议，不等于用户授权，也不等于 DSH Operator 已执行。

### Codex

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `codex_consult` | `cli` 可选（`codex1`／`codex2`，默认 `codex1`）；`task_kind:'advice'`、`prompt` 必填；可选 `request_id`、`model`、`reasoning_effort`、`fresh` | 为当前 DSH 会话开始 Codex 咨询；`codex1` 走官方登录／app-server，`codex2` 走隔离 API1／`exec`。无映射线程则新建，已有则沿同一原生线程继续；`fresh:true` 在新线程成功启动后替换映射。返回 `invocation_id`。 |
| `codex_continue` | `cli` 可选（`codex1`／`codex2`，默认 `codex1`）；`prompt` 必填；可选 `request_id` | 沿用当前 DSH 会话对应 Codex 通道的原生线程继续下一轮。 |
| `codex_interject` | `invocation_id`、`prompt` 必填；可选 `request_id` | 通过官方 app-server `turn/steer` 把 Operator 文本注入当前运行中的 Codex 回合；仅支持当前 DSH 会话拥有的 Codex invocation。 |
| `codex_wait` | `invocation_id` 必填；可选 `timeout_ms`（0..120000，默认 30000） | 有界等待当前会话拥有的 invocation 结束或超时。 |
| `codex_get` | `invocation_id` | 非阻塞读取状态、最终可见回复与用量；跨会话返回 `INVOCATION_NOT_OWNED`。 |
| `codex_cancel` | `invocation_id` | 取消当前 DSH 会话拥有的运行中 Codex 回合。 |
| `codex_status` | `cli` 可选（`codex1`／`codex2`，默认 `codex1`） | 返回当前 DSH 会话对应 Codex 通道的逻辑线程、状态、当前 invocation 与终端生命周期摘要。 |
| `codex_history` | `cli` 可选（`codex1`／`codex2`，默认 `codex1`）；可选 `max_chars`（256..64000） | 读取当前会话对应 Codex 通道可见交互缓存尾部，不含隐藏推理。 |
| `codex_usage` | `cli` 可选（`codex1`／`codex2`，默认 `codex1`）；可选 `invocation_id` | 返回该 Codex invocation 的官方可见事件用量，或明确不可用；不伪造费用。 |

Codex `reasoning_effort` 取官方支持的档位：`none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。默认传输为 `app-server`；可显式回退到一次性 `exec --json` / `exec resume`，该回退不支持 `codex_interject`，会返回 `INTERJECTION_UNSUPPORTED`。

### Antigravity

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `antigravity_consult` | `cli` 可选（`agy1`／`agy2`，默认 `agy1`）；`prompt` 必填；可选 `task_kind:'advice'\|'writing'`、`request_id` | 使用对应 Antigravity CLI 在 `stream-json` print 模式完成一轮，增量写入专用终端并最终返回可见回复与官方 usage；同一 DSH 会话自动续聊对应原生会话。该通道当前不支持中途插话。 |

### Claude Code

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `claude_consult` | `cli` 必填（`cc1` 官方登录／`cc2` 隔离 API3）；`prompt` 必填；可选 `task_kind:'advice'\|'writing'`、`request_id` | 通过 Claude Code `--print --output-format stream-json` 运行；固定仅工作区读（`Read/Glob/Grep`，无写入与 Bash），两路不静默回退。 |

### 账户余量与网络共用工具

第三方建议工具 **`adv_model_fingerprint`** 经官方 Dubias `lmfpd --codex-cli --json` 与 `lm.ikale.io` 参考库获取模型指纹排名。默认低成本 `gpt-5.6-luna`、low、1 样本、1 轮、0 重试；它是额外独立 Codex `exec` 消耗真实额度，只用于 Codex，不采样 Antigravity。不经过 IP 或节点门控；返回清洗后的官方报告，不泄露原始样本。无有效计分时明确 `FINGERPRINT_UNSCORED`；仅作第三方旁证，不是通用智力测评或单独降智诊断。运行缓存位于 `$DSH_HOME/advisor-orchestrator/fingerprint-runtime`，可用 `DSH_ADVISOR_FPD_ENTRY` 覆盖，未安装返回 `FINGERPRINT_RUNTIME_MISSING`。

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `codex_quota` | 无 | 先实际刷新官方 Codex 余量并写盘，再返回 Codex 的 5 小时／周剩余百分比、重置时间与 plan；缺失窗口为 `null`。不发送模型 prompt。 |
| `antigravity_quota` | 无 | 先实际刷新官方 `agy usage --json` 余量并写盘，再返回 Antigravity 的对应窗口；当前部分档位只有周额度，5 小时为 `null`。 |
| `claude_quota` | 无 | 刷新并返回 `cc1` 官方 Claude Code 余量 provider；`cc2` 不查询。当前未验证登录时返回 unavailable／`LOGIN_REQUIRED`，不阻断其他路。 |
| `adv_lanes` | 无 | 只读返回六路公开运行状态、供应商关联、配置应用状态与在线状态，不启动 CLI。 |
| `adv_ip_check` | 无 | 手动只读观测实际外链归属，返回 `ok/country/isUS/services/available/source/checked_at/attributions`。三源至少两个成功且一致时 `ok:true`；`isUS` 仅表示地理归属美国，不是门控或颜色依据。`services.chatgpt`／`services.gemini` 按官方区域可用性分类；只有两者都不可用才在界面标红。绝不阻断或切节点。 |
| `adv_clash_nodes` | 无 | agent 主动读取配置的 Clash 选择器：返回当前节点与全部可选节点名。只读，不自动启动 CLI 或切换。 |
| `adv_clash_select` | `node:string` 必填 | agent 自主选择一个当前列出的节点名，调用本地 Clash API 后回读。任何列出节点都允许，无美国策略、无自动重试、轮换或回退；只做这一动作，是否切换由 agent 决定。 |

所有工具严格验证有限参数：未知键、控制字符、非法枚举、越界 ID／数字或非文本 prompt 都会被拒绝。共享能力使用 `adv_` 前缀，后端专属能力分别使用 `codex_`、`antigravity_`、`claude_` 前缀。旧 `codex_*` 无 `cli` 参数时默认 `codex1`，旧 `antigravity_consult` 无 `cli` 时默认 `agy1`；`claude_consult.cli` 必填。同一 DSH 会话同一时刻只允许一个运行中的 Advisor 回合；并发调用返回 `ADVISOR_BUSY`。

## UI 行为

### 右侧 Advisor 终端

- **只读回放、无 CLI 生命周期所有权**：右侧边栏从 `/display` 重建本地日志，打开／关闭／切换／卸载与定时器不会启动、保留、续期或终止 Advisor CLI。`/display` 现在附加六路 `lanes` 投影（状态、native ID、entries、transcript、running），v2 路只读 `sessions.v2.json` + 当前活动 invocation。唯一额外的自动面板轮询是专用 `/quota` 每 **10 秒**发一次只读 GET，直接读取磁盘保存的六路额度快照；不使用 `/display` 附带的 quota，自动轮询不发 POST、不触发 `QuotaMonitor.refresh`、额度 CLI、写盘或修改内存缓存。用户点击紧跟周额度的 `↻` 符号时显式 POST `{action:'refresh',reason:'manual-refresh'}`，强制刷新 Codex／Antigravity／Claude Code 三个 provider（不受保存的重置时间阻止），查询后原子写盘，按钮刷新中禁用旋转。若官方暂不可用（如 cc1 登录态未验证），将不可用状态、空窗口与 `resets_at:null` 如实写盘，不沿用旧成功值。
- **六页统一为 agy1 格式**：标题统一为 `<模型品牌> Advisor · <Harness名> <登录态/API>通道`，副标题为 `<模型品牌> Advisor · 本地会话回放 · 仅当前 DSH 会话`；每页固定两枚状态 pill（`状态=…` 与 `<模型品牌> Advisor 会话 ID=<id|null>`）；无当前 DSH 会话对应的 lane 记录时，终端区居中显示 `当前会话无对应 <Codex|Antigravity|Claude Code> 会话`。同日 lane 的 `1/2` 页面仅在标题（登录态／API）与额度条（仅 `codex1`／`agy1`／`cc1` 显示）上不同。
- 顶部下拉在六个只读视图间切换；停止按钮常驻，六路均可用并始终携带当前 `cli`：legacy codex1/agy1 按指定 lane 取消（不会把 agy1 的取消误用到 codex1），v2 路由 `MultiLaneRuntime.cancel` 按 `sessionId + cli` 精确取消当前会话拥有的运行中回合。空闲时保留按钮并淡化。成功态统一显示“已完成”，取消／失败分别显示“已取消”“失败”（终态从最后一条回复／错误／取消事件推导，失败不会被历史成功回复覆盖）；条目 tag 统一使用 Harness 名：`Codex·信息／思考／工具调用／正式回复／错误`、`AGY·…`、`CC·…`（Codex 短不缩写，Antigravity／Claude Code 用约定缩写）。
- CLI 的启动、空闲保留与终止完全由宿主工具回合和外部 Harness 决定，不随页面状态变化。运行期间可见事件按约 `120ms` 节流增量写入本地日志；页面每 `600ms` 读取已落盘记录，因此允许延迟，重开页面可回放已完成回合与已落盘的运行中输出。
- 状态栏只显示 CLI 空闲／运行中、完整 Advisor 会话 ID、回合状态与模型；不再显示临时运行、持久运行、租约数或回收状态。`停止本轮` 是用户显式取消当前回合的控制，不是页面生命周期钩子。
- 交互历史按顺序区分 Operator 输入、Advisor 咨询／续聊／插话、思考阶段、工具调用进度、最终回复、取消与错误；六路 entries 使用各自的 `codex-*`／`antigravity-*`／`claude-*` kind。任何 lane 在无法启动或调用失败／取消时至少落一条错误行（legacy codex1 为 `advisor-error`、legacy agy1 为 `antigravity-error`／`antigravity-warning`，v2 为 `codex-error`／`antigravity-error`／`claude-error`）并显示在终端日志中，避免失败时仍为空白页。`Codex·思考` 只显示阶段状态，永不显示隐藏推理正文。
- 终端为定高 flex 滚动区；首次载入或重开定位底部，在底部时跟随新输出，上滚阅读时不抢位置并显示「回到底部 ↓」。

### 余量进度条

- 每个 lane1 仅显示自身官方额度：codex1 显示 `余量 · Codex`，agy1 显示 `余量 · Antigravity`，cc1 显示 `余量 · Claude Code`；lane2 不显示额度条，以保持同一品牌 2 与 1 除标题和额度条外完全一致。
- `5 小时`与`周`各一条进度条；填充宽度等于剩余百分比，余量越多越满。Antigravity 缺失的 5 小时窗口显示空条与 `—`，底层保持 `null`。
- **余量行布局（2.1.1）**：整行为自然从左到右的内联流，不使用 flex 分栏、固定标签列或自动伸缩。标题、文字按固有宽度排列；5 小时与周进度条各为固定 **200px** 图形，中间插入 **32px** 透明定宽占位，标题后与刷新按钮前各 **12px** 透明占位；百分比紧跟条尾仅 3px，`↻` 紧跟周百分比。整行不换行，极端窄宽仅横向滚动。悬停任一进度条时按渲染当刻的 `Date.now()` 与磁盘持久化的 `resets_at` 计算一次预计倒计时，不设定时器动态刷新。精确到分钟并向上取整：有天数时写「预计 X天Y小时Z分后重置」，无天数时省略天写「预计 Y小时Z分后重置」，不足一小时写「预计 Z分后重置」；已到或超过重置时间显示「已到重置时间」，缺失或无效如实显示「重置时间未知」。**到期悬停是惰性强制刷新源**：仅当鼠标进入该进度条且当前 `Date.now()` 严格超过该窗口保存的 `resets_at` 时，本次悬停触发一次 `POST {action:'refresh',reason:'hover-refresh',provider:'codex'|'agy'|'claude-code'}`，只强制刷新所属 provider；同一次连续悬停不重复请求，移出后可重新开始；未超期、无 reset 或无效时间绝不请求。它不是用于阻止刷新的门控。
- 快照全局共享：唯一自动刷新时机是成功的 Codex／Antigravity CLI 回复实际返回进入 DSH 工具上下文时（每个 invocation 首次交付一次）；Antigravity 同步返回时即交付，Codex 在 `codex_wait`／`codex_get` 首次取得已成功且有非空最终输出的回复时交付。失败、取消、空输出、重复读取同一条回复、池化 CLI 回收和宿主退出均不自动刷新。`codex_quota`／`antigravity_quota` 是 agent 显式查询，同样受到期规则约束。侧边栏每 10 秒 GET `/quota` 只读磁盘快照，不刷新。**刷新范围**：回复交付自动刷新只处理回复对应 provider，Codex 回复刷新 Codex、Antigravity 回复刷新 Antigravity；手动 `↻` 强制刷新两个 provider；`codex_quota`／`antigravity_quota` 只强制刷新各自 provider。重置时间是周期窗口边界，只用于 UI 预计倒计时，不再作为回复或手动刷新的门槛；周期内已用百分比变化必须能及时更新。各入口仍只启动被允许的 provider，不连带拉起另一侧。新周期若尚无首条消息，官方可能尚未给出窗口；此时如实持久化 `unavailable`、百分比 `null`、`resets_at:null`，下次触发继续视为待更新，不展示上周期余额。Claude 额度仅 `cc1` 官方登录路使用：`ClaudeQuotaMonitor` 原子写 `quota-claude-code.json`（`version:1`、`revision`、`value`），把 `NaN`／`Infinity`／无效日期清洗为 `null`，默认未验证登录写 `unavailable/LOGIN_REQUIRED`；可注入 `queryClaude` 做官方查询，当前只做 NaN／不可用静态测试。`scripts/refresh-claude-quota.mjs --state <file>` 或 `npm run quota:claude -- --dsh-home <home>` 可独立刷新并落盘；`claude_quota` 工具同样触发刷新。

### 网络与 CLI 状态按钮（每页面隔离，状态不落盘）

- 位于终端控制栏「切换到…终端」按钮左侧；仅显示当前页面状态，不阻断 CLI、工具或额度。
- **按页面隔离**：六个 CLI 页面分别在当前侧栏组件内存中维护状态；不写 `localStorage`、不写磁盘、不跨页面共享缓存。
- **真实探测走浏览器代理**：
  - **cli1（官方登录态）固定服务商轻量资源入口**：`codex1`→`https://chatgpt.com/robots.txt`、`agy1`→`https://gemini.google.com/robots.txt`、`cc1`→`https://claude.ai/favicon.ico`。不直接探测网页根路径，因为根路径可能被 Cloudflare 403 或 `Cross-Origin-Resource-Policy: same-origin` 拦截，导致浏览器能打开但页面脚本 fetch 失败；上述资源已核对为 200 且无 CORP 或 `CORP: cross-origin`。
  - **cli2（自定义 API）读取当前所选供应商**：探测前请求同源 `GET /network-target?cli=codex2|agy2|cc2`，后端从当前选中供应商的 `baseURL` 只取 `URL.origin`（scheme＋host＋port，不含路径、查询串、用户名密码），未选供应商时返回 `null` 并按不可用处理；随后浏览器对该 origin 发起探测。
  - 浏览器端统一 `fetch(..., {method:'HEAD', mode:'no-cors', cache:'no-store', credentials:'omit'})`（带时间戳避开缓存，4 秒超时中止）；解析为可达即网络可用，网络错误／超时即不可用。请求由浏览器代理链路发出，不由宿主 Node 执行 ping；只表示对应服务商域名连通，不代表账号登录态或模型权限。
- **更新触发**：① 侧边栏打开或切换到对应 CLI 页面；② CLI 状态（当前 lane `running`）变更；③ 用户点击按钮；④ 当前页面按钮状态缓存缺失／不可用。点击按钮可在完成后重新自检。
- 格式固定为 `网络<可用/不可用> · CLI<未启动/已启动>`；CLI 状态取当前页面对应 lane 的 `running`。

| 状态 | 显示 |
| --- | --- |
| 正在自检（首次或刷新中） | 灰色、禁用；文字 `正在自检` |
| 网络不可用（无论 CLI 已启动或未启动） | **红框红字** `网络不可用 · CLI未启动` / `网络不可用 · CLI已启动` |
| 网络可用且 CLI 未启动 | **蓝框蓝字** `网络可用 · CLI未启动` |
| 网络可用且 CLI 已启动 | **绿框绿字** `网络可用 · CLI已启动` |

### Composer `Advisor CLI` 胶囊

胶囊动态注册到原生 `conversation.input.left` 列表槽，位于同槽的权限行小齿轮右侧。它同时表达两个独立维度：

1. **全局活跃颜色**：`Codex`／`Antigravity` 桌面 app、CLI Harness 进程（含空闲持久进程）或任意 DSH 会话的活跃 Advisor 回合，只要任一存在即显示**浅蓝底纹＋浅蓝字**；全部不存在显示**灰底＋白字**。插件自有的短命官方额度探针按已登记 PID 排除；真实 Codex／Agy 进程和真实 Advisor 回合仍计入，检测失败按活跃处理。
2. **当前会话许可边框**：默认允许本会话使用 ADV，显示与文字同色的 `1px` 实线边框；鼠标悬停气泡为「允许当前会话使用ADV」。点击后边框消失、`aria-pressed=false`，表示禁用当前会话；再次点击恢复。

胶囊显式设置 `height:32px; border-radius:16px; corner-shape:round`，圆角直径 `32px`＝高度，两端为标准半圆；这避免继承原生按钮的 `superellipse(1.5)` 导致两端偏方。

全局进程枚举只读 Windows `tasklist.exe /FO CSV /NH` 的 executable 镜像名，不读取命令行或窗口内容。识别的族包括 `codex.exe`（及 app/desktop/cli/ide/harness 命名变体）、`agy.exe`、`antigravity.exe`（及对应 CLI 变体）；明确排除 `codex-windows-sandbox-service`、`codex-code-mode-host`、`codex-command-runner`、helper、updater、DSH 自身及无关进程。插件内部的一次性额度查询子进程若镜像名匹配，也可能短暂点亮。

许可状态写入 `session-policy.json`，按每个 DSH 会话独立保存，默认 `true`。禁用会话的宿主工具入口立即拒绝该会话的 11 个 Advisor 工具：`codex_consult`、`claude_consult`、`codex_continue`、`codex_wait`、`codex_get`、`codex_cancel`、`codex_interject`、`codex_status`、`codex_history`、`codex_usage`、`antigravity_consult`，错误码 `ADV_DISABLED`。共享 `adv_*`、`codex_quota`、`antigravity_quota` 及其他会话不受影响。禁用不会自动终止此前已运行的回合；可通过终端停止按钮或控制 API 取消。

## OPE 对 ADV 降智的警觉

随包正式技能要求 Operator（OPE）不能无条件信任 ADV 输出，应持续警觉明显降智特征，包括反复忽略明确要求、已确认事实、工具证据或纠正，持续自相矛盾／循环空转，编造不存在的文件、工具或执行结果，以及同一任务输出质量断崖式退化。单次笔误、任务困难、合理分歧、额度或网络／工具故障、取消与截断不等同于降智。

一旦出现明显降智特征，OPE 应暂停继续调用该 ADV，不把可疑输出作为可靠结论执行、包装或冒充权威最终答复；除用户已有明确授权外，不静默切换到其他后端。OPE 必须如实告诉用户观察到哪些具体特征、判断依据与不确定性、受影响的后端／会话、哪些结果未验证、已经暂停的动作、仍有效的进展和剩余任务。该规则是技能层的质量行为约束，不是模型能力的自动检测或硬编码开关；是否恢复使用或调整持久会话许可由用户决定。

详情见随包技能[操作指南](assets/advisor-orchestrator-modes/SKILL.md)第 9 节、[Operator 卷一](assets/advisor-orchestrator-modes/references/operator-vol1-advisor.md)第 6 节与[Advisor 卷二](assets/advisor-orchestrator-modes/references/orchestrator.md)第 5 节；共同内容只在指南维护，四份附件仅作 Operator／Advisor 各自增量。

## 实际出口观测与 agent 自主节点控制

**没有 IP 门控。** Codex／Antigravity consult、continue、model fingerprint、额度查询与任何工具都不调用 Clash、不检查 IP、不自动切换节点。插件不提供 `NetworkGuard`、`adv_ensure_us_node`、rotate 或失败回退逻辑。

```text
CLI / 额度 / 指纹：直接运行，IP 结果不影响准入
网络与 CLI 状态按钮：浏览器代理探测网络 + 当前页 CLI 状态（每页隔离，仅显示，不阻断）
adv_ip_check（agent 工具）：显式只读观测实际外链归属，不用于侧栏按钮
         │
         ├─ 实测归属 + 官方区域可用性 ──▶ 仅显示：可用／单方不可用／双方不可用／暂不可判定
         │
Agent 需要改节点时（完全自愿）：
adv_clash_nodes ──▶ 查看当前 node 与 all
adv_clash_select({node}) ──▶ Clash API 选择这唯一节点 ──▶ 回读
（无策略检查、无自动选择、无轮换、无重试、无回退）
```

- `adv_ip_check` 并行读取 country.is／ipwho.is／ipinfo.io；至少两个成功归因且国家一致时返回实测国家及 `services.chatgpt`／`services.gemini`。归属只作展示，可被美国之外地区正常使用。
- 官方区域名单是 2026-12-24 的静态快照：ChatGPT 不支持 `BY,CN,CU,IR,KP,RU,SY,VE`；Gemini 网页应用不普遍支持 `AF,BY,CN,CU,IR,KP,RU,SY`（中国大陆仅 Workspace）。只有两者都不可用（交集 `BY,CN,CU,IR,KP,RU,SY`）标红；单方不可用仅文字注明，不标红。名单可能随服务方政策变化，届时更新静态快照。`isUS` 仍表示地理美国，但没有门控意义。
- `adv_clash_nodes` 与 `adv_clash_select` 是面向 Operator agent 的工具，不受会话 ADV 许可开关限制（与 `adv_ip_check`、额度查询同级）。列出哪些节点由 Clash 决定；插件没有美国名称规则，允许 agent 自主选择任何返回的节点，只做一次明确切换并回读，不保证该选择对某服务可用。
- Clash 只在显式调用上述节点工具时接触；控制器不可用不影响 Advisor、指纹或额度查询。secret 只在请求时读入内存，不写盘、不入日志、不返回给调用方。

| 环境变量 | 默认值／用途 |
| --- | --- |
| `DSH_ADVISOR_CLASH_API` | `http://127.0.0.1:9097` |
| `DSH_ADVISOR_CLASH_GROUP` | `🔰 选择节点` |
| `DSH_ADVISOR_CLASH_DIR` | `%APPDATA%/io.github.clash-verge-rev.clash-verge-rev`，读取其中运行时 YAML 的 `secret` |
| `DSH_ADVISOR_CLASH_SECRET` | 可选，直接提供控制器 API secret；优先于读取文件 |

## 持久化与数据边界

状态目录默认 `$DSH_HOME/advisor-orchestrator`；未设置 `DSH_HOME` 时为 `~/.dsh/advisor-orchestrator`。`createRuntime({stateDir})`／`apply(ctx,{stateDir})` 可覆盖，测试可使用临时目录或 `null`。

| 文件 | 内容 | 写入方式 |
| --- | --- | --- |
| `sessions.json` | v1 迁移源（迁移校验后冻结，不写入新历史）；legacy service 通过 `lib/legacy-bridge.js` 的 v2 存储适配层读写 `sessions.v2.json` 的 `lanes.codex1/agy1`（重载后恢复 native 映射） | 迁移源只读；读写桥接至 v2 |
| `sessions.v2.json` | v2 六路会话表：每 DSH 会话的 lane 原生 ID、状态、可见 entries、transcript、promptVersion/promptMode 与用量；legacy codex1/agy1 由 bridge 读写 | 原子写盘；写前先落 `sessions.v2.pending.json` 提交记录，写后同步 marker targetSha256；加载可恢复中断提交 |
| `quota.json` | 最近一次 Codex／Antigravity 官方余量快照、获取时间、递增 revision | 原子写盘；重启可读 |
| `quota-claude-code.json` | 最近一次 cc1 官方 Claude Code 余量快照（`version:1`、`revision`、`value`）；未验证登录时为 `unavailable/LOGIN_REQUIRED`，数值清洗 `NaN`→`null` | 原子写盘；重启可读；GET 只读磁盘 |
| `session-policy.json` | 每个 DSH 会话的 `allowAdv` 布尔值及更新时间；缺省允许 | 读取最新磁盘、合并单会话后原子替换 |

不保存：DSH 凭据、Codex／Antigravity 登录凭据、Clash secret、公网 IP、隐藏 reasoning 正文，也不持久化旧兼容视图租约或可恢复的子进程句柄；侧栏网络／CLI 状态按钮仅保存在当前浏览器页面内存，不写盘、不写 localStorage；单机显示的运行中标记由宿主按节流日志写入，重启时自动归零。可见回复和工具输出会进入本地 `sessions.json`，请像保护普通会话记录一样保护状态目录。插件不使用遥测或第三方统计服务。

## Host HTTP 路由

全部注册在 DSH `connection.fetch` 原有认证／来源边界下，路径前缀 `/api/dsh-advisor-orchestrator`：

| 方法与路径 | 用途 |
| --- | --- |
| `GET /display[?sessionId=…]` | **侧边栏唯一数据源**：只读本地持久会话日志重建显示快照，附加六路 `lanes` 投影（status／native_id／entries／transcript／running／quota_key）与 `session_cwd`，并附带缓存余量；不接触 CLI 句柄、租约、实时 invocation 或刷新任务 |
| `GET /control[?sessionId=…]` | 兼容诊断接口：返回宿主内存状态与旧视图租约摘要；不返回隐藏推理或凭据，侧边栏不使用 |
| `POST /control` | `{action:'cancel-current',sessionId}` 是侧边栏唯一显式控制（停止本轮）；v2 lane 可带 `cli: codex2|agy2|cc1|cc2`，仅取消该会话当前拥有的运行中 invocation；旧 `acquire`/`heartbeat`/`release` 仅为兼容保留，不再由客户端调用，也不控制 CLI 生命周期 |
| `GET /quota` | 直接读取磁盘保存的余量快照并合并 `providers['claude-code']`；不触发刷新，不启动 CLI，不改内存或磁盘；无快照时返回 unavailable |
| `POST /quota {action:'refresh',reason:'manual-refresh'}` | 仅供点击刷新符号；强制查询 Codex／Antigravity／Claude Code 三个 provider 并写盘后返回新快照（Claude 刷新结果附 `claude_refreshed:true`）。另接受 `{action:'refresh',reason:'hover-refresh',provider:'codex'|'agy'|'claude-code'}`，仅由客户端到期悬停触发、每次悬停一次、只强制该 provider。自动轮询、`sidebar-poll`、无 provider 或非法 provider 的 hover 均返回 400 |
| `GET /ip-check` | 实际外链出口归属检测（成功 10 秒／失败 3 秒缓存），仅供 `adv_ip_check` 诊断工具；侧栏网络／CLI 状态按钮不走此路由 |
| `POST /ip-check {action:'refresh'}` | 绕过缓存强制检测，仅供 `adv_ip_check` 工具显式查询；侧栏按钮不走此路由 |
| `GET /network-target?cli=codex2|agy2|cc2` | 返回当前所选供应商 `baseURL` 的脱敏 origin（仅 scheme＋host＋port，不含路径／查询／凭据），供浏览器网络按钮通过代理探测实际供应商；未选供应商时 `target:null`；不返回模型、完整 URL 或密钥 |
| `GET /activity?sessionId=…` | 返回全局 app／CLI Harness／Advisor 活跃状态、计数细目及当前会话 `allowAdv`；无 `sessionId` 时不带会话许可 |
| `GET /session-policy?sessionId=…` | 读取指定 DSH 会话的持久许可 |
| `POST /session-policy {sessionId,allowAdv:boolean}` | 保存指定 DSH 会话许可；客户端胶囊点击使用 |

这些是插件自有 UI 使用的本机同源接口，不是跨用户公共 API；没有额外多租户 ACL。

## 代码结构

| 文件 | 职责 |
| --- | --- |
| `lib/index.js` | Host 入口：19 个工具注册、参数校验后调度、工具锁、HTTP 路由、运行时组装 |
| `lib/advisor-service.js` | 每 DSH 会话逻辑状态、typed journal、增量落盘与磁盘显示投影、Codex／Antigravity 回合、取消；CLI 生命周期不依赖侧边栏 |
| `lib/codex-appserver-adapter.js` | 默认 Codex 官方 app-server JSON-RPC、原生线程、`turn/steer`、取消、事件翻译与隐藏推理隔离 |
| `lib/codex-adapter.js` | 显式回退的官方 Codex `exec --json`／`exec resume` 适配器 |
| `lib/antigravity-adapter.js` | 官方 Antigravity CLI `stream-json` 适配器；模型／写作路由与增量解析 |
| `lib/contract.js` | 有限工具接口与入参验证 |
| `lib/state-store.js` | 原子 JSON 会话存储 |
| `lib/terminal-leases.js` | 旧版 `/control` 视图租约状态机，仅为兼容保留；侧边栏、显示接口与 CLI 生命周期均不使用 |
| `lib/quota.js` | 官方余量解析、显式/交付触发刷新、持久化快照与纯磁盘 GET 读取 |
| `lib/claude-quota.js` | cc1 官方登录额度监控：清洗 NaN／无效值、原子持久化 `quota-claude-code.json`、纯磁盘读取 |
| `lib/display-lanes.js` | 六路侧栏只读投影（legacy codex1/agy1 优先读 v2 桥接 lane，缺失时回退 legacy snapshot；v2 codex2/agy2/cc1/cc2） |
| `lib/legacy-bridge.js` | 将 legacy service 的 codex1/agy1 journal 写入桥接到 `sessions.v2.json`，不改迁移源 `sessions.json` |
| `scripts/refresh-claude-quota.mjs` | 独立刷新 cc1 额度并写盘（`--state`／`--dsh-home`／`DSH_HOME`） |
| `lib/ip-check.js` | 多源实际外链 IP 归属、Google／Gstatic 连通性、共识判定与缓存 |
| `lib/clash-control.js` | 仅供 agent 显式调用的 Clash 选择器读取与单次选择；无策略、无自动切换 |
| `lib/harness-activity.js` | Windows 进程镜像识别、全局活跃并集、失败关闭与状态缓存 |
| `lib/session-policy.js` | 每 DSH 会话许可的原子磁盘存储 |
| `lib/skill.js`／`assets/advisor-orchestrator-modes/` | 随包提供的 `advisor-orchestrator-modes` 技能与附件回退；home 已装同名技能时让位 |
| `lib/client.js` | Composer `Advisor CLI` 胶囊、右侧 Advisor 终端组件、槽注册与内联 CSS |
| `tests/` | Node 测试运行器、多组离线 mock 与 opt-in 真实集成脚本 |

## 配置

`apply(ctx, config)`／`createRuntime(config)` 及适配器配置（均为可选）：

| 配置／环境变量 | 说明 |
| --- | --- |
| `codex.transport`／`DSH_ADVISOR_CODEX_TRANSPORT` | `app-server`（默认）或 `exec` |
| `codex.codexExecutable`／`codex.command` | 官方 Codex CLI 路径或命令；默认在 Windows 用户本地安装的 bundled `codex.exe` 中查找 |
| `codex.codexHome`／`DSH_ADVISOR_CODEX_HOME` | Codex 自己的配置目录，默认 `~/.codex`；插件不读取其中凭据 |
| `codex.sandbox` | Codex 原生权限模式：`read-only`、`workspace-write`（默认）、`danger-full-access`；默认 `workspace-write` 在插件内固定为严格工作区写（`codex2` 走 MXC 并排除 `Temp/TMP`，`codex1` 以 `approvalPolicy=never` 并排除 `Temp/TMP`） |
| `codex.model`／`DSH_ADVISOR_CODEX_MODEL`、`codex.reasoningEffort`／`DSH_ADVISOR_CODEX_EFFORT` | 默认模型与思考档；未指定模型时用官方 CLI 默认，适配器默认请求 `xhigh` |
| `codex.cwd`、`codex.env`、`codex.baseArgs` | 可选工作目录、附加环境与附加参数；通常不需要，Advisor cwd 默认取调用 DSH 会话的真实工作区 |
| `antigravity.command`、`antigravity.antigravityExecutable` | 官方 Antigravity CLI 路径；Windows 默认 `%LOCALAPPDATA%/agy/bin/agy.exe` |
| `antigravity.model`／`DSH_ADVISOR_ANTIGRAVITY_MODEL` | 默认 `gemini-4-hydrogen-xhigh`（advice） |
| `antigravity.writingModel`／`DSH_ADVISOR_ANTIGRAVITY_WRITING_MODEL` | 默认 `gemini-helium-xhigh`（writing） |
| `antigravity.cwd`、`antigravity.env`、`antigravity.baseArgs` | 可选覆盖，通常保持默认 |
| `leaseTtlMs` | 旧版 `/control` 兼容租约 TTL；新版侧边栏不发送租约或心跳，此配置不参与 CLI 生命周期 |
| `maxTranscriptChars`、`maxSnapshotChars` | 可见历史缓存与界面快照上限 |
| `stateDir`、`quotaStateFile`、`policyFile` | 状态、余量快照、会话策略落点覆盖，主要用于部署或测试 |

仓库内 `cordis.patch.yml` 不包含账号、代理地址、控制器 secret 或机器绝对路径。

## 验证

```bash
npm run check       # 所有 lib 与测试脚本的 Node 语法检查
npm test            # Node 内置测试运行器（包含 cli-updater 套件；本机受杀毒/同步环境影响时可能挂起，可单独运行下列子集）
node --test tests/av-multilane.test.mjs tests/lifecycle-slots.test.mjs tests/ope-standby-gate.test.mjs tests/lifecycle-hardening.test.mjs tests/visible-journal.test.mjs tests/permissions.test.mjs
node tests/run-tests.mjs
```

2027-01-02 实测：`npm run check`、`git diff --check` 通过；`tests/visible-journal.test.mjs` 12/12、`tests/permissions.test.mjs` 2/2、非 `cli-updater` node:test 五套件 78/78 通过；legacy `tests/run-tests.mjs` 46/47，唯一失败是既有配额测试固定日期 `2026-12-31` 过期。`cli-updater` 套件本轮未重跑（本机杀毒/同步环境创建伪 `claude.exe` 时挂起，非断言失败）。

离线回归覆盖：六路可见日志与脱敏、历史配色一致、Codex／Claude 权限参数、有限参数／未知键／控制字符拒绝、Role／语言策略、模型档位与线程映射、隐藏 reasoning 隔离、typed journal 持久化、多会话隔离、取消停止续聊、余量解析、持久化、仅对应provider回复交付强制刷新该provider、手动↻强制刷新双侧、未到期另一侧不被回复连带启动、逐provider并发隔离、失败取消重复读取回收均不刷新、侧栏每10秒只读磁盘 GET 且 display 不覆盖额度、自动轮询不发 POST、点击↻立即强制更新并写盘、自然内联流固定200px进度条/透明定宽分隔/悬停预计倒计时、工具19项（含 claude_consult／claude_quota／adv_lanes）与仅 agent 显式 Clash 操作、自由选非美国节点、无策略重试回退、实际外链多源归属、ChatGPT／Gemini 地区分类、单方不可用不红、双方不可用才红、失败灰色不阻断、指南同源注入与四份角色卷、额度探针PID排除、权限与会话隔离、客户端文案。

`tests/live-*.mjs` 为 opt-in 真实 CLI 测试，会消耗真实账号额度并访问外部 Harness，不属于 `npm test`。运行前自行审查参数与隔离工作区；插件不会替你选择或校验节点。

## 已知限制

- `cc1` 官方登录路当前缺可启动的 `claude` 可执行文件（`CLAUDE_SPAWN_FAILED`），额度查询可能为 `unavailable`／`LOGIN_REQUIRED`；`cc2` 固定为仅工作区读，且 Claude 工具被拒时模型文字仍可能假称成功，应以实际文件系统结果为准。
- `codex2` 的严格 `workspace-write` 依赖同批沙箱伴随程序与 Windows MXC 可用；更新器只替换 `codex.exe`，CLI 更新后需重新同步伴随程序。`codex1/codex2/cc1/cc2` 的适配器修改需在无活动 ADV 的维护窗口重载/重启 DSH 后才在线生效。
- `agy1/agy2` 权限规则由各自 CLI 的 `config/config.json` 与 `antigravity-cli/settings.json` 承载，插件不会每次重写；当前磁盘只读规则覆盖本机固定盘 `C:`、`D:`、`N:`，新增盘符需补对应 `read_file(<drive>:\)`。清理或重建对应 home 后需重新应用。
- Windows 为主要实测平台；进程活跃检测与进程树取消依赖 Windows 工具。其他系统未作为公开支持目标；在其他系统上进程检测按不确定处理（偏亮），不使用 Clash 控制器的功能全部正常工作；只有 agent 主动调用节点工具时需要控制器可访问。
- Clash 集成按 Clash Verge 默认运行时布局实现，组名与 API 位置可覆盖；控制器 secret 来源或控制 API 不同的其他 Clash 客户端尚未验证。
- Antigravity 通道是每轮官方 `agy --print` 的一次性进程，当前无中途 steer；超时或取消会终止本插件拥有的子进程。
- Codex app-server 的普通最终文本在 `item/completed` 时落为正式回复，不是逐 token 打字机；工具开始／完成和可见输出会及时进入只读终端。
- 本插件是单用户本地集成，不提供多用户路由 ACL、远程生命周期协调或长期海量 transcript 压缩策略。侧边栏回放允许延迟，不保证逐 token 实时显示；显示状态来自最后一次节流落盘。
- 模型可用性与额度属于官方账号与外部 CLI；插件按官方返回值显示，缺失为 `null`，查询失败为不可用，不估算、不伪造。

## 许可

MIT。详见 [LICENSE](LICENSE)。
