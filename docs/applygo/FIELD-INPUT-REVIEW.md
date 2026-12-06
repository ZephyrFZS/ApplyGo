> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# 履历字段输入方式对照（供人工判断）

版本：0.16.8。由 `src/shared/field-catalog.ts` 遍历生成。

用法：打开同目录 [FIELD-INPUT-REVIEW.csv](FIELD-INPUT-REVIEW.csv)（Excel／Numbers），在「你们认定的输入方式」「平台备注」列按微派／北森／Moka／飞书等填写。可选值建议统一用：`单行文本` / `多行文本` / `固定下拉` / `是/否` / `日期` / `年月` / `地区搜索` / `级联地区` / `多选` / `数字` / `附件` / `不自动填`。

说明：
- **当前类型** = ApplyGo `valueKind`；**当前编辑器** = 履历编辑页现状。
- **投影/推导** 一般不手填，由其他记录算出（仍可决定网站侧控件类型）。
- 自定义字段未列入标准目录；0.16.78 起履历编辑「网申问卷与补充题」可添加银行／国企／通用常见题模板。声明勾选类仍不代勾。

合计 **159** 个标准字段。类型分布：boolean 10，date 14，endDate 4，enum 27，longText 11，number 5，stringList 3，text 85

## 基础信息（`personal`，单段，45 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 姓名 | `fullName` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 英文名 | `englishName` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 邮箱 | `email` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 手机号 | `phone` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 性别 | `gender` | enum | 下拉枚举 | 男/女/其他 | 履历存储 |  |  |  |  |
| 工作经验 | `workExperience` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 最高学历 | `highestDegree` | enum | 下拉枚举 | 本科/硕士/博士/大专/其他 | 投影/推导 |  |  |  |  |
| 最高学历学习形式 | `highestEducationType` | enum | 下拉枚举 | 全日制统招/全日制/非全日制/其他 | 投影/推导 |  |  |  |  |
| 最高学历毕业时间 | `highestEducationEndDate` | date | 年/月/日 |  | 投影/推导 |  |  |  |  |
| 最高已取得学历 | `highestObtainedDegree` | enum | 下拉枚举 | 本科/硕士/博士/大专/其他 | 投影/推导 |  |  |  |  |
| 最高在读学历 | `highestEnrolledDegree` | enum | 下拉枚举 | 本科/硕士/博士/大专/其他 | 投影/推导 |  |  |  |  |
| 最高已取得学历学习形式 | `highestObtainedEducationType` | enum | 下拉枚举 | 全日制统招/全日制/非全日制/其他 | 投影/推导 |  |  |  |  |
| 最高已取得学历毕业时间 | `highestObtainedEducationEndDate` | date | 年/月/日 |  | 投影/推导 |  |  |  |  |
| 最近实习单位 | `recentInternshipCompany` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 英语四级成绩 | `cet4Score` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 英语六级成绩 | `cet6Score` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 雅思成绩 | `ieltsScore` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 托福成绩 | `toeflScore` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 出生日期 | `birthDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 年龄 | `age` | number | 数字 |  | 投影/推导 |  |  |  |  |
| 现居城市 | `currentCity` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 籍贯 | `nativePlace` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 生源地 | `sourcePlace` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 户籍所在地 | `hukouPlace` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 详细住址 | `currentAddress` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 民族 | `ethnicity` | enum | 下拉枚举 | 56民族+其他（57） | 履历存储 |  | 是 |  |  |
| 政治面貌 | `politicalStatus` | enum | 下拉枚举 | 群众、共青团员、中共党员、中共预备党员、民主党派、无党派人士、其他 | 履历存储 |  | 是 |  |  |
| 婚姻状况 | `maritalStatus` | enum | 下拉枚举 | 未婚、已婚、离异、丧偶、其他 | 履历存储 |  | 是 |  |  |
| 证件类型 | `idDocumentType` | enum | 下拉枚举 | 居民身份证、护照、港澳居民来往内地通行证、台湾居民来往大陆通行证、其他 | 履历存储 |  |  |  |  |
| 是否应届毕业生 | `freshGraduate` | boolean | 是/否下拉 | 是/否 | 履历存储 |  |  |  |  |
| 毕业年份 | `graduationYear` | number | 数字 |  | 履历存储 |  |  |  |  |
| QQ | `qq` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 英语等级 | `englishLevel` | enum | 下拉枚举 | CET-4/CET-6 | 投影/推导 |  |  |  |  |
| 英语等级成绩 | `englishScore` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 最近公司 | `recentCompany` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 个人主页 | `homepage` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| GitHub | `github` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 国籍 | `nationality` | enum | 下拉枚举 | 中华人民共和国、中国香港、中国澳门、中国台湾、其他 | 履历存储 |  |  |  |  |
| 微信号 | `wechat` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 证件号码 | `identityNumber` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 紧急联系人 | `emergencyContactName` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 紧急联系电话 | `emergencyContactPhone` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 紧急联系人关系 | `emergencyContactRelation` | enum | 下拉枚举 | 父母、父亲、母亲、配偶、兄弟姐妹、子女、朋友、同事、其他 | 履历存储 | 是 |  |  |  |
| 没有正式工作经历 | `noWorkExperience` | boolean | 是/否下拉 | 有/无正式工作 | 投影/推导 |  |  |  |  |
| 当前身份（本人填写） | `employmentStatus` | enum | 下拉枚举 | 在校生、应届毕业生、往届毕业生、在职、离职、其他 | 履历存储 |  |  |  |  |

## 求职意向（`preferences`，单段，18 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 意向岗位 | `targetRoles` | stringList | 逗号分隔列表 |  | 履历存储 |  |  |  |  |
| 意向城市列表 | `preferredCities` | stringList | 逗号分隔列表 |  | 履历存储 |  |  |  |  |
| 默认意向城市 | `primaryPreferredCity` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 当前薪资 | `currentSalary` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 期望薪资 | `expectedSalary` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 期望年收入 | `expectedAnnualSalary` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 面试城市 | `interviewCity` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 到岗说明 | `availabilityText` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 可实习月数 | `internshipMonths` | number | 数字 |  | 履历存储 |  |  |  |  |
| 每周可实习天数 | `daysPerWeek` | number | 数字 |  | 履历存储 |  |  |  |  |
| 接受异地 | `acceptsRelocation` | boolean | 是/否下拉 | 是/否 | 履历存储 |  |  |  |  |
| 是否接受调剂 | `acceptsTransfer` | boolean | 是/否下拉 | 是/否 | 履历存储 |  |  |  |  |
| 是否接受部门岗位调配 | `acceptsDepartmentTransfer` | boolean | 是/否下拉 | 是/否 | 履历存储 |  |  |  |  |
| 其他意向城市 1 | `secondaryPreferredCity1` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 其他意向城市 2 | `secondaryPreferredCity2` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 开发语言列表 | `developmentLanguages` | stringList | 逗号分隔列表 |  | 履历存储 |  |  |  |  |
| 主要开发语言 | `primaryDevelopmentLanguage` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 其他开发语言 | `secondaryDevelopmentLanguage` | text | 单行文本 |  | 投影/推导 |  |  |  |  |

## 教育经历（`education`，可多条，29 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 学校 | `school` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 院系 | `department` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 学历层级 | `degreeLevel` | enum | 下拉枚举 | 本科/硕士/博士/大专/其他 | 履历存储 |  |  |  |  |
| 就读状态 | `enrollmentStatus` | enum | 下拉枚举 | 在读/已毕业 | 履历存储 |  |  |  |  |
| 是否为最高学历 | `isHighestDegree` | boolean | 是/否下拉 | 是/否 | 投影/推导 |  |  |  |  |
| 专业 | `major` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 入学时间 | `startDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 毕业时间 | `endDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 成绩类型 | `scoreType` | enum | 下拉枚举 | GPA/WAM/平均分/其他 | 履历存储 |  |  |  |  |
| 学业成绩 | `score` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 成绩满分 | `scoreScale` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| WAM | `wamScore` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 平均分 | `averageScore` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| GPA | `gpa` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| GPA 满分 | `gpaScale` | text | 单行文本 |  | 投影/推导 |  |  |  |  |
| 教育描述 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |
| 学历类型 | `educationType` | enum | 下拉枚举 | 全日制统招/全日制/非全日制/其他 | 履历存储 |  |  |  |  |
| 专业排名 | `majorRanking` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 实验室 | `lab` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 研究方向 | `researchDirection` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 导师 | `advisor` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 导师研究方向 | `advisorResearchDirection` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 学号 | `studentNumber` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 就读城市 | `city` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 学制 | `schoolingYears` | number | 数字 | 2–8年下拉 | 履历存储 |  |  |  |  |
| 学校类别 | `schoolCategory` | enum | 下拉枚举 | 985、211、双一流、普通本科、专科、海外院校、其他 | 履历存储 |  |  |  |  |
| 专业人数 | `majorCohortSize` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 是否海外学历 | `overseasEducation` | boolean | 是/否下拉 | 是/否 | 履历存储 |  |  |  |  |
| 学历证书号 | `diplomaNumber` | text | 单行文本 |  | 履历存储 |  | 是 |  |  |

## 工作经历（`workExperiences`，可多条，13 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 工作单位 | `company` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 所在部门 | `department` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 职位 | `title` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 工作城市 | `city` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 行业 | `industry` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 工作开始时间 | `startDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 工作结束时间 | `endDate` | endDate | 年/月/日或至今 |  | 履历存储 |  |  |  |  |
| 工作职责 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |
| 工作成果 | `achievements` | longText | 多行文本 |  | 履历存储 |  |  |  |  |
| 证明人姓名 | `refereeName` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 证明人职位 | `refereeTitle` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 证明人联系方式 | `refereeContact` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 离职原因 | `leaveReason` | enum | 下拉枚举 | 合同到期、个人发展、家庭原因、健康原因、实习结束、项目结束、其他 | 履历存储 |  | 是 |  |  |

