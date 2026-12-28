---
name: tactic-balance-ratio
description: "收支严重失衡（偏差率）识别，疑似中转/通道账户；地下钱庄、洗钱"
---

# tactic-balance-ratio 收支严重失衡

## 识别逻辑
识别收支严重失衡（偏差率），疑似中转/通道账户。

## 默认阈值
0.05（attention 0.05 / abnormal 0.1 / critical 0.2）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 适用案由
地下钱庄、洗钱。
