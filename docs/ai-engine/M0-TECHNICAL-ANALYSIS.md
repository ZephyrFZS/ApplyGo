# AI 智能工作流 M0：源码审计与技术方案

日期：2026-12-06。状态：**M0 分析交付，待产品负责人评审；不是 M1 开发或 S3 自动化准入批准。**

## 1. 结论与核查范围

**技术上可在现有架构内实现前置智能混合流程，无需重建填写引擎。最佳接入点是 `Coordinator.prepareRunImpl` 内，本地初步规划之后、首次 `EXECUTE_PLAN` 之前；异步模型调度抽成后台工作流模块，由现有 Coordinator 持有唯一运行上下文。** Planner 保持纯函数，AI 只提供抽象字段来源，最终动作仍由 Planner 授权、读取事实、投影生成。

现有代码不能直接串接 `prepareAi → analyzeAi → applyAi` 达到目标：上下文守卫只允许空闲/结束的任务，`applyAi` 会执行单项重试，既无长期用途授权，也无任务级批次硬限额。建议拆出模型调用能力和只产出来源候选的接口，保留现有独立 AI/简历整理路径的授权语义。

本轮事实基线：

| 项目 | 核查结果 |
| --- | --- |
| 源码提交 | `dd682d135d35bffba1db7f65bbe1d51361e9672e`，本地 `main`；审计开始工作区干净 |
| 产品/生产 | `package.json`、`public/manifest.json`、唯一生产 manifest 均为 `0.16.111`；内容标记 `applygo-semantic-v49`；生产 218 文件 |
| 产品依据 | 完整阅读用户附件 `ApplyGo-AI-PRODUCT-PLAN.md`，v0.13，499 行，SHA-256 `b73f032fa925f40b8aaec20beff1feefc0ffd716ff127300a3acca8ee99fe323` |
| 路径差异 | 审计时仓库没有 `docs/ai-engine/PRODUCT-PLAN.md`；本轮将附件原样保存至该路径，内容与附件逐字节一致，不改写决策 |
| 现行文档 | AGENTS、PROGRESS、CONSUMER-PRODUCT-PLAN、TECHNICAL-ARCHITECTURE、INTERACTION-SPEC、ACCEPTANCE、RELEASE-GATES、DEVELOPER-HANDOFF、KNOWN-ISSUES、FILL-ENGINE-EVALUATION；核对 validation-summary 当前交付及相关测试/夹具 |
| 分析方式 | 静态源码与测试断言审计；未实测新流程、未跑模型、未重新登录/操作实站、未重跑测试/构建 |
| 不作出的结论 | 不声称审计了仓库每一行代码、不声称新方案性能/正确率通过；历史实站结果不等于 AI 基准 |

下文用 **[已确认]** 表示 v0.13 决策，**[源码事实]** 表示当前实现，**[工程建议]** 表示本报告设计，**[待验证]** 表示需要实验或运行证据的判断，**[待产品决策]** 表示尚未确定的产品细则。源码行号针对上述提交；可定位函数清单见第 17 节。

## 2. 15 项决策的工程落点

| 决策 | 已确认要求 | 现状与建议落点 |
| --- | --- | --- |
| D-001 | 规则与 AI 智能混合 | 保留确定性引擎；在任务内增可选语义分支 |
| D-002 | 统一维护产品决策 | 原样落盘 v0.13；本报告不擅改决策台账 |
| D-003 | 首次执行前分析；后续才前后协同 | 在首次字段执行前融合；`handleFinished` 不接模型，有限本地补扫保留 |
| D-004 | 规则/历史映射后按需 LLM | 复用 `eligibleAiFields`；不全表外发、不引 Embedding/RAG |
| D-005 | 明确限制下长期授权、每任务用量提醒 | 新增用途授权记录；现有 enabled/remember/域权限均不等于此授权 |
| D-006 | 自动分批、单任务请求次数硬上限 | 复用最多 25 目标/请求、20 秒超时基线；新建任务预算账本；3 批仅实验建议 |
| D-007 | 按风险与证据分级生效 | 独立 Decision Policy；初期未验证项默认建议/人工；不把 JSON 合法当自动准入 |
| D-008 | 非强制预览、按需确认、集中收尾 | 复用直接填写入口及结果分组；必要覆盖/单次授权照旧；计划主动可查 |
| D-009 | 先融合、再独立语义增强实验 | 首次复用现有 Prompt/Context 作为基线；不同时扩经历推理/选项推断/动态操作 |
| D-010 | 无 Key/关闭 AI，本地独立可用 | 在调用模型能力之前短路；不强制进入配置、不影响本地规则及适用缓存 |
| D-011 | 正确自动填写覆盖率与最终用户价值 | 新建人工审核样本及冻结分母；回读/待办减少只能作代理指标 |
| D-012 | 精确率优先 | 单独计 AI 增量误填/覆盖；无自动结果时精确率记无定义，不记 100% |
| D-013 | AI 预标注 + 人工审核 | 工具与生产隔离；本轮不运行预标注模型，未审核不计分 |
| D-014 | S0→S1→S2→S3→S4 | 三个独立控制维度：工作流开关、请求授权、准入阶段；开智能模式不等于开自动准入 |
| D-015 | 统一编排层、复用协调器 | 单一 RunContext/生命周期；抽出受限异步阶段，不新增并行任务引擎 |

## 3. 当前填写任务的真实调用链

### 3.1 首次扫描与填写

```text
popup.ts:startRun('scan' | 'fill')
  → common.ts:send('PREPARE_RUN')
  → index.ts:受信任扩展 UI 校验 + uiMessageSchema
  → coordinator.ts:prepareRun → prepareRunImpl
      → vaultSessionId / getState / findProfile
      → tabs.get / isInjectablePage / 虚构资料站点限制
      → 同页未结束运行去重
      → injectContentScript → SCAN_PAGE
          → content/index.ts:handleCommand → selectAdapter → scanPage
      → scanResultSchema / 页面与自定义问题 scope
      → applicableRules → cachedPlanRun → planRun
      → scan 模式：reportFieldsForPlan → persistReport → planned，直接结束
      → fill 模式：激活目标页，登记 RunContext
      → 如需：ADD_RECORDS → runAddRequests → 重新扫描/本地规划
      → reportFieldsForPlan / persistReport / upsertActiveRun
      → EXECUTE_PLAN（首轮 90 秒执行预算）
          → content/index.ts：立即回应 started，异步 executePlan
          → orderedActions / executeActions / applyAction
          → 组件或 controls / 回读 / settleAsyncValidation
          → RUN_PROGRESS / RUN_FINISHED
      → index.ts:isRunSender → handleProgress / handleFinished
      → 可选 continueWithRevealedFields：本地补扫、最多总计 3 个执行 pass
      → persistReport / removeActiveRun → UI GET_RUN 轮询及集中结果
```

[源码事实] `prepareRunImpl` 在初始扫描/本地规划后才登记上下文；当前 `PREPARE_RUN` 一直等待到执行启动或空计划结束才向 UI 返回 `runId`。`popup.startRun` 也是返回后才设置 `currentRunId` 并轮询。若直接在这个等待区塞进多批模型请求，用户可能在整个前置分析期间拿不到停止目标，这是必须调整的生命周期接口，不是仅加一个 `await`。

