# dsh-advisor-orchestrator

DeepSeek Harness（DSH）插件：把 **Codex** 与 **Antigravity** 作为可续聊的外部 Advisor，接入当前 DSH 会话，并提供只读专用终端、账户余量、实际外链服务可用性显示、agent 自主 Clash 节点操作与会话级许可控制。

> 当前正式版本：`2.2.5`（随包技能契约 `2026-12-26.1`，文件型材料以具体本机路径交接、每轮收尾由 ADV／ORC 双验收交付物与总体进度；沿用 cOPE／sOPE／nOPE 集群、Pro／Flash 分工与生成术语）。（Windows 优先；无 IP 门控或自动节点切换，属于与 1.x 不同的显式行为契约）。适配 DSH `>=0.3.0-rc.4 <0.4.0-0`、Node.js `>=22`。
> 本插件与 OpenAI、Google、DeepSeek 官方无隶属关系；Codex、Antigravity 等名称仅用于说明兼容的外部产品。

## 随包技能：路径交接、收尾验收与协作分工（契约 2026-12-26.1；选模策略仅在操作员卷一）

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

- **双后端 Advisor**：Codex 使用官方 app-server 持久 JSON-RPC 会话，保留原生线程并支持中途插话；Antigravity 使用官方 `agy` CLI 的 `stream-json` 通道，同一 DSH 会话自动续聊同一 Antigravity 会话。
- **模型与写作路由**：`antigravity_consult` 默认 `advice` 使用当前高性能档 `gemini-4-hydrogen-xhigh`；`writing` 按需优先 `gemini-helium-xhigh`。Codex 可在首次咨询时选择 `model` 与 `reasoning_effort`，`fresh:true` 新建原生线程并替换该 DSH 会话的映射。具体型号以当前官方 CLI 可用列表为准。
- **会话隔离**：每个 DSH 会话拥有独立的逻辑线程映射、运行中 invocation、可见输出缓存、本地持久日志与许可开关；工具不能读取或控制其他 DSH 会话的 Advisor。
- **右侧只读 Advisor 终端**：原生右侧边栏标签，只作为本地会话日志的显示 UI，与 CLI 生命周期解耦；可切换 Codex／Antigravity 视图，从增量落盘的本地会话记录重建可见交互历史、运行阶段、工具进度与最终回复，允许轮询与落盘延迟；不输出隐藏推理，不冒充 OS PTY。
- **Advisor／Orchestrator 协作指南与四份角色卷**：`SKILL.md` 含共同共识、角色全称→缩写名词解释、ADV模式／ORC模式、合规 PTC banner 与四卷索引；附件严格四份（Operator／Advisor 各卷一常态、卷二仅 ORC模式按需）。
- **持久账户余量**：Codex／Antigravity 各两条进度条（5 小时、周），来自官方返回值，快照原子写盘并共享。自动后台刷新只在成功 CLI 回复实际进入 DSH 工具上下文时发生；失败、取消、池化 CLI 回收、宿主退出、侧边栏轮询都不刷新。`codex_quota`／`antigravity_quota` 是 agent 显式查询，可按需更新。额度探针的短命 PID 仍从 CLI 活跃指示灯排除。
- **出口自检仅显示，不是闸门**：终端按钮栏 IP 徽标与 `adv_ip_check` 只读观测实际外链归属；按官方 ChatGPT／Gemini 区域可用性显示。只有两者在该归属地都不提供服务的已确认结果才标红；单方不可用为部分可用，非美国但可用不标红，查询失败为灰色暂不可判定。任何结果都不阻断或自动切换 CLI。
- **Composer `Advisor CLI` 胶囊**：显示全局是否存在活跃的 Codex／Antigravity app、CLI Harness 或 Advisor 回合；同时可点击切换当前 DSH 会话是否允许使用 ADV，状态持久化并锁定对应工具。
- **主回合级 CLI 槽位**：每个 DSH 会话每 provider 唯一进程；同一主回合内复用、轮末空闲立即回收，忙碌延迟到空闲或超时强清；取消/错误传播给在途工作，回收无法确认时阻断下一代。回收不触发额度 CLI。
- **升格 OPE 待命闸门**：对升格会话，在 ORC 最终回复未取得/未转发、自有 Advisor 或原生后台任务/子代理未清时延迟自然收尾；事件驱动、不轮询，可与用户 steering/取消交互。
- **优雅退出协作**：只清点并回收本插件自有 CLI 进程树；桌面 Codex/Antigravity app 是用户入口，不登记、不报告、不终止。退出成功才调用宿主 appExit；无自有 CLI 时正常退出，清理失败或用户取消保留应用。

