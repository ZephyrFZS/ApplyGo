> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# Element UI 下拉排查与增量 · 0.16.54

2026-11-24。用户提供真实页面导出的腾讯下拉结构.html，129349字节，SHA256见证据JSON。只读本机分析，原文件不入仓库。导出选择器包含嵌套节点，因此部分隐藏弹层重复，不能把导出节点数当实际业务字段数。

## 已确认原因

- el-select里的el-input__inner为readonly，无role=combobox、aria-controls/owns。已有通用扫描会发现输入框并推断为下拉，但会把readonly标为不可填写。
- 选项弹层为el-select-dropdown，候选为el-select-dropdown__item，均未提供listbox/option。0.16.53的语义列表通道无法接管这代组件。
- element-ui.ts已有单选驱动，但仅由未注册的腾讯草稿调用。此前不在通用组件注册里，无法为扫描提供readOnlyShell语义。
- 期望城市有el-select__tags、max-tag-count=3，展开弹层为is-multiple。候选只有深圳总部、北京、上海、广州。普通单选驱动不具备全部城市的集合语义。若资料含杭州，当前选项集没有对应项；不自动替换为其他城市。
- 当前所处地/就读地是el-cascader，不能与普通列表合并处理。

## 本次改动

沿用0.16.53默认关闭的开关。SCAN_PAGE从后台取得开关revision，传入本轮同步扫描/局部重扫。仅开关有效时，通用registry认领结构明确的只读Element UI单选壳。检查input直属el-input外层为el-select、唯一el-input__inner、没有tags，使用既有elementUiComponent驱动。没有公司域名条件，没有注册腾讯专项。日期与级联、多选保持原处理。

新增generic-element-select.ts包装原驱动。提供readOnlyShell/isDisabled/readValue，扫描正确区分可点选展示壳和真正disabled。fill额外核对本轮revision、取消、页面过期和节点身份。ComponentBinding.fill新增可选停止回调，已有三参数驱动兼容。原驱动的专用调用不强制启用实验。

原Element单选驱动新增可选guard，过滤正在关闭的旧弹层，只操作本次唯一展开的弹层。多选弹层出现则停止，候选仍需唯一精确匹配和selected状态，关闭/失焦后读回，网页撤值报告核验失败。保留已有后台一次自动重试。关闭开关后的旧扫描不能继续用增强驱动写入，需重扫恢复原扫描路径。

## 验证及限制

20项定向浏览器场景包括原通用入口12项、新Element结构8项。新项覆盖默认关闭、正常单选、原值保留、多选不误填、disabled、弹层歧义、网页回滚和展开期间停用。3项开关/协议权限/包恢复单元，typecheck和生产build另记验证摘要。均是本地隔离浏览器；Element模板依照用户导出结构人工脱敏编写，不含用户账户数据或第三方JS。

新版真实腾讯账户未执行写入。导出文件缺少完整表单标题/经历分区，字段和记录归属仍需真实扫描诊断验收，不能把组件修复写成腾讯全表已支持。城市多选、级联地点、日期及其他来源缺口仍待后续批次。

恢复仍用scripts/extension-rollback.mjs与唯一生产目录。生产build前归档当时0.16.53，归档路径写入证据JSON。开关停用及包恢复不撤销网站已保存值。
