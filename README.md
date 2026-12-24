# dsh-advisor-orchestrator

DeepSeek Harness（DSH）插件：把 **Codex** 与 **Antigravity** 作为可续聊的外部 Advisor，接入当前 DSH 会话，并提供只读专用终端、账户余量、实际外链出口保护（需要切换时操作 Clash）与会话级许可控制。

> 当前正式版本：`1.0.0`（Windows 优先的完整可用发布；已完成离线回归、真实外链与额度探针验证，并由用户确认发布）。适配 DSH `>=0.3.0-rc.4 <0.4.0-0`、Node.js `>=22`。
> 本插件与 OpenAI、Google、DeepSeek 官方无隶属关系；Codex、Antigravity 等名称仅用于说明兼容的外部产品。

## 功能总览

- **双后端 Advisor**：Codex 使用官方 app-server 持久 JSON-RPC 会话，保留原生线程并支持中途插话；Antigravity 使用官方 `agy` CLI 的 `stream-json` 通道，同一 DSH 会话自动续聊同一 Antigravity 会话。
- **模型与写作路由**：`antigravity_consult` 默认 `advice` 使用当前高性能档 `gemini-4-hydrogen-xhigh`；`writing` 按需优先 `gemini-helium-xhigh`。Codex 可在首次咨询时选择 `model` 与 `reasoning_effort`，`fresh:true` 新建原生线程并替换该 DSH 会话的映射。具体型号以当前官方 CLI 可用列表为准。
- **会话隔离**：每个 DSH 会话拥有独立的逻辑线程映射、运行中 invocation、可见输出缓存、本地持久日志与许可开关；工具不能读取或控制其他 DSH 会话的 Advisor。
- **右侧只读 Advisor 终端**：原生右侧边栏标签，只作为本地会话日志的显示 UI，与 CLI 生命周期解耦；可切换 Codex／Antigravity 视图，从增量落盘的本地会话记录重建可见交互历史、运行阶段、工具进度与最终回复，允许轮询与落盘延迟；不输出隐藏推理，不冒充 OS PTY。
- **Advisor／Orchestrator 协作指南与四份角色卷（1.0.0）**：`SKILL.md` 第 1 章同时是名词解释，先定义 Operator（缩写 OPE）、Advisor（缩写 ADV）、Orchestrator（缩写 ORC）与 DeepSeek Harness（DSH），正文之后统一用缩写；所有标题保持角色全称。协作模式只写 **ADV模式**（OPE 自己分析、执行、写最终回复，ADV 给建议）或 **ORC模式**（用户要求或同意后临时升格，ADV 成为 ORC，直接分析原文并亲写最终回复，OPE 透明转发与回执）。宿主首轮／新线程／模式切换／契约升级自动注入共同指南加当前模式 ADV 卷；续聊仅带 `模式=ADV模式`／`模式=ORC模式` 短前缀与增量，不重发规则或历史。附件严格四份：Operator／Advisor 各卷一常态、卷二仅 ORC模式按需。
- **持久账户余量**：Codex／Antigravity 各两条进度条（5 小时、周），填充宽度＝官方剩余百分比；余量快照原子写盘并由所有实例共享。侧边栏打开即强制刷新、此后每 30 秒再次强制刷新；宿主另在 Advisor 回合结束与池化 CLI 确认回收后刷新。这些官方额度查询会短时启动 `codex`／`agy` 子进程，但宿主按 PID 把它们排除在 Advisor CLI 活跃计数与指示灯之外，不把插件自己的探针误报为真实 CLI。
- **出口自检与安全切点**：终端按钮栏提供可点击 IP 自检徽标。判定只信当前真实外链观测：三个独立外部 IP 归属服务须至少两个成功且国家一致，并至少一个 Google／Gstatic `generate_204` 连通；不把 Clash 节点名称、分组或选中项当作美国证据。只有外链不满足美国或显式轮换时才调用 Clash 切换，逐节点实测归属，失败关闭。
- **Composer `Advisor CLI` 胶囊**：显示全局是否存在活跃的 Codex／Antigravity app、CLI Harness 或 Advisor 回合；同时可点击切换当前 DSH 会话是否允许使用 ADV，状态持久化并锁定对应工具。
- **主回合级 CLI 槽位（1.0.0）**：每个 DSH 会话每 provider 唯一进程；同一主回合内复用、轮末空闲立即回收，忙碌延迟到空闲或超时强清；取消/错误传播给在途工作，回收无法确认时阻断下一代。每次确认回收成功后强制刷新一次官方余量；宿主退出清理不触发额度 CLI。
- **升格 OPE 待命闸门（1.0.0）**：对升格会话，在 ORC 最终回复未取得/未转发、自有 Advisor 或原生后台任务/子代理未清时延迟自然收尾；事件驱动、不轮询，可与用户 steering/取消交互。无法撤回已提前显示的终结文本，只能保持回合并追加纠正提示。
- **优雅退出协作（1.0.0）**：只清点并回收本插件自有 CLI 进程树；桌面 Codex/Antigravity app 是用户入口，不登记、不报告、不终止。退出成功才调用宿主 appExit；无自有 CLI 时正常退出，清理失败或用户取消保留应用。

