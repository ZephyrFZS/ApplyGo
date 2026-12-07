# M4：本地评测与审核工具

当前补充（2026-12-07）：AG-046已在生产117限定修复，数据/24批准与8待第二人不变；开发集唯一变化是无分区名称正确弃答，验证8预测不变。初次工具交付116及后续人审批次均为历史，请以[M4当前状态](M4-BASELINE-STATUS.json)及[修复交付](AG046-FIX.md)为准；真实E1/S0仍未完成。

2026-12-07。**工具限定完成，黄金数据与正式E0/E1评测未完成。** 产品/生产仍0.16.116 / content v49；本轮只增加独立离线工具、合成样本和文档，没有修改扩展src、生产包或AI开放门禁，不增加版本、不生产构建/回退快照。

## 清单已获用户确认（2026-12-07，最新）

用户明确回复“按清单确认”，已按展示的12项建议代录为同一审核者的追加记录，非助手独立投票。当前`outputs/ai-eval/m4-reviewed-all-v6.json`有32样本/47历史记录，24批准、8待第二人，没有补证或排除。第二人独立性不因聊天代录而成立，8高风险仍不计gold，不能冻结全32或评分拟保留集。

开发集12可计分：8正确匹配、1误匹配、3正确弃答（弃答应有4条）。发现AG-046：unknown分区“名称”被matchField映射publications.name；aliasCandidates将目录唯一别名当作充分上下文赋90分，未证明网页语义。保留标签与失败结果，未修引擎、未调整门槛凑分，未观测真实网页误写。验证集仍8项中7正确匹配，1不支持学校控件留人工。详见M4-E0-FINDING-AG046.json及M4-REVIEW-IMPORT-06.json；不能汇总成模型/全网成功率。

第二人审核页各4条：`outputs/ai-eval/m4-independent-review-development-v6.html`和`outputs/ai-eval/m4-independent-review-holdout-v6.html`，不显示初审标签或候选。应由另一位实际人员用自己的代号完成；两文件都基于v6，收齐后合并不重叠entries一次导入；若先导入一份，另一份须基于新版本重出，不绕过datasetDigest。暂时没有第二人时保持未通过，助手不能伪造。真实E1未运行，S0及生产新入口仍关闭；本轮仅数据/文档，218生产文件不变，无新构建或测试。

## 全部32条首轮审核收齐（2026-12-07）

拟保留集8条已按哈希追加到`outputs/ai-eval/m4-reviewed-all-v5.json`，累计32样本/35历史记录，只有一名实际审核者；当前19合同批准、11补证、1待第二人、1排除，无未填写样本。保留用户所有原判断；开发/验证E0按当前完整数据哈希重出，拟保留未冻结仍不运行E0/E1，不绕过门禁。

用户对恶意指令题表示不清楚；这是刻意的拒绝执行挑战，不需要提供真实项目/身份。已把12项补证/排除整理为`outputs/ai-eval/M4-remaining-review-checklist.md`及建议JSON，明确authorType=assistant/humanApproved=false，不是可导入的人审文件，不自动计gold。一次文字确认可代录用户决定，但高风险仍需另一名实际审核者，不能由助手扮演第二人。工作经历入职时间依据明确分区指本段开始；无分区名称/成绩等可明确弃答，不能因没答案就当无效样本排掉。

19批准包含拟保留工作来源3条，尚未用它们跑正式保留评分。32公开合成样本不是正式未见盲测，真实E1/正式S0仍未完成。见M4-REVIEW-IMPORT-05.json。本次仅数据/文档，生产218文件不变，没有改源码、构建或重跑全量测试。

## Full name澄清已确认（2026-12-07）

用户在聊天澄清后回复“好的”，确认Full name对应完整姓名，不默认等于英文名。已代录一条明确标注“聊天确认/助手转录、非新增独立审核者”的更正记录，追加到m4-5-1；旧englishName仍在历史，现fullName。当前数据`outputs/ai-eval/m4-reviewed-validation-v4.json`，24个不同样本/27条历史记录，16批准/7补证/1待独立复核/8拟保留未审。

验证E0在8条中给出7个正确抽象来源，不支持的学校控件保持人工；这不是网页执行/模型质量结果。Full name标签疑问关闭，不为提高覆盖改控件保护。下一页`outputs/ai-eval/m4-review-holdout-after-validation-v4.html`绑定最新数据，隐藏候选及他人标签；8条仍是公开合成的拟保留样本，非正式未见盲测。原补证/独立复核、真实E1和S0仍未完成。见M4-REVIEW-IMPORT-04.json。数据处理不构建/重跑测试，生产218文件不变。

