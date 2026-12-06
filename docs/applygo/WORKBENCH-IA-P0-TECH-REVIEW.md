> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# P0 技术方案评审

> 状态同步（2026-11-23）：本文中的 0.16.41 为设计／评审时基线；P0 已在 0.16.42–0.16.44 落地，当前交付 0.16.44。旧版本建议及“开干前”为历史方案语境，后续以 WORKBENCH-IA、KNOWN-ISSUES 和当前源码为准；手工验收清单不等于已通过证据。

评审对象：[WORKBENCH-IA-P0-TECH.md](WORKBENCH-IA-P0-TECH.md)  
评审日期：2026-11-23。对照当前源码（约 0.16.41）与可用性结论。

---

## 总评

| 维度 | 结论 |
| --- | --- |
| 总体可行性 | **通过（带修订）** — 无新权限、无 vault／schema 硬依赖，方向正确 |
| 与产品／可用性 | 已吸收「禁止盲确认」；仍有一处 API 选型与两处交互边界需写死 |
| 估时 | **偏乐观**；建议按 **2.5–4 人日**（含 e2e 选择器与回归） |
| 是否可开工 | 修订 §下列「必须改」后可按 A→E→C→D 开工 |

---

## 必须改（阻塞级）

### R1 · 主卡确认应优先 `CONFIRM_PROFILE_FACTS`，不是空谈 `SAVE_PROFILE`

- 协议已有 `CONFIRM_PROFILE_FACTS`（`protocol.ts`）；后台 `confirmProfileFacts` 在**不改字段值**时写入核对并 **append 新版本**。  
- 主卡场景是「只确认非敏感、不改 data」→ 应调用 **`CONFIRM_PROFILE_FACTS`** + `profileVersionId` + `sources` + `expectedRevision`。  
- `SAVE_PROFILE` 用于编辑器改稿后保存；硬套 SAVE 要克隆整份 `data` 且易与草稿／`baseVersionId` 纠缠。  
- 方案 D 中「已有 CONFIRM_FACTS」表述不准确，且 `saveActiveProfileWithSources` 命名易误导 → 改为 `confirmActiveNonsensitiveFacts(sources)`，内部走 `CONFIRM_PROFILE_FACTS`；仅当未来主卡支持改字段时再走 SAVE。  
- 注意：`confirmProfileFacts` 要求当前 active 即为该 versionId，否则 `REVISION_CONFLICT` — 主卡必须先保证 `activeProfileVersionId` 一致。

### R2 · 弹窗「填写结果」不能只靠内存 `lastRound`

- `lastRound` 仅在弹窗会话内；关弹窗／冷启动后为空。  
- 页脚点击应：`lastRound?.runId` **否则** `GET_STATE` → `recentRuns.at(-1)`，再决定 `review/{id}?filter=todo` 或空态 `#review`。  
- 否则验收「页脚进结果」会间歇失败。

### R3 · 回收站深链不要写 `profiles#trash`

- 路由是 `location.hash` 的 `#profiles?…` / `#review/id`；`#profiles#trash` 非法。  
- P0 应使用 `#profiles?trash=1`（或 `focus=trash`），`renderProfiles` 打开回收站 `details`。  

### R4 · JSON 导入「链到 #backup」可能丢能力

- 单份 JSON／加密履历导入目前在履历页 `profile-json-import`；备份页是整库逻辑，**不等于**已具备单份导入 UI。  
- P0 二选一写死：  
  - **推荐**：更多菜单内仍打开现有导入对话框／面板（可隐藏默认折叠），或  
  - 把单份导入 UI **搬到** backup／settings 并改文案；禁止只 `hash=backup` 却无处导入。

---

## 应改（高优先级，不阻塞开工但进开干前修订稿）

### R5 · 「敏感缺口」定义与 run 级 `CONFIRMATION_REQUIRED` 分开

