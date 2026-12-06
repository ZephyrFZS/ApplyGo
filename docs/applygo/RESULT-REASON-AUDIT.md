> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# 填写原因与用户提示：源码核对

2026-11-23；基线 0.16.47。后续实施：0.16.48 已完成保守文案统一与诊断隔离，见 [USER-FACING-FEEDBACK.md](USER-FACING-FEEDBACK.md)；0.16.49已完成关键路径阶段/细因与覆盖提醒，见 BATCH-A-IMPLEMENTATION.md；复杂组件的细因扩展后续处理。以下是原源码静态核对和修改约定，不是实站复现、功能修复或新版本验收。不从截图推断字段失败原因。

## 1. 真实数据路径

- `src/content/scanner.ts`：描述控件，生成 diagnostics。`dp` 来自 datePickerKind（驱动类别），不是日期精度；part 是日期边界，ro 是描述符只读标记。识别描述不是执行结论。
- `src/shared/matching.ts`：候选与记录匹配决策；`src/background/planner.ts` 的 planRun 按控件限制→匹配→资料授权→值投影生成计划。resultFor 只保存粗粒度原因，匹配/投影 message 没有写入 FieldResult。
- `src/shared/applygo/authorization.ts`：按禁止目标、手动策略、事实核对、域名、值、单次确认顺序检查。planner 发现 value 缺失时可用 SOURCE_MISSING 覆盖授权原因，所以展示必须使用最终字段结果，不能重新猜授权顺序。
- `src/shared/projection.ts`：值转换、候选选项、成绩体系、日期精度、字数限制等检查。
- `src/content/executor.ts` / controls / verify.ts：执行与回读。outcomeOf 将 EXISTING_VALUE 分为 preserved，部分可人工处理原因分为 pending，其他失败为 failed。failed 不代表字段一定为空。
- `src/background/coordinator.ts` mergeOutcome：保存 outcome/reasonCode，不保存 ExecutionOutcome.message；原始消息可能含网页或个人内容，不能直接全部持久化。
- `src/shared/run-feedback.ts`、`result-view.ts`、`src/ui/review.ts`、`popup.ts`：现有多套解释。popup 两处直接展示 notes/result.notes，造成技术诊断外露；结果页已折叠 notes，但原因措辞仍需统一。

## 2. 完整原因码对应（18 项）

| 原因码 | 源码触发语义 | 建议普通提示 / 下一步 | 不应推断 |
|---|---|---|---|
| READY_TO_FILL | 生成待执行动作；coordinator 构造 ready 字段 | 已找到对应资料，尚未填写 / 执行填写 | 已成功写入 |
| FILLED_VERIFIED | 控件报告写入并回读成功 | 已填写并核验 / 可回网页检查 | 全页完成或已提交 |
| VALUE_ALREADY_EQUAL | 按控件比较规则判断已有值与目标一致 | 网页已有相同内容，本次未重复写入 | 本轮新写入 |
| EXISTING_VALUE | 网页有不同内容且未获覆盖许可 | 已保留网页现有内容 / 比较并决定 | 原值正确或已核验 |
| SOURCE_MISSING | 值为空、选定记录/自定义来源缺失、候选列表为空等 | 对应资料暂不可用 / 检查资料来源 | 简历一定没写该内容、用户必须补造经历 |
| AMBIGUOUS_FIELD | 多个候选或本人/他人联系方式身份不明确 | 暂时无法确定对应资料 / 选择来源 | 履历缺资料；总是多个同分候选 |
| AMBIGUOUS_RECORD | 无法唯一绑定网页经历到履历记录 | 请选择这组字段对应的经历 / 选记录 | 用户履历不完整 |
| AMBIGUOUS_OPTION | 没有唯一选项，或无法唯一定位控件内搜索/确认部件 | 暂时无法确定对应选项 / 去网页选择 | 一定没有选项；一定多个选项 |
| UNSUPPORTED_WIDGET | 无支持的控件操作/驱动，或缺少年月角色等 | 这项暂时无法自动填写 / 去网页处理 | 用户数据错误；仅凭 combobox 推导 |
| PRECISION_MISMATCH | 履历日期精度不足以投影到目标 | 履历日期不满足网页要求的精度 / 查看并补充 | 总是缺日；不得补默认月日 |
| TEXT_TOO_LONG | 内容长度超过扫描到的 maxLength | 内容超过此字段长度限制 / 编辑对应内容 | 网页已拒绝；没有证据时编造具体字数 |
| REQUIRES_USER_ACTION | 敏感/禁用/只读/不可见、成绩体系不兼容、至今表示、多值/布尔表达等 | 此项需要你检查处理 / 依据细分原因提供操作 | 全都需要勾核对；全都能在网页直接编辑 |
| STALE_PAGE | 节点/指纹/路由失效、不可见，或看门狗认定连接中断 | 页面或连接已变化，无法继续确认 / 查看网页后重新扫描 | 必定页面结构变化；立即整页重填 |
| VALIDATION_FAILED | 回读不一致、未保留选项、网页错误提示等 | 未能确认填写结果 / 先查看网页 | 一定网站拒绝；一定没写入 |
| TIMEOUT | 单项或整轮时间耗尽；也用于执行中尚未回报字段的占位 | 未在规定时间内确认完成 / 先核对网页 | 一定没写上；执行中占位也当最终失败 |
| USER_CANCELLED | 类型/协议/文案保留，当前未搜索到生产发出点；实际停止以 report.phase 为主 | 本轮已停止（仅有实际停止证据时） | 所有剩余项被撤回或未写入 |
| NO_MATCH | 无候选、候选强度不足、目录/白名单不适用等 | 暂未找到可靠对应关系 / 选择资料 | 履历缺值 |
| RULE_STALE | 已保存规则来源失效（如来源删除或档案不符） | 已保存的对应关系不再适用 / 重新选择 | 页面本身故障 |

