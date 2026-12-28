---
name: fund-feature-f21-counterparty-dispersion
description: "资金特征F21交易对手覆盖面广且分散：对手数≥100且覆盖≥10个省份；核心/收款/付款/过渡账户赋分"
---

# F21 交易对手覆盖面广且分散

## 识别逻辑
交易对手账户数量大，且地理分布横跨多个省份，呈“资金池”混同归集/分散转出的广度特征。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 对手数≥100 且 省份≥10 | 4 |
| 收款 receiving | 同左 | 15 |
| 付款 paying | 同左 | 15 |
| 过渡 transition | 同左 | 3 |

## 计算
1. 统计去重对手账号数 `counterparty_count`（排除空值、自环）。
2. 统计对手 `counterparty_region` 的省级去重数 `province_count`。
3. 默认阈值：`counterparty_count >= 100 AND province_count >= 10` → hit；否则 miss。
4. 命中 `strength=1`，未命中 `strength=0`；对手数、省份数、TOP省份写入 `metrics`。
5. “非关联性”需关系数据；无关系数据时记为 `relationship_not_assessed`，不得假装已验证。

## 输出
`account_id, feature_code=F21, account_type, state, hit, strength, metrics{counterparty_count, province_count, top_provinces, relationship_not_assessed}, reason`。

## 边界
- 对手账号或地区字段缺失 → `insufficient`；尤其是“交易发生地”若只是本方交易地点，不能当对手所在地。
- 对手数不足100时判 miss，无须再判断地区。
- 不能用户名、开户行名称、身份证号段主观推断省份。
- 100个/10省为默认值，属于原表“动辄成百上千、横跨全国多个省份”的操作化；可在参数中调整。
- 本特征不替代对手集中度、共同对手、团伙分析。

## 关联战法
`tactic-counterparty-concentration` 看集中度；`relation-chart`、`case-report-*` 可做关系图与团伙拓线。
