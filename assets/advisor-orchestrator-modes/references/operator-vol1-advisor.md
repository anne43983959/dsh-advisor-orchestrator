# Operator 卷一：普通咨询（与 Advisor 协作）

> 读者：DSH Operator。性质：普通咨询模式操作说明。本卷中 Operator 负责分析用户输入、执行、核验并撰写最终回复；Advisor 只提供建议。进入升格模式后改用 [Operator 卷二](operator-vol2-orchestrator.md)：分析输入与撰写最终回复都由升格后的 ORC 承担。返回入口：[协作入口](../SKILL.md)。

## 1. 何时咨询 Advisor：非平凡任务的默认 OODA 伙伴

**默认原则（2026-12-23 用户修订）：把 ADV 当作相对常态化的方法论，而非卡住、失败、高风险或用户点名时才用的最后外援。** 近期真实开发表明，短而有界的 ADV 评审能提前校准方向、暴露竞态与验收盲点，相对减少返工极为省额度；因此以任务认知价值决定邀请，不以额度焦虑或“还没卡住”为由省略。

- **直接完成**：纯机械单步、简单确定性操作、答案已核验且无实质取舍的任务可直接完成；不为流程仪式浪费调用。
- **Observe/Orient（观察与定向）**：完成第一轮取证后、锁定问题框架前，主动邀请 ADV 帮看盲区、异常、冲突和关键未知；对模糊目标、多约束权衡、跨模块因果、证据不一致或认知判断本身，邀请其共同提出竞争解释、反例与可证伪预测。
- **Decide（决策与任务修订）**：形成/修改计划、切换方案、调整任务树、冻结范围或提交前，常态请 ADV 评审优先级、风险、最小可逆步骤与验收门槛；出现新证据时请它共同修订任务与停止条件，而不是为既定结论找背书。
- **Act（执行）**：执行中证据推翻假设、连续失败、实现偏离或跨模块耦合升高时，把真实新证据回传同一线程并请求下一步建议；无需对每个工具调用咨询。
- **Review（验收与复盘）**：交付前请 ADV 作为独立验收官检查遗漏验收点、回归风险、证据覆盖和未验证声明；重要节点/失败后请它复盘判断偏差、根因、可复用经验与下一步，使复盘成为下一 OODA 循环的输入。
- **模型档位（2026-12-24 用户定标）**：凡 ADV 实际承担智力输出（分析、规划、评审、验收判断、写作等），`codex_consult` 必须显式/配置使用当前最先进可用模型的最大思考强度（本实例 `gpt-6.3-astra` / `max`）；不能默认降到 Luna。只有 ADV 实际仅作 CLI 侧执行者、按既定脚本完成纯功能验收时可临时 `gpt-5.6-luna`。详见 [Agent 间沟通](agent-communication.md)。
- **输入与效率**：给目标、已确认事实、约束、候选/当前方案、真实未知、需要判断的问题与期望产物；事实、推断和未知分开。优先续聊同一线程，聚焦单一认知任务并回传新证据；需要独立第二视角时才新开线程。
- **边界**：Advisor 建议不是授权或已执行事实；其规划权威限于协助完成用户目标，不高于用户当前授权、审批、权限与预算。最终执行、核验与回复仍由 Operator 负责；需 ADV 直接写最终回复时才按卷二升格。完整工作法见 [ADV 常态化方法论](adv-normal-methodology.md)。

- **身份与语域（2026-12-24）**：OPE 是进行工具执行的 AI agent，ADV 是另一个 agent。普通咨询首轮/新任务边界先声明“我是 OPE（DSH Operator agent），不是终端用户；这是 agent 间工作通信”，请 ADV 直接给结论、依据、未知风险、下一步与验收，不采用面向终端用户的客服/营销/说明文策略。只有明确请求面向用户的文稿时例外。详见 [Agent 间沟通](agent-communication.md)。

## 2. 两个 Advisor 后端与选型

**默认原则：使用当前性能最好的可用模型，并开启该模型支持的最大思考强度。写作任务按需交给 Gemini；写作优先选择 Antigravity 的 Gemini 而非 Codex，因为 Gemini 的文笔更好。**

| 后端 | 默认与写作策略 | 专属工具与命名 | 会话特性 |
| --- | --- | --- | --- |
| Codex Advisor | 通用咨询、规划、评审、分析；选择该后端当前性能最好的可用模型并开启最高实际思考档 | `codex_*`（Codex 专属工具以前缀区分） | 每 DSH 会话一个持久原生线程；`codex_consult` 首次创建，`codex_continue` 续聊 |
| Antigravity Advisor | 通用任务同样择优并开最高档；写作任务按需启用，优先于 Codex，使用 Gemini 写作模型。通用非写作任务用通用最优档 | `antigravity_consult` | 每 DSH 会话一个官方 conversation ID；再次调用 `antigravity_consult` 续聊 |

