import type { TurnEndReason } from '@deepseek-ai/dsh-session'

function errorText(error: unknown, depth = 0): string {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const value = error as { message?: unknown; code?: unknown; status?: unknown; cause?: unknown }
    const parts = [value.message, value.code, value.status].filter(item => typeof item === 'string' || typeof item === 'number').map(String)
    if (value.cause && depth < 3) parts.push(errorText(value.cause, depth + 1))
    if (parts.length) return parts.join(' · ')
  }
  return String(error)
}

/** Preserve provider diagnostics while explaining the failure and the next action. Also reads old stored errors. */
export function executionError(error: unknown): string {
  if (error instanceof Error && error.name === 'MentaError' && /[\u3400-\u9fff]/u.test(error.message)) return error.message
  const raw = errorText(error).slice(0, 4000)
  // Already explained by this plugin; do not wrap again as it travels through the runner.
  if (/[\u3400-\u9fff]/u.test(raw)) return raw
  let help: string
  if (/Planner round budget exhausted|PLANNING_BUDGET/iu.test(raw)) help = '任务曾达到旧版的规划轮次上限。新版已取消该限制，点击“重试”可继续探索。'
  else if (/No runnable exploration direction|NO_DIRECTION/iu.test(raw)) help = '当前没有可执行的探索方向，目标尚未全部完成。请查看受阻方向的原因，补充凭据、前置条件或任务提示后重试。'
  else if (/Interrupted by Host restart/iu.test(raw)) help = '应用重启中断了任务。已有结果已保留，点击“开始探索”可继续。'
  else if (/Agent step budget exhausted|AGENT_STEP_BUDGET/iu.test(raw)) help = '本次 Agent 会话达到执行步数上限。请查看会话是否反复调用工具，补充更明确的任务提示后重试。'
  else if (/insufficient.quota|quota.exceeded|insufficient.balance|billing|\b402\b/iu.test(raw)) help = '模型服务的额度或余额不足。请检查模型服务账户的额度、余额及计费状态后重试。'
  else if (/unauthenticated|unauthorized|authentication|invalid.api.key|no.api.key|NO_CREDENTIALS|\bAUTH\b|\b401\b/iu.test(raw)) help = '模型服务认证失败。请检查所选模型的 API 密钥和服务地址后重试。'
  else if (/NO_ADAPTER|MODEL_NOT_FOUND|unknown.model|model.not.found/iu.test(raw)) help = '所选模型或模型服务未能加载。请检查模型配置，或切换可用的模型后重试。'
  else if (/permission.denied|forbidden|\b403\b/iu.test(raw)) help = '请求被拒绝，当前账户可能没有所需权限。请检查模型、工具或目标服务的访问权限。'
  else if (/rate.limit|too.many.requests|\b429\b/iu.test(raw)) help = '模型服务请求过于频繁。请稍后重试，或降低并发、切换可用模型。'
  else if (/context.length|context.window|too.many.tokens|maximum.context|IMAGE_OFFLOAD_REQUIRED/iu.test(raw)) help = '本次模型请求的上下文过长。请压缩冷节点、缩小任务范围或选择支持更长上下文的模型后重试。'
  else if (/timeout|timed.out|TimeoutError/iu.test(raw)) help = '本次执行等待超时。请检查网络和模型服务是否可用，查看会话中的最后一步后重试。'
  else if (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|network|socket|connection/iu.test(raw)) help = '连接服务失败。请检查网络、代理、模型服务地址以及目标服务是否可访问后重试。'
  else if (/\b50[0234]\b|service.unavailable|server.error|overloaded/iu.test(raw)) help = '服务暂时不可用。请稍后重试，或切换可用的模型服务。'
  else if (/TOOL_ACTIVATION_FAILED/iu.test(raw)) help = '执行工具未能启用。请检查工具插件是否已安装、启用，以及所需环境和权限是否齐备。'
  else if (/Menta Agent ended with error/iu.test(raw)) help = 'Agent 执行失败。旧版提示未包含具体原因，请打开任务会话查看最后一条错误；重试后新版会直接显示详细原因。'
  else help = '本次执行未能完成。请打开任务会话查看最后一步，处理下方错误后重试。'
  return `${help}\n原始错误：${raw}`
}

export function agentFailure(reason: TurnEndReason, role: string, sessionId: string): string {
  const labels: Record<string, string> = { planner: '任务规划', worker: '探索方向执行', question: '任务问答', summary: '探索摘要' }
  let detail: string
  switch (reason.kind) {
    case 'error': detail = executionError(reason.error); break
    case 'blocked': detail = '执行被宿主策略或审批拦截。请检查权限、审批记录及工具是否可用后重试。'; break
    case 'max-tokens': detail = '模型回复达到输出长度上限。请缩小本轮任务，或调整模型的最大输出长度后重试。'; break
    case 'aborted': detail = '本次会话已被停止。请检查停止原因，确认任务条件后重试。'; break
    case 'interrupted': detail = '应用重启或连接中断导致会话未完成，可以重试继续。'; break
    default: detail = `会话未正常完成（${reason.kind}）。请查看任务会话后重试。`
  }
  return `${labels[role] ?? '任务执行'}未完成：${detail}\n会话：${sessionId}`
}
