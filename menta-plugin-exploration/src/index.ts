import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { z as wire } from 'zod'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-client-connection'
import { DomainTaskStore, explorationDomain } from './domain/store.ts'
import { MentaError } from './domain/model.ts'
import { MentaExplorationDriver, type MentaDriverConfig } from './runtime/menta-driver.ts'
import { actionSchema, ExplorationWorkbench, type WorkbenchConfig } from './workbench.ts'
import { navigationOwnerProjection } from './runtime/session-history.ts'
import { workerNativeTools } from './runtime/capabilities.ts'

export interface Config extends WorkbenchConfig, MentaDriverConfig {}
export const name = 'menta-exploration'
export const inject = ['agents', 'sessions', 'tools', 'systemPrompt', 'storageDomain', 'agentDefaultModel', 'sessionPersistence', 'sessionProjections', 'sessionProjectionCache']
export const Config = z.object({
  workerConcurrency: z.natural().min(1).max(16).default(2),
  // Legacy profile compatibility: accepted but ignored by the runner.
  maxPlannerRounds: z.natural().default(0),
  runTimeoutMs: z.natural().min(1).default(300000),
  maxAgentSteps: z.natural().min(1).default(50),
  workerNativeTools: z.array(z.string()).default([...workerNativeTools]),
  // Accepted for older Profiles; scoped exploration requests no longer ask individually.
  requireNetworkApproval: z.boolean().default(false),
  maxResponseBytes: z.natural().min(1).max(262144).default(131072),
  requestTimeoutMs: z.natural().min(1).default(30000),
  coldRounds: z.natural().min(1).default(6),
  minDigestNodes: z.natural().min(2).default(8),
  maxAttachmentBytes: z.natural().min(1024).max(1048576).default(1048576),
  questionTimeoutMs: z.natural().min(1).default(120000),
})
declare module '@deepseek-ai/cordis' { interface Context { mentaExploration: ExplorationWorkbench } }

export async function apply(ctx: Context, config: Config): Promise<void> {
  await ctx.effect(async () => {
    const ownership = await ctx.sessionProjections.register(navigationOwnerProjection)
    const store = new DomainTaskStore(await ctx.storageDomain.open(explorationDomain))
    const driver = new MentaExplorationDriver(ctx, config)
    const workbench = new ExplorationWorkbench(store, driver, config)
    driver.bind(workbench)
    try {
      await workbench.runner.recover()
      await driver.refreshHistoricalNavigation()
      ctx.provide('mentaExploration', workbench)
      ctx.tools.register(defineTool({
        name: 'menta_workbench',
        description: '操作探索工作台，request 为 JSON：list 列任务；get/start/pause/cancel/coverage/report/compact 携带 taskId；hint/goal 携带 taskId/text；retest 携带 taskId/nodeId；finding-report 携带 taskId/nodeId/report；question 携带 taskId/question，立即返回受理记录，questions 读取回答进度。创建任务、授予范围和上传证据仅允许用户操作。输出说明使用中文。',
        parameters: { request: { type: 'string', required: true, description: 'JSON 格式的操作对象' } },
        output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
        execute: async args => JSON.stringify(await workbench.execute(actionSchema.parse(JSON.parse(args.request)), 'agent')),
      }))
      ctx.inject(['connection'], child => {
        const envelope = wire.object({ type: wire.literal('client-request'), rpcId: wire.string().min(1).max(200), method: wire.literal('menta-exploration/action'), payload: wire.unknown() })
        // Exact routes use the shared authenticated carrier and its owner-only admission in both Web and Desktop.
        child.connection.fetch.register({ path: '/api/menta-exploration/action', methods: ['POST'], requestBody: 'buffered', fetch: async request => {
          const parsed = envelope.safeParse(await request.json())
          if (!parsed.success) return new Response('Invalid exploration request envelope', { status: 400 })
          const { rpcId, payload } = parsed.data
          try { return Response.json({ type: 'server-response', rpcId, result: { ok: true, value: await workbench.execute(actionSchema.parse(payload), 'user') } }) }
          catch (error) { return Response.json({ type: 'server-response', rpcId, result: { ok: false, error: {
            code: error instanceof MentaError ? error.code : 'INVALID_OR_FAILED_ACTION', message: error instanceof Error ? error.message : String(error), details: {},
          } } }) }
        } })
      })
      return async () => { try { await workbench.close() } finally { await ownership.dispose() } }
    } catch (error) { await workbench.close(); await ownership.dispose(); throw error }
  }, 'mentaExploration: exploration service, tasks and Agent ownership')
}
