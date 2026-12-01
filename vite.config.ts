import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Dev / preview API = the SAME Express app that production runs (server.js → api/index.js on Vercel).
 * Before, this file contained a separate ~3,900-line dev API that kept availability, project
 * reviews, KV and notifications in db.json, so `npm run dev` behaved differently from production.
 * Now every /api/* request in dev goes through server.js and the same Supabase tables.
 */
function productionApiPlugin(): Plugin {
  let appPromise: Promise<any> | null = null
  const loadApp = () => {
    if (!appPromise) {
      appPromise = import(pathToFileURL(path.resolve(__dirname, 'server.js')).href).then((m) => m.default)
    }
    return appPromise
  }
  const middleware = async (req: any, res: any, next: any) => {
    if (!String(req.url || '').startsWith('/api/')) return next()
    try {
      const app = await loadApp()
      app(req, res, next)
    } catch (err: any) {
      console.error('[dev api] failed to load server.js:', err?.message || err)
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ success: false, error: 'Dev API failed to start — see the terminal.' }))
    }
  }
  return {
    name: 'production-api',
    configureServer(server) { server.middlewares.use(middleware) },
    configurePreviewServer(server) { server.middlewares.use(middleware) }
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), productionApiPlugin()],
  build: {
    rollupOptions: {
      output: {
        // Libraries change far less often than app code: own chunks, so a deploy does not make
        // returning visitors download React/Supabase/framer-motion again.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react'
          if (/node_modules[\\/](@supabase|iceberg-js)[\\/]/.test(id)) return 'vendor-supabase'
          if (/node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) return 'vendor-motion'
          return undefined
        }
      }
    }
  },
  server: {
    watch: {
      ignored: ['**/db.json', '**/scratch/**', '**/server_docs/**', '**/dist/**', '**/*.log']
    }
  }
})
