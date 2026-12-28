---
name: tactic-keyword-scan
description: "可疑关键词扫描（集资、借贷类敏感词命中占比）"
---

# tactic-keyword-scan 可疑关键词

## 识别逻辑
扫描摘要/备注中集资、借贷类敏感词命中占比。

## 默认阈值
0.15

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
