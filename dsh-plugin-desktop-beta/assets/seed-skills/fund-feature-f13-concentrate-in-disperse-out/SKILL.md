---
name: fund-feature-f13-concentrate-in-disperse-out
description: "资金特征F13集中进分散出：转出笔数/转入笔数≥10且样本达标；付款账户赋分"
---

# F13 集中进分散出

## 识别逻辑
转出笔数与转入笔数比例 ≥10，呈现“集中进、分散出”的付款/分发形态。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 付款 paying | 转出笔数/转入笔数 ≥ 10 | 70 |

## 计算
1. 统计 `in_count`、`out_count`。
2. `ratio = out_count / in_count`；`in_count = 0` 时比值无定义，判 miss 并说明，不得按无穷大命中。
3. 样本准入（默认）：`out_count >= 10`、出账不同对手 ≥5个、`in_count >= 1`。
4. `ratio >= 10` 且准入通过 → hit；否则 miss。
5. 命中 `strength=1`，未命中 `strength=0`；比值、笔数、对手数写入 `metrics`。

## 输出
`account_id, feature_code=F13, account_type=paying, state, hit, strength, metrics{in_count, out_count, ratio, outbound_counterparties}, reason`。

## 边界
- 方向字段缺失 → `insufficient`。
- 这是**笔数比**，不是金额比、也不是对手数比。
- 纯只出不进（in_count=0）不按本特征命中；另见“单向转出”分析。
- 样本不足时不得仅凭比例高命中。
- 付款类型最终得分还受 F04、F21 支持特征影响。
- 与 F12 方向相反；同一账户若两边都高，需检查是否双向过账/混同。

## 关联战法
`tactic-gather-disperse` 是对手数比/模式强度，本特征是笔数比，口径不同。
