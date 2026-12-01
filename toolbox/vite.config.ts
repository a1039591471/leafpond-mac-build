import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Electron 用 file:// 加载 dist，必须用相对路径；dev server 仍然用 /
export default defineConfig(({ command }) => ({
  base: command === 'build' ? './' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    watch: {
      ignored: [
        '**/.cache/**',
        '**/.pnpm-store/**',
        '**/dist/**',
        '**/release/**',
        '**/node_modules/**',
        '**/.*.tmpdir/**',
        '**/*.tmp',
        '**/.git/**',
      ],
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
}))