[源码事实] `fillFromRun` 验证已有报告对应的页面/履历后，重新调用 `prepareRun(mode:'fill')`，**不是直接执行扫描预览里的旧动作**；`rescanRun` 调用 scan 模式，保存后重扫不会自动写入。新编排必须覆盖 popup 与 `FILL_FROM_RUN` 两个入口。

### 3.2 计划生成职责

`planner.ts:planRun`：

1. 校验适配器字段目录绑定，生成各分区记录摘要及确定性 `bindRecords` 结果。
2. 用 `matchField` 从手动绑定、适用规则、适配器、自定义/标准别名、弱提示得到来源。
3. 不支持/敏感目标/禁用/只读/不可见首先拒绝；明确敏感适配绑定仍需后续下限检查。
4. `readFieldValue` 读取**本机已存事实**；`authorizeSource → authorizeFill` 检查核对、策略、精确网站范围、敏感/决策项；推导版本变化使旧核对失效。
5. `projectValue` 做日期精度、长度、成绩体系、枚举等确定性投影；失败保留具体原因。
6. 产出 `FillAction`、待办 `FieldResult`、匹配证据和可授权的新增经历请求。

匹配分值是规则分，不是概率。`manualBindings` 是高优先级明确来源入口；`confirmationFieldIds` 是内部确认通道，不得由模型建议设置。`planFieldRetry` 同时绑定真实来源与投影值，防止只换来源标签却填旧值。

### 3.3 当前 AI 支路

```text
ui/ai.ts:renderAiReview → AI_PREPARE
  → prepareAi → aiRunContext（仅 idle/finished；重新检查结构）
  → eligibleAiFields → 最多 25 个 aiTarget + aiCatalog → 待发送预览
用户确认发送 → AI_ANALYZE
  → analyzeAi → 校验 preview/session/stamp
  → completeAi → 域权限检查 / 尝试数+1 / fetch / 20秒 / 限长 / JSON
  → validateAiResult → 再校验上下文 → AiBatch
用户选择来源/经历并采用 → AI_APPLY
  → applyAi → resolveSource → retryField → planFieldRetry → 真实单项写入
  → 若用户选择记忆且本次新写 verified → saveVerifiedSemantic
```

该支路可以对“仅扫描”报告分析，也可以对结束后的报告分析；准确差别是**它不在首次填写任务内自动参与统一计划**，不能笼统说现有 AI 必须等写入后才可用。

简历原文整理/连接检测另走 `prepareExtraAi/analyzeExtraAi`，共用 `completeAi` 与全局单请求锁，但输入、授权和输出用途不同。MVP 不改变这些用途。

## 4. 模块复用结论与边界

| 模块 | 可直接保留的能力 | 必须补的部分 / 禁止的复用方式 |
| --- | --- | --- |
| Coordinator | 页面/文档/nonce、履历版本、保护会话、唯一运行、序号、回报、有限本地补扫、单次确认 | 接入前置阶段、早返回任务ID、统一取消/失效；不另建第二套运行注册表 |
| Matching / Planner | 规则优先、确定性经历绑定、事实、授权、投影、动作生成 | 新增受控语义候选输入；不能把 AI 填进 manualBindings 冒充用户选择/100分规则 |
| AI shared | `AiTarget/AiSuggestion`、白名单、归属、重复/未知目标校验、候选筛选 | 任务上下文令牌与批次合同；保持模型不返回值、recordId、动作/脚本 |
| AI background | HTTPS Chat Completions、Provider参数、20秒、64KiB、无重试、usage、Abort | 拆出不依赖完成报告的受限调用接口；`applyAi/retryField` 不能用作前置合并 |
| Semantic Cache | 结构/字段签名、唯一形状、抽象来源、不存个人值或recordId、命中后重新planRun | 不是向量检索/语义真值库；首期不自动缓存新AI结果，旧缓存继续按现有下限复核 |
| Executor / Verify | 有限顺序执行、原值保护、页面过期/指纹/记录、完整集合与异步回读 | 保持不依赖模型；不能用LLM补选项或改驱动；执行顺序/依赖扩展不纳入MVP |
| Storage / Protocol | 受信任UI、strict schema、串行写入、保护会话、密钥旁存储 | 新增用途授权/预算合同，明确迁移与回退；不能任意给strict对象加键 |
| Result / Diagnostic | 结果分组、来源预览、阶段细因、回读与本人确认区分、白名单导出 | 补来源类型/AI阶段/降级及完整用量；错误原因与AI服务状态分开 |

### 4.1 缓存的准确语义

[源码事实] `semantic-cache.ts` 存的是 `scopeHash + targetHash + 抽象source + verifiedAt`，最多500条。`structureSignature` 包含 origin/route/adapter、描述符材料和记录的 section/degree/order；目标材料含标签、控件、观察元数据和选项标签。重复形状不复用。缓存没有 TTL 淘汰逻辑，也没有模型、Prompt、准入策略版本或独立语义审核状态。

`cachedPlanRun` 只对本地初步结果中的 `NO_MATCH/AMBIGUOUS_FIELD` 候选补映射，再调用 `planRun`；调用 `eligibleAiFields(..., false)` 允许非空目标进入**本地映射重规划**，不等于允许覆盖，其后执行器继续保护原值。AI关闭也可离线复用这类缓存，符合D-010。

重要差异：现有命中通过 `manualBindings` 注入，匹配证据表现为 `manual-binding`；缓存回读验证只证明值写成了所选值，未证明来源语义正确。因此不能把现有缓存视作S3准入证据，也不能在影子/建议阶段自动产生“可信记忆”。

[工程建议] 首期保留旧缓存格式与作用范围；在规划结果的后台旁路溯源中标明 cache 命中，不把它统计为本轮AI调用。新自动准入结果默认不落缓存；若将来产品选择增强记忆，再设计纠错/撤销、策略与目录版本、语义审核/用户记忆意图和迁移。不要将旧缓存全部无条件提升为新自动化白名单。

## 5. 建议的最小架构与接入点

```mermaid
flowchart TD
  U[用户启动填写 / 可选查看计划] --> C[Coordinator 唯一运行上下文]
  C --> L[扫描 + 适用规则 + 既有缓存 + 本地初步规划]
  L --> G{智能模式、授权、候选、预算均允许?}
  G -->|否| P[确定性最终 Planner]
  G -->|是| W[Workflow：冻结快照、受控分批]
  W --> M[复用 Context / Provider / 响应校验]
  M --> D[Decision Policy：影子 / 建议 / 有限准入]
  D --> P
  P --> E[既有授权和 Executor / Verify]
  E --> R[现有有限本地补扫与报告]
  W -->|异常| F[停止新请求，保留安全本地结果]
  F --> P
  D --> T[必要确认 / 集中待办]
  R --> T
```

[工程建议] `workflow.ts` 是后台内部的异步阶段函数，由 Coordinator 调用；不是持久服务、浏览器Agent或第二个Coordinator。它接收不可变的本地规划快照及宿主回调，返回 `WorkflowAnalysis`；不直接发 `EXECUTE_PLAN`，不写履历，不调用 `retryField`。

宿主通过回调提供：`assertCurrent`、`reserveRequest`、`dispatchSemanticBatch`、`recordUsage`、`onStage`、`signal`。这样 `ai-provider.ts` 不导入 Coordinator，避免 Coordinator 导入 workflow、workflow 导入 ai、ai 再导入 Coordinator 的循环依赖。旧 `ai.ts` 可保留为人工AI/简历AI门面。

### 5.1 接入位置与新增经历时序

