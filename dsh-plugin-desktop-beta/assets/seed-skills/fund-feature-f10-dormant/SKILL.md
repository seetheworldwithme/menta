---
name: fund-feature-f10-dormant
description: "资金特征F10休眠账户识别：资金沉默期≥90天；核心/过渡账户赋分"
---

# F10 休眠账户识别

## 识别逻辑
账户存在超过三个月（≥90天）的资金沉默期，识别为休眠账户。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 沉默期 ≥ 90天 | 3 |
| 过渡 transition | 沉默期 ≥ 90天 | 4 |

## 计算
1. 按交易时间排序；计算相邻两笔交易间隔 `gap_days`。
2. `max_gap_days = max(相邻间隔)`。
3. `trailing_gap_days = as_of - 最后一笔交易日`；`as_of` 未指定时取数据最大交易日期或分析日，并注明。
4. `max_gap_days >= 90 OR trailing_gap_days >= 90` → hit。
5. 命中 `strength=1`，未命中 `strength=0`；最长间隔、结束间隔、对应区间写入 `metrics`。

## 输出
`account_id, feature_code=F10, account_type, state, hit, strength, metrics{max_gap_days, trailing_gap_days, gap_start, gap_end, as_of}, reason`。

## 边界
- 时间字段缺失 → `insufficient`。
- 账户只有1笔交易时，无法算相邻间隔，但可用 `trailing_gap_days` 判断当前休眠。
- “90天”可调（原表为“超过三个月”）；若案由要“半年”，由 F23 单独处理。
- 休眠后又被激活，F10 仍可因历史沉默期命中，但应同时看 F23，不要只凭 F10 认定当前仍休眠。
- 不得把“账户数据缺失导致的空白”当作真实无交易；须先确认流水的完整性。

## 关联战法
`tactic-dormant-activation` 是“60天空窗后30天≥20笔”的激活模型；本特征只识别休眠期。
