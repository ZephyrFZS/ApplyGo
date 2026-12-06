> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# 管理页 IA · P0 技术可行方案

> 状态同步（2026-11-23）：本文中的 0.16.41 为设计／评审时基线；P0 已在 0.16.42–0.16.44 落地，当前交付 0.16.44。旧版本建议及“开干前”为历史方案语境，后续以 WORKBENCH-IA、KNOWN-ISSUES 和当前源码为准；手工验收清单不等于已通过证据。

记录日期：2026-11-23。版本目标：在 **0.16.41** 之上实现 AG-016 P0（吸收 [WORKBENCH-IA-USABILITY.md](WORKBENCH-IA-USABILITY.md)）。  
状态：**待开发**；不扩大实站写入、不代提交、不盲确认事实。  
产品依据：[WORKBENCH-IA.md](WORKBENCH-IA.md)；草图：`workbench-ia-sketch.html`。

---

## 0. 范围与非目标

### 做（P0）

1. 履历首页：草稿限高置顶；顶栏「更多」精简；移走页底回收站／JSON 大面板  
2. 主卡：带摘要的「确认非敏感并保存」（禁止盲一键）；敏感并存时主／次按钮按可用性 F4  
3. 侧栏增加「填写结果」；`#review` / `#review/` 无 id → 最近一轮；空态文案  
4. 弹窗页脚情境化；`#profiles?import=1` 真展开导入  
5. 结果页：敏感待办主操作分清；「记入投递」提到收束主路径可见位（复用已有投递深链）  
6. 保存成功：回申请页**提示**（不验收自动切 tab）

### 不做（本迭代）

- P1：今天的填写双列投递、角标、历史版本下沉细调（可顺手把版本留在卡片 details，不强求本迭代）  
- 盲确认、一键含薪资、两套首页、弹窗塞设置  
- schema／存储键更名；新 `chrome.*` 权限；实站代写  

---

## 1. 模块与改动面

| # | 能力 | 主要文件 | 后台协议 | 风险 |
| --- | --- | --- | --- | --- |
| A | 导航「填写结果」 | `public/app.html`、`src/ui/app.ts` | 无 | 低 |
| B | `#review` 默认最近一轮 + 空态 | `app.ts`、`review.ts` | 读 `GET_STATE.recentRuns` | 低 |
| C | 履历首页重组 | `profile-editor.ts` `renderProfiles`、`profile-library.ts` | 无／既有 | 中（DOM 结构大） |
| D | 主卡确认摘要抽屉 | 新小组件或 `dialog.ts` + `profile-draft.ts` | `SAVE_PROFILE` / 先 `confirm` 再 save 路径复用编辑器保存 | 中 |
| E | 弹窗页脚 + import=1 | `popup.html`、`popup.ts`、`renderProfiles` | 无 | 低 |
| F | 结果投递入口上移 + 敏感主操作 | `review.ts`、`run-feedback.ts`（若分组文案） | 既有；投递深链已有 | 低 |
| G | 保存成功提示 | `profile-editor.ts` save 成功分支 | 无 | 低 |

**判定：全部可在现有 MV3 消息与存储模型内完成，无需新权限、无需改 vault。**

---

## 2. 分项技术方案

### A. 侧栏「填写结果」

- `app.html`：在「我的履历」与「投递记录」之间增加 `#tab-review-nav`（或 `tab-results`），文案「填写结果」。  
- `app.ts`：`showView` 的 `parent` 映射：`review` 的 parent 改为自身（或新顶级），勿再挂到 `profiles`。  
- `bindTabs`：点击 → `location.hash = recentRuns.at(-1) ? \`review/${id}\` : 'review'`。  
- 可选：未结待办角标需 `GET_RUN` 或从 `recentRuns` 摘要；**P0 可不做角标**，避免每次进工作台拉全量 run。

### B. `#review` 无 id

- `currentRoute` / `route()`：`view==='review' && !param` 时取 `state.recentRuns.at(-1)`，`replaceState` 到 `#review/{id}` 再 `renderReview`；无记录则渲染空态（见可用性 F7）。  
- 兼容旧链：`#profiles` 上「最近填写结果」可改为跳 `#review`。

### C. 履历首页重组（结构）

`renderProfiles` 建议渲染顺序：

1. `panel-head`（标题可缩短）  
2. **顶栏**：导入简历、新建、`更多`（`details`/`actionDialog` 菜单：回收站入口、跳转 `#backup` 的「导入履历文件／整库备份」说明）  
3. **草稿条**：最多展示 2 条 +「全部 N 份」展开；逻辑复用现 `saved-draft-banner`  
4. **当前履历主卡**（新）：从 `activeProfileVersionId` 组装；非 `profile-library` 全列表第一项糊在一起  
5. 其他履历：`renderProfileLibrary` 可过滤掉 active，或库内区分主卡  
6. **文档导入面板**：仅在 `?import=1` 或空库时 `open=true`；JSON 导入移到「更多→设置／备份」或 `#backup` 说明，**P0 可隐藏页底 JSON 面板改为链到 backup**  
7. 回收站：从库底 `details` 改为「更多→打开回收站」滚动／子视图；P0 最小实现＝更多菜单项 `location.hash='profiles#trash'` 或展开隐藏的 trash `details`

### D. 主卡「确认非敏感并保存」（可用性 + 评审 R1）

**禁止**：主卡直接确认且无列表；禁止主卡走整包 `SAVE_PROFILE` 只为核对。

**实现：**