## 环境要求

| 组件 | 要求 |
| --- | --- |
| 操作系统 | 当前在 Windows 上实测；进程枚举与取消路径含 Windows 专属实现 |
| DSH | `0.3.0-rc.4` 系列，manifest 声明 `>=0.3.0-rc.4 <0.4.0-0` |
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

第三方建议工具 **`adv_model_fingerprint`** 经官方 Dubias `lmfpd --codex-cli --json` 与 `lm.ikale.io` 参考库获取模型指纹排名。默认低成本 `gpt-5.6-luna`、low、1 样本、1 轮、0 重试；它是额外独立 Codex `exec` 消耗真实额度，只用于 Codex，不采样 Antigravity。不经过 IP 或节点门控；返回清洗后的官方报告，不泄露原始样本。无有效计分时明确 `FINGERPRINT_UNSCORED`；仅作第三方旁证，不是通用智力测评或单独降智诊断。运行缓存位于 `$DSH_HOME/advisor-orchestrator/fingerprint-runtime`，可用 `DSH_ADVISOR_FPD_ENTRY` 覆盖，未安装返回 `FINGERPRINT_RUNTIME_MISSING`。

| 工具 | 参数 | 作用 |
| --- | --- | --- |
| `codex_quota` | 无 | 先实际刷新官方 Codex 余量并写盘，再返回 Codex 的 5 小时／周剩余百分比、重置时间与 plan；缺失窗口为 `null`。不发送模型 prompt。 |
| `antigravity_quota` | 无 | 先实际刷新官方 `agy usage --json` 余量并写盘，再返回 Antigravity 的对应窗口；当前部分档位只有周额度，5 小时为 `null`。 |
| `adv_ip_check` | 无 | 手动只读观测实际外链归属，返回 `ok/country/isUS/services/available/source/checked_at/attributions`。三源至少两个成功且一致时 `ok:true`；`isUS` 仅表示地理归属美国，不是门控或颜色依据。`services.chatgpt`／`services.gemini` 按官方区域可用性分类；只有两者都不可用才在界面标红。绝不阻断或切节点。 |
| `adv_clash_nodes` | 无 | agent 主动读取配置的 Clash 选择器：返回当前节点与全部可选节点名。只读，不自动启动 CLI 或切换。 |
| `adv_clash_select` | `node:string` 必填 | agent 自主选择一个当前列出的节点名，调用本地 Clash API 后回读。任何列出节点都允许，无美国策略、无自动重试、轮换或回退；只做这一动作，是否切换由 agent 决定。 |

所有工具严格验证有限参数：未知键、控制字符、非法枚举、越界 ID／数字或非文本 prompt 都会被拒绝。共享能力使用 `adv_` 前缀，后端专属能力分别使用 `codex_`、`antigravity_` 前缀。同一 DSH 会话同一时刻只允许一个运行中的 Advisor 回合；并发调用返回 `ADVISOR_BUSY`。

## UI 行为

### 右侧 Advisor 终端

