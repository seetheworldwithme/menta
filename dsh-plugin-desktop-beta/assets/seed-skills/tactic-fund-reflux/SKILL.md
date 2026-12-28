---
name: tactic-fund-reflux
description: "双向资金回流强度识别"
---

# tactic-fund-reflux 双向回流强度

## 识别逻辑
回流强度 = 双向对手回流金额合计 / 全部|金额|合计。

## 默认阈值
0.15（attention 0.105 / abnormal 0.15 / critical 0.225）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
