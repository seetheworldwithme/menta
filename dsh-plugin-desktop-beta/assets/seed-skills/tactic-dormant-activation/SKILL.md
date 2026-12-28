---
name: tactic-dormant-activation
description: "休眠后激活识别（≥60天空窗后30天≥20笔）"
---

# tactic-dormant-activation 休眠后激活

## 识别逻辑
命中 = 存在≥60天空窗 且 其后30天内交易≥20笔。

## 默认阈值
0.5（attention 0.35 / abnormal 0.5 / critical 0.75）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。
