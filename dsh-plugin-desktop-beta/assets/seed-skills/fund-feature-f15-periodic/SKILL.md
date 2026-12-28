---
name: fund-feature-f15-periodic
description: "资金特征F15周期交易特征：活跃天数<30天且最长沉默>180天；过渡账户赋分"
---

# F15 周期交易特征

## 识别逻辑
账户活跃天数较小（<30天），沉默周期较长（>180天），呈现短时集中启用、长期沉默的周期形态。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 过渡 transition | 活跃天数 < 30 且 最长沉默 > 180天 | 10 |

## 计算
1. `active_days = 有交易的自然日去重数`。
2. `max_gap_days = 相邻两笔交易的最大间隔天数`。
3. `active_days < 30 AND max_gap_days > 180` → hit；否则 miss。
4. 命中 `strength=1`，未命中 `strength=0`；活跃天数、最大间隔、首末日期写入 `metrics`。

## 输出
`account_id, feature_code=F15, account_type=transition, state, hit, strength, metrics{active_days, max_gap_days, first_txn_time, last_txn_time}, reason`。

## 边界
- 时间字段缺失 → `insufficient`。
- 只有1笔交易时 `max_gap_days=0`，不命中；不能凭 `as_of` 的尾部空白替代历史沉默周期。
- “活跃天数”按自然日去重，不是交易笔数。
- 与 F10 的区别：F10 只要≥90天沉默期；F15 还要求活跃天数<30且沉默>180天。
- 与 F23 的区别：F23 要求休眠后30天内爆发式激活；F15 只描述周期结构。

## 关联战法
`tactic-periodic-repayment` 是固定周期还款/七日心跳，口径不同；`tactic-dormant-activation` 可补充激活判断。