首选接入：`prepareRunImpl` 已取得 scan/profile/rules 并完成本地规划后，且在最终 `reportFieldsForPlan`、空动作终止判断及首次 `EXECUTE_PLAN` **之前**。必须先完成AI阶段再判断“没有动作”，否则规则0动作但AI可解的任务会被提前结束。

存在一个需要明确的产品时序：现有 fill 在首次字段执行前会 `ADD_RECORDS`，它也属于网页修改；新增空卡会改变字段数量、fieldId和结构签名。

- **建议保留现有的确定性新增空卡流程，在其局部重扫稳定后，对最终可见字段分析一次，再首次执行字段动作。** “首次执行前”据此解释为首次字段值写入前；新增空卡仍需既有写入授权与取消守卫。新增失败不触发模型探测或循环。
- **待产品决策**：若D-003要求在任何网页修改（含新增卡）前完成AI，则改为在ADD_RECORDS前仅分析已有字段；新增后只做本地重新规划，旧建议须唯一重定位/重新校验，找不到就弃用，新出现的语义项留人工。不得为了覆盖新字段擅加第二轮模型阶段。

两者均不包含执行后模型补救。第一种更符合既有功能复用，但需产品确认术语与交互；不能静默把新增卡当“只读扫描”。

### 5.2 建议的纯数据合同（示意，尚未实现）

```ts
type WorkflowStage = 'local-planning' | 'ai-preparing' | 'ai-analyzing'
  | 'validating' | 'ready' | 'executing' | 'settling' | 'finished';

type SemanticProposal = {
  targetId: string;
  source: { section: KnownSection; field: string }; // 无个人值、recordId
  pageGroupId: string | null;
  snapshotId: string;
  batchId: string;
  provenance: 'ai-semantic';
  decision: 'suggest' | 'admit' | 'block';
  policyVersion: string;
};

type WorkflowAnalysis = {
  proposals: SemanticProposal[];
  pending: Array<{ targetId: string; code: string }>;
  usage: TaskUsage;
  degradedReason?: string;
};
```

这不是让模型输出 `decision/policyVersion/snapshotId`；这些由本地模块附加。沿用 `AiSuggestion` 模型输出，校验后才生成内部候选。模型解释只作展示，不能当准入证据或可执行指令。

## 6. AI 如何安全进入首次统一计划

1. 固定本次 scan、profileVersion、规则及用户显式绑定；运行原 `cachedPlanRun` 作为本地基线。
2. 仅从基线的未解决语义原因筛选 `eligibleAiFields`，默认空、可见、可操作、非敏感；截断扫描沿现有AI路径整体跳过，保持本地已发现字段处理及范围提醒。
3. 保留现有 `aiTarget` 元数据及完整允许目录，不同时扩相邻DOM/候选选项等上下文；后者属于独立E3实验和数据范围变更。
4. 按授权/预算分批；每批使用自己的固定目标集合校验，禁止跨批/未知/重复target或多余source/action字段。`pageGroupId` 非空时须一致；首期可在本地规范化为已知目标分组，不能把模型返回null视作允许改组。
5. Decision Policy 对每项给出影子、建议、准入或阻断；保留基线的规则/缓存/用户绑定，禁止覆盖可靠结果及既有用户保留/略过决定。
6. Planner新增独立的 `semanticBindings` 类受控参数（名称建议），只接未解决且通过准入的抽象来源；**不赋予手动来源优先权，不附模型指定recordId，不填confirmationFieldIds，不设置覆盖许可。**
7. `matchField` 在现有优先路径无法可靠匹配时，使用该候选解决字段含义；重复来源仍走已有 `bindRecords` 结果。若归属不明确，保持 `AMBIGUOUS_RECORD`，不能利用 `manual.recordId` 的快捷通道代选。
8. 对通过准入的来源重新完整运行 `planRun`，重新读真实值、授权与投影；不得拼接模型的动作数组，也不能只替换报告source。确认类政策即使语义已明确，仍进入现有确认出口。
9. 在合并前/首次派发前检查任务/页面/资料/策略是否仍有效；模型分析期间用户填入的内容按当前原值保护；结构或记录身份变化时弃用旧AI结果并转重扫，不重新收费分析。
10. 一次统一字段计划派发给现有执行器；执行后仅沿原有限本地补扫。补扫不重新调用LLM；既有AI映射若要沿用，只允许唯一语义与记录身份重定位并重过Planner，否则留人工。

保留 `matchEvidence` 的真实来源：建议新增 `ai-semantic` 与 cache 的旁路溯源，不伪装 `manual-binding`。若扩 `MatchReason`，需同步 `run-evidence.ts` 的枚举/上限与诊断白名单。不能以给AI结果“100分”宣称达到自动阈值；规则分与模型判断使用不同准入机制。

## 7. 任务生命周期、取消与过期

### 7.1 单一任务状态与早返回

[源码事实] `RunReport.phase` 的strict枚举只有 scanning/planned/filling/completed/cancelled/interrupted/failed；UI停止入口主要在filling，watchdog通过内容脚本running判断执行存活。AI分析时内容脚本尚未running，直接复用执行watchdog会误判中断。

[工程建议] 保留既有phase语义与内容脚本协议；新增内部 workflow stage，在 `RunSnapshot` 的可选工作流摘要中展示，并由新的独立、版本化旁存储保存必要恢复元数据。首期避免直接向历史strict `RunReport` 写入新键或新phase；确需持久报告扩展时另做schema迁移与向后回退设计。scanning可作为前置主phase，stage说明正在匹配/分析，并让UI能停止所有非终态阶段，而不是假装已经在写网页。

智能路径由PREPARE_RUN取得/登记任务与初步快照后尽快返回runId，再推进后台阶段并轮询GET_RUN；同页点击返回同一活动任务，不启动第二个分析。原本地快速路径可保持现有响应合同，但两者共用唯一运行与页面锁；若统一早返回，则相关UI必须一起改，不只改后端。

并发登记也要前移：当前同页查重与后续runs登记之间存在多个await。M1应在扫描/模型等待前，按目标tab先占用唯一preparing任务，取得documentId后绑定实际文档；用同一运行所有权的阶段化上下文表示未扫描/已规划状态，不伪造空scan/plan来冒充已完成扫描，也不另外建立能独立派发的第二套协调器。重复点击先返回已登记task，扫描失败必须释放占用并收束报告。

长阶段的promise必须有统一异常收束，不依赖弹窗存活。前置阶段用明确的deadline/心跳，执行watchdog仅在派发EXECUTE_PLAN后启用。Worker被终止时不假定promise/AbortController可恢复；恢复报告标记需重扫，**不自动重放付费请求或写入**。

### 7.2 快照与失效令牌

建议快照绑定：workflowId/runId、tab/document、nonce、origin/route及实际页面身份、profileVersion、计划revision、保护会话、结构签名、AI配置revision、授权revision、策略/目录/Prompt版本。

`aiRunContext` 的现有stamp仅拼 profileVersion/planRevision/结构签名，不能直接代表完整新工作流身份。结构签名也不包含所有实时值/DOM节点身份；原值/节点在执行前由原守卫及必要的轻量重扫复核，禁止把结构相同当作内容和授权都没变。

在每批发起前、结果返回后、合并前、首次执行前复核；任何revision变化使旧结果不能生效。规则变化/主动纠错也应触发失效，不仅页面跳转。

### 7.3 取消语义必须分开

