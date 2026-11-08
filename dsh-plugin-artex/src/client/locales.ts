export const zh = {
  title: '探索工作台', newTask: '新建任务', back: '全部任务', refresh: '刷新',
  name: '任务名称', description: '任务描述', goals: '目标', cwd: '工作目录（绝对路径）', scope: '允许访问的源（每行一个）',
  create: '创建任务', close: '关闭', start: '开始 / 恢复', pause: '暂停', cancel: '取消任务', confirmCancel: '确认取消',
  graph: '探索图', findings: '发现', assets: '资产', evidence: '证据', questions: '旁路问答', report: '报告', overview: '任务概览',
  empty: '暂无任务。新建任务后可开始探索。', noItems: '暂无数据', loading: '正在加载…', search: '搜索任务',
  hint: '添加提示', goal: '添加目标', add: '添加', text: '内容', request: '提交',
  compact: '摘要冷节点', coverage: '查看覆盖度', retest: '创建复测', download: '下载', upload: '上传证据',
  assetUrl: '资产 URL', assetTitle: '资产说明', addAsset: '添加资产', question: '基于当前快照提问',
  snapshot: '快照版本', revision: '版本', round: '规划轮次', intents: '意图', status: '状态', actions: '操作',
  openSession: '打开会话',
  saveReport: '保存报告', exportReport: '导出报告', scopeSave: '保存范围并暂停任务',
  approvalNote: '网络操作通过 DSH 原生审批。待审批操作可在对应 Worker 会话中处理。',
  scopeNote: '源包含协议、主机和端口，不包含路径。修改范围会先停止当前执行。',
  onePerLine: '每行一项', nodeDetail: '节点详情', session: '会话 ID', source: '来源',
  kind_goal: '目标', kind_intent: '意图', kind_fact: '事实', kind_finding: '发现', kind_hint: '提示', kind_digest: '摘要',
  status_running: '运行中', status_paused: '已暂停', status_completed: '已完成', status_cancelled: '已取消', status_failed: '失败',
  state_open: '待执行', state_running: '运行中', state_paused: '已暂停', state_done: '已执行', state_blocked: '受阻',
  state_exhausted: '预算耗尽', state_cancelled: '已取消', state_met: '已达成', state_abandoned: '已放弃',
  state_confirmed: '已记录', state_dismissed: '已排除', state_active: '有效', state_superseded: '已替代',
  question_running: '回答中', question_done: '已回答', question_failed: '失败', question_interrupted: '已中断',
}
export type Key = keyof typeof zh
export const en: Record<Key, string> = {
  openSession: 'Open session',
  title: 'Exploration workbench', newTask: 'New task', back: 'All tasks', refresh: 'Refresh', name: 'Task name', description: 'Description', goals: 'Goals', cwd: 'Absolute working directory', scope: 'Allowed origins (one per line)', create: 'Create task', close: 'Close', start: 'Start / resume', pause: 'Pause', cancel: 'Cancel task', confirmCancel: 'Confirm cancellation', graph: 'Exploration graph', findings: 'Findings', assets: 'Assets', evidence: 'Evidence', questions: 'Side questions', report: 'Report', overview: 'Overview', empty: 'No tasks yet. Create a task to start exploring.', noItems: 'No data', loading: 'Loading…', search: 'Search tasks', hint: 'Add hint', goal: 'Add goal', add: 'Add', text: 'Content', request: 'Submit', compact: 'Summarize cold nodes', coverage: 'View coverage', retest: 'Create retest', download: 'Download', upload: 'Upload evidence', assetUrl: 'Asset URL', assetTitle: 'Asset description', addAsset: 'Add asset', question: 'Ask from the current snapshot', snapshot: 'Snapshot revision', revision: 'Revision', round: 'Planner rounds', intents: 'Intents', status: 'Status', actions: 'Actions', saveReport: 'Save report', exportReport: 'Export report', scopeSave: 'Save scope and pause task', approvalNote: 'Network operations use native DSH approval. Open the corresponding Worker session to review a pending request.', scopeNote: 'Origins include scheme, hostname, and port, without a path. Editing scope first stops active work.', onePerLine: 'One per line', nodeDetail: 'Node details', session: 'Session ID', source: 'Source', kind_goal: 'Goal', kind_intent: 'Intent', kind_fact: 'Fact', kind_finding: 'Finding', kind_hint: 'Hint', kind_digest: 'Digest', status_running: 'Running', status_paused: 'Paused', status_completed: 'Completed', status_cancelled: 'Cancelled', status_failed: 'Failed', state_open: 'Open', state_running: 'Running', state_paused: 'Paused', state_done: 'Executed', state_blocked: 'Blocked', state_exhausted: 'Budget exhausted', state_cancelled: 'Cancelled', state_met: 'Met', state_abandoned: 'Abandoned', state_confirmed: 'Recorded', state_dismissed: 'Dismissed', state_active: 'Active', state_superseded: 'Superseded', question_running: 'Answering', question_done: 'Answered', question_failed: 'Failed', question_interrupted: 'Interrupted',
}
