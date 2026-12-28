---
name: fund-feature-f07-sedimentation
description: "资金特征F07沉淀周期账户：连续≥3天日终余额≥500万元；核心账户赋分"
---

# F07 沉淀周期账户

## 识别逻辑
核心账户存在一定沉淀期：连续三天以上账户余额巨大（500万元以上）。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 连续 ≥ 3天，日终余额 ≥ 500万元 | 16 |

## 计算
1. 按交易时间排序；每天取该日最后一笔交易后的余额作为日终余额（EOD balance）。
2. 无交易日的余额沿用上一已知日终余额，直到下一笔交易或 `as_of`；不得把无交易直接当作余额0。
3. 统计日终余额 ≥ 500万元的连续自然日最长连续天数 `max_streak_days`。
4. `max_streak_days >= 3` → hit；否则 miss。
5. 命中 `strength=1`，未命中 `strength=0`；最长连续天数、区间起止写入 `metrics`。

## 输出
`account_id, feature_code=F07, account_type=core, state, hit, strength, metrics{max_streak_days, start_date, end_date, peak_balance}, reason`。

## 边界
- 无余额字段 → `insufficient`；不能用交易金额累计替代余额。
- 余额字段只有部分时点 → 明确“按已有余额推演/沿用”，并标注覆盖与不确定区间。
- “连续三天以上”按自然日；跨月、跨年同样连续。
- 500万元为默认门槛；核心账户起算口径保持一致。
- 该特征看沉淀余额，不看累计流水；累计流水用 F01。

## 关联战法
现有 `tactic-*` 无完全对应；`tactic-fast-in-out` 看快进快出，F07 看留存。