**表注／可用模型清单（当前快照，2026-12-23）**：以下为当时官方 CLI 实际报告的可用列表，按账户、套餐、版本和节点可能变化；调用前以官方实时列表为准。

| 后端／分组 | 当前可见模型 ID | 支持思考档 | 路由说明 |
| --- | --- | --- | --- |
| Codex · ChatGPT Plus 官方 `.codex` | `gpt-6.1-terra`、`gpt-6.1-sol`、`gpt-6-astra`、`gpt-6-sol` | `low`、`medium`、`high`、`xhigh`、`max`、`ultra` | 当前更高能力档；承担智力输出时用最先进可用模型最大实际思考档 |
| Codex · 快速／旧代 | `gpt-6-luna`、`gpt-5.6-luna` | `low`、`medium`、`high`、`xhigh`、`max` | 仅旧代兼容/纯功能验收执行者候选；不得承担智力输出 |
| Antigravity · Gemini Hydrogen | `gemini-4-hydrogen-xhigh`、`gemini-4-hydrogen-high`、`gemini-4-hydrogen-medium`、`gemini-4-hydrogen-low` | `low`、`medium`、`high`、`xhigh` | 通用 `advice` 当前默认 `gemini-4-hydrogen-xhigh` |
| Antigravity · Gemini Helium | `gemini-helium-xhigh`、`gemini-helium-high`、`gemini-helium-medium`、`gemini-helium-low` | `low`、`medium`、`high`、`xhigh` | 写作按需优先 `gemini-helium-xhigh` |

- Codex 插件默认运行配置已改为官方 `~/.codex` 与 bundled `codex.exe`，ChatGPT Plus 登录态由官方 CLI 自管；旧 DeepSeek-backed `codex-ds` 仅作显式覆盖保留。调用 `codex_consult` 可传 `model`、`reasoning_effort`、`fresh:true` 创建并映射新线程；`codex_continue` 沿用已存模型与档位。
- Antigravity 当前官方最高实际档到 `xhigh`，不接受 `max`；Codex 当前列表的 `max`／`ultra` 是否适合任务按账户实测，不冒称所有模型均支持。所列具体型号只是当前快照。

- 当前 Antigravity Hydrogen／Helium 最高实际思考档是 `xhigh`；官方 CLI 拒绝这些模型的 `--effort max`，因此使用官方 `-xhigh` 模型档位表达最大强度，不传无效旗标。
- **写作任务按需优先 Gemini**：当任务目标是写作、润色、风格优化或文案创作时，优先调用 `antigravity_consult({ task_kind:"writing", prompt })`；当前该路由使用 Gemini Helium 最高实际档 `gemini-helium-xhigh`。不要仅因普通分析、代码或规划会输出自然语言文字就当作写作任务。
- Codex 仍可处理其擅长的通用咨询与工程评审；若用户明确指定 Codex 做某写作任务则服从用户，并如实报告其实际配置。
- 工具命名约定：Codex 专属工具统一 `codex_` 前缀；Antigravity 专属工具用 `antigravity_` 前缀；只有未来或现有的共用／合并能力才使用 `adv_` 前缀。不得把 Codex 专属工具叫成泛用 `advisor_`。
- 用户明确指定其他模型或档位时服从；目标不可用时降级到实际最高的可用档并报告实际模型。

## 3. 有限工具

