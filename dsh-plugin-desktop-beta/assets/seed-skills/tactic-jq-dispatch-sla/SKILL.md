---
name: tactic-jq-dispatch-sla
description: "派警时效质量规则（A3，一/二级警情）"
---

# tactic-jq-dispatch-sla 派警时效

## 识别逻辑
一/二级警情首次派警时效（A3）；一级≤1分钟、二级≤2分钟。

## 默认阈值
0.05（attention 0.05 / abnormal 0.15 / critical 0.30）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