| 操作 | 建议行为 |
| --- | --- |
| 停止当前填写任务 | 立即标记task取消，停止后续批次，abort属于该task的请求，停止页面后续动作；保留已写内容，绝不自动降级后又开始填 |
| 关闭AI或撤回模型授权 | 不再发模型请求，尽可能abort；旧配置/授权下迟到结果丢弃；符合现有写入授权的本地计划可继续，UI明确AI已关闭 |
| 跳过本次AI分析 | 若提供此入口，取消当前模型分支并继续本地计划；与停止整任务区分，具体文案待产品确认 |
| 页面/履历/保护状态失效 | 中断，旧建议不落缓存；按具体原因要求重扫/解锁；不能当一般模型失败继续写旧页面 |
| 模型超时/网络/限额/非法响应 | 不重试、不启动后续批；如页面及授权仍有效，降级执行安全本地计划与此前仍有效的已校验结果 |

现有 `cancelRun` 只发CANCEL_EXECUTION；`cancelAi` 取消全局在途请求。需补按taskId关联的请求取消，防止取消表单A误杀手动简历整理B；暂可保持全局只允许一条模型请求，使用明确busy降级/暂停策略，不增并行数。

## 8. 长期授权、批次与预算设计

### 8.1 四类许可独立

1. Chrome模型域名访问权限：已有 `permissions.contains`，只代表可连接目标域。
2. 模型语义任务长期授权：**新增**用途、目的地、数据范围、费用与额度确认。
3. 本机事实/字段策略：既有 `authorizeFill`，包括核对、域范围、manual/confirm、敏感下限。
4. 当前网页任务执行授权：用户发起fill；scan不是fill，模型授权不等于覆盖或声明授权。

`remember:true` 只控制密钥保存，`enabled:true` 只控制原AI功能，均不得升级为长期自动请求同意。现有设置需保留人工AI能力，同时另设智能工作流开关/用途授权；旧用户默认不启用自动请求。

建议长期授权记录包含：purpose=`field-semantic-mapping`、endpoint规范化全路径、provider/model或允许模型范围、数据合同版本、授权文本版本、任务请求上限、可用额外限制、createdAt、revokedAt、revision。是否有到期时间/哪些模型变更须重新授权由产品确认。新增目的地、扩大外发范围或上调授权额度必须重新明确确认，普通新任务不弹一次新授权。

密钥保留原隔离存储；授权只记非秘密配置引用。保护关闭时本地旁存储也可能明文，不宣传天然加密；开启保护、关闭保护、锁定、备份恢复、忘记AI、卸载/重装须有明确处理。不从旧备份或session恢复自动重建已撤销授权。

### 8.2 批次调度

[工程建议] 首期单任务串行调度，复用25目标/请求与20秒/request基线，64KiB请求和响应限制仍有效。字段数分片后还需按实际序列化字节数检查；输入超限时在发送前确定性缩小未发送批次，不属于网络重试；单目标仍超限则留人工。不截断字段含义、不在非法响应后“修复JSON再请求”。

候选先冻结、稳定排序，去重target并记录batch目标哈希；每个候选只出现在一个已发批次。所需批次多于任务硬上限时，未覆盖项直接标明未分析，不循环改runId重置预算。必要字段优先与否尚未确认；首期可复用扫描顺序作为确定性实验基线，不宣称最优。

### 8.3 请求账本与原子预留

当前Session.attempts是模型会话计数，RunReport.modelCalls是报告累计，二者都不是硬预算。`completeAi` 的running锁能限制单在途，不会限制用户在一任务内连续请求多少次。

建议新增最小预算账本，只有受信任后台可更新：taskId、授权revision、requestId、batchId/目标集合哈希、reserved/dispatched/finished/failed/unknown、known usage、未知用量标记。**每次请求先在串行事务中检查并持久预留次数，成功后才fetch**；预留失败则不请求。发起、失败、超时、取消均占用保守额度；未知状态不退款。停止/重扫/后台重启恢复同一task不能清零。

账本至少应在Worker重启后仍有效；如产品要求跨浏览器恢复同任务，需本地保护旁存储，不能只用内存或chrome.storage.session。恢复不自动续请求；用户明确创建新任务与恢复旧task需不同语义。内容报告被清理也不能顺带重置未结束任务预算。首期以最近任务保留上限及活跃任务保护避免账本无限增长；具体期限待产品确认。

MVP硬护栏优先落实已确认的请求次数上限；Token/金额预算不能假装已确定：

- 每请求输出max_tokens=3072是现有参数，不是实际Token或金额。
- 输入Token只有估算、服务商用量可能缺失；若设置Token硬限需可靠上界与发送前预留，无法确定则暂停模型分支，不事后超限才假称守住预算。
- 金额硬限依赖明确模型单价、计费单位/币种和价格版本；信息不可靠时显示费用未知，若产品要求金额硬限则不发无法约束的请求。
- 同任务前几批合法结果可保留，后批失败停止新增请求；用户停止整任务则不继续执行。迟到或过期结果不生效，但已发调用的用量仍应尽可能计入原task账本。

### 8.4 用量提醒

复用 `modelCalls/modelUsage` 汇总值并补独立账本可追踪性。每任务结果显示模式、请求次数、已知输入/输出Token、未知用量请求数、超限/降级原因。无实际请求显示0次；有预留未能确认发出显示“请求状态未知/额度已占用”，不误称确已计费。费用只有可核实单价时作明确估算，不冒充服务商账单。现有recordAiUsage持久化失败被catch，新增预算不能依赖这个可丢失的报告钩子作安全账本。

## 9. 风险分级、准入与降级

| 分级方向 | 本地证据/处置 | 开放条件 |
| --- | --- | --- |
| 禁止自动项 | 敏感/声明/第三方归属冲突/不支持控件/非法来源/模型动作/未核对事实等，阻断模型候选或保持人工 | 不因用户开启智能模式而放开 |
| 需确认项 | 多义字段、记录不明、模型suggested但证据不足、字段原政策confirm/不同原值 | 现有来源/经历选择或一次确认流程，随后重新Planner |
| 可能低风险项 | 允许目录、唯一语义、明确分区与申请人归属、确定性记录、已核对事实、可操作且空值、无可靠规则冲突 | 仍须专项评测验证**具体准入子集**；M0没有确认任何白名单 |

字段不是仅按“phone非sensitive”就安全：现有目录的手机号/姓名不带 `sensitiveAutofill`，但仍是个人信息；`sourceAllowedForTarget` 要求申请人归属。标签/placeholder/heading也可能含隐私；metadata-only不等于已脱敏。保持最小输入，并在M2设计外发文本最小化/常见联系方式遮盖/无法安全清理则不发的策略；不得宣称能识别所有PII。新增清理若改变语义，需要专项回归。

S0只用审核数据；S1预测不改变计划、不写缓存；S2AI项由用户确认后走既有守卫，不擅扩自动权限；S3只开放已验证子集。所有阶段保留本地路径，不能用“先全量自动跑收集反馈”绕过D-014。

降级分清模型问题与任务身份问题：前者可继续仍有效的本地计划，后者必须中断。模型失败不把已有规则结果标失败；不把AI未分析、建议未确认、事实缺失、缺选项和执行失败混成一类“AI失败”。模型结果不得把未知选项或缺资料变成新事实。

## 10. 本地模式无回归的实现约束

