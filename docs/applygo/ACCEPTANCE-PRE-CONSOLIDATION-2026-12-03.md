> 历史快照：2026-12-03文档整合前的原文。仅用于追溯，现行规范以[文档入口](README.md)为准；旧版本、待办和授权描述不自动延续。

# 简投 ApplyGo · 验收与证据入口

> 当前0.16.111/v49：共用按钮式下拉与考试类型已接入；8唯一相关浏览器、类型/构建通过。本轮35规划执行29新写入/2相同，4项缺精确选项；最终57项增量重扫排除导航。论文归属/考试分数仍人工，非腾讯整表通过。见[111实站报告](TENCENT-EXAM-0.16.111.md)。

记录日期：2026-12-03。适用交付：**0.16.111**（以仓库根 `package.json` / `public/manifest.json` / `outputs/ApplyGo-extension/manifest.json` 三者一致为准）。何时可自用／对外宣称见 [RELEASE-GATES.md](RELEASE-GATES.md)。接手进度见 [PROGRESS.md](PROGRESS.md)；隐私清理见 [PRIVACY-CLEANUP.md](PRIVACY-CLEANUP.md)。

本文是**产品／交互／开发**共用的验收入口。详细任务状态仍以 [KNOWN-ISSUES.md](KNOWN-ISSUES.md) 为准；架构与实现以 [DEVELOPER-HANDOFF.md](DEVELOPER-HANDOFF.md) 为准；机器可读摘要见 [evidence/validation-summary.json](evidence/validation-summary.json)。

---

## 0. 30 秒结论（先读这里）

| 问题 | 答案（0.16.102） |
| --- | --- |
| 能不能装当前包？ | 能。唯一生产目录：`outputs/ApplyGo-extension`；装后须在 `chrome://extensions` **重新加载**。 |
| 资料侧（导入／编辑／草稿／问卷／收束 UI）有没有代码？ | 有，且近期批次已落地；**不等于**真人走查或全量 e2e 已重跑。 |
| 模板族关键控件（文本／下拉／多选／日期）过了吗？ | **C 档已宣布（2026-12-02）**：按 **Moka／北森／飞书** 组件族宣称；部分通用组件（扫描／原生输入等）可用，增强下拉默认关。虚构 V8、未代提交；内部取样证据 [evidence/live-0.16.102-2026-12-02/](evidence/live-0.16.102-2026-12-02/)。对外话术见 [RELEASE-GATES.md](RELEASE-GATES.md)。 |
| 整表写入回读过了吗？ | **整表仍未通过。** 权威整轮仍是 [LIVE-ACCEPTANCE-0.16.82.md](LIVE-ACCEPTANCE-0.16.82.md) NOT_PASSED。账号锁／敏感／职业树手选／确认类待办不算程序失败。 |
| 个人自用／对内本机可以说吗？ | **A／B 已宣布（2026-12-02）**：自用与对内「本机主路径可用」；不代提交。对外只可按 C 档**模板族＋部分通用组件**话术，不可说全网已验或整表清零。见 [RELEASE-GATES.md](RELEASE-GATES.md)。 |
| 腾讯专项／换引擎（AG-013）／商店上架？ | 腾讯已恢复目标验收，见109报告；换引擎仍后置，商店未提交；不扩 `chrome.debugger`。 |
| `docs/DEMO-ACCEPTANCE.md` 里的上百用例？ | **上游／历史 Demo 记录**，不是当前 0.16.102 的验收证明。 |

---

## 1. 谁读什么（按角色）

| 角色 | 必读顺序 | 目的 |
| --- | --- | --- |
| **产品** | 本文 §0–§3 → [KNOWN-ISSUES.md](KNOWN-ISSUES.md)「待验收／后置」行 → [CHANGELOG.md](../../CHANGELOG.md) 近几条 | 分清「已实现」与「已验收」；对外话术边界 |
| **交互／UX** | 本文 §3–§4 → [FILL-SETTLE-UX.md](FILL-SETTLE-UX.md) → [WORKBENCH-IA.md](WORKBENCH-IA.md) → [USABILITY-WALKTHROUGH.md](USABILITY-WALKTHROUGH.md) | 主路径文案与入口；走查文档是**认知推演**，不是真人实验 |
| **开发** | 本文 §2、§5–§6 → [DEVELOPER-HANDOFF.md](DEVELOPER-HANDOFF.md) → [AGENTS.md](../../AGENTS.md) → 相关 AG 证据目录 | 装包、定向测试、记证据、不误升版本 |