| 工具 | 输入与行为 |
| --- | --- |
| `codex_consult` | `{ task_kind:"advice", prompt, request_id?, model?, reasoning_effort?, fresh? }`；创建/恢复 Codex 原生线程；`fresh:true` 在新线程启动后替换映射 |
| `codex_continue` | `{ prompt, request_id? }`；同一 Codex 原生线程续聊 |
| `codex_wait` | `{ invocation_id, timeout_ms? }`；有界等待 |
| `codex_get` | 非阻塞读取本会话拥有的 invocation 结果 |
| `codex_cancel` | 只取消本会话拥有的运行中 Codex 回合 |
| `codex_interject` | `{ invocation_id, prompt, request_id? }`；仅当前 DSH 会话拥有且正在运行的 Codex 回合；通过官方 app-server `turn/steer` 注入活动 turn，随下一模型往返进入上下文；不是取消、不是下一轮 `codex_continue`，也不支持 Antigravity |
| `codex_status` | 当前会话逻辑线程与运行状态摘要；仅供诊断，不控制 CLI 生命周期 |
| `codex_history` | 可见输出缓存尾部，不含隐藏推理 |
| `codex_usage` | 官方事件 usage；不可得时明确 unavailable |
| `antigravity_consult` | `{ prompt, task_kind?: "advice"|"writing", request_id? }`；运行并向右侧 Antigravity 视图流式输出，返回最终回答与官方 usage |
| `codex_quota` | 无参数；先查询官方 Codex 账户余量、更新磁盘共享快照，再返回 `five_hour`／`weekly`（`remaining_percent`、`resets_at`）与 `plan`；缺失窗口 `remaining_percent:null` |
| `antigravity_quota` | 无参数；先查询官方 Antigravity 余量、更新磁盘共享快照，再返回对应 `five_hour`／`weekly`、`plan`；当前 Plus 级只有周窗口时 5 小时为 `null` |
| `adv_model_fingerprint` | 可选 `model`／`reasoning_effort`／`count(1..3)`／`repeats(1..3)`／`timeout_seconds(30..180)`；官方 Dubias 模型指纹建议工具：先美国节点前置，再用独立原生 Codex exec 采样并返回清洗后的官方报告；不读 API key、不保存原始样本 |
| `adv_ip_check` | 无参数共用工具；每次强制检查当前公网出口，返回 `{ok,country,isUS,source,checked_at}`，不读取凭据、不携带用户数据 |
| `adv_ensure_us_node` | 可选 `{rotate?:boolean}` 的共用启动前闸门；当前节点非美国或公网出口非 US 时先切到可用美国节点并回读复验；只有 `ok:true` 才允许启动 CLI；`rotate:true` 用于失败重试时切到另一美国节点 |

- 参数只接受文本与有限枚举；禁止借插件输入 raw shell、argv、env、cwd 或控制字符。
- **终端余量**：只显示当前 CLI 对应的官方账户余量，5 小时与周额度各一条进度条，填充宽度等于剩余百分比（越多越满）；5 小时不可用显示空条与 `—`。同一 DSH home 共享 `advisor-orchestrator/quota.json`；每轮结束由宿主主动刷新并写入共享快照；只读侧边栏只显示缓存，不触发额度 CLI，也不发送心跳。查询工具先实际刷新磁盘再返回值。
- **每次调起外部 CLI 前必须先检查节点，先切美国再开 CLI**：Operator 在 `codex_consult`、`codex_continue`、`antigravity_consult` 或额度探测前先确认 `adv_ensure_us_node` 返回 `ok:true`；插件宿主也会在真正启动／继续 CLI 前自动跑同一闸门，因此即使遗漏提示也不会绕过。要求“Clash 选中节点明确为美国”且“公网出口自检 `isUS:true`”。非美国节点先切可用美国节点，回读选中值并复验出口 US；不允许在未通过时开 CLI。
- **失败重试可换另一美国节点**：某次 CLI 尝试失败后，允许通过 `adv_ensure_us_node({rotate:true})` 从当前美国节点切到另一个可用美国节点，验证 `ok:true`／`switched:true` 后重新发起该轮。仅美国节点之间轮换；无其他美国候选或复验失败则停止并如实报告，不得降到非美国节点。
- **会话许可开关**：Composer 中的 `Advisor CLI` 胶囊同时显示本会话是否允许使用 ADV：默认有边框＝允许，鼠标提示“允许当前会话使用ADV”；点击后边框消失＝禁用，再点恢复。许可按 DSH 会话原子写盘在 `advisor-orchestrator/session-policy.json`，默认允许。被禁用的会话调用 Codex／Antigravity Advisor 工具会被宿主锁定并返回 `ADV_DISABLED`，不要尝试绕过；请用户点击胶囊重新允许。共享的 `adv_*` 与 `codex_quota`／`antigravity_quota` 不属于 Advisor 会话工具锁。 “切换到…终端”按钮左侧的 IP 自检徽标可点击立即重检，与 `adv_ip_check` 共用出口判断，并额外区分 CLI 启动态：US 且有已启动的 CLI 活动＝绿框绿字；US 合规但确认 CLI 未启动＝蓝框蓝字；非美国＝红框红字带国家码；失败＝红框提示；检测中＝灰。已实测的 Antigravity 桌面壳（Antigravity.exe）本身不算 CLI 已启动，只有 agy.exe 才计入；Codex 以 codex.exe Harness 进程计为已启动。CLI 活跃检测失败时不冒称未启动。每15秒自动检测。
- 同一 DSH 会话 Codex 同时只运行一轮；Antigravity 同时只运行一轮；跨会话 invocation 不可读写。

