import { defineConfig } from 'vite'
export default defineConfig({
  root: 'admin', build: { outDir: '../dist', emptyOutDir: true },
  server: { port: 4318, proxy: { '/api': 'http://127.0.0.1:4317' } },
})
