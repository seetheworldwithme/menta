---
name: fund-feature-f14-fast-in-out
description: "资金特征F14即进即出：单笔≥20万元、入账2小时内转出、金额比0.9-1.1，配对≥2次；过渡账户赋分"
---

# F14 即进即出次数

## 识别逻辑
资金到账后很快转出：等额/近额进出，单笔 ≥20万元，入账后2小时内转出，进出金额比例在0.9-1.1之间；统计配对数。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 过渡 transition | 配对数 ≥ 2 | 20 |

## 计算
1. 分别取 `direction=in` 与 `direction=out`、金额 ≥200000 的交易，按时间排序。
2. 对每笔入账，寻找其后 2 小时内、尚未被匹配的出账；要求 `0.9 <= out_amount/in_amount <= 1.1`。多候选时取时间最接近的一笔；一对一匹配，不得一笔出账重复配对。
3. 统计 `pair_count`、每对的时间差、金额比。
4. `pair_count >= 2` → hit；否则 miss。
5. 命中 `strength=1`，未命中 `strength=0`；配对数、代表链路写入 `metrics`。
6. 原表“单笔进躲逸出”表述存疑，本技能按“单笔进、单笔出、金额等额/近额”的可执行口径实现，不改变 0.9-1.1 比例。

## 输出
`account_id, feature_code=F14, account_type=transition, state, hit, strength, metrics{pair_count, examples, min_delay_minutes, max_delay_minutes}, reason`。

## 边界
- 方向或时间缺失 → `insufficient`。
- 没有入账对手/出账对手信息也可算金额与时间配对，但无法证明同一资金来源，报告中应标注。
- “2小时”按自然时间差，允许同日/跨日。
- 仅1次配对 → miss（原表要求“多次”）；可另作关注项。
- 本特征是逐笔配对，不是同日总进/总出比较；批量资金池混同可能漏配对，需配合 F12/F13、`tactic-layer-transfer`。
- 金额门槛按每笔出、入均≥20万元执行；若业务要求仅入账或仅出账达标，需改参数。

## 关联战法
`tactic-fast-in-out`（同日大额快进快出）、`tactic-layer-transfer`（72小时过账）可作补充；F14更严格（2小时、单笔配对）。