## 实习经历（`internships`，可多条，12 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 实习单位 | `company` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 所在部门 | `department` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 实习岗位 | `title` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 实习城市 | `city` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 行业 | `industry` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 实习开始时间 | `startDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 实习结束时间 | `endDate` | endDate | 年/月/日或至今 |  | 履历存储 |  |  |  |  |
| 实习描述 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |
| 工作成果 | `achievements` | longText | 多行文本 |  | 履历存储 |  |  |  |  |
| 证明人姓名 | `refereeName` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 证明人职位 | `refereeTitle` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 证明人联系方式 | `refereeContact` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |

## 项目经历（`projects`，可多条，6 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 项目名称 | `name` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 项目角色 | `role` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 项目开始时间 | `startDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 项目结束时间 | `endDate` | endDate | 年/月/日或至今 |  | 履历存储 |  |  |  |  |
| 项目链接 | `url` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 项目描述 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |

## 语言能力（`languages`，可多条，7 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 语种 | `language` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 证书 | `certificate` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 分数 | `score` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 考试时间 | `examDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 掌握程度 | `proficiency` | enum | 下拉枚举 | 精通、熟练、良好、一般、入门、其他 | 履历存储 |  |  |  |  |
| 听说 | `listeningSpeaking` | enum | 下拉枚举 | 精通、熟练、良好、一般、入门、其他 | 履历存储 |  |  |  |  |
| 读写 | `readingWriting` | enum | 下拉枚举 | 精通、熟练、良好、一般、入门、其他 | 履历存储 |  |  |  |  |

