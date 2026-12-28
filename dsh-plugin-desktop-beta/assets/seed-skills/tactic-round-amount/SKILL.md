---
name: tactic-round-amount
description: "整额/万元整数倍交易占比异常；地下钱庄、虚开、结构化拆分"
---

# tactic-round-amount 整额/整数交易

## 识别逻辑
万元整数倍整额交易占比异常。

## 默认阈值
0.3（attention 0.2 / abnormal 0.3 / critical 0.45）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 适用案由
地下钱庄、虚开、结构化拆分规避。