## 环境要求

| 组件 | 要求 |
| --- | --- |
| 操作系统 | 当前在 Windows 上实测；进程枚举与取消路径含 Windows 专属实现 |
| DSH | `0.3.0-rc.4` 系列，manifest 声明 `>=0.3.0-rc.4 <0.4.0-0` |
| Node.js | `>=22` |
| Codex | 已安装并登录的官方桌面 Codex；插件每次 spawn 动态选择 `%ProgramFiles%\WindowsApps\OpenAI.Codex_*\app\resources\codex.exe` 最高版本，默认配置目录 `~/.codex`；显式 `codexExecutable` 仅作高级覆盖 |
| Antigravity | 官方 `agy.exe`（默认 `%LOCALAPPDATA%/agy/bin/agy.exe`）及可用的官方账号 |
| 网络保护 | Windows 上运行中的 Clash Verge，控制器默认 `http://127.0.0.1:9097`，选择器默认 `🔰 选择节点`，只要控制器与选择器中存在可切换候选；节点名称只用于优先排序，不作为美国证据 |

CLI 的登录、计费、原生权限和账号配置由各自官方客户端管理；本插件不复制、也不读取其凭据文件。

## 安装与启用

本仓库是 DSH 本地插件源码（`private: true`，不发布到 npm）。克隆后，在目标 DSH profile 中通过对应 DSH 版本的插件安装流程以本地 `link:` 方式安装本目录，例如概念上：

```text
git clone https://github.com/anne43983959/dsh-advisor-orchestrator.git
# 在目标 DSH profile 中把插件依赖指向该本地目录，例如：
# "dsh-advisor-orchestrator": "link:<absolute-path-to-repository>"
```

具体追加依赖、安装与重载命令随 DSH 版本而变，请使用与你的 DSH 实例匹配的 `dsh plugin` 帮助或插件管理页。安装后，Host 半提供 Operator 工具与 HTTP 路由，客户端半在对话 Composer 和右侧边栏注册 UI。`cordis.patch.yml` 只声明插件 bundle，不内嵌个人配置。

## Operator 工具（15 个）

工具属于 DSH Operator；Advisor 输出仅作为外部建议，不等于用户授权，也不等于 DSH Operator 已执行。

### Codex

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `codex_consult` | `task_kind:'advice'`、`prompt` 必填；可选 `request_id`、`model`、`reasoning_effort`、`fresh` | 为当前 DSH 会话开始 Codex 咨询；无映射线程则新建，已有则沿同一原生线程继续。`fresh:true` 在新线程成功启动后替换该 DSH 会话的映射。返回 `invocation_id`。 |
| `codex_continue` | `prompt` 必填；可选 `request_id` | 沿用当前 DSH 会话的 Codex 原生线程继续下一轮。等待本轮结束后再发下一轮时用它。 |
| `codex_interject` | `invocation_id`、`prompt` 必填；可选 `request_id` | 通过官方 app-server `turn/steer` 把 Operator 文本注入当前运行中的 Codex 回合；仅支持当前 DSH 会话拥有的 Codex invocation。 |
| `codex_wait` | `invocation_id` 必填；可选 `timeout_ms`（0..120000，默认 30000） | 有界等待当前会话拥有的 invocation 结束或超时。 |
| `codex_get` | `invocation_id` | 非阻塞读取状态、最终可见回复与用量；跨会话返回 `INVOCATION_NOT_OWNED`。 |
| `codex_cancel` | `invocation_id` | 取消当前 DSH 会话拥有的运行中 Codex 回合。 |
| `codex_status` | 无 | 返回当前 DSH 会话的逻辑线程、状态、当前 invocation 与终端生命周期摘要。 |
| `codex_history` | 可选 `max_chars`（256..64000） | 读取当前会话可见交互缓存尾部，不含隐藏推理。 |
| `codex_usage` | 可选 `invocation_id` | 返回该 invocation 的官方可见事件用量，或明确不可用；不伪造费用。 |

