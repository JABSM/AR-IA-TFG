import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    https: false,
    port: 3000,
    open: true
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets'
  }
})