接手仓库时还须遵守 [AGENTS.md](../../AGENTS.md)：真实简历／密钥不进库；扫描授权 ≠ 写入授权 ≠ 提交授权。

---

## 2. 词汇表（避免把不同阶段当成同一种「通过」）

| 用语 | 含义 | 常见误读 |
| --- | --- | --- |
| **已实现** | 源码与当前交付包具备该行为 | ≠ 真人用过；≠ 实站全表 |
| **定向单元／浏览器通过** | 相关 `tests/unit` 或隔离 e2e 对**本改动**跑过 | ≠ 全量 `npm run verify`；≠ 实站 |
| **只读扫描** | 打开招聘页扫描字段，不写入 | ≠ 填写成功 |
| **定向写入／回读** | 对指定字段尝试写入并核对页面值 | ≠ 整页／整站通过 |
| **站点续验** | 在先前写入后再次打开页看值是否还在 | ≠ 新一轮全表验收 |
| **真人走查** | 真人按脚本操作产品 | 文档里的「可用性走查」默认是**模拟推演**，须看是否写明「未招募真人」 |
| **后置** | 用户明确延后，本轮不做 | ≠ 未知／没排期借口 |

**硬边界（产品）：** 不代提交申请、不代勾隐私／声明、不编造履历事实；填写成功 ≠ 投递成功。

---

## 3. 当前能力 vs 验收状态（对照表）

更新约定：改产品行为时同步本表与 CHANGELOG；**纯文档修订不升功能版本**。

| 能力域 | 实现概况（约 0.16.7x–0.16.81） | 验收状态 | 证据／入口 |
| --- | --- | --- | --- |
| 安装与构建 | `npm run build` → `outputs/ApplyGo-extension` | **交付惯例成立**；浏览器是否已加载本机包须现场确认 | 本文 §5；AGENTS 验证节 |
| 简历导入（中文文字稿） | PDF／DOCX／图；组装与边界防护 | **本地样本有历史检查**；英文／复杂版面仍弱 | HANDOFF §2；AG-001／004 |
| 版面阅读序 | 双栏＋**清晰三栏**左→右；跨页同名续接 | **单元有**；真人三栏样张、绕排／双栏跨页主栏仍开 | AG-004；`reading-order` 测试 |
| 履历编辑／核对／授信 | 正式保存授信非敏感 auto；敏感仍确认 | 定向单测／e2e 有；**真人核对路径未闭环验收** | FILL-SETTLE；AG-012 |
| 待补／未归类 | 写入经历、改派、按段处理 | **代码+e2e 有**；真人走查仍开 | AG-002 |
| 草稿／备份／草稿包 | 整库可选草稿；独立草稿包；首页导出入口 | **代码有**；真人换机走查仍开 | AG-003 |
| 问卷自定义题 | 模板＋NO_MATCH 预填＋证据别名 | **代码有**；声明勾选仍人工；更多站别名待证据 | AG-014；EDITING |
| 填写收束 UI | 三组待办、诚实再填、来源标签、再试这一项、列表三组标题 | **代码有**；实站稳定性见 AG-025 | AG-012；FILL-SETTLE-UX |
| 工作台 IA | 结果侧栏、续办、跟进；**角标 + 版本标量对照** | **代码有（至 0.16.81）**；经历逐段 diff／一键恢复后置 | AG-016；WORKBENCH-IA §9 |
| AI 简历整理 | BYOK；技能保留提示与深链 | **0.16.3 真 DeepSeek 一次**；0.16.4+ 防护未再真调 | AG-006／008／009 |
| OCR | 本机实现 | **缺授权真实扫描件** | AG-005 |
| 网页填写引擎 | Moka／北森／飞书组件深做；通用扫描／原生输入等部分可用；通用增强默认关 | **C 档模板族关键控件已宣布（0.16.102）**；**整表仍未过**；非「任意站已验」 | AG-029；RELEASE-GATES 对外话术；evidence/live-0.16.102-2026-12-02；LIVE-ACCEPTANCE-0.16.82 仍 NOT_PASSED |
| 腾讯／换引擎 | 未立项扩大权限 | **后置** | AG-013 |

---

## 4. 体验验收清单（交互／产品可执行）

下列为**建议现场勾选**项；未勾选不得写进对外「已验收」。

