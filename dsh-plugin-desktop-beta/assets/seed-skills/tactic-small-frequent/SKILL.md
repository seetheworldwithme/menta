---
name: tactic-small-frequent
description: "小额高频试探性交易识别（|amount|<5000 笔数占比）"
---

# tactic-small-frequent 小额高频

## 识别逻辑
小额高频试探性交易（|amount|<5000 笔数占比）。

## 默认阈值
0.35

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
