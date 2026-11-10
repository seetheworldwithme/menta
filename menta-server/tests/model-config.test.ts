import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredModels, discoverModelLimits, DEFAULT_CONTEXT_WINDOW, DEFAULT_MAX_TOKENS } from '../src/model-config.ts'

test('reads API token limits including large outputs and compatible metadata aliases', () => {
  assert.deepEqual(discoverModelLimits({ context_window: 1048576, max_output_tokens: 393216 }), { contextWindow: 1048576, maxTokens: 393216 })
  assert.deepEqual(discoverModelLimits({ context_length: '1000000', top_provider: { max_completion_tokens: 128000 } }), { contextWindow: 1000000, maxTokens: 128000 })
  assert.deepEqual(discoverModelLimits({ limits: { context_window: 200000, max_output_tokens: 64000 } }), { contextWindow: 200000, maxTokens: 64000 })
  assert.deepEqual(discoverModelLimits({ context_window: -1, max_output_tokens: 'unlimited', max_tokens: 8192, max_input_tokens: 128000 }), {})
  assert.deepEqual(discoverModelLimits({ context_window: 4096, max_output_tokens: 32000 }), { contextWindow: 4096 })
})
test('keeps legacy manual capacities, uses new defaults only when absent, and never restores a removed last model', () => {
  assert.deepEqual(configuredModels({ model: 'glm-5.3', contextWindow: 1000000, maxTokens: 32000 }), [{ id: 'glm-5.3', name: 'glm-5.3', contextWindow: 1000000, maxTokens: 32000 }])
  assert.deepEqual(configuredModels({ model: 'custom' })[0], { id: 'custom', name: 'custom', contextWindow: DEFAULT_CONTEXT_WINDOW, maxTokens: DEFAULT_MAX_TOKENS })
  assert.deepEqual(configuredModels({ models: [], model: 'removed' }), [])
})
