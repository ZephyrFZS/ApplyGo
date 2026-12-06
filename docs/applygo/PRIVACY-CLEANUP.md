> 文档角色（2026-12-03整合）：专题实施或设计参考，正文保留原时间与实现边界。现行进度见[PROGRESS.md](PROGRESS.md)，产品/技术/交互与全部入口见[README.md](README.md)。旧“待开发/当前/授权暂停”等描述不自动覆盖最新状态和用户指令。

# 简投 ApplyGo · 隐私清理记录

最近更新：2026-12-03。适用版本：0.16.102。

目标：仓库内文档／证据／本地 dump **不保留**真实姓名、真实手机、岗位广告 ID、本机绝对路径。

## 已处理

| 动作 | 范围 |
| --- | --- |
| 脱敏替换 | `docs/applygo/evidence/**` 中账号姓名→`[账号姓名·已脱敏]`；手机→`[账号手机·已脱敏]`；`jobAdId=`→`[redacted]` |
| 删除 | `outputs/validation/` 内含真实姓名／手机的 dump（10 个文件） |
| 删除 | `work/live-probe/`、`outputs/live-recognition-multi-site-0.16.34.json` |
| 测试夹具 | `tests/e2e/01-basic.spec.ts`、`tests/unit/phone-placeholder.test.ts` 将示例号改为虚构 `13900001111`（非占位全零） |
| 路径 | 交接／草图文档去掉本机绝对路径；Canvas 改为 `canvases/…` 相对名 |
| gitignore | 增加 `outputs/validation/`、`work/live-probe/`、`outputs/live-recognition*.json` |

## 保留（非隐私）

- 虚构履历样例：`林全测`、`full-test@example.test`、`示例*（虚构）`、`00000000000` 占位号策略。
- C 档脱敏证据：`evidence/live-0.16.102-2026-12-02/`。

## 未宣称

浏览器配置档／扩展本地存储里的真实履历不在本仓库；用户需自行在 Chrome 侧管理。不得把本机导出原文提交进库。