## 获奖经历（`awards`，可多条，4 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 奖项名称 | `name` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 获奖时间 | `date` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 颁发单位 | `issuer` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 奖项说明 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |

## 论文/专著（`publications`，可多条，3 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 名称 | `name` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 发布时间 | `publishedAt` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 成果描述 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |

## 证书（`certificates`，可多条，3 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 证书名称 | `name` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 获得时间 | `obtainedAt` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 证书描述 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |

## 家庭成员（`familyMembers`，可多条，13 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 姓名 | `name` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 关系 | `relation` | enum | 下拉枚举 | 父亲、母亲、配偶、儿子、女儿、兄弟、姐妹、祖父、祖母、外祖父、外祖母… | 履历存储 |  |  |  |  |
| 出生日期 | `birthDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 性别 | `gender` | enum | 下拉枚举 | 男/女/其他 | 履历存储 |  |  |  |  |
| 电话 | `phone` | text | 单行文本 |  | 履历存储 | 是 |  |  |  |
| 工作单位 | `employer` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 职业 | `occupation` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 职位 | `title` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 政治面貌 | `politicalStatus` | enum | 下拉枚举 | 群众、共青团员、中共党员、中共预备党员、民主党派、无党派人士、其他 | 履历存储 |  | 是 |  |  |
| 学历 | `educationLevel` | enum | 下拉枚举 | 本科/硕士/博士/大专/其他 | 履历存储 |  |  |  |  |
| 是否退休 | `retired` | boolean | 是/否下拉 | 是/否 | 履历存储 |  |  |  |  |
| 是否金融从业 | `financialIndustry` | boolean | 是/否下拉 | 是/否 | 履历存储 |  |  |  |  |
| 是否在应聘单位工作 | `worksAtTargetEmployer` | boolean | 是/否下拉 | 是/否 | 履历存储 |  | 是 |  |  |

## 干部任职（`campusRoles`，可多条，5 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 组织名称 | `organization` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 职位 | `title` | text | 单行文本 |  | 履历存储 |  |  |  |  |
| 开始时间 | `startDate` | date | 年/月/日 |  | 履历存储 |  |  |  |  |
| 结束时间 | `endDate` | endDate | 年/月/日或至今 |  | 履历存储 |  |  |  |  |
| 工作内容 | `description` | longText | 多行文本 |  | 履历存储 |  |  |  |  |

## 自我介绍（`selfIntroduction`，单段，1 项）

| 中文名 | 字段键 | 当前类型 | 当前编辑器 | 选项摘要 | 来源 | 敏感 | 需确认 | 你们认定 | 平台备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 自我介绍 | `text` | longText | 多行文本 |  | 履历存储 |  |  |  |  |
