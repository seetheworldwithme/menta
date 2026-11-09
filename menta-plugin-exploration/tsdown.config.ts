import { defineConfig } from 'tsdown'
export default defineConfig({
  entry: { index: 'src/index.ts' }, outDir: 'lib', format: 'esm',
  platform: 'node', target: 'es2024', dts: false, clean: true, fixedExtension: false,
  // Host services and scope identity must come from the running Menta installation.
  external: [/^@deepseek-ai\//],
})
