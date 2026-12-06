> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# AG-002 待补写入草稿 · 草图 v2

日期：2026-12-01。状态：**P0 0.16.70 / P1 0.16.71 / P2 0.16.72 已实现**（真人走查未做）。

P0 Canvas：`ag002-pending-adopt-sketch.canvas.tsx`（原IDE资源`IDE canvases/ag002-pending-adopt-sketch.canvas.tsx`不在仓库内，仅保留设计引用）。P1 Canvas：`ag002-p1-conflict-reassign-sketch.canvas.tsx`（原IDE资源`IDE canvases/ag002-p1-conflict-reassign-sketch.canvas.tsx`不在仓库内，仅保留设计引用）。P2 Canvas：`ag002-p2-unresolved-sketch.canvas.tsx`（原IDE资源`IDE canvases/ag002-p2-unresolved-sketch.canvas.tsx`不在仓库内，仅保留设计引用）。走查见 [AG-002-USABILITY-WALKTHROUGH.md](AG-002-USABILITY-WALKTHROUGH.md)。

## 设计原则（对齐产品规范）

- **FILL-SETTLE**：一屏一个主行动；次要诚实可达。
- **USER-FACING**：先说清发生了什么，再给下一步；按钮对应真实动作；不编造日期。
- **同理心**：先带走「可写入」；缺口继续可见；默认不改手改；写入 ≠ 可拿去填表。

## 相对 v1 的修订

| v1 问题 | v2 |
| --- | --- |
| 主标签是「缺月份」 | 「可先写入 N 项」+ 次行「仍缺」 |
| CTA「归入履历」 | 「写入到教育/工作经历」 |
| 「仅标记已处理」假完成 | 「暂时跳过（保留）」；丢弃需确认 |
| 双栏 + 第 N 条 | 单步流程；目标用校名/学历/日期摘要 |
| 采用后待补消失、无撤销 | 成功态：已写 / 未改 / 仍缺 + 去核对 + 撤销 |
| 研发词暴露 | 用户面去掉内部 id/类型名 |

## P0 实现范围（0.16.70）

列表文案与单步写入空字段、成功态与撤销、暂时跳过、未归类「对照原文去补」深链。不自动核对、不改 AG-003 备份。

## P1 实现范围（0.16.71）

冲突单选（确认句诚实计数）、草稿不同值显式替换、分区改派后重选目标。见 P1 草图 v2。不自动合并冲突、不猜学历。

## P2 实现范围（0.16.72）

未归类原文按段：归入四分区生成待补、显式追加到已有描述（可撤销）、按段跳过/丢弃。见 P2 草图 v2。不自动核对、不改 AG-003。
