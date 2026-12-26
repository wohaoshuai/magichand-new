import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const root = path.dirname(fileURLToPath(import.meta.url))

/**
 * `/draw` and `/UILab` are separate HTML entries (draw.html / uilab.html).
 * Dev and preview need the clean routes to resolve to those entries while
 * production's Express fallback is also aware of them; this small middleware
 * keeps Vite dev/preview in sync.
 */
function appEntriesRouteRewrite(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url) {
      const queryIndex = req.url.indexOf('?')
      const suffix = queryIndex >= 0 ? req.url.slice(queryIndex) : ''
      if (/^\/draw\/?(?=[?#]|$)/.test(req.url)) {
        req.url = `/draw.html${suffix}`
      } else if (/^\/uilab\/?(?=[?#]|$)/i.test(req.url)) {
        req.url = `/uilab.html${suffix}`
      }
    }
    next()
  }
  return {
    name: 'magichand-app-entries-route',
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
  plugins: [react(), appEntriesRouteRewrite()],
  build: {
    outDir: buildOutDir,
    rolldownOptions: {
      input: {
        main: path.resolve(root, 'index.html'),
        draw: path.resolve(root, 'draw.html'),
        uilab: path.resolve(root, 'uilab.html'),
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
