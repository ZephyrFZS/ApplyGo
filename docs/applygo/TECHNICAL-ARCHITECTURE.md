# 简投 ApplyGo · 当前技术架构与扩展方案

代码基线0.16.111/content标记applygo-semantic-v49；2026-12-03按实际模块核对。本文件是架构入口，具体类型以源码为准；不表示本轮重新执行产品测试。

## 模块与信任边界

```mermaid
flowchart LR
  UI[工作台与弹窗] --> BG[后台消息与协调]
  BG --> STORE[本机存储与资料保护]
  BG --> CONTENT[获授权页内容脚本]
  CONTENT --> SCAN[字段扫描与记录结构]
  SCAN --> PLAN[匹配与授权计划]
  PLAN --> EXEC[控件操作与回读]
  EXEC --> REPORT[结构化结果与恢复]
  REPORT --> UI
  UI --> IMPORT[本机文档提取与草稿]
  IMPORT --> BG
  BG -. 用户预览确认的可选请求 .-> AI[用户自配模型服务]
```

| 层 | 实际入口 | 职责 |
| --- | --- | --- |
| UI | `src/ui/app.ts`、`popup.ts`、`profile-editor.ts`、`review.ts` | 展示状态、来源选择、预览/确认、错误出口，不绕过后台守卫 |
| 消息/存储 | `src/shared/protocol.ts`、`schemas.ts`；`src/background/index.ts`、`storage.ts` | 合同校验、读写修订、串行化、容量与保护状态 |
| 资料生命周期 | `src/background/profiles.ts`、`drafts.ts`、`profile-lifecycle.ts` | 多版本/草稿、活动来源与删除影响、旧数据兼容 |
| 导入 | `src/shared/resume/document.ts`、`structure.ts`、`reading-order.ts`、`cross-page.ts` | PDF/DOCX/图片提取、OCR、版面/分区/记录组装与原文证据 |
| 扫描 | `src/content/scanner.ts`、`sections.ts`、`dom-utils.ts`、`adapters/` | 可见控件、标签、分区/经历、组件描述、覆盖提醒与有限扫描 |
| 计划 | `src/shared/matching.ts`、`field-catalog.ts`、`src/background/planner.ts` | 来源/经历绑定、字段投影、事实与策略/网站范围/原值保护 |
| 执行 | `src/background/coordinator.ts`、`src/content/executor.ts`、`components/`、`controls/`、`verify.ts` | 当前页面与任务验证、有限操作、事件、最终回读、停止/超时 |
| 结果 | `src/shared/result-view.ts`、`user-feedback.ts`、`feedback-detail.ts` | outcome/原因/阶段与安全细因、用户决定、可加和状态 |

## 从文件到可用资料

提取文档块→识别分区/栏序→有限范围组装记录→保留原文/精度与冲突→结构化草稿→用户核对保存。日期用PartialDate/EndDate保留缺月缺日与“至今”，不自动填1月/1日；成绩保存体系与原值，不因目标只有GPA就换算。明确冲突的同公司不同职位/日期不跨页合并。

本地PDF.js/zip.js/Tesseract.js承担提取/OCR；AI是额外可选步骤，不是导入前置。108已修明确栏间空隙、通栏边界、稳定侧栏与保守续段；不代表绕排或所有扫描质量可用。旧履历不因升级自动重新解析。采用待补片段和AI建议后仍需事实核对。

## 扫描、计划和记录归属

DOM扫描生成FieldDescriptor；DOM节点和组件函数只留内容脚本私有ControlEntry。字段目录、标准资料、自定义问题作用域、手动绑定与已保存规则供后台建立计划。分区、记录身份、默认/主记录和明确用户绑定优先，不能凭重复字段位置乱配经历。分区级“无工作/无项目”等开关不能占用一条经历来源。

扫描上限为300字段及512KiB描述序列化预算，触发时明确截断；可确定的iframe、未展开分区等用覆盖提醒说明。未发现字段不等于不存在字段，也不声称已覆盖整页。禁用/只读壳、普通输入与自定义下拉分开判断。

