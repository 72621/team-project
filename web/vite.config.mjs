import { existsSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
const semanticReady = ['bge.onnx', 'vocab.json'].every((name) =>
  existsSync(new URL('./public/' + name, import.meta.url))
)
export default defineConfig({
  plugins: [vue()],
  define: { __SEMANTIC_READY__: JSON.stringify(semanticReady) },
})
