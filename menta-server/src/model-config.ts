/** Shared, credential-free provider presets for the admin form and server validation. */
export const modelProtocols = ['openai', 'anthropic'] as const
export type ModelProtocol = typeof modelProtocols[number]
export const modelProviders = [
  { id: 'custom', name: '自定义供应商', openai: '', anthropic: '' },
  { id: 'deepseek', name: 'DeepSeek', openai: 'https://api.deepseek.com/v1', anthropic: 'https://api.deepseek.com/anthropic/v1' },
  { id: 'zhipu', name: '智谱', openai: 'https://open.bigmodel.cn/api/paas/v4', anthropic: 'https://open.bigmodel.cn/api/anthropic/v1' },
  { id: 'qwen', name: '千问', openai: 'https://dashscope.aliyuncs.com/compatible-mode/v1', anthropic: 'https://dashscope.aliyuncs.com/apps/anthropic/v1' },
  { id: 'kimi', name: 'Kimi', openai: 'https://api.moonshot.cn/v1', anthropic: 'https://api.moonshot.cn/anthropic/v1' },
  { id: 'minimax', name: 'MiniMax', openai: 'https://api.minimax.cn/v1', anthropic: 'https://api.minimax.cn/anthropic/v1' },
  { id: 'openai', name: 'OpenAI', openai: 'https://api.openai.com/v1', anthropic: '' },
  { id: 'anthropic', name: 'Anthropic', openai: '', anthropic: 'https://api.anthropic.com/v1' },
] as const
export interface DiscoveredModel { id: string; name: string; contextWindow?: number; maxTokens?: number }
export const DEFAULT_CONTEXT_WINDOW = 128000
export const DEFAULT_MAX_TOKENS = 32000
export const MAX_MODEL_TOKENS = 2_000_000
export interface ConfiguredModel { id: string; name: string; contextWindow: number; maxTokens: number }
/** A missing models array denotes the original single-model record. An empty array stays empty. */
export function configuredModels(config: Record<string, any>): ConfiguredModel[] {
  if (Array.isArray(config.models)) return config.models
  if (!config.model) return []
  return [{ id: config.model, name: config.model, contextWindow: config.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    maxTokens: config.maxTokens ?? Math.min(DEFAULT_MAX_TOKENS, config.contextWindow ?? DEFAULT_CONTEXT_WINDOW) }]
}
/** Read actual token limits, not max_tokens (which can be a request default) or input-only lengths. */
export function discoverModelLimits(item: Record<string, any>): Pick<DiscoveredModel, 'contextWindow' | 'maxTokens'> {
  const number = (values: unknown[], min: number) => values.map(v => typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v)
    .find((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= MAX_MODEL_TOKENS)
  const contextWindow = number([item.context_window, item.context_length, item.max_context_length, item.contextWindow,
    item.limits?.context_window, item.limits?.context_length, item.architecture?.context_length], 4096)
  const maxTokens = number([item.max_output_tokens, item.max_completion_tokens, item.maxOutputTokens,
    item.limits?.max_output_tokens, item.top_provider?.max_completion_tokens], 256)
  return { ...(contextWindow ? { contextWindow } : {}), ...(maxTokens && (!contextWindow || maxTokens <= contextWindow) ? { maxTokens } : {}) }
}

export function modelAuth(protocol: ModelProtocol, provider: string): 'bearer' | 'api-key' {
  return protocol === 'openai' || ['zhipu', 'kimi'].includes(provider) ? 'bearer' : 'api-key'
}
export function modelHeaders(connection: { protocol: ModelProtocol; authType: string }, secret: string): Record<string, string> {
  return { ...(connection.protocol === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}),
    ...(secret ? connection.authType === 'api-key' ? { 'x-api-key': secret } : { authorization: 'Bearer ' + secret } : {}) }
}
export function modelDiscoveryTarget(connection: { baseUrl: string; provider: string; protocol: ModelProtocol }) {
  const base = new URL(connection.baseUrl)
  const dashscope = connection.provider === 'qwen' && base.hostname.endsWith('.maas.aliyuncs.com')
  if (dashscope) return { url: base.origin + '/api/v1/models', dashscope, protocol: 'openai' as const, authType: 'bearer' as const }
  const preset = modelProviders.find(p => p.id === connection.provider)
  // Only switch known official paths on the same origin; never send a key to another host.
  if (connection.protocol === 'anthropic' && preset?.anthropic && preset.openai && connection.baseUrl === preset.anthropic && new URL(preset.openai).origin === base.origin) {
    return { url: preset.openai + '/models', dashscope, protocol: 'openai' as const, authType: 'bearer' as const }
  }
  return { url: connection.baseUrl + '/models', dashscope, protocol: connection.protocol }
}

/** Accept either a base URL or a pasted inference endpoint, without duplicating suffixes. */
export function modelBaseUrl(value: string, protocol: ModelProtocol): string {
  const base = value.trim().replace(/\/+$/, '').replace(/\/(?:chat\/completions|messages)$/, '')
  // Anthropic SDK-style roots omit /v1; our native transport uses an explicit base.
  return protocol === 'anthropic' && !/\/v\d+$/.test(new URL(base).pathname) ? base + '/v1' : base
}
