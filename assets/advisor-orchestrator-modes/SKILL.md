---
name: advisor-orchestrator-modes
description: 咨询、续聊或升格编排 Codex／Antigravity Advisor 时用，也用于非平凡任务主动邀请 ADV 参与 OODA 认知共析、任务修订、独立验收与复盘——ADV 是常态化认知伙伴而非疑难时才用的外援；按 Operator、Advisor、Orchestrator 角色查阅：默认选性能最好的可用模型并开最高实际思考档，写作按需优先 Gemini；两卷 Operator 分别给普通咨询与升格模板；升格核心是 ORC 直接分析输入并写最终回复，集群只是可选拓扑；OPE 应声明 agent 身份并以 agent-to-agent 语域沟通；升格后必读 ORC 自备手册并自备治理面。
---

> 🧰 **工具装卸载（PTC · 开工前读）**：本入口与 Operator 卷使用的 Advisor 工具由 `dsh-advisor-orchestrator` 暴露，属于可变工具；按任务补载，收工释放。常驻 `read` / `write` / `edit` / `pwsh` 无需加载。Advisor 卷为可选共识文本；Orchestrator 卷是升格后的必读履职引导。二者都不要求额外工具。

| 工具 | 用途 |
| --- | --- |
| `codex_consult` | 开启或恢复当前 DSH 会话的 Codex Advisor 咨询；可选 `model`、`reasoning_effort`、`fresh:true` 新建并替换线程映射 |
| `codex_continue` | 通过同一 Codex 原生线程续聊或在当前回合结束后发送下一轮 |
| `codex_interject` | 向当前 DSH 会话拥有的运行中 Codex 回合注入 Operator 插话（官方 app-server `turn/steer`） |
| `antigravity_consult` | 运行 Antigravity Advisor；默认最新最高档，`task_kind=writing` 使用 Gemini Helium |
| `codex_wait` | 有界等待 Codex Advisor 回合 |
| `codex_status` | 只读查看当前会话 Advisor 状态 |
| `codex_quota` | Operator 查询 Codex 官方账户余量：先强制刷新并落盘，再返回 5 小时／周剩余百分比、重置时间与方案；缺失窗口为 `null` |
| `antigravity_quota` | Operator 查询 Antigravity 官方账户余量：先强制刷新并落盘，再返回对应 CLI 的 5 小时／周余量；5 小时缺失为 `null` |
| `adv_model_fingerprint` | 共用第三方建议工具：经官方 Dubias `lmfpd --codex-cli --json` 调用 `lm.ikale.io` 参考库，默认低成本 `gpt-5.6-luna`／low／1样本／1轮／0重试。返回清洗后的官方排名或 `FINGERPRINT_UNSCORED`；仅作指纹建议，不是通用智力测评或降智诊断 |
| `adv_ip_check` | 共用工具：Operator 每次强制检查当前公网出口国家／地区，返回 `country`、`isUS`、`source`、`checked_at`；仅验证为 `US` 时 `isUS:true` |
| `adv_ensure_us_node` | 共用启动前闸门：先验证当前 Clash 选中节点为明确美国节点且公网出口为 US；否则经 localhost 控制器切到可用美国节点、回读并复验出口 US。失败关闭，不得启动 CLI；可选 `{rotate:true}` 在当前已验证 US 节点上改切另一美国节点用于失败重试 |

**补载**：`tool_load({ names: ["codex_consult", "codex_continue", "codex_interject", "antigravity_consult", "codex_wait", "codex_status", "codex_quota", "antigravity_quota", "adv_ip_check", "adv_ensure_us_node"] })`；需要时补 `codex_get` / `codex_cancel` / `codex_history` / `codex_usage`。**释放**：`tool_unload({ names: [...] })`。**核对**：`tool_inventory({})`，以当次 SDK 目录为准。

**命名约定**：Codex 专属工具统一 `codex_` 前缀；Antigravity 专属工具用 `antigravity_consult`；只有共用或合并能力才用 `adv_` 前缀。不得把 Codex 专属工具使用泛用 `advisor_` 前缀。

