---
name: tactic-special-amount
description: "特殊金额/砍头息识别（非整千尾数中大额）；非法放贷、高利贷"
---

# tactic-special-amount 特殊金额/砍头息

## 识别逻辑
非整千尾数中大额（MOD(金额,1000)≠0，如 15600、12400），锁定砍头息分期还款。

## 默认阈值
0.2（attention 0.12 / abnormal 0.2 / critical 0.35）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 参数
- min_amount：5000 元

## 适用案由
非法放贷、高利贷。
