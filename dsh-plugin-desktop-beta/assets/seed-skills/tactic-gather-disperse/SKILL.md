---
name: tactic-gather-disperse
description: "归集/分散模式强度识别"
---

# tactic-gather-disperse 归集/分散

## 识别逻辑
模式强度 = max(进项对手数/出项对手数, 出项对手数/进项对手数) 归一化。

## 默认阈值
0.55（attention 0.385 / abnormal 0.55 / critical 0.825）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
