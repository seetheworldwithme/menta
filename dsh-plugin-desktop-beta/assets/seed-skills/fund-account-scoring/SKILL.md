---
name: fund-account-scoring
description: "资金账户五类赋分：读取24项特征长表，按核心/收款/付款/过渡/客户权重计算0-100分，输出主类型、角色标签、证据覆盖度与命中原因；与 fund-feature-catalog 配套"
---

# fund-account-scoring 资金账户赋分

## 触发条件
- when：已有账户特征结果，需要按“核心/收款/付款/过渡/客户”五类账户赋分、排序、给主类型；或需要核对某类账户为什么得分高。
- notWhen：还没提取特征时先走 `fund-feature-catalog` 及对应 `fund-feature-fNN-*`。

## 输入

### 必需：特征结果长表
字段：
`account_id, feature_code, account_type, state, hit, strength, metrics, reason`

- `account_type` ∈ `core | receiving | paying | transition | customer`
- `state` ∈ `hit | miss | insufficient`
- `hit`：布尔；`state=hit` 时为 true
- `strength`：0-1；默认 hit=1、miss=0；赋分时只对 `hit` 使用，连续强度必须在版本中统一约定
- 一项特征可对多个类型分别输出（如 F01 对 core、transition 各一行）
- 未输出的“账户 × 特征 × 类型”组合，按 `insufficient` 处理；不得按 0 分命中处理

### 辅助：账户关系表
用于客户账户准入：
`account_id, counterparty_id, counterparty_type(known_core/known_transition/other)`

- 客户账户必须是已知核心/过渡账户的交易对手。
- 未提供关系、或核心/过渡尚未认定时：客户得分可以计算，但只能标“候选客户”，不得直接作为主类型。

## 权重矩阵（v0.1，正权重每类合计100）

| 特征 | 核心 core | 收款 receiving | 付款 paying | 过渡 transition | 客户 customer |
|---|---:|---:|---:|---:|---:|
| F01 交易金额巨大 | 18 | 0 | 0 | 13 | 0 |
| F02 交易金额规律 | 8 | 0 | 0 | 0 | 0 |
| F03 账户交易频繁 | 10 | 0 | 0 | 9 | 0 |
| F04 交易对手众多 | 8 | 15 | 15 | 0 | 0 |
| F05 测试账户识别 | 3 | 0 | 0 | 5 | 0 |
| F06 交易时间集中 | 6 | 0 | 0 | 0 | 0 |
| F07 沉淀周期账户 | 16 | 0 | 0 | 0 | 0 |
| F08 存在双向交易 | 8 | 0 | 0 | 0 | 0 |
| F09 生活轨迹痕迹 | 4 | 0 | 0 | **-8** | 0 |
| F10 休眠账户识别 | 3 | 0 | 0 | 4 | 0 |
| F11 账户活跃度低 | 4 | 0 | 0 | 0 | 0 |
| F12 分散进集中出 | 0 | 70 | 0 | 0 | 0 |
| F13 集中进分散出 | 0 | 0 | 70 | 0 | 0 |
| F14 即进即出次数 | 0 | 0 | 0 | 20 | 0 |
| F15 周期交易特征 | 0 | 0 | 0 | 10 | 0 |
| F16 账户余额较小 | 0 | 0 | 0 | 11 | 0 |
| F17 换汇交易特征 | 0 | 0 | 0 | 10 | 0 |
| F18 交易金额较大 | 0 | 0 | 0 | 0 | 40 |
| F19 交易笔数较多 | 0 | 0 | 0 | 0 | 25 |
| F20 交易对手较多 | 0 | 0 | 0 | 0 | 35 |
| F21 交易对手覆盖面广且分散 | 4 | 15 | 15 | 3 | 0 |
| F22 非正常时段交易 | 4 | 0 | 0 | 4 | 0 |
| F23 休眠后激活 | 4 | 0 | 0 | 5 | 0 |
| F24 余额与交易规模错配 | 0 | 0 | 0 | 6 | 0 |

- 正权重合计：核心100、收款100、付款100、过渡100、客户100。
- F09 对过渡账户是**负权重**：命中生活轨迹时倒扣8分，不占正权重分母。
- 权重以同目录 `scoring.json` 为准；修改权重后必须保留旧版本复算。

## 计算公式

对账户 a、类型 T：

```
raw_T(a) = Σ [ state=hit 的 (i,T) ] w_iT × strength_iT
score_T(a) = clip(raw_T(a), 0, 100)
```