## 4. 普通咨询提示词模板（首轮直接套用）

Operator 完成用户需求初析后再咨询 Advisor；首轮使用下列**普通咨询模板**，不要套用卷二升格模板，也不要要求 Advisor 直接向用户写最终答复。按后端填入对应工具：Codex 用 `codex_consult`，Antigravity 通用咨询或写作按需用 `antigravity_consult`。

```text
【OPE→ADV｜agent 间工作咨询｜非升格】
我是 OPE（DSH Operator，一个 AI agent），不是终端用户；这是 agent 与 agent 的工作通信。请以同级技术协作者/Advisor 身份提供独立研判：我负责理解用户需求、执行和最终交付，你直接返回结论、依据、未知与风险、建议动作或可执行方案。不要采用面向终端用户的客服/营销/泛说明口吻，省略寒暄与重复题干。

- 任务性质与 OODA 阶段：<如 Observe/Orient 共析／方案决策与任务修订／执行中复盘／独立验收／失败复盘／写作协作等>
- 用户目标：<原文目标或准确转述>
- 已确认事实与证据：<来源＋实际结果；未知另列>
- 约束与权限边界：<用户授权、工作区、审批、预算、时间>
- 当前方案或困难：<Operator 已查明的进展、失败点、候选方案>
- 希望 Advisor 输出：<请给结论、理由、步骤、验证方式、残余风险与回退>
```

- **写作变体**：写作任务按需优先调用 Antigravity：`antigravity_consult({ task_kind:"writing", prompt })`。仍用上方结构，把“任务性质”写为写作／润色／风格优化，并在“希望输出”写明文体、受众、篇幅与必须保留的事实；Advisor 给写作稿或修改建议，最终由 Operator 整合交付。
- 后续轮次可用同一结构标明“补充证据／继续评审／修订计划／复盘”，或对 Codex 用 `codex_continue` 续同一线程。
- **常用询问句**：开局“请帮我找观察盲区、提出竞争解释与最关键未知”；修订“哪些前提已失效，任务/验收怎么改”；验收“不要相信自述，按证据逐项判 PASS/FAIL/UNVERIFIED 并给残余风险”。

## 5. 多轮咨询与证据回传

1. 提交问题与事实后，用 `codex_wait` 或读取结果等待可见回答；不把 accepted 当完成。
2. Advisor 若要求补充证据，Operator 用自身 DSH 工具核验，再把真实结果回传给同一会话：Codex 用 `codex_continue`，Antigravity 再调 `antigravity_consult`。
3. 对方案要求具体步骤、验证方式、残余风险和回退；对未验证推断要求标注。
4. Advisor 自己用 Harness 工具产生的工件或结论需说明来源；Operator 必须独立核验后再用于正式交付。
5. 常态闭环：邀请→ADV 独立研判→OPE 核验/执行→回传新证据→修订/验收→复盘。接受或拒绝建议都记录依据；复盘提炼的教训作为下一轮观察与定向输入，而不是一次性仪式。

## 6. 专用终端与双历史

- **纯显示、与 CLI 生命周期解耦**：右侧 Advisor 终端只是本地会话日志的显示 UI。打开、关闭、切换标签、页面定时轮询或浏览器卸载不会启动、保留或终止 Advisor CLI；页面不发送租约、心跳或额度刷新请求。CLI 生命周期由宿主工具回合与外部 Harness 独立管理。流式输入输出在运行期间增量写盘，页面按本地持久日志重建，允许轮询与落盘延迟；重开页面可回放已完成回合与已落盘的运行中输出。
- **仅显示运行态**：界面只显示 CLI 空闲／运行中与回合状态，不再有临时运行、持久运行、租约数或回收等与页面绑定的状态。`停止本轮`是用户显式取消当前回合的控制，不是页面生命周期钩子；不点击它时关闭页面不影响回合继续运行。
- 右侧 Advisor 终端顶部在 Codex 专用终端与 Antigravity 专用终端之间切换；每个 DSH 会话绑定各自的历史、会话 ID 与日志。
- 两侧历史独立；Operator 输入、Advisor 类型标签、正式回复、工具进度与用量可见。`思考` 只显示阶段，不展示隐藏思维链。
- 无 Antigravity 会话时输出框显示「当前会话无对应 Antigravity 会话」；调用成功后显示真实历史。
- 停止按钮常驻：对应后端运行中可用，空闲或不可用时沿用原红色淡化禁用；只取消当前会话活动回合。
- 终端是插件自有只读显示界面，不是 Agent 普通终端；不能用 `terminal_*` 控制。

