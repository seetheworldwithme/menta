import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'

it('groups Activation with General and Models in the UI package actually shipped', () => {
  const require = createRequire(import.meta.url)
  const entry = join(dirname(require.resolve('@michengai/dsh-codex-ui/package.json')), 'lib/client.js')
  const source = readFileSync(entry, 'utf8')
  const classifier = source.match(/function classifySettingsButton\(text\)\s*\{[\s\S]*?\n\s*\}/)?.[0]
  expect(classifier).toBeDefined()
  const classify = runInNewContext(`(${classifier})`) as (text: string) => string
  for (const label of ['通用设置', '激活', '模型', 'General', 'Activation', 'Models']) expect(classify(label), label).toBe('personal')
  expect(classify('MCP 管理')).toBe('integrations')
  expect(classify('关于 LocalBuddy')).toBe('records')
  const registration = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  const order = Number(registration.match(/id: 'activation', order: (\d+)/)?.[1])
  expect(order).toBeGreaterThan(0)
  expect(order).toBeLessThan(10)
})