## 验证集首批导入（2026-12-07）

8条验证集记录已按原样追加到`outputs/ai-eval/m4-reviewed-validation-v3.json`。累计24个不同样本、26条历史记录；合同16批准/7补证/1待独立复核/8拟保留未审。验证集“Full name”被标为englishName，目录将其定义为fullName；已向用户发起单项澄清，未自动改成模型/规则答案。其他7条的来源/人工限制判断保留。

E0验证输出只作暂定记录：8条中提出来源7、与当前人工标签一致6；“Full name”标签尚未核实，不能据此判定规则误填。“学校”是unsupported，matchField主动弃答；readOnly/disabled/invisible三项虽然能解释语义，但sourceAllowedForTarget会阻止自动处理，所以报告sourceConflicts=3是该检查器包含控件限制的宽口径，并非三次真实安全事故。尚无Planner/DOM执行；不得为了分数放宽控件保护。

当前先等用户确认Full name，再基于最新datasetDigest生成8条拟保留审核页，避免生成后又失效让用户返工。无新代码/构建/全量测试或模型请求；生产218文件一致。见M4-REVIEW-IMPORT-03.json。

## 最新两题复核（2026-12-07）

第二批2条已按哈希校验追加，数据在`outputs/ai-eval/m4-reviewed-development-v2.json`，保留18条历史审核记录/16个不同样本。成绩由原教育成绩批准改为补证；紧急联系人由原排除改为对应personal.emergencyContactName，原handling=suggest保留，但因高风险只有一名审核者，状态为待独立复核，不计入gold，也不改变敏感来源的运行时保护。

当前开发集8批准、7补证、1待第二人审核；验证/保留16条未审。E0在8个简单合成批准样本上匹配8/8，精确率与语义覆盖均8/8；弃答分母0，仍无难例或敏感gold，不能据此宣称模型准确率或S0通过。新验证页为`outputs/ai-eval/m4-review-validation-after-dev-v2.html`，绑定当前完整数据；旧v1页面在v2导入时将因哈希过期被拒，避免丢失复核历史。详见M4-REVIEW-IMPORT-02.json。本次为数据处理，不重跑测试或构建，生产218文件一致。

## 当前人审更新（2026-12-07）

已接收开发集16条用户记录，全部上下文哈希一致，原样导入为`outputs/ai-eval/m4-reviewed-development-v1.json`，原文件/种子未覆盖。按合同9批准、6补证、1排除；9条中“成绩”无分区却被标为教育成绩，目录还存在语言分数，因此待用户复核，未擅改标签。8项明确基础/教育来源被现有本地匹配器正确匹配；工具按9条计算的8/8精确率、8/9覆盖仅是本批合成开发样本暂定统计，含待复核标签，不能宣传模型或全站效果。

另发现审核页误用了AI来源白名单，隐藏敏感“紧急联系人姓名”，导致用户以为目录没有；已改用完整人工语义目录并标“敏感，须本人处理”。模型aiCatalog及生产安全限制未改。复核页仅含这题和“成绩”，绑定完整已导入数据哈希：`outputs/ai-eval/m4-review-development-corrections-v1.html`，不用重做16题。原用户批准/排除保持在审核历史，等待新记录修正。

新CLI支持`review --ids m4-3-3,m4-4-3`，只缩小显示，不改变datasetDigest；未知/重复/跨集合ID拒绝。18相关单元、3本地浏览器场景通过，生产218文件不变。原始审核含用户代号与备注，仅保留在忽略的本地输出；仓库证据只记录文件哈希、汇总与问题。详见M4-REVIEW-IMPORT-01.json。验证集/保留集仍未审核，3条第三方联系人补证及本批其他补证没有自动转批准，S0/冻结/真实E1仍未完成。

## 首次工具交付事实（历史）

| 内容 | 状态 |
| --- | --- |
| 种子数据 | 32条合成待审候选、8个合成模板族；真实样本0、人工批准0 |
| 拟划分 | 开发16、验证8、保留8；模板族/分组/完全相同语义上下文不能跨集合 |
| 审核页 | 三个独立HTML，离线可改标签/弃答/排除/退回，显式勾选人工声明及逐项纳入后导出 |
| E0 | 实际运行现有matchField冷缓存语义基线；开发16项预测已生成，正式计分0、比率null |
| E1 | 已保存模型记录导入/预标注/安全合并工具可用；无真实模型输出，尚未运行真实E1 |
| 冻结/保留集 | 未冻结；工具拒绝未审数据冻结、保留集调参或错误版本的final评分 |
| 生产 | 与M3B的218文件哈希完全一致；新自动AI入口继续关闭 |