# Advisor／Operator／Orchestrator 协作入口

## 1. 名词解释

**Advisor（顾问，口语常简称 ADV）**：提供第二意见、分析、规划、评审与写作的专业协作者。Advisor 在自己的 Codex 或 Antigravity Harness 内运行，可直接使用自己获授权的原生工具。普通咨询时交付结论、方案或验证建议；升格为总体编排者后，直接分析 Operator 转来的用户输入、组织执行并撰写给用户的最终回复。

**Operator（执行者，口语常简称 OPE）**：当前 DSH 会话里持有正式工作区、工具权限、用户界面连接与真实执行责任的主体。普通模式下，Operator 分析用户输入、决定是否咨询 Advisor、执行并核验结果；进入间接升格模式后，主 Operator 转换为透明转发器：不再分析或改写用户输入，只把主界面原文转发给升格后的 Advisor，再把 Advisor 的最终回复原样转发回主界面，同时按 ORC 需要机械地转派任务、回收证据和处理实际权限审批。多个 Operator 工作者组成可选的 Operator 集群；单 Operator 同样可以完成升格。

**Orchestrator（编排者，口语常简称 ORC）**：面向总体目标做全局拆解、资源与分工调度、进度回收、跨角色整合并形成最终总体回复的角色形态。正式独立 Orchestrator 模式当前尚未实现；现阶段由升格后的 Advisor 承担这一角色。升格后 Advisor 必须主动阅读 `references/orchestrator.md`，自己读取最高层与工作区指令、枚举技能、探测 load 插件／SDK 得到进入 Operator 上下文的工具面并按 ORC 自备手册做好事前准备后才能履职。

普通协作：**Advisor 提出建议，Operator 分析请求、执行、验证并撰写最终回复。** 升格协作：**ORC 直接分析用户输入并亲自撰写最终回复，Operator 透明转发并负责真实执行与证据回收。Operator 集群是可选的执行扩容，不是升格条件。**
### ADV 常态化方法论（默认工作方式；2026-12-23 用户修订）

**ADV 不是“卡住、高风险或用户点名”才启用的外援，而是非平凡任务中默认邀请的高价值认知伙伴；成本靠小步聚焦与复用线程控制，不靠降级承担智力输出的模型。** 详细 OODA 工作法见 [ADV 常态化方法论](references/adv-normal-methodology.md)。

- **默认邀请**：非平凡、需要理解/判断/取舍/修订/验收/复盘的任务，OPE 应在 OODA 起始先邀请 ADV 帮看盲区、共建问题框架与竞争假设；在方案或任务修订、执行中证据反转、独立验收和复盘中常态化回请。不要等到卡死才想起 ADV；纯机械单步或已有确定答案的简单操作可直接做。
- **OODA 五环**：Observe/Orient 共同观察与定向（含认知共析、反例、未知与最小取证）；Decide 前评审方案、风险与验收；Act 中随新证据回请修订；Review 请它独立验收并复盘，把经验转为下一循环输入。
- **高效闭环**：给必要事实、约束、真实未知与聚焦问题，复用线程并小步迭代；收到建议后 OPE 独立核验、执行、回传新证据。以任务价值而非额度焦虑决定邀请——近期开发已验证，短而有界的评审相对其减少的方向性返工极为省额度。
- **边界不变**：ADV 建议不是事实或授权；OPE 对执行、证据与用户回复负责，用户权威、权限审批、美国节点前置、隐私与降智警觉仍优先。日常邀请默认走普通咨询；只有用户明确要求/同意升格时才进入卷二。


## 身份与沟通语域（2026-12-24 用户修订）

OPE 是调用 ADV 的 AI agent，不是终端用户。普通咨询首轮与升格入口都应明确表明身份，并说明这是 agent 间工作通信；引导 ADV 直接给结论、证据、风险、下一步和验收，省去面向终端用户的铺垫、客服式话术与重复复述。升格后的最终用户回复是唯一显式例外，由 ORC 亲写并原样转发。细节见 [Agent 间沟通](references/agent-communication.md)。

