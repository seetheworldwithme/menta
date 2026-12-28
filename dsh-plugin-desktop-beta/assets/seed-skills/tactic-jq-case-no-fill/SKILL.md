---
name: tactic-jq-case-no-fill
description: "警情案件编号回填质量规则（D4）"
---

# tactic-jq-case-no-fill 案件编号回填

## 识别逻辑
案件类警情案件编号回填（D4，10分）；is_case_alarm=是 但 case_no 空则记未回填。

## 默认阈值
0.02（attention 0.02 / abnormal 0.10 / critical 0.20）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
