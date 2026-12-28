---
name: fund-feature-f04-counterparty-count
description: "资金特征F04交易对手众多：不同对手账号≥10个；核心/收款/付款账户赋分"
---

# F04 交易对手众多

## 识别逻辑
账户交易对手账号数量达到“众多”门槛。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | ≥ 10个 | 8 |
| 收款 receiving | ≥ 10个 | 15 |
| 付款 paying | ≥ 10个 | 15 |

## 计算
1. 取 `counterparty_id` 非空、且不等于本方账号的记录。
2. 统计去重后的对手账号数 `counterparty_count`；进、出方向都计入。
3. 按类型分别判定：`counterparty_count >= 10` → hit。
4. 现金/ATM/自存自取无对手账号，不计入。
5. 命中 `strength=1`，未命中 `strength=0`；对手数写入 `metrics`。

## 输出
每个适用类型一行：`account_id, feature_code=F04, account_type, state, hit, strength, metrics{counterparty_count, threshold}, reason`。

## 边界
- `counterparty_id` 缺失，或只有对手户名没有账号 → `insufficient`，不得用户名数量替代账号数量。
- 同名不同号、同号不同名按账号去重。
- 自环（本方=对手）剔除。
- 10个是原表核心账户阈值；收款/付款复用同一对手数门槛，权重由赋分表控制。

## 关联战法
`tactic-counterparty-concentration` 看 TOP5 对手金额占比，方向不同；本特征看对手数量。