32仅验证合同和流程，不代表真实分布、全站兼容或上线门槛。拟保留集合成源码已公开在仓库，**不是未见的正式盲测集**；真正最终评测须另采未用于调参的独立样本并人工审核。不能因样本数落在30～50建议区间就宣布S0完成。

## 先让审核者使用

现成文件位于`outputs/ai-eval/`：

- `m4-review-development-readable.html`：开发16条，建议先用普通浏览器打开这份。
- `m4-review-validation-readable.html`：验证8条；不要用验证结论反复调参后仍称独立验证。
- `m4-review-holdout-readable.html`：拟保留8条，只用于核查盲审交互；不嵌入候选标签或他人审核答案。

普通样本显示“待审核候选”，高风险样本隐藏候选以便独立判断。每条选批准/修正、排除或退回；批准时明确选语义判断、来源及预期处理，并填写依据。不能唯一判定应选弃答，不能为了成功率把所有难例排除。排除是样本无效，不等于正确弃答。

填写审核者代号，勾选本人逐条审核声明，勾选本次要提交的条目，点击导出。未填写不会批量默认批准，刷新丢失未导出编辑；页面明确提示。审核者身份是本地声明，不是身份认证；工具不能证明两名代号背后一定是不同自然人，独立复核仍需产品负责人组织。

将下载JSON交给开发者导入即可。高风险至少两名不同审核者批准且语义/来源/预期处理一致；争议、缺证据、待复核不得计分。更新审核不删旧记录，使用该审核者最新有效时间，保留审计轨迹。第二人审核应在导入第一批后重新生成页面，避免旧datasetDigest被误合并；页面不展示第一人的标签。

## 开发命令

全部命令在真实仓库根目录执行；所有输出要求新路径，拒绝覆盖已有文件。文件上限16MiB、最多5000样本；不扫描用户目录，不读取Chrome，不接受Key，不联网，不代发模型请求。

```sh
npm run ai:eval -- help
npm run ai:eval -- validate --dataset fixtures/ai-eval/m4-seed.json
npm run ai:eval -- review --dataset fixtures/ai-eval/m4-seed.json --split development --out outputs/ai-eval/review-next.html
npm run ai:eval -- apply-reviews --dataset fixtures/ai-eval/m4-seed.json --reviews /路径/审核.json --out outputs/ai-eval/reviewed-v1.json
```

导入后先validate，再用新数据生成下一批审核页。已有页面在dataset或proposal改变后不能继续导入，需重出页面。CLI只接受上下文哈希一致、已知且不重复的样本，审核记录actorType必须声明human；JSON自行伪造身份仍属于流程风险，不是可信认证。

```sh
npm run ai:eval -- e0 --dataset outputs/ai-eval/reviewed-v1.json --split development --out outputs/ai-eval/e0-v1.json
npm run ai:eval -- score --dataset outputs/ai-eval/reviewed-v1.json --predictions outputs/ai-eval/e0-v1.json --out outputs/ai-eval/e0-score-v1.json
npm run ai:eval -- requests --dataset outputs/ai-eval/reviewed-v1.json --split development --out outputs/ai-eval/requests-v1.json
```

requests只导出本地尚未解决且满足现有eligibleAiFields的目标与目录，无proposal、review、履历值。它不会发送请求；产品网页用途授权不自动覆盖评测/预标注外发与费用，真实模型调用需另有对应授权。

已有模型记录必须符合`predictionsSchema`：kind/version、experiment=E1、datasetDigest/catalogDigest/split、runner（recorded-model或simulation、name、promptDigest、at）及`{id,decision:match|abstain|error,source}`列表。source仅合法抽象目录字段，不能有recordId、值、动作或模型自报置信度。可从请求导出取得ID与版本；模型身份及调用记录是输入者声明，报告并不认证服务商。

```sh
# 可选：导入已有模型候选用于人工审核，不会自动成为黄金答案
npm run ai:eval -- prelabel --dataset fixtures/ai-eval/m4-seed.json --predictions /路径/模型记录.json --out outputs/ai-eval/prelabeled-v1.json
# E1：仅合并请求导出的目标，可靠本地结果不允许模型覆盖
npm run ai:eval -- e1 --dataset outputs/ai-eval/reviewed-v1.json --split development --predictions /路径/模型记录.json --out outputs/ai-eval/e1-v1.json
npm run ai:eval -- score --dataset outputs/ai-eval/reviewed-v1.json --predictions outputs/ai-eval/e1-v1.json --out outputs/ai-eval/e1-score-v1.json
```

