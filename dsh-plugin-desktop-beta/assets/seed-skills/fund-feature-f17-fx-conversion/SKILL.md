---
name: fund-feature-f17-fx-conversion
description: "资金特征F17换汇交易特征：单笔转出≥20万元且金额接近汇率整数倍、误差0.1%-1%；过渡账户赋分"
---

# F17 换汇交易特征

## 识别逻辑
账户转出金额存在单笔 ≥20万元，且接近汇率（以美元汇率为主）的整数倍，误差在0.1%-1%之间。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 过渡 transition | 单笔转出≥20万元且误差0.1%-1% | 10 |

## 计算
1. 取 `direction=out` 且金额 ≥200000 的交易；优先采用交易日美元兑人民币汇率 `fx_rate`。
2. 对每笔：`q = amount / fx_rate`；`k = round(q)`；`k >= 1`。
3. `err = ABS(q - k) / k`；`0.001 <= err <= 0.01` → 命中一笔。
4. 命中笔数 ≥1 → hit；否则 miss。
5. 命中 `strength=1`，未命中 `strength=0`；笔数、误差样本、汇率来源写入 `metrics`。
6. `err < 0.001`（几乎精确整数倍）单独记 `near_integer_count`，作为辅助证据，不按本特征命中（原表要求0.1%-1%）。

## 输出
`account_id, feature_code=F17, account_type=transition, state, hit, strength, metrics{matched_count, near_integer_count, fx_source, samples}, reason`。

## 边界
- **必须有交易日汇率**；无汇率时 `insufficient`，不得用固定7.0/7.2假装精确判断。若使用常量近似，必须在 `reason` 标明“常量近似、低置信”。
- 汇率口径要统一：美元兑人民币、在岸/离岸、现汇/现钞；原表以美元汇率为主。
- 单笔金额以折算后人民币为准；多币种需先换算。
- 换汇特征不只看金额，还应结合对手、地区、摘要（换汇/结汇/购汇）；本特征仅做金额数学特征。
- 误差在0.1%-1%是“接近整数倍但又不完全整”的区间，避免把正常整额全部吸进来。

## 关联战法
现行 `tactic-*` 无完全对应；`anti-money` 的“金额接近汇率”可作补充。
