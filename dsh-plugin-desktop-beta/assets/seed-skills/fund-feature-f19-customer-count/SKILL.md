---
name: fund-feature-f19-customer-count
description: "资金特征F19交易笔数较多：客户账户交易总笔数≥3笔；客户账户赋分"
---

# F19 交易笔数较多

## 识别逻辑
客户账户交易总笔数达到最低笔数门槛。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 客户 customer | 交易总笔数 ≥ 3笔 | 25 |

## 计算
1. 按案例隔离、去重；统计 `txn_count`（进+出合计）。
2. `txn_count >= 3` → hit；否则 miss。
3. 命中 `strength=1`，未命中 `strength=0`；笔数写入 `metrics`。
4. 客户关系准入由 `fund-account-scoring` 的 `customer_eligible` 控制。

## 输出
`account_id, feature_code=F19, account_type=customer, state, hit, strength, metrics{txn_count, threshold}, reason`。

## 边界
- 账户/时间字段缺失 → `insufficient`。
- 重复文件先去重，避免一笔交易算多笔。
- 该阈值很低，只说明“客户账户有基本交易”，不能单独作为异常依据；要与 F18、F20 组合。
- 核心账户的交易笔数阈值见 F03，不使用本特征。

## 关联战法
现有 `tactic-*` 无完全对应；可与 `tactic-small-frequent` 组合看客户活跃度。
