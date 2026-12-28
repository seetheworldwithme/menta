---
name: tactic-cash-ratio
description: "现金交易占比异常识别"
---

# tactic-cash-ratio 现金交易占比

## 识别逻辑
现金渠道/摘要含「现金」的交易占比异常。

## 默认阈值
0.5

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
