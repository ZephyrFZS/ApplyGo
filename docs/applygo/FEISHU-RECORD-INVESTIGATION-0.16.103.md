> 文档角色（2026-12-03整合）：分版本证据/实施记录，结论仅限文件所写版本与样本。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# 飞书新增经历排查 · 0.16.103 → 0.16.104

日期：2026-12-03，AG-031。根因已复现并修复；**局部实站验证未完全通过**。证据：[104摘要](evidence/feishu-records-0.16.104-2026-12-03/summary.json)。

## 根因与现场证据

- 虚构V8来源有2教育/2项目，103诊断及独立回显仅1/1。未出现的记录不计入failed，因此159字段零失败不能说明完整覆盖。
- 用户另存HTML是SPA启动内容，只能证明education_list/project_list允许repeatable，不能作为渲染DOM。随后通过真实页面Console取得最小脱敏结构，保存在`fixtures/feishu-formily-arrays.json`；未将原始含账户/配置HTML拷入仓库。
- 当前页面没有`.createFormSection-title`，实际为`.applyFormModuleWrapper-title`及左右列；记录为`apply-form-array-card__<hash>`，添加按钮在最后一张卡里。`education_list/project_list`仅出现在schema，实际数组根没有这些data属性。
- 旧adapter15只提供旧标题/卡片的明确根。通用字段仍可扫描，但新增动作要求明确且单一分区根，所以没有Add动作进入计划。保留scanner这一安全条件是必要的，不能全页找第一个添加按钮。
- **修复前有效复现**：真实脱敏结构交给103真实扫描器，预期education/projects两个addActions，实际空数组。此前一次测试误把公开run.scan摘要当完整scan而报TypeError，属于测试入口错误，已纠正，不算产品复现证据。
- 实站受限点击教育添加后1→2卡，唯一Add仍只有1个，排除网站只允许一条。脱敏结构及计数见[103现场新增计数](evidence/live-0.16.103-2026-12-03/feishu-add-one-check.json)。

## 104最小修复

`src/content/adapters/feishu.ts`版本16：在所选扫描根内补现代标题/左右列结构；只接受本分区直接内容列；按独立数组卡片前缀认记录，排除content/operate及嵌套卡片；旧结构优先。沿用分区内唯一可见可用Add、记录授权、计数增长核验及现有重扫，不改planner/executor安全策略。

修复针对飞书Formily组件代际，不是小鹏域名专用补丁。没有改schema、权限或AI路径。

## 检查范围与回退

- 浏览器前build:e2e；相关67（4场景）、11（3场景）、66（2场景）共9项通过，类型和生产build通过。新场景验证真实结构扫描、两教育/两项目正确来源8文本写入、重复Add不新增、全manual不新增；旧Feishu及UD学校保护回归通过。不是全量或所有日期控件覆盖。
- 当前生产唯一目录`outputs/ApplyGo-extension`，104/v43，与dist全部218文件哈希相同。Chrome工作台已观察104。
- 103归档`work/rollback/0.16.103-1ce26989-33fe-4b7e-b362-36a0ad78346e`，check通过218文件。如需回退运行`node scripts/extension-rollback.mjs restore work/rollback/0.16.103-1ce26989-33fe-4b7e-b362-36a0ad78346e`，再在Chrome重载；不自动回退网页内容。未实际执行恢复覆盖。

## 实站定向验证（不重填整表）

- 重载后工作台明确104，当前来源仍独立虚构V8。点击插件取得本页activeTab后只扫描；教育已识别为`adapter-education-record-0/1`，项目当时仍record-0。
- 教育第二张空卡为排查阶段定向现场新增。使用现有BIND_RECORD，仅绑定第二卡到`edu-demo-bachelor`，**6字段filled/0pending**。独立页面AX观察学校、专业、本科、2020-09、2024-06，原第一条仍在。
- 项目现场限定目标根、原第一项目值、唯一Add及原卡数1后点击一次，实测1→2卡。随后只扫描并将第二卡绑定`project-demo-002`：**5filled/1failed**（field-38/39/40/42/43 filled，field-41日期位置failed）。没有反复重填或自动重试该项。
- 读取失败详细原因的命令已发出，取回结果时接口`cgWindowNotFound`，重新绑定Chrome一次仍同错即停止。不能据此判断是日期未写入、网站不接受还是回读失败，也未完成第二项目独立最终回读。
- 本轮两次新增都是受限现场操作，不是插件自动新增的实站验收；自动新增仅隔离浏览器通过。**不将空卡、5项成功或报告写入结果代替完整项目回读。**
- 未点击网站完成/保存/提交，未改真实履历和账号字段，无模型请求。

## 下一步（仅剩具体缺口）

1. 恢复可读窗口或用户导出本轮飞书诊断，只取field-41的stage/detail/outcome及第二项目起止日期当前值，不再取三站全表。
2. 确认日期是操作失败还是回读问题后再最小修复、只跑相关日期回归；不猜测性改日期逻辑。
3. 定向独立核对第二项目六字段；有需要时单独验一次插件自动Add，并明确区分已有手动空卡。
4. Moka语言投影、确认负例、人工收尾是其他未闭环事项，继续保留；本次不宣布整流程或商店上线通过。

## 窗口恢复后补证

已自动导出本轮诊断（Downloads/ApplyGo-diagnostic (3).json），field-41为projects/endDate，execute/TIMEOUT，detail缺失。GET_RUN持久结果elapsedMs=990；同一项目开始日期11992ms，name1937/role1998/url1991/description2003ms。独立AX及用户执行的只读DOM探针确认结束日期空，其余5字段与虚构预期一致，网页报请填写完整时间。

单独对同结束端shell发打开事件，真实年月面板可打开（2026年/01–12月/至今），尚不能把原超时归因于预算或打开失败。已在工作台Console准备一次仅endDate的RETRY_FIELD，overwriteExisting=false；自动回车未生效，不循环试按，等用户手动Enter。代码准备不算执行，更不算修复通过。

### 单项重试取证

用户执行一次只重试endDate：run-91d07b21-a541-4446-b2b3-69fe3f16f674，TIMEOUT/10045ms，mappingSaved=false，独立AX结束日期仍空。脱敏结果见104证据目录single-end-date.json。因此不能只解释成原6字段组的剩余预算不足。此次招聘页在后台；已准备同代码先激活招聘页的对照，尚未执行，等用户一次Enter，不重复整表或猜测性加超时。

## 最新收束：最终值齐全，可靠性仍开

前台对照导出run-3169cc3c-71e2-484f-9402-8e8acae59aeb返回unchanged/VALUE_ALREADY_EQUAL/42ms（verified布尔为false，不能解释为新增写入）。独立AX现已核对第二项目：名称/角色/2023-03/2023-06/链接/描述均与虚构来源一致，完整时间错误消失。两教育、两项目均在。

**不能用此对照认定后台节流是根因**：执行入口已发现值相同，缺少空值→写入事件链，变化发生在两次观察之间。原执行TIMEOUT、后台重试10045ms失败仍为有效历史事实，不改成成功。未再清空/反复重试或猜测性改产品；104包不变。

现场另见网页浮层停在“正在填写1/1”，但插件弹窗已显示本轮无新写入、1相同、52扫描字段及5项待办，无停止按钮。按已完成但进度残留登记AG-032，需隔离复现，不说任务仍执行。后续优先补日期稳定复现/分阶段时序与进度清理，再单独验插件自动新增；三站整流程仍未通过。
