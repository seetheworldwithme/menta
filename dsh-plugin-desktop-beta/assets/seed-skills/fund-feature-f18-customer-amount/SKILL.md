---
name: fund-feature-f18-customer-amount
description: "资金特征F18交易金额较大：客户账户交易总金额>50万元；客户账户赋分"
---

# F18 交易金额较大

## 识别逻辑
客户账户交易总金额大于50万元。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 客户 customer | 交易总金额 > 50万元 | 40 |

## 计算
1. 按案例隔离、去重；`total_amount = SUM(ABS(amount))`，进、出毛发生额。
2. `total_amount > 500000` → hit；否则 miss。
3. 命中 `strength=1`，未命中 `strength=0`；金额写入 `metrics`。
4. 客户关系准入由 `fund-account-scoring` 的 `customer_eligible` 控制；本技能只计算金额。

## 输出
`account_id, feature_code=F18, account_type=customer, state, hit, strength, metrics{total_amount, threshold}, reason`。

## 边界
- 金额字段缺失/无交易 → `insufficient`。
- 本特征阈值低于核心/过渡的 F01，专用于客户账户；不得用它替代 F01。
- “客户账户”须是已知核心/过渡账户的交易对手；关系不明时标“候选客户”。
- 单笔大额、快进快出、整额等另有特征，不要重复归因。
- 多币种未折算不能直接比较。

## 关联战法
`tactic-large-amount` 是单笔≥20万元集中度；与本特征总额口径不同。
