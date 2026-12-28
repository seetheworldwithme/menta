---
name: tactic-test-probe
description: "大额转账前小额探路识别（如1元试探）；洗钱跑分、非法放贷过渡户"
---

# tactic-test-probe 大额前小额探路

## 识别逻辑
大额转账前用极小金额（如 1 元）试探账户是否冻结。

## 默认阈值
0.05（attention 0.03 / abnormal 0.05 / critical 0.1）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 参数
- probe_max：10 元

## 适用案由
洗钱跑分、非法放贷过渡户。
