# M3B：用途授权、传输接入与撤销

2026-12-06，0.16.116 / content v49。M3研发与隔离模拟验收限定完成。**生产新入口仍关闭**：产品v0.13 D-014/7.1要求先S0离线评测，再评审S1/S2开放，当前未取得该阶段的质量证据；不能把127项工程检查当作模型正确率或晋级依据。原本地填写和手动AI保持可用，无真实付费请求或实站操作。

## 用户路径与界面

预览构建的路径：设置AI服务与密钥 → 自定义请求/批量/时限 → 单独查看用途授权 → 主动勾选、同意后开启 → 填写时按需前置分析 → 同一任务填写可靠本地项并回读 → 查看用量与来源建议 → 用户预览本地资料、选择必要经历并采用 → 原执行器填写/验证。只扫描始终不请求模型。

授权弹层列完整地址、模型、实际额度、字段元数据范围、可能费用、撤销及已发数据不可收回；不预勾，不继承旧AI配置同意，不扩大到原文整理/连接测试/覆盖/敏感/声明/提交。长期授权仅在记住服务配置时跨会话保留；未记住时随session结束消失。更换服务配置（含模型/Key重存）生成新configId；提高任一维度必须重新授权，调低仍可被原范围覆盖。

关闭任务内AI立即中止后续请求并尝试取消在途，仅撤销用途，不删除Key；锁定暂停、保护会话轮换使旧能力失效。关闭整个任务则终止本地与模型分支，不能以降级为由重新写入。设置额度变化使在途旧能力停止，下一任务取得新快照。撤销持久化失败会报错、当前worker继续阻断，不声称存储失败后已保证跨重启撤销。

生产设置显示“仍待离线评测与阶段验收，当前版本未开放”，授权按钮禁用，后台也拒绝授权准备/授予/建议采用，不能仅靠伪造UI消息开启。可配置数字仍能保存。不能将.test-dist作为用户安装包。

## 实际接入与职责

| 文件/函数 | 本轮实现 |
| --- | --- |
| shared/workflow-release.ts、scripts/build-lib.mjs、build-e2e.mjs | 构建时门禁；默认/生产false，仅隔离E2E预览true。非用户配置/网页可写开关，评测晋级须另行评审 |
| background/ai.ts：workflowAiStatus、prepareWorkflowConsent、grantWorkflowConsent、revokeWorkflowConsent | 单次5分钟预览，绑定配置/额度revision/epoch，显式同意；旧配置不迁移为长期授权 |
| shared/ai-workflow.ts、shared/protocol.ts、background/index.ts | 用途/范围/额度合同，可信UI严格消息；网页、模型不接受授权或执行payload |
| background/ai.ts：getWorkflowProvider、completeAi | 复用原BYOK、HTTPS/域许可、JSON、64KiB、3072输出Token基线、无重试；增加任务signal、逐发送守卫及用量回调 |
| background/semantic-provider.ts | 异步能力工厂；生产门禁/配置/授权不满足返回null，AI配置读取异常也不阻塞原本地路径 |
| background/semantic-planning.ts：planWithSemantic | 授权Provider与模拟Provider分开计数；当前额度拆批、总剩余时间缩短后批、结果校验，失败留本地及已验证候选 |
| background/coordinator.ts：executePreparedRun、recordAiAttempt/Usage | 同一runId、首次字段执行前调用；实际模型尝试和已知/未知用量持久记录，报告保存不提高资料revision；逐请求/返回复查页面、资料与记录身份 |
| background/coordinator.ts：schedulePreparationWatchdog | 本地准备仍30秒；分析开始将看门狗改为本轮分析总时限+10秒收尾余量，结束再回30秒；执行90秒基线不变 |
| ui/workflow-consent.ts、workflow-settings.ts、ai.ts | 独立授权/撤销、配置变更刷新、结果用量和当前任务来源建议；默认仍review，不开放S3自动采用 |
| background/ai.ts：applyWorkflowSuggestion | 只允许本任务已校验review来源；指纹/组/空字段再次校验，经经历选择、retryField、原事实/授权/覆盖守卫。用户可选验证后记忆，默认不记忆 |

