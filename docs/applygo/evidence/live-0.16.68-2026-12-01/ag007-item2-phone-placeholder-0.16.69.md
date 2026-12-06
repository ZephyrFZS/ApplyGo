# AG-007 #2 占位手机保留 · 0.16.69

日期：2026-12-01。依据贝壳 DOM：填写前 `[账号手机·已脱敏]`，填写后 `00000000000` +「请输入11位手机号」。

## 改动

- `shouldPreserveExistingPhone`：履历为 ≥8 位全零占位、网页已有不同非占位号 → 不写。
- `fillText` 在覆盖批准下同样生效；空字段仍可写 `000…`（localhost / e2e）。
- 单元：`tests/unit/phone-placeholder.test.ts`（3 通过）。
- 交付：`outputs/ApplyGo-extension` 0.16.69 / `applygo-semantic-v26`。

## 未做

- 未宣称四站整表通过；贝壳实站需用户重载扩展后复验手机仍为账号号。
- 姓名「虚构」、飞书学校/驾驶证/精通、意向无来源仍不猜改。
