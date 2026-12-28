---
name: tactic-shell-account
description: "工具卡/人头卡识别（无生活消费却有高频进出）；非法放贷、洗钱跑分"
---

# tactic-shell-account 工具卡/人头卡

## 识别逻辑
几乎无生活消费痕迹（外卖/话费/购物），却有高频进出。

## 默认阈值
0.9（attention 0.85 / abnormal 0.9 / critical 0.97）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## 适用案由
非法放贷、洗钱跑分。
