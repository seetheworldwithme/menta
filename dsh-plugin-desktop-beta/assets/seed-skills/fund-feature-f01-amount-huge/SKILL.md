---
name: fund-feature-f01-amount-huge
description: "资金特征F01交易金额巨大：核心账户>1亿元、过渡账户≥5000万元；按毛发生额分类型判定，输出命中/证据不足与权重"
---

# F01 交易金额巨大

## 识别逻辑
交易总金额（进账+出账的毛发生额）达到账户类型阈值。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | > 1亿元 | 18 |
| 过渡 transition | ≥ 5000万元 | 13 |

## 计算
1. 按 `case_id`/`session_id` 隔离并去重，取分析窗口。
2. `total_amount = SUM(ABS(amount))`；进、出都算，**不是净额**。
3. 分类型独立判定：`total_amount > 100000000` 才命中 core；`total_amount >= 50000000` 命中 transition。不得用过渡阈值代替核心阈值。
4. 多币种无法折算时，各类型均标 `insufficient`；已折算的注明汇率与日期。
5. 命中 `strength=1`，未命中 `strength=0`；金额写入 `metrics`。

## 输出
每个适用类型一行：`account_id, feature_code=F01, account_type, state, hit, strength, metrics{total_amount, threshold}, reason`。

## 边界
- 金额字段缺失、窗口无交易 → `insufficient`。
- 现金/ATM 也计入总发生额。
- 本特征是总额口径；单笔大额用 F18/F14 或 `tactic-large-amount`。
- 账户多币种未折算不能直接相加。

## 关联战法
`tactic-large-amount` 是“单笔≥20万元笔数占比”，与本特征口径不同，不能替代。
