---
name: tactic-reciprocal-transfer
description: "双向对敲识别（双向往来对手占比）"
---

# tactic-reciprocal-transfer 双向对敲

## 识别逻辑
占比 = 双向往来对手数 / 有对手信息的对手总数。

## 默认阈值
0.2（attention 0.14 / abnormal 0.2 / critical 0.3）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
