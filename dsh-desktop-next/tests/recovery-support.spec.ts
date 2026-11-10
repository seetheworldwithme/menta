import { expect, it } from 'vitest'
import { recoverySupport } from '../src/recovery-support.ts'

it('directs support to local diagnostics and the team administrator', () => {
  for (const locale of ['zh', 'en'] as const) {
    const support = recoverySupport(locale)
    expect(support).not.toHaveProperty('href')
    expect(support.hint).toMatch(locale === 'zh' ? /完整报错.*日志.*敏感信息/u : /full error.*logs.*sensitive information/u)
  }
  expect(recoverySupport('zh').label).toBe('查看诊断')
})