- 负权重同样按 `w × strength` 加入，再截断到 0。
- `state=miss` 或 `insufficient` 不加分、不扣分（负权重只在 hit 时扣）。
- 不要按“已评价特征的权重”把分数放大到100；缺失就是覆盖不足，分数不能虚增。

### 证据覆盖度

```
coverage_T(a) = Σ [ 正权重 w>0 且 state∈{hit,miss} ] w  /  100
```

- 覆盖率只统计正权重；负权重单独记录 `negative_unavailable`。
- 覆盖度等级：`high ≥ 0.85`；`medium 0.70-0.849`；`low < 0.70`。
- `coverage < 0.70` 时不得给正式标签，只能给“待补证”。
- **负权重特征必须已评价**：过渡账户的 F09 若为 `insufficient`，则 `negative_unavailable` 非空，过渡类型不得给正式标签（`label_allowed=false`），主类型规则也跳过它。否则“无生活消费”这一关键判别会被缺失数据伪装成满分。

### 分级

| 分数 | level | 含义 |
|---:|---|---|
| ≥ 85 | critical | 高度符合 |
| 60-84.99 | abnormal | 符合 |
| 45-59.99 | attention | 关注 |
| < 45 | normal | 不符合 |

- `level` 是模型匹配等级，不是“有罪/无罪概率”。
- 收款/付款是流向型结构标签，其等级只表示结构显著度，不单独用于定性。

## 分类规则

### 1. 角色标签 role_tags
- 某类型 `score ≥ 60` 且 `coverage ≥ 0.70` 且 `negative_unavailable` 为空 且准入通过 → 加入 role_tags。
- 客户账户：`customer_eligible=true` 才可进入；`customer_eligibility=unknown` 时只标“候选客户”。
- 允许一个账户同时具备核心、收款、过渡等多个标签；不得强行互斥。

### 2. 主类型 primary_type（默认层级规则）
按以下顺序取第一组满足条件的类型：

1. **核心 / 过渡**：若任一 ≥60、覆盖达标且无负权重未评价，取两者高分；若两者都在60以上且差值 <10，标“核心/过渡混合”。
2. **收款 / 付款**：若核心/过渡均不足，任一 ≥60 且覆盖达标，取两者高分；若两者都达标且差值 <10，标“收付混合”。
3. **客户账户**：以上均不足，且 `customer_eligible=true`、客户分 ≥60、覆盖达标 → 客户账户。
4. 其他 → 未分类；客户分达标但关系未知 → 未分类（候选客户）。

> 说明：核心/过渡是结构性角色，收款/付款是流向型角色，客户是关系型角色。因此即使收款分更高，只要核心/过渡分达标，主类型仍先给核心/过渡；收款/付款继续作为 role_tags 保留。

### 3. 模式标签 mode_tags（独立输出，不受主类型影响）
- F12 命中 → 收款型
- F13 命中 → 付款型
- F14 命中 → 过账型
- F09 对过渡账户命中 → 生活混同（过渡分倒扣）

## 输出表建议

按账户一行：

| 字段 | 说明 |
|---|---|
| account_id / account_name | 账户 |
| core_score, receiving_score, paying_score, transition_score, customer_score | 五类0-100分 |
| primary_type | 核心/过渡/收款/付款/客户/混合/未分类 |
| role_tags | 达标角色，分号分隔 |
| mode_tags | 收款型/付款型/过账型/生活混同 |
| level | 主类型等级，或各类型等级取最高 |
| coverage | `core=0.92; transition=0.85; ...` |
| negative_unavailable | 负权重特征中未评价的项，如 `transition:F09` |
| missing_features | 影响分数的 insufficient 特征 |
| top_contributors | 每类前3个加分贡献 `F01:+18` |
| customer_eligibility | true / false / unknown |
| model_version | v0.1 |

并保留逐特征长表，供复核。

## 调整与复核
1. 先检查字段完整度与去重；没有对手段、地区、余额、汇率时，对应特征应为 `insufficient`。
2. 再核对每个命中特征的时间窗、金额口径（毛发生额）、方向。
3. 最后检查主类型与 role_tags 是否冲突；例如客户账户应能回指已知核心/过渡对手。
4. 调整权重时：改 `scoring.json` → 重算 → 对比旧版 → 在报告中注明变更。
5. 本技能只做赋分，不替代 `anti-money`/`fund-analysis` 的报告模板与法律定性。