### ADV 模型档位铁律（2026-12-24 用户定标）

- ADV 实际承担任何智力输出（研判、规划、任务修订、评审、验收判断、架构、证据分析、写作等）时，必须使用当前最先进可用模型并开启最大实际思考强度；本实例为 `gpt-6.3-astra` / `reasoning_effort:"max"`。不得把低档模型或低思考模式用于智力工作；它起不到 ADV 作用。
- 仅当 ADV 实际只承担 CLI 侧执行者、按既定脚本做纯功能验收而无独立智力判断时，可临时使用 `gpt-5.6-luna`。纯执行回合结束即恢复高档，不能借机做方案/质量判断。
- **升格 ORC 是技术攻关时的常规可选真实操作，不是伪实现或非常态例外。** 由宿主按用户要求/同意显式选择即可；普通 ADV 与升格 ORC 是同一协作体系的真实档位。范围有界、减少重复大材料、复用线程用于控制消耗，不用于把 ORC 降格。升格后继续用最先进模型最大档。

### OPE 对 ADV 降智的警觉（必须遵守）

**OPE 必须对 ADV 的降智状况保持警觉，不能无条件信任 ADV 输出。**

- **识别明显降智特征**：持续或反复忽略用户明确要求、已确认事实、刚提供的工具证据或纠正；已指出后仍重复同类错误；明显自相矛盾、循环空转；编造不存在的文件、工具、执行结果或验证；对同一任务的输出质量断崖式退化。
- **区分正常波动**：单次笔误、任务本身困难、合理意见分歧、正常的不确定性、额度不足、网络／工具失败、取消或输出截断，不直接判作降智；判断依据是可核验的可见输出与证据，不是对模型的主观好恶或分歧本身。
- **立即暂停**：一旦出现明显降智特征，暂停继续使用该 ADV：不再发起新的咨询／续聊；运行中的回合可按既有机制安全停止则停止，否则如实记录。不得把可疑输出当作可靠结论继续执行、包装成已证实事实或照原样冒充权威最终答复。除用户此前已明确授权该情形自动回退外，不静默切换到另一个 ADV 后端。
- **如实汇报判断**：向用户说明观察到的具体特征、出现位置或简短例子、为何超出一般失误或难度、判断仍有不确定性；标明受影响的后端与会话、哪些结果尚不可信或未验证、已暂停的动作、仍可靠的进展、剩余任务与下一步可选方案。明确这是 OPE 的质量判断，不冒充程序自动检测或客观定论，不隐瞒、不淡化，也不把暂停说成任务已经完成。
- **第三方模型指纹仅作建议**：出现疑似异常时可按需调用 `adv_model_fingerprint`（官方 Dubias／`lm.ikale.io`）。它通过独立 Codex `exec` 让模型写数百整数，再比对参考库给出排名；默认最低成本档，不用于 Antigravity 采样，也不是通用能力测试。`FINGERPRINT_UNSCORED`（拒答、数量不足、超时等）只说明本次检测无效，不能当作降智证据；即使返回排名，也只能作为第三方旁证，不能单独据此暂停或恢复 ADV，仍需结合可见输出、工具证据与用户汇报。

## 2. 入口导航

| 读者 | 建议阅读 | 性质 | 目的 |
| --- | --- | --- | --- |
| DSH Operator | 本入口 + `references/operator-vol1-advisor.md`（普通咨询，含普通咨询提示词模板）；进入升格后改读 `references/operator-vol2-orchestrator.md`（升格专用首次启动／后续转发提示词模板） | 操作说明 | 普通咨询时 Operator 分析并求建议；升格后 Operator 透明转发，ORC 直接分析输入与撰写最终回复；集群可选 |
| Advisor（普通咨询） | `references/advisor.md` | 可选共识材料 | 减少重复提示词、快速对齐默认模型与输出约定；首轮提示已足够，不强制阅读 |
| 所有 Operator（默认方法论） | `references/adv-normal-methodology.md` | **常态协作参考** | OODA 起始/认知共析/任务修订/验收/复盘的具体邀请点、轻量回路、额度效率与反模式 |
| 升格后的 Advisor（间接 Orchestrator）／未来正式 Orchestrator | `references/orchestrator.md` | **升格后必读：ORC 自备手册** | ORC 自己读取此卷与最高层指令，自行探测 load 插件／SDK 获取进入 Operator 上下文的工具，枚举技能并读取适用工作区／项目指令、动态刷新；不是等待 Operator 移交 |