**无Key、工作流AI关闭、无用途授权、零候选四类路径，在发起模型能力之前短路，外部模型请求必须为0。** 额度耗尽也不外发；权限失效不偷偷请求授权。

短路条件不能要求本地任务先读取/解析一个已损坏的AI密钥配置才能继续；AI旁存储/状态异常按模型不可用降级，本地AppState本身不可读/保护锁定则仍按原守卫中断，不能借降级绕过保护。

同一固定输入比较改造前后本地计划：source、recordId、value、overwrite、authorizationReason、addRequests、匹配/待办原因应保持等价；不要只比较“有多少项可填”。既有语义缓存冷/热各做对照，关闭AI不清除用户选择保留的适用映射，不为追求纯规则指标擅改产品行为。

一键scan首期建议保持只扫描/本地规划、零模型请求/零网页修改；按需模型分析仅由用户发起fill或明确AI动作启动。该边界见第14节，需产品确认，避免“仅扫描”因智能模式暗中收费。

## 11. 现有测试、样本与可复用评测

### 11.1 静态盘点，不是本轮通过数量

仓库顶层已有 **78个单元测试文件、74个浏览器测试文件、26个tests/fixtures文件及14个根fixtures文件**。这是文件数量，不是测试场景数/黄金样本数。参数化用例不能靠文本行数计算通过数；本轮未执行测试。

| 资产 | 已读断言/可复用能力 | 与新需求的缺口 |
| --- | --- | --- |
| `tests/unit/ai.test.ts` | 26个直接it声明；端点、默认关闭、域权限、metadata预览、非法输出、第三方归属、无重试、过期、取消、缓存、用量未知、Key保存、简历AI隔离 | Coordinator被mock；不能证明真实首次任务融合、跨模块取消和预算原子性 |
| `tests/e2e/35-ai-semantic.spec.ts` | 6个直接test；Service Worker fetch模拟、真正扩展消息链、页面模型input回读、人工采用、缓存离线复用、页面变化、取消、服务预设与记住Key | 没有前置融合/长期授权/多批/任务预算/S1-S3；不得直接改旧断言冒充新场景 |
| `tests/e2e/36-ai-import.spec.ts`、`tests/unit/resume-ai.test.ts` | 原文证据、日期精度、事实抽取守卫、独立请求用途 | 用作“语义长期授权不能自动授权原文整理”的负例，不重做导入功能 |
| `tests/unit/storage-planner.test.ts`、`profile-grant-plan.test.ts`、`import-authorization.test.ts` | 规划来源、记录、敏感、确认、事实及精度下限 | 扩AI候选入口后逐项重过；比较值而不只比较source标签 |
| `tests/e2e/17-one-time-confirmation.spec.ts`、`18-import-authorization.spec.ts` | 60秒一次授权、页面/值变化、过期不重放、事实不可绕过 | 验证AI采用/自动准入不获得confirmationFieldIds |
| `tests/e2e/19-empty-profile-scan.spec.ts`、`13-profile-context.spec.ts`、`47-active-profile-delete.spec.ts` | 空履历、履历上下文及删除运行影响 | 增前置分析中切换/删除/锁定的状态守卫 |
| `tests/e2e/31-run-diagnostic.spec.ts`、`33-evidence-cache.spec.ts`、`tests/unit/run-diagnostic.test.ts` | 白名单诊断/Worker证据恢复，不暴露值、recordId、密钥 | 新provenance与预算摘要需同步脱敏；缓存证据无法还原完整语义评测上下文 |
| `tests/e2e/50-full-test-profile.spec.ts`、`fixtures/full-coverage*.ts`、`demo/full-profile.html` | 虚构履历互斥事实、160类/220位置、本地全字段扫描、HTML含data-source元数据 | 重复通用合成结构不是三站分布；data-source是生成意图，仍须人工审核再作黄金答案 |
| `tests/fixtures/tencent-harness.ts`、`demo/*-style.*`、`67-feishu-formily-records.spec.ts`、`73-*`、`74-*` | 真实组件族复刻、记录隔离、声明负例、按钮/下拉及回读 | 用于确定性执行无回归，不等同AI泛化评测 |
| `tests/e2e/helpers.ts` | launchExtension/callBackground/runFill，独立临时浏览器；默认主动配置保护 | 增关闭保护与开启保护两个配置，不能只验证加密场景 |

历史111为8唯一相关浏览器场景；106+107台账157位置及111最终57字段均为有限历史证据，不是已审核语义黄金集。真人参与0，不能沿用成新流程用户收益。输出目录/work里的原始现场资料不自动入库/外发。

### 11.2 可复用数据与不足

优先抽样：现有AI模拟场景的明确联系人/第三方反例；经过核实的表单组件夹具；full-coverage生成意图与独立人工复核；版本证据目录中的脱敏字段台账。语义所需observation在部分诊断中未保存，归档recordInstanceId还被折叠为archived-group，因此**已有诊断不总能直接还原AiTarget**；需要标记上下文不足，不猜补归属或拿引擎预测当黄金答案。

不把26份文档/legacy夹具当网页语义数据；真实/合成、站点/模板族、原始/复刻、标注来源分别登记。相同组件模板的别名变体按族分组隔离，避免一个模板的字段拆到训练/保留测试两边。

### 11.3 AI Eval Lab 最小合同

建议独立 `eval/ai-engine/` 保存人工核准可入库的最小样本，`scripts/ai-eval/` 放离线脚本，不被生产bundle导入。样本包含：sampleId、来源/模板族/真实或合成、目录版本、AiTarget必要上下文、gold抽象来源或ambiguous/no_match、预期处置及原因、审核状态/标签版本、审核者角色及争议状态；不含真实值/账号。

端到端样本另绑定固定虚构profile/scan/正确record/预期值和允许等价，冻结可自动填写集合及排除原因。输入Golden标签、评测配置与运行结果分开；Prompt调参不得接触冻结测试标签。AI预标注需要另行用途/费用授权，不在M0执行，也不能用D-005授权自动覆盖。

E0规则+既有缓存冷/热；E1既有人工AI建议；E2同模型同Prompt同Context前置融合；E3以后独立对照Prompt/Context/模型。当前无模型对照数据，无需在M0推荐“更聪明模型”或新依赖。

报告至少分别统计语义精确率/正确弃答、正确匹配覆盖、端到端正确自动填写覆盖、错误值/错误记录/越权、规则与AI增量、请求/Token未知比例、P50/P95端到端时间、人工确认与纠错。所有策略使用同一冻结分母，超范围写入即使不在分母内也算安全事件。30–50只是试运行建议，不足以证明自动化可上线。

## 12. 建议修改文件与依赖

以下是**后续开发建议清单，本轮未修改这些生产模块**。新文件名可在M1细化，逻辑职责不要求一职责一文件。