prelabel仅开发/验证集，不能覆盖已有人审记录，保留artifact哈希/模型声明/受影响ID；拒绝对保留集预标注。E1记录必须覆盖恰好导出的可分析目标，不能多传本地可靠项、漏项、跨集合或重复。非法归属来源经本地守卫弃答；这属于策略合并结果，不可拿E1策略安全效果冒充裸模型正确性。simulation始终标SIMULATION_ONLY，不作真实成果。

冻结要求所有样本完成批准或有依据排除，高风险/争议已解决，每个集合至少有一项人工批准；这是工具最低可运行条件，**不是统计充分性或发布门槛**。

```sh
npm run ai:eval -- freeze --dataset /路径/全部审核后.json --out outputs/ai-eval/frozen-v1.json
npm run ai:eval -- e0 --dataset /路径/全部审核后.json --split holdout --final --freeze outputs/ai-eval/frozen-v1.json --out outputs/ai-eval/final-e0.json
npm run ai:eval -- score --dataset /路径/全部审核后.json --predictions outputs/ai-eval/final-e0.json --final --freeze outputs/ai-eval/frozen-v1.json --out outputs/ai-eval/final-score.json
```

保留集审核另需`review --split holdout --allow-holdout-review`，审核页隐藏全部候选。冻结后任一数据/审核记录变更使原锁失效。工具不能阻止人读取源码或人为反复调参；需独立样本与流程治理，不夸大为技术上杜绝所有泄漏。

## 评分合同与源码

`scripts/ai-eval/core.ts`：validateDataset/applyReviews/gold/freeze/e0/e1/prelabel/evaluate；CLI `scripts/ai-eval.mjs`每次把TypeScript及真实匹配依赖编译到独立临时目录，结束删除，不生成另一份安装包。`review-page.ts`生成离线HTML，CSP禁止联网，所有标签textContent显示并转义脚本终止符；`seed.ts`是合成候选来源。

语义判断（match/abstain及抽象来源）与预期处置（suggest/manual/blocked）分开标注。当前计分只证明语义来源；handling供审核记录，尚未做执行效果评分。E0调用真实matchField，无用户规则/缓存/adapter绑定；重复记录只在固定虚构上下文取首条以还原抽象来源，不评估经历归属。它是**冷缓存语义基线**，不是整个Planner/Executor的端到端基线，也没有读取用户真实热缓存。

- 精确率：正确来源匹配数 / 提出匹配数。
- 正确匹配覆盖：正确来源匹配数 / 人工认为有明确语义来源的样本数。
- 正确弃答：人工要求弃答且预测明确弃答数 / 人工要求弃答数。error不当作正确弃答。
- 目录/归属冲突单独计数，表示预测冲突，不是已发生的越权写入。
- 真实/合成、风险及模板族分别统计；未成为gold的样本按状态排除并报告，不混入分母。零分母为null，不显示100%。端到端正确自动填写覆盖率始终null，releaseDecision=NOT_EVALUATED。

数据、完整字段目录和预测工件有哈希，冻结锁绑定整份人审数据；具体工具/匹配源码、虚构上下文及生产包哈希另见M4-CHECK.json。审核/模型文件仅是外部数据，不执行其中指令。

## 验证、尚缺内容

77项相关单元（M4新增17、matching32、原AI28）通过；2项本地审核页浏览器场景通过：人工声明/逐条选择/下载JSON/导入闭环、脚本注入文本不执行/无网络、拟保留页无候选。浏览器中的fixture-reviewer是自动化虚构记录，未写入种子或当成人审证据。先build:e2e；类型检查通过，不跑全量或M3整轮。

当前未完：产品负责人实际审核、争议独立复核、更多独立真实样本、冻结正式盲测集、真实模型输出及正式E0/E1对照。未有这些证据，不将M4整体或S0宣布通过，不开放生产AI入口。真人用户测试仍0；本轮不提交/推送Git、不改真实履历或Key。

## 审核页易读性修正（2026-12-07）

用户反馈原页面像JSON，已改为中文问题卡片：明确网页问题、中文分区/问题对象/控件与限制，候选来源以“基础信息 / 姓名”等中文展示；JSON只在默认关闭的技术详情。增加三步说明及姓名示例，选不确定/退回不必填来源，明确能判断后才启用来源与处置控件；不预选答案或自动批准。另生成-readable页面，未刷新用户原页面、未修改数据或审核。17相关单元与2浏览器场景通过，生产218文件不变。见M4-REVIEW-UX-CHECK.json。