1. `profileNonsensitivePending` = `nonSensitiveAutoSources` 中尚未 `confirmedAt`  
2. `profileSensitivePending` = 已填未确认的 sensitive／decision（**履历侧**，与 run 的 `CONFIRMATION_REQUIRED` 分开）  
3. 按钮：仅非敏感 → 主开摘要；有履历敏感缺口 → 主「打开编辑器处理敏感项」，次「先确认非敏感」  
4. 摘要 `actionDialog` → **`CONFIRM_PROFILE_FACTS`**（`appendProfile` 默认 activate=true，一般无需再 `SET_ACTIVE_PROFILE`）  
5. 编辑器改字段仍走 `SAVE_PROFILE`／`CREATE_PROFILE`

### E. 弹窗页脚 + import=1（评审 R2）

- `popup.html`：页脚增加「填写结果」。  
- 点击：`lastRound?.runId`，否则 `GET_STATE.recentRuns.at(-1)`；有待办则 `?filter=todo`。  
- `import=1` → 展开文档导入面板；回收站用 `#profiles?trash=1`（R3）。  
- JSON：更多菜单内打开现有单份导入面板，**不**只跳 `#backup`（R4）。

### F. 结果页投递 + 敏感主操作

- **投递**：`review.ts` 底部已有「核对信息并记录岗位」。P0 改为：  
  - 收束完成（`phase==='completed'`）时，将该卡上移到筛选条附近或主 CTA 行旁，按钮文案统一「记入投递／更新进度」（已有 `applicationId` 则「更新／查看投递」）。  
  - 保留「请核对公司、岗位」hint（F2）。  
- **敏感**：`fieldRow` 内对 `CONFIRMATION_REQUIRED` 已有「预览并确认一次」；检查 `UNCONFIRMED` 走「去核对」而非同一主按钮。按 `run-feedback` 分组确保「需本次确认」行主按钮是 one-time，不是「去补充履历」。缺则只改 UI 分支，不动授权内核。

### G. 保存成功提示

- `saveDraft` 成功且无 `returnRun` 时：`toast('已保存。请回到申请页，打开扩展弹窗继续填写', 'success')`；可选次要 toast action「打开填写结果」→ `#review/...`。  
- **不**调用 `chrome.tabs.update` 切回申请页作为验收项。

---

## 3. 建议实现顺序（依赖）

```
A/B 导航与 review 默认落点
  → E 弹窗页脚 / import=1（可与 A 并行）
  → C 履历首页重组（草稿/更多/移页底）
  → D 主卡摘要确认（依赖 C 主卡容器 + 抽出保存）
  → F 结果页投递上移 + 敏感按钮检查
  → G 保存提示（可与 D 一起）
```

预估：熟悉代码下约 **1.5–2.5 人日**；主风险在 C/D DOM 重组与保存路径抽取。

---

## 4. 验证计划（只跑相关）

| 检查 | 命令／方式 |
| --- | --- |
| 类型 | `npm run typecheck` |
| 单元 | 若抽 `saveActiveProfileWithSources`／主卡按钮矩阵，补小型纯函数测 |
| 浏览器 | `npm run build:e2e` 后：履历空态／有草稿／import=1；弹窗页脚；`#review`；结果记投递深链；摘要确认后 `confirmedAt` |
| 回归 | 既有 vault／保护关闭路径；编辑器原保存与 `focus=save` |
| 交付 | `npm run build` → `outputs/ApplyGo-extension`；版本建议 **0.16.42**；更新 CHANGELOG、KNOWN-ISSUES AG-016、HANDOFF |

**不做**：全量 `npm run verify`（除非你要求）；真实站点写入。

---

## 5. 验收对照（可用性改稿后）

| 故事 | 通过标准 |
| --- | --- |
| 草稿 | 打开履历首页可见 ≤2 条草稿入口 |
| 非敏感确认 | 必须经过摘要列表再保存；保存后非敏感 `confirmedAt` 有值 |
| 敏感并存 | 主按钮不暗示「完全不能填」；次要仍可走非敏感摘要 |
| 填写结果 | 侧栏可进；无记录有空态；有记录进最近一轮 |
| 弹窗 | 有待办时页脚结果可点进 todo |
| import=1 | 导入面板展开 |
| 记入投递 | 收束后明显入口；可空预填进投递表单 |
| 回申请页 | Toast／文案提示；不要求自动切 tab |

---

## 6. 文档同步（随代码交付）

- `CHANGELOG` 0.16.42  
- `KNOWN-ISSUES` AG-016 → 部分完成／列剩余 P1  
- `WORKBENCH-IA.md` 标明 P0 已实现项  
- 无需改 schema／PRIVACY（无新数据类型）

---

## 7. 结论

P0 **技术可行**：均在现有 UI + `SAVE_PROFILE`／投递深链／hash 路由内。  
唯一设计硬约束：**主卡非敏感必须经摘要确认**（已写入本方案 D）。  

**实现状态（0.16.42）**：A–G 已合入；加载 `outputs/ApplyGo-extension` 后按 §5 手工验收。

---

## 8. 技术评审结论（2026-11-23）

详见 [WORKBENCH-IA-P0-TECH-REVIEW.md](WORKBENCH-IA-P0-TECH-REVIEW.md)。**带修订可通过**：开干前吸收 R1–R4（确认用 `CONFIRM_PROFILE_FACTS`、弹窗结果回退 `recentRuns`、回收站用 `?trash=1`、JSON 不可只链到无单份导入的 backup）。