| 文件/目录 | 建议改动 | 依赖与注意事项 |
| --- | --- | --- |
| `src/background/coordinator.ts` | 注册/早返回、阶段推进、冻结快照、最终计划、统一取消/失效；scan/fill分流 | 现有唯一runs保持权威；watchdog只管执行；资料/投递删除锁覆盖分析阶段 |
| 新 `src/background/workflow.ts` | 有界前置流程、候选/批次调度、降级、结果聚合 | 依赖纯合同/策略、注入宿主和调用能力；不导入UI/DOM，不自行执行 |
| `src/background/ai.ts`，可抽 `ai-provider.ts` | 提取Context构建/单次受限调用；保留人工AI/原文整理门面 | 不偷用旧preview确认；全局锁、Abort按任务归属；无自动重试 |
| 新 `src/shared/ai-workflow.ts` | 工作流合同、模式/阶段、摘要、风险结果schema | 不混入用户事实或APIKey；同生产/评测校验器复用 |
| 新 `src/shared/ai-decision.ts` | 纯Decision Policy，默认人工/建议，版本化准入 | 依赖审核证据及产品批准的子集；不以模型置信度直接放行 |
| 新 `src/background/ai-workflow-store.ts`（可合并） | 用途授权、请求预算账本、保护/撤销/恢复 | 接入storage串行写和vault生命周期；密钥继续原旁存储；明确保留上限 |
| `src/background/planner.ts` | 独立受控语义候选输入；仍完整授权/投影 | 同recordBindings，不接受AI的recordId/confirmation/overwrite |
| `src/shared/matching.ts` | 仅未解决分支接入语义来源，明确证据类型 | 规则优先及manual真实语义不改；导出确定性record结果供策略使用可选 |
| `src/background/semantic-cache.ts` | 复用原能力，补命中溯源；保持首期不自动记忆新AI | 避免将缓存伪装手动用户决定；不默认改格式/扩大匹配范围 |
| `src/shared/types.ts`、`protocol.ts`、`schemas.ts` | 新可选快照/消息合同；如需持久字段另设计迁移 | strict schema与旧数据/恢复兼容；`RunReport`首期可不扩，详见第7节 |
| `src/background/index.ts` | 受信任新授权/撤销消息及任务路由；锁定清理 | 不允许content sender授予模型权限；覆盖旧AI门面与新流程 |
| `src/background/storage.ts`、必要的migrations/backup守卫 | 新旁存储受保护读写、清理与降级兼容 | 不随意改`applykit.*`，不将授权/密钥带入备份自动生效 |
| `src/ui/ai.ts`、`popup.ts`、`review.ts` | 智能开关/一次用途授权、分析进度/停止、可选计划、集中待办与用量 | AI关闭不挡本地；前置分析可停止；不把停止AI和停止任务混淆 |
| `src/shared/result-view.ts`、`run-diagnostic.ts`、`background/run-evidence.ts` | 溯源/阶段/用量安全摘要；沿用结果计数 | 不把建议当filled，新增reason枚举需同步，不导出原prompt/DOM/recordId |
| `tests/unit/`、`tests/e2e/`、`eval/ai-engine/` | 工作流/授权预算/失效/本地无回归/人工审核数据与评测 | 模拟provider默认；新browser前build:e2e；不每步全量verify |
| `PRIVACY.md`、产品/技术/交互/验收/交接/已知问题/验证摘要 | 从逐请求授权迁移为用途授权的准确说明 | 发布前同步；未生效的目标不能写成已实现 |

依赖方向：共享schema/现有AI纯合同 → 受限Provider与预算存储/纯策略 → workflow → Coordinator接入 → UI/消息 → Eval与阶段准入。Scanner/Executor保持现接口，除真实新增合同需求外不改其控件逻辑。正常bundle不得导入Eval。

## 13. 研发拆解与验收顺序

| 任务 | 对应阶段 | 交付物与验收 | 前置 |
| --- | --- | --- | --- |
| T0 M0评审 | 当前 | 本报告、依据原样归档、审计清单；产品确认第14节实施细则，范围不扩 | 本轮完成分析，待评审 |
| T1 合同/阶段骨架 | M1 | 唯一task、早返回、进度/停止、开关默认本地；未配置/关闭AI计划等价且0外发 | T0；不需付费Key |
| T2 Provider解耦/模拟接入 | M2 | 模拟响应在首次执行前产候选；基线结果不覆盖，源值/记录/权限重新Planner | T1；Provider重构前后旧人工AI测试不退化 |
| T3 授权/预算/批次 | M3 | 长期用途授权、逐批复核、原子预留、取消/过期/异常降级、用量可见 | T1合同，可与T2并行；**真实发送必须等T3** |
| T4 数据/评测合同 | M4 | 最小样本、标注工具、人工审查/争议与冻结机制、E0/E1基线脚本 | T0；可与T1–3并行；实际模型预标注另授权 |
| T5 端到端与语义实验 | M5 | 固定模型/Prompt的E2流程对照；独立语义增强结果 | T2+T3+T4；不先引Embedding |
| T6 S0后S1/S2 | M6 | 离线门禁、经授权影子不改计划、建议确认/纠错记录 | T4/T5及产品门槛；模拟通过不代表真实授权 |
| T7 S3有限准入/回退 | M7 | 独立子集精确率/覆盖与安全回归、主动关闭/立即回退 | T6质量证据及批准子集；不得提前全开 |
| T8 真人收益 | M8 | 实际任务对照、模型等待+纠错总耗时、真实失败与协助分类 | 用户邀请与真实场次；不以模拟走查代替 |

M1/T2可以开发内部候选流程，但生产模型调度必须在长期授权与硬预算完整后才开启。里程碑中的先后是研发拆分，不能理解成“M2先上线无预算调用，M3再补安全”。开发工作量建议按改动面评估，不在没有实现/数据前承诺天数或覆盖增量。

### 13.1 必须覆盖的定向验收矩阵

| 编号 | 场景 | 可检查标准 |
| --- | --- | --- |
| A01 | 无Key、AI关闭、无长期授权、无候选 | 每类模型fetch=0；本地source/record/value/授权/原值保护与基线等价 |
| A02 | 仅扫描、保存后重扫 | 模型fetch=0、网页无修改；不自动执行；需第14节scan边界确认 |
| A03 | 模拟语义能解一个规则未解项 | 首次EXECUTE_PLAN包含该项，前面没有retryField/隐藏写入；Planner输出真实来源的值 |
| A04 | 可靠规则/缓存/手动来源冲突 | AI不能改写已有可靠计划；不重置保留/略过决定；记录被拒绝原因 |
| A05 | 非法目标/重复/跨批/多余属性/敏感/第三方/注入文本 | 返回无可执行动作，安全待办；模型不得提供recordId/值/脚本/覆盖/confirmation |
| A06 | 记录歧义、未核对、confirm、manual、域不符、缺事实/精度/成绩 | 与旧守卫一致；不因AI候选清除阻断；类型分数/论文仍人工 |
| A07 | 候选0/1/25/26/>任务上限及64KiB | 零候选0次；按固定目标分批；达到上限无额外请求；字节超限不截断外发 |
| A08 | 并发启动/重复点击/两个页竞争/手动AI占用 | 同页同task，不重复预留/发送；全局单在途；不串run/建议/预算 |
| A09 | HTTP失败、超时、非法/截断响应、缺usage | 无自动重试/后续批；保留仍有效本地及前批有效结果；未知不记零；报告能收束 |
| A10 | 停止整任务/关闭AI/撤授权 | 分别符合第7.3节；abort被忽略的迟到响应也不能生效；已发可能计费 |
| A11 | 页面跳转/DOM替换/记录变化/手改原值/切履历/锁定/规则变化 | 旧快照不执行、不缓存；同结构不同原值继续保护；失效不是普通模型降级 |
| A12 | Worker终止/浏览器重启/恢复/账本写失败 | 不重放请求与动作、不重置同task预算；预留无法持久化则0发送；报告需重扫 |
| A13 | S1影子/S2建议/S3子集 | 影子不影响动作与cache；建议待确认；自动仅批准子集；关闭准入即时阻止后续AI动作 |
| A14 | 结果/用量/诊断与隐私 | 每任务有用量摘要；来源类型可追踪；无Key/值/原始DOM/原prompt/recordId泄漏 |
| A15 | 旧手动AI、简历AI与本地缓存 | 原预览/一次采用与原文证据仍有效；新长期语义授权不能授权简历请求 |
| A16 | 旧数据/备份/保护与回退 | strict旧报告不受污染；本地保护开/关均测；恢复不激活新授权；退本地后旧功能能用 |

