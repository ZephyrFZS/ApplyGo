> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

> 本文记录上一阶段的 V2 结构迁移。当前新增的建档与自定义字段闭环见 [MANUAL-CUSTOM-PROFILES.md](MANUAL-CUSTOM-PROFILES.md)。

# Profile V2 与结构迁移实现

本轮完成档案结构及迁移，未实现整个 M1。

## 格式

ProfileFile、AppState、BackupFile 的 schemaVersion 均更新为 2；投递记录交换文件 ApplicationsFile 仍为 1。
标准事实及经历 ID 的结构保持不变。在 ProfileData 中增加必填集合：

- customFields：最多 100 项；text/number/boolean/date/choice 辨别联合，日期保留 year/month/day 原始精度。
- fieldAuthorizations：最多 1000 项；引用标准字段与具体经历。引用不存在的字段/经历以及重复配置均拒绝。

两者复用 fillPolicy、confirmedAt、sensitive、decisionField、applicableDomains。域名仅精确 hostname，统一规范化，不支持通配符或隐含子域授权；不接受重复 ID、类型错配、非法日期及选项。
V2 输入必须明确提供上述集合，不能因为遗漏字段而被当成 V1 自动补齐。

## 统一边界

src/shared/schemas.ts 保留独立、严格的 V1 schema；V2 schema 只校验当前格式。
profileFileImportSchema、appStateImportSchema、backupFileImportSchema 采用相同 versionedInput 机制：

1. 显式识别 schemaVersion 1 或 2；其他版本拒绝。
2. 对 V1 先按原格式完整校验，再复制升级，最后按 V2 完整校验。
3. 对 V2 直接严格校验，拒绝嵌套未知版本或混搭格式。

JSON 导入、后台导入消息、旧库读取及备份恢复复用这些入口，避免只在 UI 升级。
没有将 V1 上未知字段先删掉再接受，避免静默丢资料。

## 保留与失败保护

- V1 升级只增加两个空集合并调整格式版本；姓名、日期、source、createdAt、profileId、profileVersionId、经历 ID、投递记录和引用关系保持原样。
- 不伪造用户逐项确认，不回填 confirmedAt。重复导入原 V1 文件仍幂等，不制造新快照。
- STATE_KEY 保持历史名称 applykit.state.v1，格式由 blob 内 schemaVersion 判断。初始化仅将旧数据转换为内存中的 V2，不覆盖旧 blob。
- 明确保存成功后写入经过 V2 校验的完整状态。新建空库直接使用 V2。
- 普通 mutation 使用缓存副本；回调抛错、校验失败或写入失败不污染最后一次成功的内存状态。
- 整库恢复与普通写入共用同一写入队列，在队列内检查 expectedRevision 和 requestId；拒绝过期恢复和重复写入。
- 保存新快照时，已变更标准事实/自定义答案的旧 confirmedAt 失效；原快照与草稿保持不变。
- 单份档案导入仍限 2 MiB，完整备份单独限 8 MiB；恢复后的状态仍受 7 MiB 上限约束。完整备份采用紧凑 JSON，避免格式化空白让导出文件超过导入限额。
- 结构迁移不等于加密迁移。当前磁盘和备份仍为明文，后续 vault 的口令、回读验证、旧 key 清理流程见 M1-CONTRACT.md。

## 新元数据不能被静默忽略

对已有 fieldAuthorizations 配置的标准字段，计划、自动规则和手动重试使用同一个 authorizeFill 检查。
manual、未确认、域名不符、敏感及需要本次确认的配置不生成动作。单次确认 UI 尚未接入，因此 confirm 暂保持待处理。
标准敏感字段及薪资、到岗、调剂等决策字段不能通过 auto 配置降低确认下限。
没有显式配置的旧档案继续使用原有上游填写规则；迁移本身不代表新授权，也未宣称已经完成所有标准字段默认策略改造。
自定义字段当前只保存及校验，尚未参与页面匹配。

## 后续

空白建档、自定义字段/授权编辑、经历删除后的授权清理、全量默认策略接入、单次确认与加密存储仍属于后续工作。
0.9.0 新文件 kind 使用 applygo-*；旧 applykit-* 通过兼容入口读取并转换，不改写用户事实。当前不是商店发布版。