Codex `reasoning_effort` 取官方支持的档位：`none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。默认传输为 `app-server`；可显式回退到一次性 `exec --json` / `exec resume`，该回退不支持 `codex_interject`，会返回 `INTERJECTION_UNSUPPORTED`。

### Antigravity

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `antigravity_consult` | `prompt` 必填；可选 `task_kind:'advice'\|'writing'`、`request_id` | 使用已安装官方 `agy` 在 `stream-json` print 模式完成一轮，增量写入专用终端并最终返回可见回复与官方 usage；同一 DSH 会话自动续聊同一 Antigravity 会话。该通道当前不支持中途插话。 |

### 账户余量与网络共用工具

第三方建议工具 **`adv_model_fingerprint`** 经官方 Dubias `lmfpd --codex-cli --json` 与 `lm.ikale.io` 参考库获取模型指纹排名。默认低成本 `gpt-5.6-luna`、low、1 样本、1 轮、0 重试；它是额外独立 Codex `exec` 消耗真实额度，只用于 Codex，不采样 Antigravity。先过美国节点前置；返回清洗后的官方报告，不泄露原始样本。无有效计分时明确 `FINGERPRINT_UNSCORED`；仅作第三方旁证，不是通用智力测评或单独降智诊断。运行缓存位于 `$DSH_HOME/advisor-orchestrator/fingerprint-runtime`，可用 `DSH_ADVISOR_FPD_ENTRY` 覆盖，未安装返回 `FINGERPRINT_RUNTIME_MISSING`。

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `codex_quota` | 无 | 先实际刷新官方 Codex 余量并写盘，再返回 Codex 的 5 小时／周剩余百分比、重置时间与 plan；缺失窗口为 `null`。不发送模型 prompt。 |
| `antigravity_quota` | 无 | 先实际刷新官方 `agy usage --json` 余量并写盘，再返回 Antigravity 的对应窗口；当前部分档位只有周额度，5 小时为 `null`。 |
| `adv_ip_check` | 无 | 每次强制观测实际外链出口，返回 `ok/country/isUS/source/checked_at` 以及各 `attributions`、`external_probes`。至少两个独立来源一致且外链连通才 `ok:true`；`isUS:true` 还要求共识国家为 `US`。只读，不切节点。 |
| `adv_ensure_us_node` | 可选 `rotate:boolean` | 调起外部 CLI 前的强制闸门：先看实际外链归属，已是 US 且不轮换就直接通过，不依赖 Clash 名称或控制器可用性；非 US 或 `rotate:true` 时才调用 Clash，按“名称疑似美国优先、其余节点随后”的次序逐个切换并重新实测，只有实际 US 才通过，失败关闭。 |

所有工具严格验证有限参数：未知键、控制字符、非法枚举、越界 ID／数字或非文本 prompt 都会被拒绝。共享能力使用 `adv_` 前缀，后端专属能力分别使用 `codex_`、`antigravity_` 前缀。同一 DSH 会话同一时刻只允许一个运行中的 Advisor 回合；并发调用返回 `ADVISOR_BUSY`。

## UI 行为

### 右侧 Advisor 终端

- **只读回放、无 CLI 生命周期所有权**：右侧边栏标签轮询只读的 `/display` 接口从本地持久会话日志重建画面；打开、关闭、切换标签、浏览器卸载或页面定时器不会启动、保留、续期或终止任何 Advisor CLI，也不发送租约或心跳。唯一的额外动作是账户余量显示：挂载时及此后每 30 秒 `POST /quota {action:'refresh',reason:'sidebar-poll'}` 强制查询官方额度并更新前端，GET `/display` 附带的旧缓存不会覆盖刚取得的新快照。
- 顶部按钮在 Codex／Antigravity 两个只读视图间切换；停止按钮常驻，仅当前视图对应后端有运行中的 Advisor 回合时可用。空闲时保留按钮并淡化。
- CLI 的启动、空闲保留与终止完全由宿主工具回合和外部 Harness 决定，不随页面状态变化。运行期间可见事件按约 `120ms` 节流增量写入本地日志；页面每 `600ms` 读取已落盘记录，因此允许延迟，重开页面可回放已完成回合与已落盘的运行中输出。
- 状态栏只显示 CLI 空闲／运行中、完整 Advisor 会话 ID、回合状态与模型；不再显示临时运行、持久运行、租约数或回收状态。`停止本轮` 是用户显式取消当前回合的控制，不是页面生命周期钩子。
- 交互历史按顺序区分 Operator 输入、Advisor 咨询／续聊／插话、思考阶段、工具调用进度、最终回复、取消与错误。`Codex·思考` 只显示阶段状态，永不显示隐藏推理正文。
- 终端为定高 flex 滚动区；首次载入或重开定位底部，在底部时跟随新输出，上滚阅读时不抢位置并显示「回到底部 ↓」。

### 余量进度条

- 每条只显示当前终端视图对应的 CLI：Codex 视图显示 Codex，Antigravity 视图显示 Antigravity。
- `5 小时`与`周`各一条进度条；填充宽度等于剩余百分比，余量越多越满。Antigravity 缺失的 5 小时窗口显示空条与 `—`，底层保持 `null`。
- 快照全局共享：侧边栏挂载即强制刷新并在每 30 秒定时强制刷新，结果直接更新两条进度条；宿主在每个 Advisor 回合结束以及池化 CLI 在主回合末确认回收后各强制刷新一次并原子写盘。客户端批量并发请求由 `QuotaMonitor` 在途合并、短窗口去重，首次失败保留最近一次成功显示。GET `/quota` 与 `/display` 仍只读缓存，不触发额度 CLI。

### 可点击 IP 自检徽标

- 位于终端控制栏「切换到…终端」按钮**左侧**，与按钮同风格。点击后先显示检测中，再强制重新观测实际外链出口归属；每 15 秒也自动重检，成功缓存 10 秒、失败仅缓存 3 秒。

| 状态 | 显示 |
| --- | --- |
| 美国出口 `US` 且检测到已启动的 CLI 活动 | 绿框绿字「IP 自检 · 美国」 |
| 美国出口 `US`、网络合规但确认 CLI 未启动 | **蓝框蓝字**「IP 自检 · 合规 · CLI 未启动」 |
| 非美国可用结果 | 红框红字「IP 自检 · 非美国 (国家码)」 |
| 查询失败 | 红框红字「IP 自检 · 检测失败」，不误报为美国 |
| 检测中 | 中性灰 |

出口国家依次查询 `api.country.is`、`ipwho.is`、`ipinfo.io`，只发送无用户数据的 HTTPS GET；不读取或落盘公网 IP。颜色综合出口国家与 CLI 启动态：只有 US 且确认无已启动 CLI 才显示蓝色；已实测的 `Antigravity.exe` 桌面壳本身不计为 CLI（`agy.exe` 才计入），Codex 以 `codex.exe` Harness 进程计为已启动。进程检测失败时不冒称未启动，按保守的绿色显示并在提示中说明。

### Composer `Advisor CLI` 胶囊

胶囊动态注册到原生 `conversation.input.left` 列表槽，位于同槽的权限行小齿轮右侧。它同时表达两个独立维度：

1. **全局活跃颜色**：`Codex`／`Antigravity` 桌面 app、CLI Harness 进程（含空闲持久进程）或任意 DSH 会话的活跃 Advisor 回合，只要任一存在即显示**浅蓝底纹＋浅蓝字**；全部不存在显示**灰底＋白字**。插件自有的短命官方额度探针按已登记 PID 排除；真实 Codex／Agy 进程和真实 Advisor 回合仍计入，检测失败按活跃处理。
2. **当前会话许可边框**：默认允许本会话使用 ADV，显示与文字同色的 `1px` 实线边框；鼠标悬停气泡为「允许当前会话使用ADV」。点击后边框消失、`aria-pressed=false`，表示禁用当前会话；再次点击恢复。

胶囊显式设置 `height:32px; border-radius:16px; corner-shape:round`，圆角直径 `32px`＝高度，两端为标准半圆；这避免继承原生按钮的 `superellipse(1.5)` 导致两端偏方。

全局进程枚举只读 Windows `tasklist.exe /FO CSV /NH` 的 executable 镜像名，不读取命令行或窗口内容。识别的族包括 `codex.exe`（及 app/desktop/cli/ide/harness 命名变体）、`agy.exe`、`antigravity.exe`（及对应 CLI 变体）；明确排除 `codex-windows-sandbox-service`、`codex-code-mode-host`、`codex-command-runner`、helper、updater、DSH 自身及无关进程。插件内部的一次性额度查询子进程若镜像名匹配，也可能短暂点亮。

许可状态写入 `session-policy.json`，按每个 DSH 会话独立保存，默认 `true`。禁用会话的宿主工具入口立即拒绝该会话的 10 个 Advisor 工具：`codex_consult`、`codex_continue`、`codex_wait`、`codex_get`、`codex_cancel`、`codex_interject`、`codex_status`、`codex_history`、`codex_usage`、`antigravity_consult`，错误码 `ADV_DISABLED`。共享 `adv_*`、`codex_quota`、`antigravity_quota` 及其他会话不受影响。禁用不会自动终止此前已运行的回合；可通过终端停止按钮或控制 API 取消。

## OPE 对 ADV 降智的警觉

随包正式技能要求 Operator（OPE）不能无条件信任 ADV 输出，应持续警觉明显降智特征，包括反复忽略明确要求、已确认事实、工具证据或纠正，持续自相矛盾／循环空转，编造不存在的文件、工具或执行结果，以及同一任务输出质量断崖式退化。单次笔误、任务困难、合理分歧、额度或网络／工具故障、取消与截断不等同于降智。

一旦出现明显降智特征，OPE 应暂停继续调用该 ADV，不把可疑输出作为可靠结论执行、包装或冒充权威最终答复；除用户已有明确授权外，不静默切换到其他后端。OPE 必须如实告诉用户观察到哪些具体特征、判断依据与不确定性、受影响的后端／会话、哪些结果未验证、已经暂停的动作、仍有效的进展和剩余任务。该规则是技能层的质量行为约束，不是模型能力的自动检测或硬编码开关；是否恢复使用或调整持久会话许可由用户决定。

详情见随包技能[操作指南](assets/advisor-orchestrator-modes/SKILL.md)第 9 节、[Operator 卷一](assets/advisor-orchestrator-modes/references/operator-vol1-advisor.md)第 6 节与[Advisor 卷二](assets/advisor-orchestrator-modes/references/orchestrator.md)第 5 节；共同内容只在指南维护，四份附件仅作 Operator／Advisor 各自增量。

## 实际出口强制前置

所有会启动外部 Codex／Antigravity CLI 的路径在 spawn 前自动调用同一个 `NetworkGuard.ensureUS`：Consult／Continue／Antigravity 回合，以及额度查询 CLI 探测。Operator 也可直接调用 `adv_ensure_us_node` 预检或重试轮换。

```text
强制实际外链出口观测：三个公网 IP 归属来源 + Google／Gstatic 连通性
         │
         ├─ 至少两个来源成功、国家一致、外链连通，且共识为 US ──▶ 允许启动 CLI（不读 Clash 配置）
         │
         └─ 非 US／证据不足／失败，或调用方要求 rotate:true
                  ▼
           读取 Clash 选择器（仅此时需要控制器）
                  ▼
           按“名称疑似美国优先”遍历其余可切换候选
                  ▼
           Clash API 切换 ──▶ 回读选中值 ──▶ settle 后强制重新实测外链
                  ├─ 实际归属 ok:true 且 isUS:true ──▶ 允许启动 CLI
                  └─ 全部失败 ──▶ 拒绝启动 CLI（失败关闭）
