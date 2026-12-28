---
name: fund-feature-f03-frequency
description: "资金特征F03账户交易频繁：核心>300笔、过渡≥100笔；按交易总笔数分类型判定"
---

# F03 账户交易频繁

## 识别逻辑
账户交易总笔数较高；不同账户类型使用不同阈值。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | > 300笔 | 10 |
| 过渡 transition | ≥ 100笔 | 9 |

## 计算
1. 按案例隔离、去重后统计 `txn_count`（进+出合计）。
2. core：`txn_count > 300`；transition：`txn_count >= 100`。
3. 同一账户分别判定，不得把“≥100”的命中直接套到核心。
4. 命中 `strength=1`，未命中 `strength=0`；笔数写入 `metrics`。

## 输出
每个适用类型一行：`account_id, feature_code=F03, account_type, state, hit, strength, metrics{txn_count, threshold}, reason`。

## 边界
- 时间字段/账户字段缺失 → `insufficient`。
- 去重后计数；重复调取的文件不重复计。
- 客户账户的笔数门槛另见 F19，不使用本阈值。
- 本特征只衡量频次，不衡量金额；金额见 F01/F18。

## 关联战法
现有 `tactic-*` 无完全对应；快速扫描可组合 `tactic-small-frequent`、`tactic-fast-in-out`，但口径不同。
