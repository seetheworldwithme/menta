---
name: tactic-level-transfer
description: "层级过账识别（多层跳转增强包，默认仍用 layer）"
---

# tactic-level-transfer 层级过账

## 识别逻辑
短期内支出后自不同对手收相近金额（疑似多层跳转）；v1 查 72h 单跳过账。

## 默认阈值
0.08（attention 0.05 / abnormal 0.08 / critical 0.15）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 参数
- match_tolerance：金额匹配容差 ±5%

## 说明
与 layer 同主题增强包，默认仍用 layer。
