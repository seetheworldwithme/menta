import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { z as wire } from 'zod'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-client-connection'
import { DomainTaskStore, explorationDomain } from './domain/store.ts'
import { ArtexError } from './domain/model.ts'
import { DshExplorationDriver, type DshDriverConfig } from './runtime/dsh-driver.ts'
import { actionSchema, ExplorationWorkbench, type WorkbenchConfig } from './workbench.ts'
import { navigationOwnerProjection } from './runtime/session-history.ts'

export interface Config extends WorkbenchConfig, DshDriverConfig {}
export const name = 'artex-exploration'
export const inject = ['agents', 'sessions', 'tools', 'systemPrompt', 'storageDomain', 'agentDefaultModel', 'sessionPersistence', 'sessionProjections', 'sessionProjectionCache']
export const Config = z.object({
  workerConcurrency: z.natural().min(1).max(16).default(2),
  maxPlannerRounds: z.natural().min(1).default(30),
  runTimeoutMs: z.natural().min(1).default(300000),
  maxAgentSteps: z.natural().min(1).default(50),
  // Accepted for older Profiles; scoped exploration requests no longer ask individually.
  requireNetworkApproval: z.boolean().default(false),
  maxResponseBytes: z.natural().min(1).max(262144).default(131072),
  requestTimeoutMs: z.natural().min(1).default(30000),
  coldRounds: z.natural().min(1).default(6),
  minDigestNodes: z.natural().min(2).default(8),
  maxAttachmentBytes: z.natural().min(1024).max(1048576).default(1048576),
  questionTimeoutMs: z.natural().min(1).default(120000),
})
declare module '@deepseek-ai/cordis' { interface Context { artex: ExplorationWorkbench } }

export async function apply(ctx: Context, config: Config): Promise<void> {
  await ctx.effect(async () => {
    const ownership = await ctx.sessionProjections.register(navigationOwnerProjection)
    const store = new DomainTaskStore(await ctx.storageDomain.open(explorationDomain))
    const driver = new DshExplorationDriver(ctx, config)
    const workbench = new ExplorationWorkbench(store, driver, config)
    driver.bind(workbench)
    try {
      await workbench.runner.recover()
      await driver.refreshHistoricalNavigation()
      ctx.provide('artex', workbench)
      ctx.tools.register(defineTool({
        name: 'artex_workbench',
        description: 'Operate the exploration workbench. Pass a JSON request with action list; or get/start/pause/cancel/coverage/report/compact and taskId; or hint/goal and taskId/text; or retest and taskId/nodeId; or finding-report and taskId/nodeId/report; or question and taskId/question. Task creation, scope grants, attachment upload, and approval are user-only.',
        parameters: { request: { type: 'string', required: true, description: 'JSON action object' } },
        output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
        execute: async args => JSON.stringify(await workbench.execute(actionSchema.parse(JSON.parse(args.request)), 'agent')),
      }))
      ctx.inject(['connection'], child => {
        const envelope = wire.object({ type: wire.literal('client-request'), rpcId: wire.string().min(1).max(200), method: wire.literal('artex/action'), payload: wire.unknown() })
        // Exact routes use the shared authenticated carrier and its owner-only admission in both Web and Desktop.
        child.connection.fetch.register({ path: '/api/artex/action', methods: ['POST'], requestBody: 'buffered', fetch: async request => {
          const parsed = envelope.safeParse(await request.json())
          if (!parsed.success) return new Response('Invalid exploration request envelope', { status: 400 })
          const { rpcId, payload } = parsed.data
          try { return Response.json({ type: 'server-response', rpcId, result: { ok: true, value: await workbench.execute(actionSchema.parse(payload), 'user') } }) }
          catch (error) { return Response.json({ type: 'server-response', rpcId, result: { ok: false, error: {
            code: error instanceof ArtexError ? error.code : 'INVALID_OR_FAILED_ACTION', message: error instanceof Error ? error.message : String(error), details: {},
          } } }) }
        } })
      })
      return async () => { try { await workbench.close() } finally { await ownership.dispose() } }
    } catch (error) { await workbench.close(); await ownership.dispose(); throw error }
  }, 'artex: exploration service, tasks and Agent ownership')
}
