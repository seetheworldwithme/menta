---
name: tactic-counterparty-concentration
description: "对手集中度识别（TOP5 对手金额占比）"
---

# tactic-counterparty-concentration 对手集中度

## 识别逻辑
集中度 = TOP5 对手|金额|合计 / 全部对手|金额|合计。

## 默认阈值
0.7（attention 0.49 / abnormal 0.7 / critical 1.05）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
