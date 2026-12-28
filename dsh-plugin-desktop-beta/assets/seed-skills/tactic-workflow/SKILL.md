---
name: tactic-workflow
description: "资金战法分析、创建战法、执行战法扫描、汇总战法结果的意图路由编排"
---

# tactic-workflow 战法全流程编排

## 触发条件
资金战法分析、创建战法、执行战法扫描、汇总战法结果。

## 职责（按意图路由）
| 子能力 | 触发场景 |
|---|---|
| tactic-creator | 新建/定制战法规则 |
| tactic-*（@提及）| 上传数据后跑分析 |
| report-aggregate | 战法汇总/扫描结果/分级表 |

## 核心流程
```
路由决策 → 判断意图
  创建 → skill__call('tactic-creator')
  执行战法 → describe_schema → suggest/apply_mapping → 选用战法 → query_sql → save_tactic_run
  战法汇总 → skill__call('report-aggregate') → reports/战法扫描汇总.md
  完整分析 → 先战法+L1，再按本轮路由委派 L2（两份文件并存）
```

## 案由推荐战法
| 案由 | 推荐战法 |
|---|---|
| 地下钱庄/洗钱 | fast-in-out、balance-ratio、cash-ratio、off-hours、layer-transfer、fund-reflux |
| 虚开/逃税 | balance-ratio、counterparty-concentration、round-amount、fund-reflux、invoice-fund-match |
| 非法集资 | keyword-scan、gather-disperse、fund-reflux、small-frequent |
| 72h 过账（轻量）| @tactic-layer-transfer |

## 报告分层
L1=`战法扫描汇总.md`；L2=业务 report-template.md；L3=PPT。

## 边界
禁止大表心算（走 query_sql）；禁止无 session_id 过滤的 SQL；禁止跳过 save_tactic_run；禁止用 report-aggregate 写业务九章报告。
