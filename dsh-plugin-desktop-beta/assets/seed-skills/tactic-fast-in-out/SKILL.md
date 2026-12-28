---
name: tactic-fast-in-out
description: "同日大额快进快出识别（资金通道/过渡账户）；地下钱庄、洗钱、虚开"
---

# tactic-fast-in-out 同日大额快进快出

## 识别逻辑
同日大额快进快出（资金通道/过渡账户）。

## 默认阈值
0.3（attention 0.2 / abnormal 0.3 / critical 0.5）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 参数
- min_amount：单日大额下限 50000 元

## 适用案由
地下钱庄、洗钱、虚开。