- 主卡双态应基于 **履历**未确认的 sensitive／decision／catalog 项（profile 侧）。  
- 结果页「预览并确认一次」是 **run／授权** 侧 `CONFIRMATION_REQUIRED`。  
- 方案 F 与 D 混称「敏感」易实现错按钮矩阵。技术文档应拆成：`profileSensitivePending` vs `runConfirmationPending`。

### R6 · `recentRuns.at(-1)` 语义写明

- 现 UI 用 `reverse()` 展示，暗示数组末尾为较新；与 `at(-1)` 一致。  
- 建议在实现处加一行注释／单测或断言，避免日后 `unshift` 改序导致「最近」变最旧。

### R7 · 导航与返回键

- `showView` 今日把 `review` 的 parent 设为 `profiles`（返回「我的履历」）。改顶级后：侧栏 `aria-current`、无「返回履历」误导 — 方案已提，实现时同步改 `titles`／去掉 review 的 context-back。  
- 新增 tab 的 **id** 勿与履历页内已有 `#tab-review`（「最近填写结果」链接）冲突；侧栏建议 `id="tab-results"`。

### R8 · 估时与 e2e

- C/D 会动 `renderProfiles`、库卡片、导入面板；e2e（如 `28-profile-lifecycle`、导入相关）选择器必碎。  
- 验证计划应明示：**相关 e2e 必跑并改断言**，不只 typecheck + 手点。  
- 人日改为 **2.5–4** 更稳；若 D 只做「打开编辑器 + 预勾非敏感 + focus=save」可压到下限，但与「摘要对话框」产品要求不一致时以摘要为准。

### R9 · 主卡确认后的 active 版本

- `CONFIRM_PROFILE_FACTS` 会 **新 versionId**；需确认 mutate 后是否自动 `activeProfileVersionId` 指向新版本（读 `appendProfile`／mutate 后续）。若否，确认后必须 `SET_ACTIVE_PROFILE`，否则弹窗仍用旧未确认版 — **开干前读 `appendProfile` 一眼写进方案**。

---

## 已认可的优点

1. 范围清晰，不做权限／vault／盲确认。  
2. A/B/E 低风险，可并行，符合「先入口后重组」。  
3. F 复用结果页已有投递卡，避免重复造轮子。  
4. G 不验收自动切 tab，符合扩展能力边界。  
5. 不做角标避免 P0 拉全量 `GET_RUN`，合理。

---

## 分项风险复核

| 项 | 方案自评 | 评审 |
| --- | --- | --- |
| A 侧栏结果 | 低 | 同意；注意 tab id 冲突（R7） |
| B #review 默认 | 低 | 同意；写清 recentRuns 序（R6） |
| C 首页重组 | 中 | 同意偏高；含 e2e（R8）；trash／JSON 深链（R3/R4） |
| D 摘要确认 | 中 | **抬至中高**直至 R1/R9 澄清 |
| E 弹窗／import | 低 | 同意；补 state 回退（R2） |
| F 投递上移 | 低 | 同意；敏感定义拆分（R5） |
| G 提示 | 低 | 同意 |

---

## 修订后建议的 D 伪流程（可直接贴进 TECH）

```
用户点主卡「确认非敏感并保存」
  → actionDialog 列出 nonsensitivePending labels（≤12）
  → 确认：
      CONFIRM_PROFILE_FACTS({ profileVersionId: active, sources, expectedRevision })
      → 若返回新 versionId 且未自动激活：SET_ACTIVE_PROFILE
      → toast 成功 +「请回申请页打开弹窗填写」
  → 失败：REVISION_CONFLICT 等 → toast，reload
```

编辑器内改字段仍走现有 `SAVE_PROFILE`／`CREATE_PROFILE`，与主卡路径分离。

---

## 评审结论与下一步

- **结论**：方案可落地；**修订 R1–R4 后批准实现**。  
- **下一步**：更新 `WORKBENCH-IA-P0-TECH.md` 吸收本评审 → 再编码。  
- **不建议**：未改 R1 就先写主卡 SAVE 捷径；未改 R2 就验收弹窗页脚。
