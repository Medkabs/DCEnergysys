import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  base: '/DCEnergysys/',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./dc-energy/src', import.meta.url)),
    },
  },
  server: { port: 5180 },
})
