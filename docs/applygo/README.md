# 简投 ApplyGo · 文档入口

2026-12-07当前：源码/生产0.16.118/content v49。UX-01至04限定完成：进度读取有限恢复、AI服务/用途状态区分、零候选分析禁用、拟填值常显及缺值禁用。32相关单元、13隔离浏览器、类型/构建及218文件/117回退校验通过；真实模型/实站写入0，生产任务内AI仍关闭、用户Chrome加载未核实。见[交付说明](../ai-engine/UX-118-IMPLEMENTATION.md)。以下117及更早记录为历史。

2026-12-07当前：源码/生产0.16.117/content v49，AG-046无分区泛标签误匹配已做共性保护；167相关单元、16隔离浏览器分批通过，218文件及116回退校验通过。M4数据未改（24已审定/8待另一实际审核者），真实E1/S0未完成、新AI门禁仍关闭。用户Chrome加载117未核实。见[修复交付](../ai-engine/AG046-FIX.md)。以下旧版本及人审批次是历史。

2026-12-07：M4离线工具已限定完成，32条合成待审样本、独立审核页、预标注/审核导入、分组隔离/冻结和E0/E1记录评测已提供；77项相关单元、2项本地浏览器场景通过。人工批准0、真实样本/模型输出0，E0已执行但正式计分0，比率null；E1尚未真实运行，M4/S0整体未验收。生产仍0.16.116且218文件哈希不变，新入口继续关闭。先审核开发集16条，见[M4工具与审核说明](../ai-engine/M4-OFFLINE-EVAL.md)。

当前0.16.116 / content v49。M3长期用途授权/撤销、可配置预算与分批、模型传输复用、每任务用量及人工采用建议已完成研发和隔离验证：127项相关单元、16项隔离浏览器通过。生产构建的新入口仍关闭，并已独立加载实际生产包核实零模型请求；按D-014先完成M4/S0评测，再评审S1/S2开放，不将工程通过当模型质量。原本地与手动AI可用。详见[M3B交付](../ai-engine/M3B-IMPLEMENTATION.md)。以下115及更早章节按历史范围保留。

更新2026-12-03，现行产品**0.16.111/content v49**。本次为文档整合，不修改产品、不重跑历史验收。当前可以进入个人使用/小范围真人试用；真人0、商店未提交，复杂字段仍可能人工。

## 按职责阅读

| 目的 | 当前唯一入口 | 要回答的问题 |
| --- | --- | --- |
| 先了解项目 | [PROGRESS.md](PROGRESS.md) | 做到了哪里，接下来谁做什么 |
| 产品与范围 | [CONSUMER-PRODUCT-PLAN.md](CONSUMER-PRODUCT-PLAN.md) | 用户场景、主路径、已做与未做 |
| 技术实现/接入 | [TECHNICAL-ARCHITECTURE.md](TECHNICAL-ARCHITECTURE.md) | 模块边界、组件/数据/授权/恢复/回退 |
| 交互细则 | [INTERACTION-SPEC.md](INTERACTION-SPEC.md) | 每步反馈、状态计数、取消/错误/人工出口 |
| 工作台/结果专题 | [WORKBENCH-IA.md](WORKBENCH-IA.md)、[FILL-SETTLE-UX.md](FILL-SETTLE-UX.md) | 导航、来源、版本、待办归并与收束 |
| 当前任务 | [KNOWN-ISSUES.md](KNOWN-ISSUES.md) | 限定完成、待真人/外部输入、后续选做 |
| 管理与维护 | [PROJECT-MANAGEMENT.md](PROJECT-MANAGEMENT.md) | 依赖、优先级、关闭标准、如何避免重复验收 |
| 开发接手 | [DEVELOPER-HANDOFF.md](DEVELOPER-HANDOFF.md)、[AGENTS.md](../../AGENTS.md) | 阅读顺序、代码入口、约束和交付方式 |
| 证据/门禁 | [ACCEPTANCE.md](ACCEPTANCE.md)、[RELEASE-GATES.md](RELEASE-GATES.md) | 何种范围过了、哪些不能宣称 |
| 用户实际操作 | [USER-RELEASE-GUIDE.md](USER-RELEASE-GUIDE.md)、[用户教程](../用户使用教程.md) | 如何用、如何人工收尾与反馈 |
| 真实使用反馈 | [REAL-USER-TEST-PLAN.md](REAL-USER-TEST-PLAN.md) | 6任务、匿名记录、真人0与后续分析 |
| 发布准备 | [STORE-SUBMISSION.md](STORE-SUBMISSION.md)、[RELEASE-0.16.111.md](RELEASE-0.16.111.md) | 包/文案/截图与发布者剩余事项 |
| 隐私/安全/来源 | [隐私](../../PRIVACY.md)、[安全](../../SECURITY.md)、[许可](../../LICENSE)、[第三方声明](../../THIRD_PARTY_NOTICES.md) | 数据处理、报告和版权边界 |
| 全部文档 | [DOCUMENT-CATALOG.md](DOCUMENT-CATALOG.md) | 每份文档是现行规范、版本证据还是历史参考 |

## 机器摘要和证据

[验证摘要](evidence/validation-summary.json)维护分版本测试事实；[任务台账](evidence/project-status.json)维护状态/依赖。111实站见[报告](TENCENT-EXAM-0.16.111.md)及对应证据目录；107三模板族和108解析记录保留原版本。不把两轮、两种计数或工具检查与真人结果相加。

## 历史规则

版本报告、早期方案、认知走查/草图、上游Demo与整合前快照保留追溯，不能当当前操作指令或自动授权。现行入口不再堆叠多条“当前版本”。新接手只先读进度、任务、验收，再按问题定向读代码，避免重复消耗上下文。


存储运维补充（2026-12-04）：已隔离旧会话Git、封存主目录误建仓库并清闲置临时垃圾；不移动项目或更改生产版本。后续先检查工作区边界，保留规则与恢复见[STORAGE-MAINTENANCE.md](STORAGE-MAINTENANCE.md)。
