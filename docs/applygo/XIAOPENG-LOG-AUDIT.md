> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# 小鹏飞书填写记录审计与0.16.51定向修复

日期：2026-11-23。问题来自用户实际填写后导出的`ApplyGo-diagnostic (2).json`，不是全字段合成页结果。本轮在用户Chrome只读查看页面/结果，没有新增网页写入、上传、保存或提交；本机测试使用隔离浏览器。

## 实际依据与边界

原记录版本0.16.50，飞书适配器`feishu-jobs-atsx` v14，55项、未截断，32项FILLED_VERIFIED、1项VALUE_ALREADY_EQUAL、22项待处理。模型请求0。导出证据为session-cache，needsRescan=true，不能继续旧计划；当前页面可见虚构姓名、邮箱、部分学历/日期/工作/实习/项目内容，两处学校和若干下拉仍空。页面仍显示“创建简历/完成”，没有成功投递凭证，用户称“投递”不替代网站提交成功证据。

原始诊断（无资料值/密钥）存`evidence/ApplyGo-0.16.50-xiaopeng-diagnostic.json`。55项逐项分类随用户交付`ApplyGo-xiaopeng-diagnosis.json`，每项保留原fieldId、stage、reason和诊断证据。导出不含recordId/当前网页值，故32次引擎核验不代表本轮已独立验收全部经历归属与全文。

## 22项待处理逐组定位

| 字段/原fieldId | 原因与已证实阶段 | 本轮处理与限制 |
|---|---|---|
| 国籍 field-4 | plan/AMBIGUOUS_OPTION，已匹配personal.nationality，尚未执行；测试来源为“中国”，readFieldValue只按枚举key取等价组，已有白名单key是“中华人民共和国”，所以候选为空 | 增加仅限国籍的唯一白名单别名组恢复，保留原“中国”和核对状态；不泛化学历等有重叠别名的枚举。修复前单元失败、修后通过 |
| 获奖名称/时间/描述 field-40/41/42 | 三项均section=unknown，sectionSource=none，前两项没有record group；名称/时间已有正确awards字段候选却无法归属；描述跨实习/项目候选歧义 | 通用短标题白名单漏了单独“获奖”，补该标题，并补明确awards分区内“描述”别名；“作品”作为未知边界保留。语义等价夹具先失败，修后3项可写并回读，不把作品描述串入奖项 |
| 精通程度 field-44 | plan/NO_MATCH，分区languages、已有record group，候选空；目录只有掌握程度/熟练程度等别名 | 补“精通程度”字段别名，沿用原熟练度枚举，不把“熟练”改成“精通”。本地写入熟练并回读 |
| 9个国家/地区名称 field-46…54 | 全部structural/UNSUPPORTED_WIDGET、formItemRoot=none；国家选项被列成独立待办，不是9项缺资料 | collectOrphanLabels只排除了role=listbox，没排除现有驱动已支持的UD/ATSX portal；增加已知portal/role=option排除。等价UD标签夹具复现并修复；真实9项是否全部属于该portal须新版本重扫确认，未获取这些节点的实际outerHTML |
| 所在地点 field-5 | execute/TIMEOUT，来源匹配正确，componentId=feishu-tree-area，表单项ud-formily-item | **未修复**。源码地区树驱动目前仅查atsx-select-dropdown/atsx-tree和旧搜索框。Formily代际不等同于已证明目标内部没有ATSX树；实际展开层、搜索与最终回显仍待观察，不以加长超时猜修 |
| 期望工作地点 field-7 | execute/AMBIGUOUS_OPTION，已匹配preferences.preferredCities，日志没有更细原因 | **未修复**。须查看真实打开选项、是否多选、列表滚动及实际可选城市；不把多城市资料静默改为第一项或“其他” |
| 学校名称 field-9/15 | execute/AMBIGUOUS_OPTION，字段及经历已进入计划，非未识别；来源是两所虚构学校 | 先核对可搜索候选和自由输入策略。虚构校名不保证在学校库存在，但日志也不能单独证明不存在；不能替换为真实学校制造成功，未改学校驱动 |
| 是否有驾驶证 field-8 | plan/NO_MATCH，标准目录和本份测试资料均无该事实 | 手工处理或使用用户明确给出的自定义答案，不能从是否有工作、年龄等推导 |
| 作品链接/描述 field-38/39 | unknown分区，分别NO_MATCH和AMBIGUOUS_FIELD；现有主页/项目链接不证明就是此作品记录 | 保持人工明确对应；不把任意主页或项目正文自动塞进作品 |
| 手机号码 field-45 | UNSUPPORTED_WIDGET，页面是账号固定展示 | 正常人工/站点限制；保留网站账号号码，不用000…测试占位覆盖 |

“14项涉及本轮修复”仅指9个伪字段、3个奖项字段、1个熟练度、1个国籍的原记录位置，不是14项实站复验通过，更不是修后还剩8项的实测结论。自动填入率不能用55作为人工核实过的业务字段分母：其中含9个误扫选项，上传附件也未形成完整基准。

## 复现、修复及验证

- 新增`52-feishu-log-regression.spec.ts`的2个语义等价夹具，声明不是导出的生产DOM。修复前分别复现奖项待处理、UD选项误扫；修复后验证奖项3字段、熟练度及相邻作品边界，固定手机号仍人工处理。
- `projection.test.ts`新增国籍“中国”空候选失败样例；修复后恢复唯一等价组且不改来源事实，未知国籍仍无候选。
- 相关单元64项通过（projection、matching、profile-enums）；隔离浏览器6项通过（11飞书夹具3、51记录边界1、52新增2）。类型检查、build:e2e、生产build通过。没有全量测试、模型请求或真实表单重填。
- 版本0.16.51，content marker v8，唯一生产目录`outputs/ApplyGo-extension`；schema/存储键/授权/权限未变。已有数据的国籍读取表示会增加白名单等价候选，不改其原始值或confirmedAt。
- Chrome中观察到的是0.16.50，0.16.51尚未在用户浏览器重载和复验。开发控制台受粘贴保护，未放开保护或继续注入脚本；没有获得真实地区弹层DOM。控制台原有其他扩展警告和站点国际化警告，没有与ApplyGo字段失败建立因果证据，不据此修代码。

## 后续最小验证

先重载唯一生产包并在现有页面仅扫描、导出0.16.51诊断；核对获奖分区、熟练度候选、国家伪字段及国籍投影，不自动覆盖已有值。随后对获准的空白字段逐项预览执行并回读。所在地/意向城市先捕获实际弹层结构与选项状态，按UD组件代际补最小夹具再改驱动。三站完整逐字段写入仍待验收，AG-021不关闭。
