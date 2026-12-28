---
name: fund-feature-f05-test-account
description: "资金特征F05测试账户识别：账户启用初期小额测试交易，随后短期内转大额；核心/过渡账户赋分"
---

# F05 测试账户识别

## 识别逻辑
账户启用时，往往先用小额交易测试常用业务（如网银转账、ATM提现等），再转入大额交易。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 启用初期小额测试后转大额 | 3 |
| 过渡 transition | 同左 | 5 |

## 计算
1. 账户首笔交易日期为启用起点；首7天为启用初期（`activation_days=7`，可调）。
2. 测试笔：启用初期内，金额 ≤ 1000 元，且渠道/摘要含网银、ATM、转账、支付、测试等，或虽无渠道但金额为1/10/100元等典型试探金额。
3. 大额笔：测试笔之后 7 天内，出现金额 ≥ 50000 元的交易。
4. 至少存在 1 笔测试笔 → 记录测试；测试后 7 天内有 大额 → hit；否则 miss。
5. 命中 `strength=1`，未命中 `strength=0`；测试笔数、时间差写入 `metrics`。

## 输出
`account_id, feature_code=F05, account_type, state, hit, strength, metrics{test_count, first_test_time, first_large_time, delay_days}, reason`。

## 边界
- 无时间字段 → `insufficient`。
- 只有小额、始终没有大额 → miss。
- 若渠道/摘要缺失，仍可凭“启用初期小额+随后大额”判定，但 `reason` 标注证据较弱。
- 本特征指“启用测试”，不等同于 POS 测试卡、也不等同于大额前任意小额探路（后者可用 `tactic-test-probe`）。

## 关联战法
`tactic-test-probe`（大额前小额探路）、`tactic-small-frequent`（小额高频占比）可作补充证据。