相关单元先验证纯合同/策略和预算；Coordinator生命周期用模拟chrome/受限Provider，不能只mock Coordinator来验证自己；再选真实扩展浏览器测试（先build:e2e）覆盖消息/取消/页面变化。功能实施后才typecheck/相关检查/build并核对唯一生产目录；本轮纯文档无需执行。模型真实用量、实站回读及真人收益另立证据，不能由模拟结果替代。

## 14. 产品冲突与必须进一步决策的细则

**已确认的总体方向无需重问。** 下表是目标与当前实现的差异或未定细则，不把工程建议冒充产品已批准参数。

| ID | 差异/问题 | 工程建议及待决定内容 | 阻塞范围 |
| --- | --- | --- | --- |
| P01 | v0.13要求长期授权，现PRIVACY/交互/UI/AI_PREPARE均为逐请求预览 | 仅语义用途新增明确授权；旧enabled/remember不迁移为同意；确认授权文案、期限、模型变化/额度变更及撤销规则 | 真实请求前必须明确 |
| P02 | 自动批次上限数值未批准 | 25/20秒/64KiB保留基线；默认3批仅验证建议；确认请求硬上限、候选优先级及总等待预算，Token/金额是否首期硬限 | M3及首次授权内容 |
| P03 | D-003首次执行之前与现ADD_RECORDS页面修改时序 | 建议新增空卡稳定后、首次字段值写入前分析；若要求任何修改前分析，接受新增卡字段本期仅本地处理 | M1流程合同 |
| P04 | 智能模式是否影响“仅扫描” | 建议scan始终零模型/零修改；fill或显式AI动作才触发；若希望智能预览另设明确动作，不改“仅扫描”含义 | M1入口行为 |
| P05 | 低风险字段/证据与阈值未确定 | 不在M0列已批准自动白名单；S0→S1→S2后根据独立数据确认S3子集及门禁 | S3，不阻塞本地骨架 |
| P06 | 工作流阶段、停止和部分降级的交互 | 明确停止整任务与只跳过AI、等待超时后的反馈；非强制计划查看与必要前置确认分开 | M1–3交互验收 |
| P07 | 费用未知/Token缺报时的预算口径 | 默认请求次数硬限；缺用量显示未知；若要求金额/Token绝对硬限，必须有可约束的预留与价格合同，不能仅估算 | M3安全与文案 |
| P08 | 恢复同任务与新任务预算边界/保留期限 | 建议跨Worker同task保留额度，不自动续付费；浏览器恢复也不重放。确认重扫何时算新任务及账本保留上限 | M3恢复/存储 |
| P09 | 旧缓存回读verified与新语义正确准入不同 | 保留原本地缓存守卫、标明cache来源；新AI不自动记忆；纯规则排除旧AI映射选项仍未确认，不擅加 | 不阻塞M1；记忆增强后置 |
| P10 | 新评测缺人工审核黄金集和发布阈值 | 指定产品审核人、争议独立复核、数据允许范围、精确率/覆盖/安全门禁及样本量；30–50只试合同 | 真实评测与S3 |
| P11 | 现行文档建议暂停无证据扩功能，与本期已确认AI方向不同 | 本轮用户/v0.13明确授权M0，M0可继续；不把授权扩成所有M1–M8开发。后续批准开发时同步现行产品/进度与隐私 | M0无阻塞，开发需评审 |
| P12 | 故障回退是否立即停止已生成AI动作 | 建议开关/策略revision变化在派发及每项AI动作前可阻断，已写内容不撤销；需明确从S3退S2/本地的用户反馈 | S3上线前 |

此外，v0.13对已有代码的方向描述总体可复用，但“AI元数据”不是自动脱敏、“Semantic Cache已验证”不是黄金语义验证、“静态JSON合法”不是安全自动准入、“无自动付费重试”不禁止原执行器已有的有限本地动作重试，这些词义在交付口径中必须保持区分。

## 15. 主要工程风险与回退

| 风险 | 具体代码依据 | 控制与回退 |
| --- | --- | --- |
| 双协调/循环依赖 | ai.ts直接导入coordinator；后者持有唯一runs | Provider依赖倒置；不增加第二套运行所有权 |
| 付费等待时无法停止/误判失联 | popup返回后才拿runId；watchdog依赖content.running | 早返回+阶段轮询；分析deadline和执行watchdog分开 |
| 语义建议冒充手动授权 | manualBindings优先；manual.recordId可直接选记录 | 新受控候选入口；禁AI recordId/confirmation/overwrite |
| 并发/恢复超出请求限额 | 当前只有running与attempts，无task预算 | 原子持久预留，未知不退，恢复不重放 |
| 迟到响应写错页/错履历 | 现有stamp有限；ADD_RECORDS改变结构 | 多revision快照，发前/返回/合并/执行前复核，失效转重扫 |
| 把请求失败当许可失效或停止后又填 | cancelRun与cancelAi分离 | 任务停止与AI降级明确不同终态；统一Abort所属 |
| 缓存污染/评测标签泄漏 | 缓存只有回读verified；诊断上下文不完整 | 新AI默认不缓存，人工审核gold，模板族隔离及冷/热独立报告 |
| 数据外发扩大 | observation含label/heading/placeholder | 保持现有最小范围、文本审查/跳过；新Context另行授权与实验 |
| 旧版本无法读新数据 | schemas/protocol/run-evidence均strict | 首期新元数据独立版本化旁存储；必要迁移单独验证；勿宣称任意版本无损降级 |

回退分两层：

1. **运行时降级**：工作流开关关闭回本地路径；请求授权撤回停止新请求；自动准入单独关闭退S2或本地。已生成候选/未执行动作在revision变化后不得继续按旧准入执行。禁止通过关开开关清零费用账本。
2. **版本回退**：开发按合同/本地骨架/融合/授权预算/准入独立小提交；产品构建继续原归档。新旁存储旧版不读取，但必须明确旧版AI人工入口仍可能存在，新功能关闭不等于卸掉全部旧AI；跨strict主schema的变更须给迁移、备份和受测回退步骤。

撤权发生在计划已经派发之后时，现有FillAction没有AI来源/策略revision字段，不能仅在后台关开关就保证内容脚本停止剩余AI动作。最小方案是联动取消当前执行pass、保留已写内容，后续经重新校验由用户继续本地项；若要求保留同pass本地动作继续、只停AI动作，则需要显式扩充内容脚本动作来源及取消合同，属于额外改动，须产品选择与相关回归。M1–M3先保证派发前阻断，S3前必须补完这一在途撤权策略，不宣称当前执行器天然具备此能力。

第一期不增加Chrome权限、不引入Embedding/RAG/Agent、不重写Scanner/Executor、不自动付费重试。发现安全或质量问题先关闭新准入/模型分支，保留已验证本地能力及人工出口，不删除用户资料，不撤销网页手改。

