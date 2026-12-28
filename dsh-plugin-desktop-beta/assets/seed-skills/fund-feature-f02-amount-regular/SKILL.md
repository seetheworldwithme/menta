---
name: fund-feature-f02-amount-regular
description: "资金特征F02交易金额规律：金额为10万元或10万元整数倍且命中≥20笔；核心账户赋分"
---

# F02 交易金额规律

## 识别逻辑
交易金额中出现“10万元或10万元的整数倍”，且出现次数较多（≥20笔）。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 命中笔数 ≥ 20 | 8 |

## 计算
1. 对每笔交易取绝对值金额，判断是否为 100,000 元的整数倍：`ABS(amount % 100000) < 0.01`（或按分取整后取模）。
2. 统计命中笔数 `regular_count`，并计算占全部交易笔数比例。
3. `regular_count >= 20` → hit；否则 miss。
4. 进账、出账均计入；零金额剔除。
5. 命中 `strength=1`，未命中 `strength=0`；计数与占比写入 `metrics`。

## 输出
`account_id, feature_code=F02, account_type=core, state, hit, strength, metrics{regular_count, total_count, share}, reason`。

## 边界
- 金额字段缺失 → `insufficient`。
- 允许银行手工调整的零头容差，但必须在 `reason` 中注明容差口径。
- 该特征只看“金额形态”，不等于整额交易占比（后者见 `tactic-round-amount`）。
- 20笔是原表默认门槛；案件需要时可调，但需保留参数值。

## 关联战法
`tactic-round-amount` 是整额/万元整数倍“占比异常”，本特征是10万元整数倍且≥20笔，口径更窄。
