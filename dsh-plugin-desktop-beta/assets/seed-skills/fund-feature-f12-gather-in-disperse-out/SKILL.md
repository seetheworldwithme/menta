---
name: fund-feature-f12-gather-in-disperse-out
description: "资金特征F12分散进集中出：转入笔数/转出笔数≥10且样本达标；收款账户赋分"
---

# F12 分散进集中出

## 识别逻辑
转入笔数与转出笔数比例 ≥10，呈现“分散收、集中出”的收款/归集形态。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 收款 receiving | 转入笔数/转出笔数 ≥ 10 | 70 |

## 计算
1. 统计 `in_count`、`out_count`。
2. `ratio = in_count / out_count`；`out_count = 0` 时比值无定义，不得当成无穷大命中，应判 miss 并说明。
3. 样本准入（默认）：`in_count >= 10`、入账不同对手 ≥5个、`out_count >= 1`。
4. `ratio >= 10` 且准入通过 → hit；否则 miss。
5. 命中 `strength=1`，未命中 `strength=0`；比值、笔数、对手数写入 `metrics`。

## 输出
`account_id, feature_code=F12, account_type=receiving, state, hit, strength, metrics{in_count, out_count, ratio, inbound_counterparties}, reason`。

## 边界
- 方向字段缺失 → `insufficient`。
- “笔数比”不是“金额比”，也不是“对手数比”；原表明确是笔数比。
- 纯只进不出（out_count=0）不按本特征命中；另见“单向转入”分析。
- 样本不足（如仅3进0出）标 `insufficient`/miss，不得以比例高直接命中。
- 收款类型的最终得分还受 F04、F21 支持特征影响，见赋分表。
- 与 F13 互斥性不强，但同一账户通常只会明显偏向一端。

## 关联战法
`tactic-gather-disperse` 看对手数比/模式强度；本特征看笔数比，口径不同。
