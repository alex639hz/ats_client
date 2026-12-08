import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { handleLogRequest, handleRuntimeRequest } from './server/runtimeApi.ts'
import { handleEvRequest } from './server/evApi.ts'

// Serves /api/* routes from the Vite dev server (MongoDB access lives here, not in the browser).
function apiPlugin(): Plugin {
  return {
    name: 'ats-api',
    configureServer(server) {
      server.middlewares.use('/api/runtime', (req, res) => {
        void handleRuntimeRequest(req, res)
      })
      server.middlewares.use('/api/logs', (req, res) => {
        void handleLogRequest(req, res)
      })
      server.middlewares.use('/api/ev', (req, res) => {
        void handleEvRequest(req, res)
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/ev', (req, res) => {
        void handleEvRequest(req, res)
      })
    },
  }
}

// Test framework API (start/stop tests). Override with FRAMEWORK_URL, e.g.
//   FRAMEWORK_URL=http://127.0.0.1:8000
const FRAMEWORK_URL = process.env.FRAMEWORK_URL ?? 'http://127.0.0.1:8088'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), apiPlugin()],
  server: {
    proxy: {
      // /framework/start/dut_test -> FRAMEWORK_URL/start/dut_test
      '/framework': {
        target: FRAMEWORK_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/framework/, ''),
      },
    },
  },
})
