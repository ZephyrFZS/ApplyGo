> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# 飞书 Formily UD 城市控件审计 · 0.16.52

2026-11-23；承接 AG-021。用户反馈所在地及期望工作地点搜索/点选后为空。学校按用户确认属于虚构名称不在选项库，不作为城市驱动缺陷处理。

## 证据与复现

读取用户导出的0.16.50诊断：所在地旧 `feishu-tree-area` 执行TIMEOUT，意向城市通用combobox执行AMBIGUOUS_OPTION。用户保存HTML只有入口和配置，并非已展开DOM；配置分别为current_city/select与preferred_city_list/multi_select。

从该入口对应的公开静态资源核对：5075城市单/多选均包装同一TreeSelect；5712为UD TreeSelect 2.20.6；3256为UD Select壳。搜索inputValue与正式valueSet独立，正式单选selectItem、多选tag；树节点是ud__tree__node，而非普通option。

用公开原版React16.14/ReactDOM/TreeSelect构建离线组件实例，浏览器网络全部阻断，使用虚构地区树。原驱动复现单选TIMEOUT、多选AMBIGUOUS_OPTION，正式onChange无值；修复后所在地hz/杭州市，多选hz、sh、bj/杭州市、上海市、北京市，关闭后正式值均保留、过滤输入为空。资产URL/哈希、前后结果见 [对照JSON](evidence/ApplyGo-0.16.52-ud-tree-comparison.json)。原HTML含账户元信息，不复制入仓库；第三方JS仅留临时目录，不纳入产品包。

## 根因和最小修复

1. 所在地误走旧ATSX地区树驱动，等待不存在的ATSX结构。按Formily标准城市字段及UD壳识别新单选驱动。
2. 意向城市误走普通下拉，未操作UD树节点，搜索词/高亮不代表提交。新增树节点精确选择，多选逐项核验正式tag；单选读取正式selectItem，过滤词不参与既有值和成功判断。
3. 原版关闭动画期间旧portal仍挂载且可见。排除leave未enter弹层；仅绑定明确ARIA关系、唯一已有目标打开弹层或本次新打开的唯一树弹层。弹层快照使用逻辑打开状态，避免回滚重试误把关闭动画当已打开。
4. 同名多个结果/缺项保守停止，关闭后丢值报核验失败。单次label点击避免双切换；保留不同原值。未放宽授权、不提交。

实现位于 controls/feishu-ud-tree.ts、adapters/feishu.ts、components registry/types和executor正式值回读。无小鹏域名条件，适用同代同结构组件；旧ATSX及application_preferred_city_list岗位特定平面Select保留原路径。不能据此宣称所有飞书或其他平台城市组件已通过。

## 验证与限制

- 83项相关单元通过：projection、projection-text、storage-planner。
- build:e2e后8项浏览器通过：3项已有飞书回归；新城市正常单/多选、保留原值、重名、缺项、关闭回滚5场景。回滚场景先暴露旧关闭弹层快照导致重试超时，修复后明确VALIDATION_FAILED。
- 原版公开UD组件离线前后对照通过；typecheck、生产build通过，只同步唯一ApplyGo-extension，0.16.52/content v9/adapter v15。
- 用户Chrome自动化不稳定，本轮未在真实账户执行新版城市填写，也未验证其已加载版本；未提交申请。离线原版组件验证不等于实站全表验收。下一步重新加载唯一生产插件、硬刷新招聘页，检查两个城市正式显示并在切换焦点后保留，再导出本轮诊断。
