import { describe, expect, it } from 'vitest'
import { agentFailure, executionError } from '../src/domain/execution-errors.ts'
import { MentaError } from '../src/domain/model.ts'

describe('actionable exploration failures', () => {
  it.each([
    ['Planner round budget exhausted', '新版已取消'],
    ['No runnable exploration direction', '补充凭据'],
    ['Agent step budget exhausted', '执行步数上限'],
    ['Invalid API key (401)', '认证失败'],
    ['NO_ADAPTER', '未能加载'],
    ['Forbidden (403)', '访问权限'],
    ['insufficient_quota (429)', '额度或余额不足'],
    ['Rate limit exceeded (429)', '请求过于频繁'],
    ['Maximum context length exceeded', '上下文过长'],
    ['TimeoutError: The operation timed out', '执行等待超时'],
    ['fetch failed: ECONNREFUSED', '连接服务失败'],
    ['Service unavailable (503)', '服务暂时不可用'],
    ['TOOL_ACTIVATION_FAILED', '工具未能启用'],
    ['Menta Agent ended with error; inspect its session log', '旧版提示'],
    ['Unexpected fixture failure', '打开任务会话'],
  ])('explains %s and keeps the original diagnostic', (raw, expected) => {
    const message = executionError(new Error(raw))
    expect(message).toContain(expected)
    expect(message).toContain(raw)
    expect(executionError(message)).toBe(message)
  })
  it('extracts structured provider facts and transport causes without dumping objects', () => {
    expect(executionError({ message: 'Provider refused request', code: 'AUTH', status: 401 })).toContain('认证失败')
    expect(executionError(new Error('fetch failed', { cause: Object.assign(new Error('Connection refused'), { code: 'ECONNREFUSED' }) }))).toContain('ECONNREFUSED')
    expect(executionError(new MentaError('AGENT_FAILED', '任务规划未完成：认证失败。\n会话：fixture'))).toBe('任务规划未完成：认证失败。\n会话：fixture')
  })
  it('includes the actual turn failure, role and session instead of the generic Agent error', () => {
    const message = agentFailure({ kind: 'error', error: { message: 'Owned provider failure', code: 'RATE_LIMIT', status: 429 } }, 'planner', 'owned-session')
    expect(message).toContain('任务规划未完成')
    expect(message).toContain('请求过于频繁')
    expect(message).toContain('Owned provider failure · RATE_LIMIT · 429')
    expect(message).toContain('会话：owned-session')
  })
  it.each([
    [{ kind: 'blocked' } as const, '审批'],
    [{ kind: 'max-tokens' } as const, '输出长度上限'],
    [{ kind: 'aborted', reason: { kind: 'user' } } as const, '已被停止'],
    [{ kind: 'interrupted' } as const, '应用重启'],
  ])('explains a %j turn distinctly', (reason, expected) => {
    expect(agentFailure(reason, 'worker', 'fixture')).toContain(expected)
  })
})
