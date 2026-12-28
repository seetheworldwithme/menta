---
name: tactic-jq-time-logic
description: "出警时序逻辑质量规则（A4）"
---

# tactic-jq-time-logic 时序逻辑

## 识别逻辑
出警/到场/处置完毕时序逻辑（A4）；逻辑颠倒或缺失则记异常。

## 默认阈值
0.03（attention 0.03 / abnormal 0.10 / critical 0.25）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
