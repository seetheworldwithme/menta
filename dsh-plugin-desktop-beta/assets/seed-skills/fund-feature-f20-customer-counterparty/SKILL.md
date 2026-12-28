---
name: fund-feature-f20-customer-counterparty
description: "资金特征F20交易对手较多：客户账户不同对手≥5个；客户账户赋分"
---

# F20 交易对手较多

## 识别逻辑
客户账户交易对手数量达到门槛。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 客户 customer | 不同对手账号 ≥ 5个 | 35 |

## 计算
1. 取 `counterparty_id` 非空、不等于本方账号的记录。
2. 统计去重后的对手账号数 `counterparty_count`；进、出均计入。
3. `counterparty_count >= 5` → hit；否则 miss。
4. 命中 `strength=1`，未命中 `strength=0`；对手数写入 `metrics`。
5. 客户关系准入由 `fund-account-scoring` 控制。

## 输出
`account_id, feature_code=F20, account_type=customer, state, hit, strength, metrics{counterparty_count, threshold}, reason`。

## 边界
- 对手账号字段缺失或仅有户名 → `insufficient`。
- 现金/ATM 无对手账号，不计入。
- 自环剔除。
- 5个是客户账户原表门槛；核心/收款/付款的对手门槛见 F04。
- 该特征说明客户关系广度，不说明对手风险；需结合对手名单与上游线索。

## 关联战法
`tactic-counterparty-concentration` 看集中度而不是数量，可作反向补充。