```

- 判定只认**实际外链观测**：三个独立归属来源须至少两个成功且一致，并至少一个 Google／Gstatic `generate_204` 返回 204。Clash 节点名、选中项、规则或配置都不作为美国证明。
- 已是实际 US 且不轮换时直接通过；即使 Clash 控制器不可用或节点名不含 US，也不影响通过。
- 非 US 或需要轮换时才调用 Clash：优先尝试疑似美国名，但也会尝试其余非特殊节点，因为名称可能失真。每次切换都回读选中值并重新实测；全部失败返回 `ok:false`，宿主抛出 `NETWORK_GUARD_FAILED`，不 spawn CLI。
- `rotate:true` 用于失败重试时主动寻找另一个实测 US 的节点，不把当前节点自身当作轮换成功；没有其他候选或均失败则停止，不以“非美国但可用”放行。
- 切换只调用 Clash Verge 本机控制 API，不写 Clash 配置、不需要 UAC。控制器 secret 仅在需要控制器时从运行时配置读入进程内存，不写盘、不入日志、不返回给调用方。
- 证据边界：外链回显反映本机到这些公网服务的真实出口，能揭穿“美国名假节点”和“非美国名但实际 US”；它不是对每个目标域名的逐域抓包。Google／Gstatic 连通性是额外实测门槛，不把 HTTP 204 或 Clash 配置本身冒充地理位置。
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
| `sessions.json` | 每个 DSH 会话的逻辑线程映射、选定模型／思考档、绑定 cwd、首轮标记、已成功初始化的共同共识版本与模式（Codex／Antigravity 分别记录）、可见 typed entries、transcript 与运行中显示状态（流式运行期间节流增量落盘） | 临时文件＋rename 原子替换 |
| `quota.json` | 最近一次两后端官方余量快照、获取时间、递增 revision | 原子写盘；重启可读 |
| `session-policy.json` | 每个 DSH 会话的 `allowAdv` 布尔值及更新时间；缺省允许 | 读取最新磁盘、合并单会话后原子替换 |

不保存：DSH 凭据、Codex／Antigravity 登录凭据、Clash secret、公网 IP、隐藏 reasoning 正文，也不持久化旧兼容视图租约或可恢复的子进程句柄；单机显示的运行中标记由宿主按节流日志写入，重启时自动归零。可见回复和工具输出会进入本地 `sessions.json`，请像保护普通会话记录一样保护状态目录。插件不使用遥测或第三方统计服务。

## Host HTTP 路由

全部注册在 DSH `connection.fetch` 原有认证／来源边界下，路径前缀 `/api/dsh-advisor-orchestrator`：

| 方法与路径 | 用途 |
| --- | --- |
| `GET /display[?sessionId=…]` | **侧边栏唯一数据源**：只读本地持久会话日志重建显示快照并附带缓存余量；不接触 CLI 句柄、租约、实时 invocation 或刷新任务 |
| `GET /control[?sessionId=…]` | 兼容诊断接口：返回宿主内存状态与旧视图租约摘要；不返回隐藏推理或凭据，侧边栏不使用 |
| `POST /control` | `{action:'cancel-current',sessionId}` 是侧边栏唯一显式控制（停止本轮）；旧 `acquire`/`heartbeat`/`release` 仅为兼容保留，不再由客户端调用，也不控制 CLI 生命周期 |
| `GET /quota` | 只读缓存／持久余量快照，绝不启动或刷新额度 CLI；无快照时返回 unavailable |
| `POST /quota {action:'refresh',reason?:'sidebar-poll'}` | 绕过 TTL 强制刷新受美国节点保护的额度 CLI，返回新快照供侧边栏更新；挂载及每 30 秒自动调用，也可显式手动调用 |
| `GET /ip-check` | 读取实际外链出口归属检测（成功 10 秒／失败 3 秒缓存），并附带排除自有额度探针后的动态 `cli_state`／`cli_running` 启动态 |
| `POST /ip-check {action:'refresh'}` | 绕过缓存强制检测，供徽标点击 |
| `GET /activity?sessionId=…` | 返回全局 app／CLI Harness／Advisor 活跃状态、计数细目及当前会话 `allowAdv`；无 `sessionId` 时不带会话许可 |
| `GET /session-policy?sessionId=…` | 读取指定 DSH 会话的持久许可 |
| `POST /session-policy {sessionId,allowAdv:boolean}` | 保存指定 DSH 会话许可；客户端胶囊点击使用 |

这些是插件自有 UI 使用的本机同源接口，不是跨用户公共 API；没有额外多租户 ACL。

## 代码结构

| 文件 | 职责 |
| --- | --- |
| `lib/index.js` | Host 入口：14 个工具注册、参数校验后调度、工具锁、HTTP 路由、运行时组装 |
| `lib/advisor-service.js` | 每 DSH 会话逻辑状态、typed journal、增量落盘与磁盘显示投影、Codex／Antigravity 回合、取消；CLI 生命周期不依赖侧边栏 |
| `lib/codex-appserver-adapter.js` | 默认 Codex 官方 app-server JSON-RPC、原生线程、`turn/steer`、取消、事件翻译与隐藏推理隔离 |
| `lib/codex-adapter.js` | 显式回退的官方 Codex `exec --json`／`exec resume` 适配器 |
| `lib/antigravity-adapter.js` | 官方 Antigravity CLI `stream-json` 适配器；模型／写作路由与增量解析 |
| `lib/contract.js` | 有限工具接口与入参验证 |
| `lib/state-store.js` | 原子 JSON 会话存储 |
| `lib/terminal-leases.js` | 旧版 `/control` 视图租约状态机，仅为兼容保留；侧边栏、显示接口与 CLI 生命周期均不使用 |
| `lib/quota.js` | 官方余量解析、查询、持久化快照、触发去重与 CLI 前置 |
| `lib/ip-check.js` | 多源实际外链 IP 归属、Google／Gstatic 连通性、共识判定与缓存 |
| `lib/network-guard.js` | 实测外链决定闸门；Clash 仅负责候选切换、回读与重试验证 |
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
| `codex.sandbox` | 请求 Codex Harness 使用的原生权限模式：`read-only`、`workspace-write`（默认）、`danger-full-access`；解释权归 Codex Harness |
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
npm test            # Node 内置测试运行器，离线 mock；2026-12-24 dev34 复测：`tests/run-tests.mjs` 41/41、`node --test` 三文件 20/20，共 61 项通过
```