匹配不等于授权。后台继续检查事实核对、字段策略、敏感下限、精确站点范围、一次确认和不同原值。未知证明人电话不能借申请人手机号；字段选择、AI或旧规则不能降低这些守卫。保留`applykit.*`兼容键与schema版本，不因品牌改名直接迁移所有存储。

## 组件优先级与扩展方法

先保留已有适配器明确验证的组件提示，再按共有DOM结构解析组件，最后走既有保守路径。不是仅按几个域名扫描，也不靠全网网站清单遍历。原生HTML多选等基础能力与可选增强分开；可选增强默认关，读取`src/shared/dropdown-feature.ts`的enabled/revision，关闭或revision改变可阻止后续增强操作。

111新增`src/content/components/element-dropdown-button.ts`：只接明确字段行中的Element按钮壳；aria-controls唯一关联ul菜单；精确匹配唯一可用选项；检查禁用、遮挡、节点变化和原值；关闭失焦后核验。导航“求职攻略”曾被误发现，现限定字段行，新增负例防止扩成导航点击器。考试复合行拆标签，分数仍人工，不能把“已选任意类型”当成可安全填分数。

新控件接入应交付：真实脱敏最小结构、发现范围与负例、readValue/readValues、有限fill、禁用/覆盖/取消/选项唯一性、回读与失败细因。无需新权限或新schema时不要引入；不通过访问框架私有状态或截图猜选替代DOM证据。

## 执行、恢复与最终判定

协调器注册任务、绑定页面/文档/来源与保护会话；用户发起写入前激活目标标签一次，扫描/预览/取消不切页，自动续执行不反复抢焦点。内容脚本执行前后检查目标仍连接、可见、同一记录且允许写入；控件操作有截止时间，不无限试探。

结束不是立即成功：事件后读正式选中/值，处理失焦、异步校验与回滚；完整集合必须核对全部目标及额外值，部分匹配不算完整成功。超时/回读失败不等于网站拒绝，也不等于确认没写上。停止只停止后续动作，不撤销已写网页。

后台重启、页面关闭/路由变化、资料编辑/切换、锁定或旧确认失效时，报告可保留但不保证旧节点/一次授权可恢复。先重新扫描，保存后重扫不自动填。持久化报告可能没有实时descriptors，`needsRescan`和`evidenceSource=session-cache`必须如实处理，不能拿历史导出当当前页面值。

## 数据与外发边界

manifest：activeTab、scripting、storage；可选`https://*/*`用于用户配置服务的按域申请，不是安装时静默取得所有站点访问。不增加tabs/cookies/history/debugger权限。

保护默认关闭；开启后按vault格式加密/锁定，原始文件/会话原文与结构化存储分别处理。单份履历导出、整库加密备份和草稿包不同；整库默认不含草稿，密钥不进入这些备份，恢复整库有替换影响。以[PRIVACY.md](../../PRIVACY.md)和真实合同为准。

AI请求只发送预览确认的相应用途数据：网页匹配不发送整份履历/控件值/原始DOM，资料整理可包含用户选定的原文；密钥不进诊断或仓库。标签可能包含隐私，诊断须脱敏。写入网站本身可能被网站即时收集，即使未点击保存或提交。

## 验证、回退与未实现方案

只跑相关检查，浏览器测试先build:e2e；产品变更完成再build，只同步`outputs/ApplyGo-extension`。`.test-dist`不能安装交付。生产构建前归档旧包；验证版本、218文件清单/哈希和许可证后保留可回退快照。110→111未改权限/schema，不能推广成将来任意schema升级都可无损降级。

论文归属、考试类型/分数依赖、未知复杂组件仍未自动化，设计触发和完成标准见[KNOWN-ISSUES.md](KNOWN-ISSUES.md)。未来若改依赖执行，需要同时验证同记录绑定、类型失败阻断、分数原值、取消/重试和最终回读；不可仅调整执行顺序就宣称解决串分。换引擎/CDP/debugger仍后置对照，不默认实施。