### 4.1 装载与主路径（开发可代跑，产品须知情）

1. 确认 `outputs/ApplyGo-extension/manifest.json` 的 `version` 为 **0.16.102**（或当时约定版本）。
2. Chrome 加载该目录 → 扩展页显示同版本 → **重新加载**后再开工作台／弹窗。
3. 打开 `app.html`：侧栏「填写结果／投递记录」在有未结待办／到期跟进时出现角标，为 0 时隐藏。点「填写结果」优先进入最近未结轮；结果页先显示本轮标题，再用「换一次填写」切换；逛旧轮时可「回到当前待办」；无待办轮次默认不进空的「需处理」。
4. 弹窗：选择器可见已保存履历名称与版本（Vx）；无草稿不挂来源徽章；有未保存草稿时一句说明用已保存版本且草稿不用于填写。主按钮唯一；网站行「刷新状态」；闲置不显示停止；页脚为「我的履历／填写结果／投递记录」。

### 4.2 资料侧（无需招聘站登录）

| ID | 检查点 | 期望 |
| --- | --- | --- |
| AG-014 | 履历「网申问卷」添加常见题；结果页 NO_MATCH「添加为问卷题目」 | 可种子字段；声明文案写明不代勾 |
| AG-012 | 填完结果页待办分组 | 三组标题；超时行可「再试这一项」（有 source 时） |
| AG-003 | 首页草稿条「导出草稿包」 | 跳转备份区口令导出，不含正式履历／密钥 |
| AG-016 | 版本历史「对照当前版本」 | 只读标量／自定义差异；无自动恢复 |
| AG-008／009 | AI 保留技能／整理此段 | 深链或字段旁整理可用；导入不静默改技能 |

### 4.3 实站（必须另授权；默认只读）

| 步骤 | 允许 | 禁止（除非用户当轮明确授权） |
| --- | --- | --- |
| 打开已登录招聘表 | 扫描、导出诊断 | 写入、提交、改账号资料 |
| 定向试填 | 仅授权字段；记录回读 | 全表盲填；代点提交 |
| 记结论 | 写入 ACCEPTANCE 附录或 `evidence/live-*` | 把旧版 LIVE-ACCEPTANCE 改标为新版通过 |

权威实站任务行：**AG-007、AG-011、AG-015、AG-020–027**。最新续验叙述见 `evidence/live-0.16.68-2026-12-01/`；0.16.59 三站整轮见 [LIVE-ACCEPTANCE-0.16.59.md](LIVE-ACCEPTANCE-0.16.59.md)（**NOT_PASSED**）。

### 4.4 可用性文档注意

[USABILITY-WALKTHROUGH.md](USABILITY-WALKTHROUGH.md) 写明：**未招募真人、未在当次实操浏览器**。可作风险清单，**不能**单独支撑「可用性已验收」。

---

## 5. 开发：装载、检查与记证据

### 5.1 交付包

```bash
npm run build
# 唯一安装目录：
# outputs/ApplyGo-extension
```

不要把 `.test-dist/`、诊断 JSON、会话临时目录当生产包。

### 5.2 与改动相关的检查（默认不全量）

```bash
npx tsc --noEmit
npm test -- tests/unit/<related>.test.ts
# 浏览器场景：
npm run build:e2e
# 再跑相关 tests/e2e/*
```

全量 `npm run verify` **不是**每次发布的必经门禁；其历史数字见 DEMO-ACCEPTANCE，**勿抄到当前版本通过栏**。

### 5.3 验证摘要怎么读

[evidence/validation-summary.json](evidence/validation-summary.json)：

- currentVersion/currentSourceVersion/currentProductionVersion与currentDelivery现在反映0.16.82及本次相关检查。
- historicalDelivery_*保留旧证据；0.16.64学校结果保存在historicalDelivery_0_16_64，不是本版验收。profileSideNote为0.16.81资料侧历史摘要。
- 本版本地检查不替代实站或真人走查；完整三站仍未通过。新格式回退见UX-0.16.82-IMPLEMENTATION.md，不直接将scope数据交给旧严格schema。

新实站或真AI结论须单独新增证据并同步任务状态，不改写旧轮次结论。只有功能改动才升版本。

---

## 6. 证据地图（按主题）

