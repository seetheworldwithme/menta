---
name: fund-feature-f24-balance-mismatch
description: "资金特征F24余额与交易规模错配：日交易额≥100万元且日终余额/日交易额≤4‰，至少3天；过渡账户赋分"
---

# F24 余额与交易规模错配

## 识别逻辑
每日交易金额高达数百万甚至数千万元，但日终账户余额极低，通常仅为交易金额的1‰至4‰，呈“资金不留过夜”特征。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 过渡 transition | 日交易额≥100万元且日终余额/日交易额≤4‰，至少3天 | 6 |

## 计算
1. 按自然日汇总 `daily_amount = SUM(ABS(amount))`；取当日最后一笔交易后的余额作为 `eod_balance`。
2. 仅看 `daily_amount >= 1000000` 的日子。
3. 计算 `balance_ratio = eod_balance / daily_amount`。
4. 命中日：`balance_ratio <= 0.004`（含余额为0）；同时记录落在原表 `[0.001, 0.004]` 区间的天数。
5. `mismatch_days >= 3` → hit；否则 miss。
6. 命中 `strength=1`，未命中 `strength=0`；天数、样例外写入 `metrics`。

## 输出
`account_id, feature_code=F24, account_type=transition, state, hit, strength, metrics{days_ge_1m, mismatch_days, ratio_range_days, samples}, reason`。

## 边界
- 无余额字段 → `insufficient`；不能把“无余额记录”当成余额0。
- 日交易额是当日毛发生额（进+出），不是净额。
- 日终余额按当日最后交易后余额或结转余额；无交易日不单独制造“高交易额日”。
- 余额为0、小于1‰也属于“留不住”，本版按≤4‰命中；原表“1‰-4‰”区间天数另报。
- 1‰-4‰是经验区间，不是法律标准；需结合账户用途、行业与正常经营留底。
- 与 F16 的区别：F16 看单次快进快出后的点余额；F24 看每日交易规模与日终余额的整体错配。

## 关联战法
`tactic-turnover-rate`（周转率）、`tactic-fast-in-out` 可补充；本特征强调日终余额/日交易额比例。
