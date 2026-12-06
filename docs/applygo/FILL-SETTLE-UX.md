# 简投 ApplyGo · 填写收束与结果交互

现行0.16.111；2026-12-03。此前“v3待实施”是旧基线，归档见[FILL-SETTLE-UX-PRE-CONSOLIDATION-2026-12-03.md](FILL-SETTLE-UX-PRE-CONSOLIDATION-2026-12-03.md)。当前完整规则看[INTERACTION-SPEC.md](INTERACTION-SPEC.md)，产品/技术分别看[产品方案](CONSUMER-PRODUCT-PLAN.md)与[架构](TECHNICAL-ARCHITECTURE.md)。

## 现行契约

- 弹窗来源选择器为唯一当前填写来源入口，显示已保存版本；未保存草稿不参与填写。扫描完成明确“尚未写入”，开始才执行。
- 执行中给真实进度和停止；停止不撤回网页输入，弹窗关闭不等于停止。结束提示未提交网站申请，待办可继续处理。
- 五状态是可自动填写、需要你处理、已核验、你已确认、本次已略过；需处理/已处理/全部可加和，依据`src/shared/result-view.ts`，不要另造计数。
- 待办按资料、映射、网页核验/重试、网页手办分组；可执行项单独置顶。缺选项、敏感授权与来源缺失不混成“不支持网站”。
- 对应资料/经历先预览；不同网页值需明确覆盖，保留决定可撤销。网页手办标记可撤回但不清空网页，且不冒充程序核验。
- 保存资料后重扫，不自动写入；页面/来源/确认已失效的报告只读。现场标签/节点与语义身份不符时不报定位成功。
- 超时不推断没写上，回读失败不推断网站拒绝；安全stage/detail不足时保守显示，不猜内部原因。

111考试类型自动选择成功仍不代表分数联动；多选只选中部分必须保持待办。真人交互反馈仍0，旧认知走查不是真人验收。相关实现：ui/popup、ui/review、shared/result-view、shared/user-feedback、background/coordinator；具体证据见[ACCEPTANCE.md](ACCEPTANCE.md)。
