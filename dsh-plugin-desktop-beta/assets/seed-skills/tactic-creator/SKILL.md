---
name: tactic-creator
description: "新建/定制资金分析战法规则（澄清→起草SQL→校验→用户确认后发布）"
---

# tactic-creator 战法创建器

## 触发条件
「创建战法」「新建战法 Skill」「定制资金分析规则」。

## 流程（必须按序）
1. 需求澄清（对话）：名称/案由/识别逻辑/数据字段/阈值分级
2. 起草 SQL（仅 SELECT，查 txn_detail；可用 query_sql 试跑）
3. tactic_creator__validate → tactic_creator__preview
4. 用户明确说"发布/确认创建"后 tactic_creator__publish
5. 迭代：重新 preview → publish

## 阈值约定（写入生成的 SKILL.md thresholds）
```yaml
thresholds:
  hit_ratio:
    default: 0.30
    levelRules:
      attention: 0.20
      abnormal: 0.30
      critical: 0.50
```

## 边界
未用户确认前禁止 publish；禁止修改内置战法（非 `_user` 目录）；禁止非 SELECT SQL。
