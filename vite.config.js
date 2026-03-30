// Código para operar en pc
/*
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
*/

import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

export default defineConfig({
  plugins: [basicSsl()],
  server: {
    https: true,
    host: true,   // expone en 0.0.0.0 toda la red local
    port: 3000,
  }
})