- **只读回放、无 CLI 生命周期所有权**：右侧边栏从 `/display` 重建本地日志，打开／关闭／切换／卸载与定时器不会启动、保留、续期或终止 Advisor CLI。唯一额外的自动面板轮询是专用 `/quota` 每 **10 秒**发一次只读 GET，直接读取磁盘保存的快照；不使用 `/display` 附带的 quota，自动轮询不发 POST、不触发 `QuotaMonitor.refresh`、额度 CLI、写盘或修改内存缓存。用户点击紧跟周额度的 `↻` 符号时显式 POST `{action:'refresh',reason:'manual-refresh'}`，**始终强制刷新两个 provider**（不受保存的重置时间阻止），查询后原子写盘，按钮刷新中禁用旋转。若官方暂不可用，将不可用状态、空窗口与 `resets_at:null` 如实写盘，不沿用旧成功值。
- 顶部按钮在 Codex／Antigravity 两个只读视图间切换；停止按钮常驻，仅当前视图对应后端有运行中的 Advisor 回合时可用。空闲时保留按钮并淡化。
- CLI 的启动、空闲保留与终止完全由宿主工具回合和外部 Harness 决定，不随页面状态变化。运行期间可见事件按约 `120ms` 节流增量写入本地日志；页面每 `600ms` 读取已落盘记录，因此允许延迟，重开页面可回放已完成回合与已落盘的运行中输出。
- 状态栏只显示 CLI 空闲／运行中、完整 Advisor 会话 ID、回合状态与模型；不再显示临时运行、持久运行、租约数或回收状态。`停止本轮` 是用户显式取消当前回合的控制，不是页面生命周期钩子。
- 交互历史按顺序区分 Operator 输入、Advisor 咨询／续聊／插话、思考阶段、工具调用进度、最终回复、取消与错误。`Codex·思考` 只显示阶段状态，永不显示隐藏推理正文。
- 终端为定高 flex 滚动区；首次载入或重开定位底部，在底部时跟随新输出，上滚阅读时不抢位置并显示「回到底部 ↓」。

### 余量进度条

- 每条只显示当前终端视图对应的 CLI：Codex 视图显示 Codex，Antigravity 视图显示 Antigravity。
- `5 小时`与`周`各一条进度条；填充宽度等于剩余百分比，余量越多越满。Antigravity 缺失的 5 小时窗口显示空条与 `—`，底层保持 `null`。
- **余量行布局（2.1.1）**：整行为自然从左到右的内联流，不使用 flex 分栏、固定标签列或自动伸缩。标题、文字按固有宽度排列；5 小时与周进度条各为固定 **200px** 图形，中间插入 **32px** 透明定宽占位，标题后与刷新按钮前各 **12px** 透明占位；百分比紧跟条尾仅 3px，`↻` 紧跟周百分比。整行不换行，极端窄宽仅横向滚动。悬停任一进度条时按渲染当刻的 `Date.now()` 与磁盘持久化的 `resets_at` 计算一次预计倒计时，不设定时器动态刷新。精确到分钟并向上取整：有天数时写「预计 X天Y小时Z分后重置」，无天数时省略天写「预计 Y小时Z分后重置」，不足一小时写「预计 Z分后重置」；已到或超过重置时间显示「已到重置时间」，缺失或无效如实显示「重置时间未知」。**到期悬停是惰性强制刷新源**：仅当鼠标进入该进度条且当前 `Date.now()` 严格超过该窗口保存的 `resets_at` 时，本次悬停触发一次 `POST {action:'refresh',reason:'hover-refresh',provider:'codex'|'agy'}`，只强制刷新所属 provider；同一次连续悬停不重复请求，移出后可重新开始；未超期、无 reset 或无效时间绝不请求。它不是用于阻止刷新的门控。
- 快照全局共享：唯一自动刷新时机是成功的 Codex／Antigravity CLI 回复实际返回进入 DSH 工具上下文时（每个 invocation 首次交付一次）；Antigravity 同步返回时即交付，Codex 在 `codex_wait`／`codex_get` 首次取得已成功且有非空最终输出的回复时交付。失败、取消、空输出、重复读取同一条回复、池化 CLI 回收和宿主退出均不自动刷新。`codex_quota`／`antigravity_quota` 是 agent 显式查询，同样受到期规则约束。侧边栏每 10 秒 GET `/quota` 只读磁盘快照，不刷新。**刷新范围**：回复交付自动刷新只处理回复对应 provider，Codex 回复刷新 Codex、Antigravity 回复刷新 Antigravity；手动 `↻` 强制刷新两个 provider；`codex_quota`／`antigravity_quota` 只强制刷新各自 provider。重置时间是周期窗口边界，只用于 UI 预计倒计时，不再作为回复或手动刷新的门槛；周期内已用百分比变化必须能及时更新。各入口仍只启动被允许的 provider，不连带拉起另一侧。新周期若尚无首条消息，官方可能尚未给出窗口；此时如实持久化 `unavailable`、百分比 `null`、`resets_at:null`，下次触发继续视为待更新，不展示上周期余额。

