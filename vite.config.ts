import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const root = path.dirname(fileURLToPath(import.meta.url))

/**
 * `/draw` is a separate HTML entry (draw.html). Dev and preview need the clean
 * route to resolve to that entry while production's Express fallback is also
 * aware of it; this small middleware keeps Vite dev/preview in sync.
 */
function drawRouteRewrite(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url) {
      const match = /^\/draw\/?(?=[?#]|$)/.exec(req.url)
      if (match) {
        const queryIndex = req.url.indexOf('?')
        req.url = `/draw.html${queryIndex >= 0 ? req.url.slice(queryIndex) : ''}`
      }
    }
    next()
  }
  return {
    name: 'magichand-draw-route',
    configureServer(server) {
      server.middlewares.use(rewrite)
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite)
    },
  }
}

const buildOutDir = process.env.MAGICHAND_BUILD_OUT_DIR || 'dist'
const devPort = Number(process.env.MAGICHAND_DEV_PORT || process.env.MAGICHAND_DRAW_DEV_PORT || 5173)

export default defineConfig({
  plugins: [react(), drawRouteRewrite()],
  build: {
    outDir: buildOutDir,
    rolldownOptions: {
      input: {
        main: path.resolve(root, 'index.html'),
        draw: path.resolve(root, 'draw.html'),
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: Number.isFinite(devPort) && devPort > 0 ? devPort : 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4318',
        changeOrigin: false,
        xfwd: true,
      },
      '/__gate': {
        target: 'http://127.0.0.1:4318',
        changeOrigin: false,
        xfwd: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
})
