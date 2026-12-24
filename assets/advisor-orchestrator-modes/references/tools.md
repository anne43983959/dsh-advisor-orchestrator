# 工具与运行参考（OPE 查阅；易变事实集中在此）

> 共同行为在[共同共识](shared-consensus.md)。本卷只记工具、后端差异和运行口径；型号、额度、界面以实测版本为准，不写进角色规范复制。

## 1. Advisor 工具速查

| 工具 | 关键输入／语义 |
| --- | --- |
| `codex_consult` | `task_kind:"advice"`, `prompt`, 可选 `request_id`, `model`, `reasoning_effort`, `fresh:true`；创建或恢复当前 DSH 会话的 Codex 线程。`fresh:true` 换新原生线程；仅 Codex 支持明确重开 |
| `codex_continue` | `{prompt, request_id?}`；沿用当前原生线程及已存模型／档位；新任务先用首轮包，同一任务只发增量 |
| `codex_wait` / `codex_get` | 有界等待／非阻塞读取本会话 invocation；`accepted` 不是完成，最终看 `succeeded` 与非空可见输出 |
| `codex_interject` | `{invocation_id,prompt}`；向当前活动 Codex 回合下一模型往返注入纠偏增量；不是新开升格入口、不是取消；Antigravity 无此公开通道 |
| `codex_cancel` | 取消本会话拥有的运行中 Codex 回合；取消后等待真实终态 |
| `codex_status` / `codex_history` / `codex_usage` | 当前逻辑映射与运行态／可见输出尾部／官方 usage；不含隐藏推理，不控制生命周期 |
| `antigravity_consult` | `{prompt, task_kind?:"advice"|"writing", request_id?}`；同一 DSH 会话续同一官方 conversation；等待返回结果；无中途插话接口 |
| `codex_quota` / `antigravity_quota` | 先实际刷新对应官方账户余量、原子写共享快照，再返回各后端 5 小时／周值；不发送模型 prompt；缺失窗口为 `null` |
| `adv_ip_check` / `adv_ensure_us_node` | 强制公网出口自检／调 CLI 前美国节点闸门；`rotate:true` 只用于失败重试时在美国节点间轮换。`adv_ip_check` 不切节点 |
| `adv_model_fingerprint` | 第三方模型指纹建议，不是能力测评或降智诊断；不得作为智力工作通道或单独暂停依据 |

参数只接受约定字段、文本、有限枚举；不接收原始 shell、argv、env、cwd。Codex 专属用 `codex_`，Antigravity 专用用 `antigravity_consult`，共用才 `adv_`。

## 2. 智力档位与后端快照

- **所有实际承担智力输出的 ADV 回合**（含研判、架构、评审、验收判断、写作）必须选当前最先进可用模型并开最大实际档。本实例已实测受理 `gpt-6.3-astra` / `reasoning_effort:"max"`；在 `codex_consult` 首轮／fresh 显式传入，续聊沿用已存档位。宿主代码默认值不等于用户定标；不要省掉显式参数而落到较低档。
- 仅当 ADV 实际只是 CLI 侧执行者、按既定脚本做纯功能验收，可临时 `gpt-5.6-luna`；结束即恢复智力档，不能让其评审方案或验收质量判断。用户当轮明确指定其他模型／档位时服从并如实报告实际配置；不可用不得谎称已切。
- Antigravity 通用 advisory 采用该后端当前最先进的通用模型与实际最高思考档（当前快照 Hydrogen `xhigh`；官方拒绝的旗标不传）。写作可按用户明确的文风偏好用 `task_kind:"writing"` 路由 Gemini Helium 最高档；普通分析、代码与规划不因会生成文字就当作写作。其他复杂智力任务优先用承担最高档的 Codex。
- 前一档快照只用于提醒查实时能力，不是永久型号表。模型与档位不等于正确性保证；OPE 仍做质量警觉。

## 3. 额度、网络与界面（dev.32 口径）

- 右侧 Advisor 终端回放本地会话日志，打开／关闭／切换不启动、保留、续期或终止任何 Advisor CLI，也不发送租约或心跳。CLI 由宿主工具回合与外部 Harness 管理；`停止本轮`仅是用户显式取消当前回合。
- 余量显示：侧边栏挂载即强制刷新，此后每 30 秒强制刷新并更新显示；`/display` 的旧缓存响应不能覆盖较新成功快照。宿主在 Advisor 回合结束以及池化 CLI 确认回收后也会强制刷新。`GET /quota` 只读缓存；刷新失败时已有快照可保留显示。宿主退出清理不触发额度探测。
- 余量只展示官方返回值：Codex／Antigravity 各为当前视图对应两条，5 小时与周；填充宽度等于剩余百分比，缺失为 `null`／空条 `—`。共享快照位于 `$DSH_HOME/advisor-orchestrator/quota.json`；不为省事估算或伪造。
- 节点：每次可能启动／继续外部 CLI 前先确保美国节点且实际出口 US；宿主会自动再验。失败关闭并报告；重试只能在可用美国节点间 `rotate:true` 轮换。`adv_ip_check` 返回 `country/isUS/source/checked_at`。
- Composer `Advisor CLI` 胶囊控制当前 DSH 会话是否允许 Advisor 工具，持久化于 `advisor-orchestrator/session-policy.json`。被禁用返回 `ADV_DISABLED`；不得绕过或另借会话。IP 徽标：US 且 CLI 已启动＝绿；US 合规但未检测到自有 CLI＝蓝；非美／失败＝红；检测中＝灰。每 15 秒重检，检测失败不冒称未启动。

## 4. 失败、重试与质量异常

- 核对真实终态：成功、失败、取消、超时、空回答分开；重试保持同一任务账，先看是否模型／传输／工具故障，不仅凭失败就重发全文或切低档。
- 疑似降智：观察是否持续忽略已确认事实与纠正、循环矛盾、编造证据、质量断崖退化；单次失误、难度、合理分歧、超时和截断不等同。明显异常时暂停采纳该后端输出、保留可靠原始证据，向用户报告观察、影响、不确定性与选项；不静默换后端或改写冒充成功。
- `adv_model_fingerprint` 仅第三方旁证，通常低档快速探测也不承担智力输出；无有效评分 `FINGERPRINT_UNSCORED` 不是降智证据。
- 独立 ORC 常驻进程、真实 MCP 全工具桥当前暂缓；已存在的是本表真实工具和本地技能／文档样本。不得把计划中的工具、通道或审批能力写成现成可用。
