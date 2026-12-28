---
name: tactic-layer-transfer
description: "72小时过账识别（权威）；支出后自不同对手收相近金额"
---

# tactic-layer-transfer 72h 过账【权威】

## 识别逻辑
占比 = 72小时内金额匹配过账事件数 / 支出笔数（支出后自不同对手收相近金额）。

## 默认阈值
0.08（attention 0.056 / abnormal 0.08 / critical 0.12）

## 分级规则（通用）
- attention：关注（低于默认阈值一级）
- abnormal：异常（=默认阈值）
- critical：高度异常（高于默认阈值一级）
- 指标为 0~1 的比率/强度值。

## legacyTacticId
layer_transfer