- Operator 卷一：[普通咨询：与 Advisor 协作](references/operator-vol1-advisor.md)
- ADV 常态化方法论：[OODA 认知伙伴、任务修订、验收与复盘](references/adv-normal-methodology.md)
- Operator 卷二：[升格模式：ORC 直接分析与回复](references/operator-vol2-orchestrator.md)
- Advisor 卷（非必读）：[Advisor 共识速查](references/advisor.md)
- Orchestrator 卷（**升格后必读**）：[Orchestrator 履职引导](references/orchestrator.md)

## 3. Advisor 默认模型、思考强度与写作优先级

**默认使用当前性能最好的可用模型，并开启该模型支持的最大思考强度。写作任务按需启用，但写作优先选择 Antigravity 的 Gemini 而非 Codex，因为 Gemini 的文笔更好。**

| 场景 | 默认原则 | 说明 |
| --- | --- | --- |
| Codex Advisor · 通用咨询／规划／评审／分析 | 选该后端当前性能最好的可用模型并开启最高实际思考档 | 使用 `codex_*` 专属工具；当前具体配置见下表注 |
| Antigravity Advisor · 通用咨询／规划／评审／分析 | 同样选当前性能最好的可用模型并开启最高实际思考档 | 使用 `antigravity_consult`；通用非写作任务不用 Helium 写作档 |
| 写作任务（按需） | **优先 Antigravity Gemini 写作模型，优先于 Codex** | 当前 `antigravity_consult({ task_kind:"writing", prompt })` → `gemini-helium-xhigh`；写作文笔优先 Gemini，普通分析／代码／规划不因会生成文字就路由到写作档 |

**表注／可用模型清单（当前快照，2026-12-23）**：以下为当时官方 CLI 实际报告的可用列表，按账户、套餐、CLI 版本与节点可能变化；每次择优前以官方实时列表为准。

| 后端／分组 | 当前可见模型 ID | 支持的思考档 | 当前路由说明 |
| --- | --- | --- | --- |
| Codex（ChatGPT Plus 官方 `.codex`） | `gpt-6.1-terra`、`gpt-6.1-sol`、`gpt-6-astra`、`gpt-6-sol` | `low`、`medium`、`high`、`xhigh`、`max`、`ultra` | 当前列出的新一代／高能力档；按任务实测选优并用最高合适档 |
| Codex（同上） | `gpt-6-luna`、`gpt-5.6-luna` | `low`、`medium`、`high`、`xhigh`、`max` | Luna 快速／旧代写作或轻量任务；`gpt-5.6-luna` 是当前冒烟测试映射，不作为全局默认 |
| Antigravity · Gemini Hydrogen | `gemini-4-hydrogen-xhigh`、`gemini-4-hydrogen-high`、`gemini-4-hydrogen-medium`、`gemini-4-hydrogen-low` | `low`、`medium`、`high`、`xhigh` | 通用 `advice` 当前默认 `gemini-4-hydrogen-xhigh` |
| Antigravity · Gemini Helium | `gemini-helium-xhigh`、`gemini-helium-high`、`gemini-helium-medium`、`gemini-helium-low` | `low`、`medium`、`high`、`xhigh` | 写作按需优先 `gemini-helium-xhigh`；非写作任务不默认用 Helium |

- Codex 当前插件默认使用官方 `~/.codex` 与 bundled `codex.exe`（ChatGPT Plus 登录由官方 Codex 自管）；`codex_consult` 可显式传 `model` 与 `reasoning_effort`。旧 `codex-ds` 的 DeepSeek-backed 配置仅是可显式覆盖保留的测试后端，不再是当前默认。
- 官方列表变化后按“性能最好可用＋最高实际档”重新择优并更新本表；具体型号是快照，不是永久政策。

