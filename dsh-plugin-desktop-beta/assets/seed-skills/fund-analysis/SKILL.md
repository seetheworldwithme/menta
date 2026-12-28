---
name: fund-analysis
description: "账户画像、九章报告、研判报告、全量资金分析；反洗钱专篇/通道账户改走 anti-money"
---

# fund-analysis 资金分析

## 触发条件
- when：账户画像、九章报告、研判报告、全量资金分析
- notWhen：反洗钱专篇/通道账户（改走 anti-money）

## 输入
银行交易明细（交易明细/流水/bank_transactions/银行）。

## 流程（四阶段编排）
- A 数据探查与交易画像：账户数、收支概况、年度趋势、金额分布、现金占比、地理分布
- B 资金来源去向：TOP10 来源/去向、集中度、双向交易、同名账户
- C 团伙划分：出账 IP/MAC、证件地域、开户行、交易关系 + 关联关系目录全量
- D 可疑点与经营模式：阈值对照、地下钱庄/换汇模式、资金穿透评估

## 执行栈
Excel/CSV → excel__import_file → DuckDB → session_data__describe_schema/query_sql → 读 column-mapping.md → 写 table-mapping.json + CTE → 阶段 A–D SQL → 读 report-template.md（门禁）→ 写 reports/fund-analysis-report.md → word-report-format → .docx

## 可疑指标阈值
| 指标 | 正常 | 异常 | 高度异常 |
|---|---|---|---|
| 收支平衡度 | >20% | <5% | <1% |
| 现金交易占比 | <20% | >50% | >70% |
| 对手集中度(TOP3) | <30% | >40% | >60% |
| 同名账户数 | 0 | ≥2 | ≥5 |
| 整额交易占比 | <15% | >30% | >45% |
| 快进快出天数占比 | <5% | >10% | >20% |

## 经营模式识别
- 地下钱庄/非法换汇：收支平衡 + 高现金 + 快进快出 + 换汇关键词
- 非法资金归集：小进大出 + 整额交易 + 高对手集中度
- 电信诈骗分发：单向大额进 + 快速分散出 + 短活跃期
- 有组织团伙：共享 IP/MAC、同名多户、地域/开户行集中、关联关系多类交叉

## 输出
reports/fund-analysis-report.md（九章）+ .docx + I2 团伙图（.anx）

## 边界
默认零 shell；落盘只用 file__write；转 Word 只走 word-report-format；反洗钱专篇改走 anti-money。
