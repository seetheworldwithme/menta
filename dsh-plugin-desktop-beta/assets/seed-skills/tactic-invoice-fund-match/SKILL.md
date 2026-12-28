---
name: tactic-invoice-fund-match
description: "票款匹配偏差识别（需税务数据）"
---

# tactic-invoice-fund-match 票款匹配

## 识别逻辑
偏差率 = 对手维度 |发票额−收款额| / max(发票额,收款额)；指标 = 高偏差对手占比。

## 默认阈值
0.25（attention 0.175 / abnormal 0.25 / critical 0.375）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 说明
需税务数据。
