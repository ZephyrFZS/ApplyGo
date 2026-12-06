# 简投 ApplyGo · 文档入口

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
