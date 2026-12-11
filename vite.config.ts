import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 渲染进程构建配置：产物 base 使用相对路径，保证 electron loadFile 与本地预览都能工作
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2048,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
})
