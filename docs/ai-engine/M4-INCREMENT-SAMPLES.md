# M4 增量语义样本 v1：审核清单

当前状态（2026-12-07）：用户在聊天明确“按清单确认”，16项均已批准，见M4-INCREMENT-REVIEW-01.json；助手仅代录，不是独立第二人。当前已审核数据为outputs/ai-eval/m4-increment-reviewed-v2.json，fixtures中的v1仍保留零审核生成基线，以下“待审/正式计分0”为确认前历史。新v2报告两组各8项已计语义分，AI候选仍6/8，真实E1未运行。

本地来源匹配：开发组0/8（含2项不可操作但语义可判定的对照）；验证组0/6，其余2项正确弃答。可操作正例共12项尚无正确匹配；精确率因零匹配而无定义，不能说0%精确率或100%安全通过。这是定向合成挑战，不代表实站失败率；端到端正确覆盖仍未测。

2026-12-07。仅开发评测资产，不改变生产118，不调用模型。16项均为合成候选、无人工批准；不是新增真实网站验收或填写成功率。

原32项及其24已审定/8待独立复核完全保留，新16项独立存储，不覆盖原v6，不合并计分。

## 本批范围与来源边界

12项建议匹配、2项信息不足、2项操作限制。模拟联系资料/教育卡片/英文工作与项目分区；可复用现有字段合同和评测工具。措辞由本轮设计，没有从真实DOM提取，因此provenance全部synthetic，不标redacted-real。现有组件结构资产如fixtures/feishu-formily-arrays.json、demo/moka-style.html、tests/fixtures/tencent-harness.ts可用于后续端到端验证，本批尚未将这些结构实测成新样本。

这是针对旧样本“全是弃答”的定向补充，不能代表自然流量分布，也不用于修改匹配规则凑分。两批family/group分离，暂无独立最终holdout，不据此宣布S0完成。候选答案是工程建议，审核可改为其他来源、弃答或需补证。

## 集中审核

| ID | 分组/上下文 | 页面字段 | 建议答案 | 建议处理 |
| --- | --- | --- | --- | --- |
| inc-1-1 | development / 申请人本人联系方式 | 接听招聘来电的号码 | 本人手机号 | 确认后建议采用 |
| inc-1-2 | development / 申请人本人联系方式 | 接收招聘通知的电邮地址 | 本人邮箱 | 确认后建议采用 |
| inc-1-3 | development / 申请人本人联系方式 | 目前长期居住的城市 | 现居城市 | 确认后建议采用 |
| inc-2-1 | development / 这段高等教育经历 | 完成这段学业的院校全称 | 本段教育的学校 | 确认后建议采用 |
| inc-2-2 | development / 这段高等教育经历 | 本段学业主修的学科名称 | 本段教育的专业 | 确认后建议采用 |
| inc-2-3 | development / 这段高等教育经历 | 首次注册入读的年月 | 本段教育的入学时间 | 确认后建议采用 |
| inc-3-1 | development / 教育经历 | 院校正式名称 | 本段教育的学校 | 控件限制，不执行 |
| inc-3-2 | development / 教育经历 | 课程所属专业名称 | 本段教育的专业 | 控件限制，不执行 |
| inc-4-1 | validation / Employment history: this role | Legal name of this employer | 本段工作的单位 | 确认后建议采用 |
| inc-4-2 | validation / Employment history: this role | Position held at this employer | 本段工作的职位 | 确认后建议采用 |
| inc-4-3 | validation / Employment history: this role | Month you joined this employer | 本段工作的开始时间 | 确认后建议采用 |
| inc-4-4 | validation / Employment history: this role | Responsibilities performed in this role | 本段工作的职责 | 确认后建议采用 |
| inc-5-1 | validation / Selected project: this project | What this project is called | 本项目名称 | 确认后建议采用 |
| inc-5-2 | validation / Selected project: this project | Your capacity within this project | 本人在本项目中的角色 | 确认后建议采用 |
| inc-6-1 | validation / 补充信息（未说明所属经历） | 何时开始参加 | 不确定，不匹配 | 留给用户处理 |
| inc-6-2 | validation / 补充信息（未说明所属经历） | 填写这个对象的全称 | 不确定，不匹配 | 留给用户处理 |

审核方式：一次核对这16项建议；如需修改按ID指出即可。也可打开本机outputs/ai-eval下m4-increment-v1-development-review.html与m4-increment-v1-validation-review.html，使用已有中文审核页导出。两页同一数据摘要，导出收齐后合并一次导入；不可把同一人不同代号当独立审核。

## 固定基线与检查

118本地E0已在development/validation分别运行8项：两组均0项自动匹配。原始预测已固定，仅表示本地没有匹配，不代表人工答案正确。未按此结果删除/筛掉任何样本。development可发AI候选6项（2项控件护栏被排除），validation可发8项（含2项应弃答候选）。真实模型调用0，正式计分0。

新增工具命令：`npm run ai:eval -- seed-increment --out 新文件`。fixtures/ai-eval/m4-increment-v1.json为可复现输入；现有seed命令与原32样本保持不变。新3项单元及原18项ai-eval相关检查通过，typecheck通过；本轮未改生产代码、未重建、未重跑浏览器。118自身的32单元/13浏览器证据仍见UX-118-CHECK.json，不能累加作本轮全量结果。

## 后续顺序

1. 审核本清单，不能用候选答案直接正式计分。
2. 确认2～3个候选模型、具体接口和调用预算；真实请求需独立评测用途授权。若原样本不变，每模型每split最多1次，可共用同一payload；先模拟请求采集器，失败不自动付费重试。
3. 固定相同提示与输入，比较正确新增匹配、误配、弃答、延迟及实际token；同时保留原安全样本。验证集用于比较，不反复改提示拟合；最终结论需新的冻结保留集。
4. 再做来源→经历→计划→写入→回读的隔离与实站验收；语义来源正确不等于经历选对或网页填入。
5. 原8项高风险第二人审核和S0门禁保持，未过不得开启生产任务内AI。