## 16. M0交付边界与推荐评审顺序

本报告完成当前调用链、复用、最佳接入点、首次计划融合、本地独立、授权/预算/风险/降级、测试/样本/评测、文件与任务依赖、冲突和验收方案分析。**尚未实现**工作流、用途授权、任务预算、风险自动准入或新Eval，未证明任何AI覆盖增量。

产品评审优先确定P03/P04/P06（任务和交互语义），再P01/P02/P07/P08（真实请求的授权预算合同）。P05/P10可随M4数据与评测收敛，但未明确和验证前只能保持建议/人工，不能自动开放S3。P09首期保守保持，后置记忆增强。

后续建议先批准M1“本地骨架+可停止阶段”，同时准备M4最小标注合同；模拟前置融合可在无真实模型条件下开发验证。任何真实请求须等待对应授权预算机制及单次测试授权，不把本次产品文档中的长期授权方向当成已经取得运行时同意。

本轮只新增本目录的产品依据原样副本、技术分析和静态审计清单；不修改生产代码、不构建、不提交commit、不推送GitHub。报告与来源供产品负责人审阅后，再决定后续开发。

## 17. 源码证据索引（基线dd682d1）

路径均相对仓库根，行号为函数入口/合同位置。代码全文优先于本报告概括；这些定位可直接供后续开发检查。

| 位置 | 函数/合同 | 支持的审计事实 |
| --- | --- | --- |
| `src/ui/popup.ts:438` | startRun | PREPARE_RUN返回后设置runId并轮询 |
| `src/ui/common.ts:46` | send | 真实chrome消息与保护generation；无此处自定义多批调度 |
| `src/background/index.ts:55`附近、`:103`、`:404` | 消息监听/handleContentMessage/handleUiMessage | trusted UI、content sender白名单、PREPARE_RUN分发与isRunSender |
| `src/background/coordinator.ts:286`、`:294` | prepareRun / prepareRunImpl | 来源/页面验证、扫描、本地规划、新增卡、首次执行 |
| `src/background/coordinator.ts:104`、`:92` | fillFromRun / rescanRun | 从结果重建fill任务；rescan保持scan |
| `src/background/coordinator.ts:131` | sendToContent | 写入前保护/来源/当前任务/删除守卫及document定向消息 |
| `src/background/coordinator.ts:211` | reportFieldsForPlan | 计划ready和pending统一计入报告 |
| `src/background/coordinator.ts:613`、`:742` | continueWithRevealedFields / handleFinished | 有界本地补扫与结束，不含模型分支 |
| `src/background/coordinator.ts:783` | scheduleWatchdog | 10秒检查content的alive/running/stale |
| `src/background/coordinator.ts:890`、`:1257` | getRun / reconcileActiveRuns | Worker恢复只摘要/需重扫，不从磁盘重放动作 |
| `src/background/coordinator.ts:945`、`:1310` | cancelRun / lockAllRuns | 原取消页面动作与锁定清理运行状态 |
| `src/background/coordinator.ts:981` | retryField | planFieldRetry后执行单项，不是只合并候选 |
| `src/background/coordinator.ts:1326`、`:1360` | liveConfirmation / executeConfirmation | 实页/来源/值digest与单次确认消费 |
| `src/background/coordinator.ts:1372` | aiRunContext | 仅空闲运行、结构重扫、profile/planRevision stamp |
| `src/background/coordinator.ts:1390`、`:1396` | recordAiAttempt / recordAiUsage | 尝试及已知/缺失用量，非硬预算 |
| `src/background/planner.ts:17`、`:52`、`:107`、`:358` | PlanOptions / authorizeSource / planRun / planFieldRetry | 确定性记录、事实、权限、投影；内部确认下限 |
| `src/shared/matching.ts:16`、`:58`、`:314` | SCORE / bindRecords / matchField | 规则优先、去重归属、manual来源优先与重复记录守卫 |
| `src/shared/applygo/authorization.ts:46` | authorizeFill | manual/未核对/域/缺值/confirm等下限 |
| `src/shared/field-catalog.ts:528` | readFieldValue | 真实值从本地profile读取，非模型事实 |
| `src/shared/fact-resolution.ts:highestEducation/latestEmployment/englishLanguage` | 确定性事实推导 | 记录歧义、精度、状态不能由AI绕过 |
| `src/shared/projection.ts:178` | projectValue | 日期/长度/枚举/成绩的确定性转换 |
| `src/shared/ai.ts:16`、`:42`、`:54`、`:73` | parseAiEndpoint / eligibleAiFields / validateAiResult / sourceAllowedForTarget | HTTPS、候选、目录与目标归属白名单 |
| `src/background/ai.ts:28`、`:40`、`:57`、`:71` | configureAi / prepareAi / analyzeAi / completeAi | 配置不等于用途授权；预览单批；20秒/64KiB/单在途 |
| `src/background/ai.ts:93`、`:94`、`:104`、`:129` | cancelAi / resolveSource / applyAi / prepareExtraAi | 当前全局取消、显式记录选择、立即重试、原文用途分离 |
| `src/shared/ai-providers.ts:inferAiProvider/aiProviderParameters` | 已有Provider参数 | 仅固定服务族参数，无自动探测/试错 |
| `src/background/semantic-cache.ts:16`、`:21`、`:30` | structureSignature / saveVerifiedSemantic / cachedPlanRun | 抽象结构缓存、唯一形状、复用后重规划 |
| `src/background/storage.ts:188`、`:195` | readRememberedAiSettings / writeRememberedAiSettings | Key旁存储、vault保护、导出隔离 |
| `src/background/confirmations.ts:21` | ConfirmationGrants | 60秒、单次消费、严格上下文绑定 |
| `src/content/index.ts:141` | SCAN_PAGE / ADD_RECORDS / EXECUTE_PLAN / CANCEL_EXECUTION | DOM实际命令与异步执行；取消不撤回网页 |
| `src/content/scanner.ts:29`、`:433` | MAX_FIELDS / scanPage | 300字段与描述扫描；未发现控件不由AI补发现 |
| `src/content/executor.ts:61`、`:238`、`:278` | orderedActions / runAddRequests / executePlan | 有限排序/新增记录/动作重试及最终校验 |
| `src/content/verify.ts:30`、`:73`、`:115` | readCurrentValue / revalidateTarget / verifyWrite | 当前值、节点/记录/只读禁用、回读校验 |
| `src/shared/schemas.ts:502` | runReportSchema | strict phase与modelCalls/modelUsage、旧报告兼容约束 |
| `src/shared/protocol.ts:82`、`:107`、`:148`、`:368` | scanResult / fillAction / uiMessage / backgroundCommand schema | 模型不能任意扩动作或权限字段 |
| `src/ui/ai.ts:44`、`src/ui/review.ts:711`附近 | renderAiReview / review停止入口 | 当前AI独立预览采用，停止多依赖filling phase |
| `src/shared/result-view.ts:5`、`:20` | resultState / resultGroup | 已核验与本人确认/略过分开 |
| `src/shared/run-diagnostic.ts:5`、`src/background/run-evidence.ts:87` | 白名单诊断/证据缓存 | 不导出值、recordId；归档分组不恢复完整上下文 |

完整静态清单、基线与本轮不执行检查的声明见同目录 `M0-AUDIT.json`。相近行号标为“附近”的入口仅用作导航，后续以函数名检索，避免把历史行号当不变接口。
