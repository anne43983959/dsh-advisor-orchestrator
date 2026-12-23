# Changelog

本项目遵循语义化版本意图；当前处于 `0.1.0-dev.N` 开发预览序列。以下为面向公开发布的变更摘要。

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
- 每轮 Advisor 结束由宿主和打开终端触发刷新，页面心跳向全部实例广播最新快照。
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
- 按 DSH 会话隔离原生线程映射、可见输出、invocation 与终端租约；右侧边栏按会话注册只读 Advisor 标签，支持缓存回放、停止、自动跟随、工具进度与中文状态。
- typed interactive journal 区分 Operator、Advisor、思考阶段、工具、回复、错误与取消；隐藏 reasoning 永不进入日志或界面。

## 更早的预览迭代

仓库首个公开提交对应 `0.1.0-dev.27`；更早的本地实验记录不随公开历史发布。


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
- 每轮 Advisor 结束由宿主和打开终端触发刷新，页面心跳向全部实例广播最新快照。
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
- 按 DSH 会话隔离原生线程映射、可见输出、invocation 与终端租约；右侧边栏按会话注册只读 Advisor 标签，支持缓存回放、停止、自动跟随、工具进度与中文状态。
- typed interactive journal 区分 Operator、Advisor、思考阶段、工具、回复、错误与取消；隐藏 reasoning 永不进入日志或界面。

## 更早的预览迭代

仓库首个公开提交对应 `0.1.0-dev.27`；更早的本地实验记录不随公开历史发布。
