import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
export default defineConfig({
  plugins: [react()], define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  // Shared Beta source is outside this workspace; resolve its icons from the
  // Web workspace even in a focused server-image installation.
  resolve: { alias: { 'lucide-react': require.resolve('lucide-react') } },
  build: {
    outDir: 'lib', emptyOutDir: false, target: 'es2022', minify: false,
    lib: { entry: 'src/client.tsx', formats: ['cjs'], fileName: () => 'client.js' },
    rollupOptions: {
      external: id => /^(react(?:-dom)?(?:\/|$)|@deepseek-ai\/)/u.test(id),
      output: {
        codeSplitting: false,
        banner: 'window.__ModuleLoader__.load({ id: "menta-web", factory: (require) => {',
        intro: 'var module = { exports: {} }; var exports = module.exports;',
        footer: 'return module.exports; } });',
      },
    },
  },
})