| 主题 | 优先打开 |
| --- | --- |
| 任务与优先级 | [KNOWN-ISSUES.md](KNOWN-ISSUES.md) |
| 实现与目录 | [DEVELOPER-HANDOFF.md](DEVELOPER-HANDOFF.md) |
| 填写收束文案 | [FILL-SETTLE-UX.md](FILL-SETTLE-UX.md) |
| 管理页 IA | [WORKBENCH-IA.md](WORKBENCH-IA.md) |
| 引擎选型／后置 | [FILL-ENGINE-EVALUATION.md](FILL-ENGINE-EVALUATION.md) |
| 0.16.59 三站整轮 | [LIVE-ACCEPTANCE-0.16.59.md](LIVE-ACCEPTANCE-0.16.59.md) |
| 0.16.68／69 续验 | `evidence/live-0.16.68-2026-12-01/` |
| 学校全称 | [MOKA-FULL-NAME-FLOW.md](MOKA-FULL-NAME-FLOW.md) |
| 本地全字段基准 | [FULL-TEST-PROFILES.md](FULL-TEST-PROFILES.md)、[BATCH-B-RECORD-BASELINE.md](BATCH-B-RECORD-BASELINE.md) |
| 问卷／编辑 | [EDITING.md](EDITING.md)、[FIELD-INPUT-REVIEW.md](FIELD-INPUT-REVIEW.md) |
| 历史 Demo 全量数字 | [../DEMO-ACCEPTANCE.md](../DEMO-ACCEPTANCE.md)（**非当前版证明**） |

---

## 7. 明确非宣称清单（对外／对内评审）

不要写或暗示：

1. 「全表填写已通过／待办清零」（C 档只覆盖模板族关键控件，非整表）
2. 「任意招聘站／全网通用已验收」或「凡用 Moka／北森／飞书的租户都保证能填」（证据是模板族代表页取样，不是全租户）
3. 「验证摘要里的 passed 测试数 = 当前全量回归」
4. 「角标未做／版本对照未做」（0.16.81 起侧栏角标与标量对照已落地；经历深拆仍后置）
5. 「可用性走查文档 = 真人验收通过」
6. 「加载了 dist/ 或 .test-dist 就算用户交付」
7. 「扫描过 = 已授权写入或已投递」
8. 在仓库证据中保留真实手机、真实姓名、岗位广告 ID（本轮 live-0.16.102 已脱敏）

---

## 8. 附录：文档缺口审计结论（2026-12-02）

审计时发现并已用本文／交叉引用处理的问题：

| 缺口 | 影响 | 处理 |
| --- | --- | --- |
| 无单一验收入口 | 新人不知从哪读「过／没过」 | 新增本页；AGENTS／HANDOFF／KNOWN 链入 |
| `validation-summary.currentDelivery` 停在历史实站包 | 易以为整仓仍停在 0.16.64 | §5.3 阅读说明 + JSON `acceptanceGuide` |
| HANDOFF 仍写「角标后置」、填写验收停在 0.16.46 表述 | 与 0.16.81 不符 | 同步 HANDOFF 摘要句与能力表 |
| DEMO-ACCEPTANCE 数字显眼 | 易被当成当前门禁 | 本页 §0／§7 降级为历史 |
| 角色阅读路径缺失 | 产品／交互／开发重复踩坑 | §1 |

后续若只改文档：更新本页日期与表述即可，**不升** `package.json` 版本。


## 0.16.82补充

AG-028核心交付及恢复限制见[UX-0.16.82-IMPLEMENTATION.md](UX-0.16.82-IMPLEMENTATION.md)。当前validation-summary.currentDelivery已更新为0.16.82，旧0.16.64移至historicalDelivery_0_16_64；上文关于currentDelivery历史快照的说明是早期阅读风险，不再代表当前结构。新增本地165单元/7浏览器不代表真人走查或三站整表通过。问卷范围仅当前编辑页会话，非公司级跨刷新身份。

## 0.16.82 实站本轮结果补充（2026-12-02）

见 [LIVE-ACCEPTANCE-0.16.82.md](LIVE-ACCEPTANCE-0.16.82.md)；当前结果NOT_PASSED。Moka 代表页91、北森 zhiye 代表页43、飞书代表页44字段，共178。最终3新写入、113已有相同、1保护保留、60待处理、1校验失败。仅三项普通文本完成独立空白重填；其余报告核验与独立DOM观测不等于全表独立预期已建或全部空白起填通过。单租户结论不可推广到同模板全部租户。未保存、提交或刷新验证持久化。下一步与分类见AG-029；不重复历史全量测试。
