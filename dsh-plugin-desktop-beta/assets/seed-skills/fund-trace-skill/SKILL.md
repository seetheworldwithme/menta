---
name: fund-trace-skill
description: "资金穿透、单笔穿透、BFS 双向追踪；九章画像改走 fund-analysis"
---

# fund-trace-skill 资金穿透

## 触发条件
- when：资金穿透、单笔穿透、BFS
- notWhen：九章画像（改走 fund-analysis）

## 输入
银行交易明细（必须）；起点 = 账号 + 金额（必填）+ 可选时间/对手。

## 流程
```
inspect_fund_mapping（字段画像，只返回表头/类型/样例，不回全量）
→ validate_fund_mapping（锁定映射，返回 mapping_id）
→ trace_fund_tree（提交后台边枚举穿透，返回 task_id）
→ get_fund_trace_job（每3-5秒轮询，直到 completed/needs_confirmation/failed）
→ xmind_from_fund_tree（fund_tree.json → fund_flow.xmind）
→ 读 report-template.md → 写 fund-trace-report.md → word-report-format → .docx
```

## 默认参数（Skill 权威）
| 参数 | 默认 | 说明 |
|---|---|---|
| direction | both | 来源 + 去向 |
| max_depth | 5 | 来源/去向各层数 |
| amount_tolerance_ratio | 0.05 | 提前停浮动比例 |
| observation_days | 3 | 观察窗 |
| commingling_depth | 1 | 仅去向 |
| max_trace_edges | 50000 | 单侧资源预算 |

## 穿透算法要点
双向 BFS，从单笔转账边出发；来源树（从出账卡向进账历史追）+ 去向树（从进账卡向出账追）；金额匹配 + 混同标注；缺对手账号→断链层，不用户名猜卡。

## 输出
reports/fund_tree.json + summary.json + data_layer_audit.json + fund_flow.xmind + fund-trace-report.md + .docx

## 边界
XMind 用于穿透树，I2 用于身份关系网，二者不互换；禁止把完整流水交给模型逐行处理；jump_candidates 不计入正式链路。
