---
name: fund-feature-f08-bidirectional
description: "资金特征F08存在双向交易：账户既有进账又有出账且笔数较大（进/出各≥10笔）；核心账户赋分"
---

# F08 存在双向交易

## 识别逻辑
账户既存在进账又存在出账，且进出账笔数较大。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 进账 ≥ 10笔 且 出账 ≥ 10笔 | 8 |

## 计算
1. 按 `direction` 拆分：`in_count`、`out_count`。
2. “笔数较大”默认取每方向 ≥10笔（可调）。
3. `in_count >= 10 AND out_count >= 10` → hit；否则 miss。
4. 命中 `strength=1`，未命中 `strength=0`；进出笔数与金额写入 `metrics`。

## 输出
`account_id, feature_code=F08, account_type=core, state, hit, strength, metrics{in_count, out_count, in_amount, out_amount}, reason`。

## 边界
- `direction` 缺失或无法统一借贷口径 → `insufficient`，不得把全部交易当进或出。
- 本特征只要求“双向且笔数较大”，不要求金额相等、对手相同或时间接近；对敲/回流另见 `tactic-reciprocal-transfer`、`tactic-fund-reflux`。
- 自环/内部划转是否计入需在分析前确认，默认计入总量但单独标注。
- 笔数阈值10为默认值，不是原表明确数值。

## 关联战法
`tactic-reciprocal-transfer`（双向往来对手占比）、`tactic-fund-reflux`（回流强度）可补充方向关系，但不等同于本特征。
