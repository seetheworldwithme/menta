---
name: fund-feature-f16-low-balance
description: "资金特征F16账户余额较小：快进快出后余额<1000元且低余额配对占比≥80%；过渡账户赋分"
---

# F16 账户余额较小

## 识别逻辑
快进快出后基本不留余额：账户当次交易后余额小于1000元。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 过渡 transition | 低余额配对占比 ≥ 80%（配对≥2） | 11 |

## 计算
1. 先按 F14 口径匹配大额、2小时内、金额比0.9-1.1的进出配对。
2. 对每个配对，取**出账交易后的余额** `balance_after_out`。
3. `low_pairs = COUNT(balance_after_out < 1000)`；`low_ratio = low_pairs / pair_count`。
4. `pair_count >= 2 AND low_ratio >= 0.8` → hit；否则 miss。
5. 命中 `strength=1`，未命中 `strength=0`；配对总数、低余额数、比例写入 `metrics`。

## 输出
`account_id, feature_code=F16, account_type=transition, state, hit, strength, metrics{pair_count, low_pairs, low_ratio, sample_balances}, reason`。

## 边界
- 无余额字段 → `insufficient`；不能用“交易后余额为0”默认替代缺失。
- 若配对不足2个 → miss，并说明样本不足；不要用单次低余额直接命中。
- 余额是交易后点值，不是日终值；日终低余额见 F24。
- 本特征与 F14 共用配对，但可独立评估；F14 命中不代表 F16 一定命中。
- “1000元”是原表门槛；多币种需先折算。

## 关联战法
`tactic-fast-in-out` 看快进快出，F16 看快进快出后的留存；可组合。