### 可点击 IP 自检徽标（只显示与手动检测）

- 位于终端控制栏「切换到…终端」按钮左侧，点击即强制重测；每 15 秒自动重测，成功缓存 10 秒、失败 3 秒。检测结果只用于显示，不参与任何工具、额度或 CLI 启动许可。

| 状态 | 显示 |
| --- | --- |
| 至少 ChatGPT／Gemini 之一可用，且检测到已启动的 Advisor CLI | 绿框绿字「IP 自检 · ChatGPT/Gemini 可用」；仅一方可用时显示哪一方不可用 |
| 至少一方可用、确认 CLI 未启动 | **蓝框蓝字**「IP 自检 · 可用状态 · CLI 未启动」 |
| 仅 ChatGPT 可用或仅 Gemini 可用 | 非红：运行时绿色，CLI 未启动蓝色；文字明确列出可用／不可用的一方；非美国不是红条件 |
| ChatGPT 与 Gemini 均不提供服务的已确认归属（如 CN、RU） | **唯一红色**「IP 自检 · ChatGPT/Gemini 不可用 (国家码)」；仅提示，不阻断 CLI、工具或额度 |
| 归属来源不足／矛盾／查询失败 | 灰色「IP 自检 · 暂不可判定」，不误标服务不可用，也不阻断任何功能 |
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

## 实际出口观测与 agent 自主节点控制

**没有 IP 门控。** Codex／Antigravity consult、continue、model fingerprint、额度查询与任何工具都不调用 Clash、不检查 IP、不自动切换节点。插件不提供 `NetworkGuard`、`adv_ensure_us_node`、rotate 或失败回退逻辑。

