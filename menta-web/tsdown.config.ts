import { defineConfig } from 'tsdown'
export default defineConfig({ entry: { host: 'src/host.ts' }, outDir: 'lib', format: 'esm', platform: 'node', target: 'es2024', dts: false, fixedExtension: false, external: [/^@deepseek-ai\//] })