离线回归覆盖：有限参数／未知键／控制字符拒绝、Role／语言策略、默认模型与显式模型／fresh 映射、Codex app-server JSON-RPC 与 `turn/steer`、隐藏 reasoning 隔离、typed journal 持久化与重载、流式运行期间 Codex／Antigravity 节点增量写入本地日志、仅凭磁盘快照重建显示且不触碰租约或额度刷新、旧租约兼容状态机、多会话隔离、真实经 mock 的取消、停止和续聊、余量解析／持久化／触发去重／CLI前置、侧栏每30秒POST强制刷新与旧缓存防覆盖、池化CLI确认回收后按provider强制刷新及退出清理不启动额度CLI、指南同源注入与当前模式角色卷附加、首轮失败重试、两后端普通／升格模式切换后仅初始化一次与增量续聊短包装、单指南＋四附件约束／PTC自动装载区块位置与格式／链接完整性、实际外链多源共识／Google 连通／失败关闭与缓存、Clash 节点名非权威／假美国名失败／非美国名但实际 US 可用／轮换及控制器离线但实际 US 通过、全局 app／CLI 活跃分类与 Advisor 回合并集、自有额度探针 PID 从指示灯排除而真实 CLI／未知状态仍活跃、策略磁盘持久化与工具锁、客户端槽顺序／颜色／边框／提示文案。

