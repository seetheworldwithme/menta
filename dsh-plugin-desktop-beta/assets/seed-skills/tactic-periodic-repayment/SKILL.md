---
name: tactic-periodic-repayment
description: "固定周期还款/七日心跳识别；非法放贷、套路贷、高利贷"
---

# tactic-periodic-repayment 固定周期还款/七日心跳

## 识别逻辑
固定金额 + 固定星期的周期还款（受害人每周固定还款）。

## 默认阈值
0.15（attention 0.1 / abnormal 0.15 / critical 0.3）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 参数
- min_amount：5000 元

## 适用案由
非法放贷、套路贷、高利贷。