```text
CLI / 额度 / 指纹：直接运行，IP 结果不影响准入
IP 徽标 / adv_ip_check：手动或每15秒只读观测实际外链归属
         │
         ├─ 实测归属 + 官方区域可用性 ──▶ 仅显示：可用／单方不可用／双方不可用（唯一红色）／暂不可判定（灰色）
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
| `GET /quota` | 直接读取磁盘保存的余量快照；不触发刷新，不启动 CLI，不改内存或磁盘；无快照时返回 unavailable |
| `POST /quota {action:'refresh',reason:'manual-refresh'}` | 仅供点击刷新符号；始终强制查询两个 provider 并写盘后返回新快照。另接受 `{action:'refresh',reason:'hover-refresh',provider:'codex'|'agy'}`，仅由客户端到期悬停触发、每次悬停一次、只强制该 provider。自动轮询、`sidebar-poll`、无 provider 或非法 provider 的 hover 均返回 400 |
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
| `lib/quota.js` | 官方余量解析、显式/交付触发刷新、持久化快照与纯磁盘 GET 读取 |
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

离线回归覆盖：有限参数／未知键／控制字符拒绝、Role／语言策略、模型档位与线程映射、隐藏 reasoning 隔离、typed journal 持久化、多会话隔离、取消停止续聊、余量解析、持久化、仅对应provider回复交付强制刷新该provider、手动↻强制刷新双侧、未到期另一侧不被回复连带启动、逐provider并发隔离、失败取消重复读取回收均不刷新、侧栏每10秒只读磁盘 GET 且 display 不覆盖额度、自动轮询不发 POST、点击↻立即强制更新并写盘、自然内联流固定200px进度条/透明定宽分隔/悬停预计倒计时、工具16项与仅 agent 显式 Clash 操作、自由选非美国节点、无策略重试回退、实际外链多源归属、ChatGPT／Gemini 地区分类、单方不可用不红、双方不可用才红、失败灰色不阻断、指南同源注入与四份角色卷、额度探针PID排除、权限与会话隔离、客户端文案。

`tests/live-*.mjs` 为 opt-in 真实 CLI 测试，会消耗真实账号额度并访问外部 Harness，不属于 `npm test`。运行前自行审查参数与隔离工作区；插件不会替你选择或校验节点。

## 已知限制

- 版本为 `2.1.4`：纠正 2.1.3 的过度到期门控。已交付 ADV 回复强制刷新对应 provider；手动↻强制刷新双侧；显式额度工具强制刷新自身 provider。重置时间只用于悬停倒计时，不再阻止周期内百分比更新。
- Windows 为主要实测平台；进程活跃检测与进程树取消依赖 Windows 工具。其他系统未作为公开支持目标；在其他系统上进程检测按不确定处理（偏亮），不使用 Clash 控制器的功能全部正常工作；只有 agent 主动调用节点工具时需要控制器可访问。
- Clash 集成按 Clash Verge 默认运行时布局实现，组名与 API 位置可覆盖；控制器 secret 来源或控制 API 不同的其他 Clash 客户端尚未验证。
- Antigravity 通道是每轮官方 `agy --print` 的一次性进程，当前无中途 steer；超时或取消会终止本插件拥有的子进程。
- Codex app-server 的普通最终文本在 `item/completed` 时落为正式回复，不是逐 token 打字机；工具开始／完成和可见输出会及时进入只读终端。
- 本插件是单用户本地集成，不提供多用户路由 ACL、远程生命周期协调或长期海量 transcript 压缩策略。侧边栏回放允许延迟，不保证逐 token 实时显示；显示状态来自最后一次节流落盘。
- 模型可用性与额度属于官方账号与外部 CLI；插件按官方返回值显示，缺失为 `null`，查询失败为不可用，不估算、不伪造。

## 许可

MIT。详见 [LICENSE](LICENSE)。


### 2.1.5 到期悬停刷新源
- 悬停超期进度条是用户手动触发的惰性刷新源：onMouseEnter读取当前时间与该窗口resets_at，严格超期才POST hover-refresh一次；同次连续悬停按provider/window/reset守卫，不重复；移出清理守卫。未来/缺失/无效reset不请求。hover仅强制所属provider，与手动↻双侧强制、回复交付单侧强制、agent显式工具各自强制并列；不在到期时自动请求，读取与GET仍不启动CLI。


### 2.2.3 额度面板只在 Advisor 标签打开时运行；Codex额度冷启动预算
- **不强制打开侧边栏或Advisor标签**：客户端不注入`sidebarRight`、不调用`openTab`；只在用户实际打开Advisor标签、面板挂载后立即GET `/quota`并每10秒只读轮询；关闭标签后停止，不依赖/不触发任何CLI。
- **Codex额度为空的根因**：真实快照09:22Z记录`Codex quota RPC timed out: account/read`；官方app-server冷启动实测18.6–19.3秒，原12秒RPC超时误判不可用。额度查询默认超时统一提高到60秒；2026-12-24实测生产QuotaMonitor耗时19.343秒取得Codex plus 5小时剩余60.0%、周83%，写回真实磁盘revision365，Codex/Agy均ok。