`tests/live-*.mjs` 为 opt-in 真实 CLI 测试，会消耗真实账号额度并访问外部 Harness，不属于 `npm test`。运行前自行审查参数、隔离工作区以及 Clash 美国节点状态。

## 已知限制

- 版本为 `1.0.0` 正式版，当前功能集合已经闭合且可交付：双后端 Advisor、协作指南、只读终端、官方余量的准确显示、对外链实测负责的出口闸门与会话级许可。1.x 系列优先保持现有工具契约、HTTP 响应字段与磁盘 schema 的向后兼容；功能新增或破坏性调整按语义化版本记录，不把后续演进当作当前版本的未完成项。
- Windows 为主要实测平台；进程活跃检测与进程树取消依赖 Windows 工具。其他系统未作为公开支持目标；在其他系统上进程检测按不确定处理（偏亮），外链实际出口为美国时闸门不依赖 Clash 控制器；需要切换或轮换时仍要求本机控制器可访问。
- Clash 集成按 Clash Verge 默认运行时布局实现，组名与 API 位置可覆盖；控制器 secret 来源或控制 API 不同的其他 Clash 客户端尚未验证。
- Antigravity 通道是每轮官方 `agy --print` 的一次性进程，当前无中途 steer；超时或取消会终止本插件拥有的子进程。
- Codex app-server 的普通最终文本在 `item/completed` 时落为正式回复，不是逐 token 打字机；工具开始／完成和可见输出会及时进入只读终端。
- 本插件是单用户本地集成，不提供多用户路由 ACL、远程生命周期协调或长期海量 transcript 压缩策略。侧边栏回放允许延迟，不保证逐 token 实时显示；显示状态来自最后一次节流落盘。
- 模型可用性与额度属于官方账号与外部 CLI；插件按官方返回值显示，缺失为 `null`，查询失败为不可用，不估算、不伪造。

## 许可

MIT。详见 [LICENSE](LICENSE)。