## 3. 授权原因对应（6 项）

| authorizationReason | 真实语义 | 建议提示及动作 |
|---|---|---|
| CONFIRMATION_REQUIRED | fillPolicy=confirm 或敏感/决策标记；普通自定义字段也能设 confirm | 本项需你单次确认 / 预览确认；不能一律称敏感资料 |
| MANUAL_ONLY | 资料策略设为手动 | 此项已设为手动填写 / 去网页处理或在设置中主动调整 |
| UNCONFIRMED | 缺少有效事实确认时间 | 此项资料尚未确认 / 查看并核对；不能说一定“没勾选”，时间无效也可触发 |
| DOMAIN_MISMATCH | 来源授权域名不匹配或配置无效 | 此项资料未获准用于当前网站 / 检查授权，不自动放开 |
| SOURCE_MISSING | 授权检查对应值不可用 | 对应资料暂不可用 / 检查来源 |
| BLOCKED_TARGET | 目标不允许自动操作 | 此项不能自动填写 / 查看网页，不误提示可直接授权绕过 |

## 4. 调试参数的边界

`normalizedLabel|controlKind|dp=datePickerKind|part=datePart.edge|ro=readOnly` 仅是扫描指纹。dp 的 '-' 是未记录专用驱动类型，不等于日期精度未知；part 的 '-' 是未标记日期边界；ro=0 只是未标记只读，不保证 enabled/visible/可操作。均不能生成失败提醒，也不能增加待办数。技术诊断中用清晰字段名显示，普通界面不翻译成虚构原因。

## 5. 已确认的问题与修改顺序

1. **P0 原因细节丢失**：planner 丢弃匹配/投影 message，mergeOutcome 丢弃执行 message。先补可选、白名单结构化 detailCode/安全参数，保留阶段（计划/执行/核验），再实现精确提示。不持久化原始网页提示和值；旧报告无 detail 时用保守文案。
2. **P0 结果文案误判**：TIMEOUT 的“没写上”、VALIDATION_FAILED 的“网页没有接受”、STALE_PAGE 的“页面结构已变化”均强于证据；优先改成未能确认、重新扫描。活动中 TIMEOUT 占位不作为失败展示。
3. **P1 分组不一致**：popup 的旧三组将 NO_MATCH/AMBIGUOUS_RECORD 归为“履历还没准备好”，日期精度/超长落入“网页完成”；result-view 的五组已不同。统一结构化解释函数供两个界面使用，分组表达处理动作，避免归责用户。
4. **P1 授权措辞过度**：CONFIRMATION_REQUIRED 不一定敏感；UNCONFIRMED 不一定没勾选；REQUIRES_USER_ACTION 要拆具体情形，尤其成绩体系不一致、只读/禁用不能泛化为“去填写”。
5. **P1 调试外露**：popup 的 report.notes 和准备结果 notes 均不得直接进入普通摘要。拆 userNotices 与 diagnostics，不能靠正则删带竖线文字，以免误伤正常标签。普通提醒按 notice 类型白名单生成；历史混合 notes 仅诊断展示。
6. 不改变填写策略、覆盖规则或资料授权。先完成原因数据与展示一致，再优化布局；不依据截图对某个真实网站下结论。

## 6. 定向验收要求（待实施）

逐码覆盖上表；额外覆盖同码多个细因、旧报告无细因、执行中占位、超时但网页有值、读回不一致、普通自定义 confirm、年月/年月日精度、空经历与失效来源、只读禁用、成绩体系冲突。检查弹窗与结果页解释一致、操作确实可达、日志/诊断/备份不新增网页值或个人正文。本次未改产品代码，也未重新运行功能测试。
