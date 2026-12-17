import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  envDir: fileURLToPath(new URL('./dc-energy', import.meta.url)),
  publicDir: fileURLToPath(new URL('./dc-energy/public', import.meta.url)),
  base: '/DCEnergysys/',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./dc-energy/src', import.meta.url)),
    },
  },
  server: { port: 5180 },
})
