---
name: case-data-query
description: "办案人员当前案件安全查询与协查数据检索（只读、带 case_id）"
---

# case-data-query 案件数据查询

## 触发条件
面向办案人员的当前案件安全查询、协查数据检索。

## 输入
自然语言查询需求；数据源为案件关联数据（银行流水、税务发票、案件关联）。

## 流程
1. 先说明查询目的、案件范围、时间范围、主体、预计返回量
2. 先 COUNT/分组摘要，再取明细（避免 SELECT *）
3. 明细用稳定排序 + 分页（LIMIT 500，游标优先，避免深 OFFSET）
4. 返回 SQL、数据源、过滤条件、实际行数、截断标志、耗时、证据范围

## 规则
只读 SELECT；必须带 case_id；结果默认分页≤500行；海量数据走 analysis job（异步）。

## 输出
查询结果 + 审计日志（case_id、SQL 摘要、数据源、时间范围、行数、截断标志）。

## 边界
正式结论交给 fund-analysis/tax-fraud-analysis/hyai-case-review；不得绕过案件权限直接访问数据库。
