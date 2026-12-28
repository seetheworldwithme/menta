---
name: fund-feature-f11-low-activity
description: "资金特征F11账户活跃度低：活跃跨度<180天且最后一笔交易>10万元；核心账户赋分"
---

# F11 账户活跃度低

## 识别逻辑
账户活跃时间小于半年，且最后一笔大额交易大于10万元。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 活跃跨度 < 180天 且 末笔金额 > 10万元 | 4 |

## 计算
1. `active_span_days = 最后一笔交易日期 - 第一笔交易日期`（自然日）。
2. `last_amount = 最后一笔交易的 ABS(amount)`。
3. `active_span_days < 180 AND last_amount > 100000` → hit；否则 miss。
4. 命中 `strength=1`，未命中 `strength=0`；跨度、末笔金额、首末日期写入 `metrics`。

## 输出
`account_id, feature_code=F11, account_type=core, state, hit, strength, metrics{active_span_days, first_txn_time, last_txn_time, last_amount}, reason`。

## 边界
- 时间或金额缺失 → `insufficient`。
- “活跃时间”按首末交易跨度实现；若需按“有交易的天数”口径，必须改参数并注明，不能混用。
- “最后一笔大额交易”按最后一笔交易金额判断；如业务口径是“最后一笔≥10万的交易”，需另设参数并重算。
- 账户只有1笔交易时跨度为0；若该笔>10万则命中，但应提示样本极少。
- 本特征不是“休眠”，休眠看 F10 的时间间隔。

## 关联战法
现有 `tactic-*` 无完全对应；可与 `tactic-dormant-activation`、`tactic-fast-in-out` 组合看“短活跃期”。