模型只输出抽象来源，不输出资料值、recordId或动作；可信规则/手动/缓存结果优先，AI规则分数仍null，原自动准入策略仍全部review。单个全局传输并发门禁沿用；并行任务遇占用会降级，不排队付费重试。预算是请求次数和等待时长限制，不是货币封顶；未知Token明确记录，费用以账单为准。

## 存储、恢复与回退兼容

新键`applygo.ai.workflow-consent.v1`仅一条随机grant/config编号、用途、范围版本、同意时间和额度；记住服务时在local明文保存，否则仅session。无地址、模型、Key、履历值或原始响应，不进入AppState/履历/备份。锁定后后台API不可读写，local维持TRUSTED_CONTEXTS。不要宣称所有授权元数据都已加密。

原`applygo.ai.session.v1`和加密Key旁车的strict形状完全保留，运行时合并授权但写session会剥离授权；回退115仍能读取原Key。初版尝试把授权放进旧Session会破坏旧schema，已在交付前改为独立键。忘记Key也清授权，普通锁定只清session授权，记住的授权解锁后仍受原configId/额度/阶段门禁检查。

模型调用次数/用量复用RunReport现有字段，未知响应或取消不扣回次数；后台重启沿用旧任务中断，不自动重放或恢复已消耗预算。来源建议及分析详情目前仅实时上下文保留，后台丢失后须重扫；旧报告保留用量但不能恢复建议。用户主动新建任务有新的任务额度，不等于自动续跑旧任务。

115归档218文件校验，未实际安装降级。权限仍activeTab/scripting/storage，不新增debugger/远程权限。唯一生产输出仍outputs/ApplyGo-extension，111商店素材未重打；未操作用户Chrome加载状态、真实履历或Git提交/推送。

## 验证与偏差

最终127项相关单元（10文件）通过；测试覆盖授权默认关闭/目的与数据范围、预览失效、升降额度、配置变更、session恢复、撤销中止、权限/保护失效、HTTP失败不重试、未知用量、生产门禁和既有AI/本地恢复。

最终隔离浏览器一次16项通过（35手动AI6、75本地工作流5、76配置1、77新工作流4）。新增4项实际加载扩展、通过模拟HTTP传输与真实DOM验证：明确未预勾用途同意、只扫描零请求、两批前置分析、真实计数/Token汇总、姓名由规则填写且AI手机保持空白、人工采用后手机回读、撤销留Key、在途撤销留本地、不继续下一批、停止整任务不写、字段身份变化中断。

初次新增浏览器场景在采用后立刻启动下一任务，实际复用了未结束的手动重试，所以读到旧任务2次用量；根据Coordinator“已有活动任务返回原runId”的实现，修正为先等待终态并断言新runId，随后4项及最终16项通过，没有靠放宽产品去重修测试。早期单元模拟用量函数未返回Promise也已修正。报告记录最终通过，不累计重跑数量。

先build:e2e；类型/生产build通过。另用独立浏览器加载实际生产包，确认previewAvailable=false、授权准备被AI_NOT_RELEASED拒绝、模型fetch=0，见M3B-PRODUCTION-GATE.json。它不是用户Chrome现场验收。生产/dist及115回退清单见M3B-PRODUCTION-CHECK.json，结果见M3B-UNIT/BROWSER-RESULT.json。

## 后续

下一步M4：评测合同/人工审核样本/独立划分/E0-E1基线工具，未审核模型标签不能作黄金答案；不默认调用付费模型。取得S0证据及阶段评审后再决定开放S1/S2，S3另需准入子集专项评测。未做真实模型质量、实站增量、真人收益或全量测试。

剩余工程边界：Chrome服务工作线程可能在长请求时被浏览器中止；可配置300秒不保证实际维持同样时长，目前以中断和不重放保护。下一阶段应根据真实授权测试评估，不为维持后台引入新权限。原文整理及未知复杂控件不扩大本期范围。
