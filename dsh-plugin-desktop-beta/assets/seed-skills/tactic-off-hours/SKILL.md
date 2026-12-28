---
name: tactic-off-hours
description: "非工作时间交易占比异常识别；地下钱庄、网络赌博"
---

# tactic-off-hours 非工作时间交易

## 识别逻辑
非工作时段（夜间、周末）交易占比异常。

## 默认阈值
0.2（attention 0.15 / abnormal 0.2 / critical 0.35）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 适用案由
地下钱庄、网络赌博。
