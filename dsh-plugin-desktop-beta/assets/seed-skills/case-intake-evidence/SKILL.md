---
name: case-intake-evidence
description: "多源案卷材料与证据的接收、审查、时间线、交叉印证"
---

# case-intake-evidence 案件材料与证据审查

## 触发条件
报案材料、笔录、合同、票据、聊天记录、图片、PDF、音视频等多源案卷的接收与审查。

## 流程
1. 建材料清单（文件名、类型、大小、SHA-256、来源、取得时间、案件、处理状态）
2. 图片/扫描PDF/音频走 document-pipeline/OCR，保留原件
3. 按类型抽取（主体、账号、金额、时间、地点、设备、合同号、行为、陈述）
4. 生成案件时间线（标注 source_records、页码/行号、证据状态）
5. 交叉印证（人员-账户-企业-设备-地址-交易-票据，只建有来源关系）
6. 输出证据缺口、矛盾点、待核查、调取清单

## 输出
reports/case-evidence-index.json + case-timeline.md + case-evidence-review.md

## 边界
四态 `found/not_found/unknown/not_covered`；缺材料不写"未发现"；单文件>50MB或>1万页走后台任务。