## 7. 权限、隐私与错误

- Codex CLI 的原生权限由外部 Codex Harness 自管，默认走官方 workspace-write；Antigravity 权限由 Antigravity Harness 管理，默认 request-review，不自动跳过审批。
- 两者都不受 DSH 沙箱代管；插件不读/存凭据，不代理模型 API。Advisor 外部动作不构成 DSH 授权。
- 保留真实状态：失败、取消、超时、空回答分开处理，不伪造成功。

## 8. 写作路由补充

- 写作按需优先 Gemini：`antigravity_consult({ task_kind:"writing", prompt })`；当前落到 `gemini-helium-xhigh`，是当前写作首选，不降到已非默认的旧 Medium 档。
- 普通分析、代码、规划使用各自通用最优模型与最高档；写作任务需按实际任务判断，不把普通回答一律路由到 Helium。写作前的框架梳理、证据组织与成稿验收同样可先邀请 ADV 共析，但普通工程分析不因输出自然语言就改路由到写作模型。

## 9. 对 ADV 降智保持警觉

- **警觉义务**：OPE 对 ADV 的建议、方案、评审与回复保持基本质量审查，不把模型身份、历史表现或高思考档当作正确性保证。普通模式下 Operator 仍对分析、执行与最终回复负责，不把核查责任外包给 ADV。
- **明显降智特征**：例如反复忽略明确要求／已确认事实／已有工具证据；被纠正后仍重复同一错误；逻辑明显自相矛盾或循环空转；凭空编造文件、工具、结果或验证；相对同一任务的既往输出质量断崖式下滑。单次笔误、任务困难、合理分歧、额度或网络／工具失败、取消和截断不是降智的同义词。
- **暂停而不静默绕过**：出现明显降智特征时，立即暂停向该 ADV 发起新的咨询、续聊或续写，停止采纳可疑输出作为行动依据；轮次已结束则不再继续使用该会话，仍在运行且可安全取消时使用既有停止路径，否则记录实况并等待。不要擅自改派另一后端或悄悄改写成自己的答案并宣称 ADV 成功；是否重试、改时再开或切换由用户决定，除非用户已有明确的自动回退授权。
- **如实向用户汇报**：用具体证据说明判断，例如哪些要求被忽略、哪两段互相矛盾、哪项文件／工具／结果并不存在或与回读不符；说明这是质量判断而非确定诊断，并列出不确定性。报告受影响的后端、模型／会话、哪些输出因此不可靠或未验证、已暂停哪些动作、哪些本地核验与安全进展仍有效、剩余工作以及可选项（等待后重试、稍后恢复、由用户改选其他路由）。不伪造系统告警、不把质量异常说成已确认的官方故障，也不因判断而擅自修改持久会话许可；如用户需要禁用本会话工具，提示可用 Composer 的 `Advisor CLI` 胶囊。
- **指纹旁证的使用边界**：OPE 可在观察到疑似质量异常时调用 `adv_model_fingerprint` 获取第三方建议。默认 `gpt-5.6-luna`、low、单样本单轮，避免无谓额度消耗；该通道只走 Codex，不用于采样 Antigravity。结果只表示与参考库的模型指纹相似度，不等于智力、可靠性或降智结论；样本不足、模型拒答或 `FINGERPRINT_UNSCORED` 是检测无效，不是降智证据。汇报时须把“观察到的行为证据”和“第三方指纹建议”分开，说明样本量与不确定性，不能把责任外包给分数，也不能仅凭分数暂停或恢复 ADV。


## 10. ADV 常态化使用自检

- 我是否明确说明了 OPE 的 agent 身份并要求 agent-to-agent 语域，避免让 ADV 误把内部协作用面向用户的输出策略处理？
- 我是否在 OODA 起始就主动邀请 ADV 帮看盲区、假设和未知，而不是等到卡住或失败？
- 方案/任务修订、关键证据变化、验收、失败复盘时是否常态回请，并给出可核验事实而非诱导性结论？
- 是否保持成本纪律：聚焦上下文、复用线程、小步迭代、核验后回传证据，不把“请顾问”变成重流程或纯背书？
- 是否保留边界：建议不是授权、事实与推断分开、OPE 对交付负责、降智警觉与用户许可优先？