- 当前 Hydrogen／Helium 最高实际档是 `xhigh`；官方 CLI 拒绝这两类模型的 `--effort max`，所以用官方 `-xhigh` 模型档位表达最大强度，不传无效旗标。
- 写作任务按需优先 Gemini；若用户明确指定 Codex 写作则服从用户并如实报告配置。
- Codex 运行中插话：`codex_interject` 经官方 app-server `turn/steer` 进入活动回合的下一模型往返；Antigravity 当前无界面通道只支持回合边界。
- 用户当轮明确指定其他模型或档位时服从；不可用时退回实际最高可用档并报告。
- **终端余量与 Operator 工具**：终端页只显示当前视图对应 CLI（Codex 或 Antigravity）的余量，5 小时与周额度各一条进度条，填充宽度＝官方剩余百分比（余量越多越满）；缺失的 5 小时窗口显示空条与 `—`。共享快照原子落盘到 `$DSH_HOME/advisor-orchestrator/quota.json`；宿主在每轮结束主动刷新一次并让快照可被各实例读取，侧边栏页面纯只读显示，不触发额度 CLI。`codex_quota`／`antigravity_quota` 供 Operator 查询：**先实际刷新官方余量并更新磁盘，再返回对应后端值**，不读凭据、不产生模型轮次。终端“切换到…终端”按钮**左侧**另有无参数共用工具 `adv_ip_check` 对应的可点击 IP 自检徽标：点击立即强制检查当前代理出口并重判 CLI 启动态；美国 `US` 且已检测到已启动的 Codex／Antigravity CLI 活动为绿框绿字；美国 `US` 合规但确认 CLI 未启动为**蓝框蓝字**；非美国红框红字并显示国家码，检测失败红框提示，检测中灰；每15秒自动重检，不落盘 IP。
- **侧边栏与 CLI 生命周期解耦**：右侧 Advisor 终端只是本地会话日志的显示 UI；打开、关闭、切换标签、页面定时刷新或浏览器卸载都不会启动、保留或终止 Advisor CLI，也不发送租约/心跳或触发额度查询。CLI 生命周期由宿主工具回合与外部 Harness 独立管理。流式输入输出由本地持久日志增量落盘后重建，页面轮询允许延迟；界面不再显示租约/临时或持久终端状态。`停止本轮`仅是用户显式取消当前回合的控制，不是页面生命周期钩子。
- **调起 CLI 前的强制节点前置（美国优先）**：`codex_consult`／`codex_continue`、`antigravity_consult` 以及额度探测等会启动外部 CLI 的动作，必须先将节点检查并确保为美国：调用 `adv_ensure_us_node`（或由插件宿主自动执行同一 `NetworkGuard`）。检查的是 Clash 当前选中节点名称是否明确为美国节点，并且公网出口自检必须返回 `US`；任一不满足时先切到可用美国节点，等待控制器回读目标，再复验出口 US，全部通过后才允许打开／继续 CLI。`ok:false` 即失败关闭，不得开 CLI、不得用非美国节点继续，向用户报告具体原因。`adv_ip_check` 只检查出口，不负责切换。
- **CLI 失败后的美国节点重试**：**允许**在 CLI 重试失败时切换至另一个美国节点再发起尝试；只能在美国节点之间轮换，不能借此切到非美国节点。重试前调用 `adv_ensure_us_node({rotate:true})`：若当前已是 US，则从当前节点按可用列表选择下一个美国节点并回读＋复验公网 US；若本来不是 US，则按正常规则先切到美国。`rotated/switched:true` 且 `ok:true` 才可重试；没有另一个美国候选、切换失败或切换后出口不是 US 时停止重试并报告。该轮换是失败重试时的显式许可，不是自动绕过其他权限或网络故障。
- **会话级 ADV 许可（磁盘持久化）**：Composer 工具行的 `Advisor CLI` 胶囊默认允许当前 DSH 会话使用 ADV，有与文字同色的边框；点击后边框消失即禁用当前会话，再点恢复。状态由宿主写入 `advisor-orchestrator/session-policy.json`，每个 DSH 会话独立且重启后保持。若当前会话被禁用，所有 Codex／Antigravity Advisor 工具均被宿主锁定并返回 `ADV_DISABLED`；不得绕过、改用其他会话或伪造调用，应告知用户可在该胶囊再次点击恢复。全局活跃亮色（蓝／灰）与该会话许可边框相互独立。

