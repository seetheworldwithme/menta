---
name: tactic-turnover-rate
description: "周转率异常识别（周转倍数/100）"
---

# tactic-turnover-rate 周转率异常

## 识别逻辑
周转倍数 = 全部|金额|合计 / 平均账户余额；指标 = min(周转倍数/100, 1)。

## 默认阈值
0.3（attention 0.21 / abnormal 0.3 / critical 0.45）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
