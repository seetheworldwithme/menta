---
name: funds-data-cleaning
description: "资金交易数据清洗、合并、规范化、去重、审计"
---

# funds-data-cleaning 资金数据清洗

## 触发条件
清洗、合并、规范化、去重、修复、审计资金交易数据。

## 输入
银行流水/支付平台/反诈导出的 CSV/XLSX；CASBS 压缩包（ZIP）。

## 流程
```
profile_fund_flows.py（确定性探查，输出 profile.json）
→ 回显确认字段映射（账号/时间/金额/余额/方向/对手/币种）
→ 生成 config.json（config-schema.md）
→ clean_fund_flows.py（全量执行，流式+临时SQLite，支持十万级）
→ audit_fund_flows.py（独立复核）
```

## 默认安全值
- deduplicate_mode=exact_raw（仅完全一致的后续记录标重复）
- tolerance=0
- bookkeeping_mode=transaction_counterparty
- amount_mode=absolute

## 自动处理 vs 仅标记 vs 隔离
- 自动：文本/空值/日期/金额/方向确定性标准化；稳定 source_id；完全一致重复
- 仅标记复核：标准化后相同但原始不同的重复候选、方向冲突、账户映射不确定
- 隔离：金额无法解析等关键事实不可恢复（逻辑状态，不删原始行）

## 输出
transactions_standardized.csv（全量）+ transactions_ready_for_import.csv（仅 active 且无需复核）+ quality_report.json + raw_manifest.csv

## 验收门禁
row_reconciliation.pass=true；input = active + review + duplicate + quarantined；SHA-256/sheet/行数/批次记入 manifest。

## 边界
全程离线，禁 pip/conda/联网；禁止模型逐行清洗完整流水；禁止为满足余额方程修改金额。
