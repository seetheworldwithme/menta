---
name: tactic-large-amount
description: "大额交易（单笔≥20万）集中度识别"
---

# tactic-large-amount 大额交易集中度

## 识别逻辑
大额交易（单笔≥20万）笔数占比异常。

## 默认阈值
0.12（attention 0.08 / abnormal 0.12 / critical 0.2）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 参数
- min_large_amount：200000 元
