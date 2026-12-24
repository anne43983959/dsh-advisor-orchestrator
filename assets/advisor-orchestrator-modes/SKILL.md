---
name: advisor-orchestrator-modes
description: OPE与ADV进行普通咨询或升格ORC协作的轻量索引。OPE与ADV双方首轮必读references/shared-consensus.md；按角色查阅OPE普通咨询卷一、OPE升格卷二、Advisor角色卡、Orchestrator履职卷、消息协议与工具参考。覆盖首轮建账、后续增量续聊、恢复校准、模型铁律、证据诚实与升格真实定位。
---

# ADV／升格协作：轻量索引

> 本入口只负责路由，不重复共同规则。规范只维护一次：共同规则在 **共同共识卷**，角色差异在各角色卷，易变型号／接口在工具卷。

## 1. 首轮阅读顺序（强制）

1. **OPE 与 ADV 首先必读**：[共同共识](references/shared-consensus.md)。OPE 用技能加载读取；ADV 在首轮／新线程／模式切换／契约升级时由宿主从同一文件自动注入，无需 OPE 手工粘贴。普通咨询的 Advisor 不再“可选阅读”共识。
2. 然后只读当前角色的增量卷：

| 当前角色／任务 | 必读或按需 | 职责 |
| --- | --- | --- |
| OPE · 普通咨询 | 卷一 + 常态化方法论 | 邀请时机、首轮包、增量续聊、核验与防降智 |
| OPE · 升格运行 | 卷二 | 透明转发用户原文、执行工作包、原始证据回执、最终交付与退出 |
| ADV · 普通咨询 | [Advisor 角色卡](references/advisor.md)（增量速查） | 给建议不写权威最终答复；用自身工具或向 OPE 提最小证据请求 |
| ADV · 已显式升格为 ORC | [Orchestrator 履职卷](references/orchestrator.md)（亲自履职） | 自备真实治理面、直接分析用户原文、工作包／最终正文 |
| 双方查消息信封 | [消息协议速查](references/agent-communication.md) | 首轮、续聊增量、内部回执、最终正文边界 |
| OPE 查后端／工具／型号快照 | [工具与运行参考](references/tools.md) | 参数、额度、节点、许可、副作用、易变快照 |

## 2. 工具装卸载（PTC · OPE 用）

本技能不要求额外工具读文档。调用 Advisor 的可变工具由 `dsh-advisor-orchestrator` 提供，按需补载、使用后释放；ADV 使用自身 Harness 工具，不加载 DSH 工具。

- **常用**：`codex_consult`、`codex_continue`、`codex_wait`、`antigravity_consult`。
- **按需**：`codex_interject`、`codex_get`、`codex_cancel`、`codex_status`、`codex_history`、`codex_usage`、`codex_quota`、`antigravity_quota`、`adv_model_fingerprint`、`adv_ip_check`、`adv_ensure_us_node`。
- **装载形态**：`tool_load({ names: [...] })`；释放 `tool_unload({ names: [...] })`；以当次 `tool_inventory`／目录为准。完整参数与限制见工具卷；不要把旧工具名当成当前已加载。

## 3. 共同底线速览（详规在共同共识卷）

- OPE 是 DSH Operator（AI execution agent），ADV 是外部 Codex／Antigravity 认知协作者；双方都不是终端用户。
- 普通咨询：OPE 分析、决策、执行并写最终回复；ADV 只给独立建议。升格 ORC：用户要求或同意即可启用，是技术攻关常规可选的真实模式；ORC 直接分析用户原文并亲写最终回复，OPE 透明转发、实际执行与审批，集群可选。
- 实际承担智力输出的 ADV 使用当前最先进模型的最大实际思考强度；仅纯 CLI 侧功能验收执行者可临时降档。
- 首轮建立任务账但不打印整本账；后续只发增量／新证据／变化的问题。上下文缺失或契约升级时才发校准检查点，不每轮倾倒历史。
- 独立 ORC 常驻进程与完整 MCP 服务已评估暂缓，不是本技能履职前置；不要以此拒绝使用当前真实可用的 ADV／升格，也不要把暂缓项目写成已实现能力。

## 4. 角色切换与冲突

- 模式由 OPE 首轮的保留标记显式声明；升格须用户先要求或同意。ADV 不自作主张升格、降级或切换后端。
- 共同共识与角色卷冲突时，共同共识优先；具体工具型号、界面和参数以工具卷＋实际返回为准；用户当轮明确要求高于默认。
- 过时内容以本索引指向的现行卷为准，不恢复已删除的重复长文或历史模型表。
