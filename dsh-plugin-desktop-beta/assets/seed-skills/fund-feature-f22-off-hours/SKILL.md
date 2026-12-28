---
name: fund-feature-f22-off-hours
description: "资金特征F22非正常时段交易：22:00-08:00或周末交易笔数占比≥30%；核心/过渡账户赋分"
---

# F22 非正常时段交易

## 识别逻辑
高频交易多发生于凌晨、节假日等银行非营业时间，呈现自动化或轮班操作特征。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 非正常时段笔数占比 ≥ 30% | 4 |
| 过渡 transition | 同左 | 4 |

## 计算
1. 正常时段默认：工作日 08:00-22:00；非正常时段 = 22:00-次日08:00 + 周末；若 `is_holiday` 可用，再加节假日。
2. 计算非正常时段交易笔数 / 全部交易笔数 `off_hours_share`。
3. `off_hours_share >= 0.30` → hit；否则 miss。
4. 同时计算金额占比写入 `metrics` 供复核；本版以笔数占比为准。
5. 命中 `strength=1`，未命中 `strength=0`。

## 输出
`account_id, feature_code=F22, account_type, state, hit, strength, metrics{off_hours_share, off_hours_amount_share, holiday_coverage}, reason`。

## 边界
- 时间字段缺失 → `insufficient`。
- 无节假日日历：只按工作日/周末口径，并在 `reason` 标注“节假日未覆盖”。
- 22:00-08:00 跨午夜，按交易时间所属自然日判断即可。
- 与 F06 的区别：F06 限定三个时段且要求占比≥75%；F22 覆盖夜间+周末，门槛更低。
- 不得把“交易机器时间戳异常”当正常时区；先确认时区与时间格式。
- 该特征受账户正常作息影响（如夜班、跨境业务），只能作为概率性证据。

## 关联战法
`tactic-off-hours` 是非工作时间占比模型，可作快速扫描；本特征口径与权重见赋分表。
