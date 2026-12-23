import { existsSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
const semanticReady = ['bge.onnx', 'vocab.json'].every((name) =>
  existsSync(new URL('./public/' + name, import.meta.url))
)
export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '/team': { target: 'http://127.0.0.1:8765', changeOrigin: false },
      '/ai': { target: 'http://127.0.0.1:8765', changeOrigin: false },
    },
  },
  define: { __SEMANTIC_READY__: JSON.stringify(semanticReady) },
})
