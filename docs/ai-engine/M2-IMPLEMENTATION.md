# M2：首次执行前语义计划接入

交付：2026-12-06，0.16.113 / content v49。仅完成模拟能力与安全接线；生产自动分析尚未开启。产品依据仍是PRODUCT-PLAN v0.13，M0分析保留历史源码定位。

## 实现与调用链

`Coordinator.executePreparedRun`在本地扫描、缓存匹配及必要的经历区块准备后，首次`EXECUTE_PLAN`之前调用`planWithSemantic`。可靠本地结果优先，候选只补NO_MATCH/AMBIGUOUS_FIELD，不另起AI补填任务。后续揭露字段不会再次分析，原有已验证来源只在字段身份唯一一致时保留。

| 文件/入口 | 职责 |
| --- | --- |
| src/background/coordinator.ts：executePreparedRun、continueWithRevealedFields | 唯一任务、首次派发、版本/页面/档案/锁定守卫，结果后只读重扫验证字段及记录身份 |
| src/background/semantic-provider.ts：workflowSemanticProvider | 生产固定返回null；测试模块替换注入simulation，无网络、密钥或网页注入入口 |
| src/background/semantic-planning.ts：planWithSemantic | 只传字段元数据及抽象目录，校验模型形状、目标与组，有限单次模拟，无重试 |
| src/shared/semantic-plan.ts：allowedSemanticBinding | 严格抽象来源，指纹/组一致，不接受值、recordId、自定义来源或动作；拒绝非空/声明/明显第三方身份字段 |
| src/shared/semantic-decision.ts：decideSemanticSource | 默认全部review；测试专用可信策略才可admit，不代表产品S3准入已批准 |
| src/shared/matching.ts：matchSemanticField、resolveMatchedSource | 复用事实来源与经历归属，语义score为null，保留原本地评分阈值，绝不让模型代选经历 |
| src/background/planner.ts、semantic-cache.ts | 缓存/规则/人工对应优先；候选重新经过事实核对、授权、投影、控件可写和覆盖保护，不自动写缓存 |
| src/background/workflow.ts：LocalWorkflow | 终态中止信号；取消后的迟到结果不能重新启动执行 |
| src/background/run-evidence.ts | 安全证据保留ai-semantic来源与空分数，不泄漏私有记录标识 |

Executor与原人工AI界面继续复用，没有放宽消息schema、存储键或Chrome权限。生产Provider为null时直接返回原计划，不增加模型请求或语义重扫；无Key/关闭AI继续本地填写。运行时semanticAnalysis不写入strict持久报告，关闭后台后不保证保留该分析详情。

## 时限、失败与边界

模拟最多25个目标、输入及返回各64KiB、单次20秒；超额记录省略数，不循环处理。它们是测试保护上限，不是付费额度或MVP批次承诺。Provider异常/超时/无效返回保留本地计划；用户停止、页面变化、档案修订或锁定则中断任务，不能伪装成降级后继续写。请求收到取消信号，迟到返回被忽略。

M1准备阶段总看门狗仍为30秒，包含经历准备与模拟时间；慢任务可能先被整体中断。M3需统一总时限、分批与预算，不能直接叠加这些上限作为真实外发策略。

## 验证

- 10文件204项相关单元通过；最后对受影响语义文件追加37项重跑通过，与204重叠，不累加。
- Coordinator集成覆盖首次同任务融合、本地零动作候选、可靠本地结果保留、取消、过期页面/记录/档案与失败降级。Chrome派发被模拟，不是实站写入证据。
- 6文件20项隔离浏览器回归一次通过：经历3、单次授权4、空计划1、证据恢复1、原人工AI6、本地工作流5。浏览器范围验证既有本地/人工AI路径，不是自动模型正确率评测。
- 类型检查、build:e2e、生产build通过。文件清单与回退校验见M2-PRODUCTION-CHECK.json；结果见M2-UNIT-RESULT.json、M2-SEMANTIC-RESULT.json、M2-BROWSER-RESULT.json。

没有真实模型请求、实站重验、真人测试或全量测试；没有新的识别成功率结论。用户Chrome加载状态未核实，111商店材料不重打。

## 回退与后续

生产前一版本112已自动归档，218文件校验通过，未实际安装降级。需要回退时按仓库extension-rollback工具和STORAGE-MAINTENANCE流程恢复该归档并重新加载；不删除用户资料或还原其他未提交源码。运行态分析无需迁移存储，终态旧任务仍须重扫。

M3尚待完成：用途/长期授权及撤销界面、无Key降级提示、统一预算/批次/总时限、真实Provider传输接入、风险分级及自动准入评测。具体额度和准入子集需产品确认；先保留review。P03仍须明确“首次执行”是否包含ADD_RECORDS的结构变更，目前接入点在结构准备后、首次字段值派发前。未取得这些决策和授权，不接通真实自动外发。