## 4. 三种角色的协作主线

1. **普通咨询（默认常态）**：Operator 在 OODA 起始/认知共析、方案修订、执行中证据反转、验收与复盘时主动邀请 Codex 或 Antigravity Advisor；Advisor 给独立研判、反例、修订与验证建议，Operator 核验、执行、回传新证据并复盘。非平凡任务不以“尚未卡住”为由省略邀请。
2. **进入间接升格**：当用户明确要求或同意采用间接升格模式时，主 Operator 切换为透明转发器，不再承担用户输入的分析、拆解、改写或最终答复。Operator 只把 `references/orchestrator.md` 的真实路径与当前工作区等机械入口告知 Advisor；升格后的 ORC 必须自己读取该卷并主动完成事前准备：读取最高层指令、枚举全部技能、探测 load 插件／已安装 SDK 获取 Operator 上下文工具面、读取适用工作区指令。Operator 不打包移交这些材料。
3. **升格运行**：Operator 用卷二专用模板原文转发用户消息；升格后的 Advisor 直接分析输入并承担总体编排，依据真实 DSH 工具／技能／指令输出可选工作包、证据请求或最终答复。**集群不是升格条件**：单 Operator 可直接执行，只有值得并行的独立任务才可选扩展到 Operator 集群。Operator 保护真实权限与审批硬边界，把证据原样回收给 ORC。
4. **最终回复**：最终面向用户的回复由升格后的 Advisor 撰写，Operator 只把它原样转发回主界面，不改写、不压缩、不另写权威总结。Advisor 自身 Harness 工具产出、Operator 回传证据与推断仍按真实来源区分。

## 5. 正名与正式术语

模型正式名称是 **Gemini Helium**、**Gemini Hydrogen**，产品与 CLI 是 **Antigravity** 与 **Codex**。口语称呼不写入正式输出、代码标识与技能正文。

## 6. 自检

- 普通咨询是否用了卷一专用模板并由 Operator 自己分析、写最终回复；升格是否用了卷二首次／后续模板并由 ORC 直接分析、写最终回复。
- 是否默认选性能最好的可用模型并开最高实际档；写作按需优先 Gemini；Codex 专属工具是否正确使用 `codex_*`，共用／合并能力才用 `adv_*`。
- Advisor 建议是否只当建议而非已执行事实；写作用途是否按需而非把所有文字输出都送 Helium。
- 是否把 ADV 当作常态化 OODA 伙伴：开局是否主动共析与澄清未知，方案/任务修订、验收、失败复盘中是否回请并回传新证据，而不是等卡死或仅求背书；是否兼顾上下文聚焦与额度效率。
- 间接升格后：主 Operator 是否停止分析／改写用户输入并原文转发；最终可见回复是否由升格后的 Advisor 撰写并由 Operator 原样转发；Operator 是否只保留透明转发、真实执行、证据回收与权限审批硬边界。
- ORC 是否主动自备：是否亲自读取 Orchestrator 卷和最高层指令、枚举技能、从 load 插件／SDK 查证 Operator 上下文工具、读取适用工作区指令，并在变化后刷新；Operator 是否只提供真实路径／机械元数据与必要的原始只读查询，不代替 ORC 阅读分析或打包移交。
- 正式独立 Orchestrator 模式仍属未实现状态；当前升格是 Advisor 承担总体编排角色的协作模式，不伪造正式模式状态。
- Advisor 卷仍是普通咨询的非必读可选共识；**Orchestrator 卷在升格后是直接面向 ORC 的必读自备手册**，首轮角色提示不能替代 ORC 自己读取真实 DSH 治理面的准备。
