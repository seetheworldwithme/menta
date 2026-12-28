---
name: fund-feature-f06-time-concentration
description: "资金特征F06交易时间集中：交易集中在凌晨0-4点、5-8点或晚22-24点某一时段，占比≥75%"
---

# F06 交易时间集中

## 识别逻辑
交易在特定时段高度集中：凌晨5-8点、晚上22-24点、凌晨0-4点，某个时段交易占比 ≥75%。

## 适用类型与权重
| 类型 | 阈值 | 权重 |
|---|---|---:|
| 核心 core | 任一时段占比 ≥ 75% | 6 |

## 计算
1. 取每笔交易时间，划分候选时段：`[00:00,04:00)`、`[05:00,08:00)`、`[22:00,24:00)`。
2. 对全分析窗口，分别计算各时段交易笔数占全部交易笔数的比例。
3. `max_share = max(各时段占比)`；`max_share >= 0.75` → hit；否则 miss。
4. 同时按日计算“该日主时段占比≥75%”的活跃日比例，写入 `metrics` 供复核。
5. 命中 `strength=1`，未命中 `strength=0`；各时段占比写入 `metrics`。

## 输出
`account_id, feature_code=F06, account_type=core, state, hit, strength, metrics{window_shares, max_share, dominant_day_ratio}, reason`。

## 边界
- 时间字段缺失 → `insufficient`。
- 只有极少数交易（如<3笔）时，占比容易失真；应标 `insufficient` 或显著提示样本不足。
- 本特征按全窗口占比实现；原表“每天集中”的逐日版本作为证据字段，不作为额外门槛。
- 非正常时段占比另见 F22，二者可同时命中。

## 关联战法
`tactic-off-hours` 侧重 22:00-08:00 占比；本特征限定三个时段并看集中度。
