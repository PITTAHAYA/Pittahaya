import { defineConfig, loadEnv, type Plugin } from 'vite'
import { followupApi } from './server/followup'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Exposes the list of files in public/media as `virtual:media-manifest`, so the app knows
 * which assets exist without probing the network. Adding or removing a file reloads the page.
 */
const BASE = '/crm/pitta/'
function mediaManifest(): Plugin {
  const id = 'virtual:media-manifest'
  const resolved = '\0' + id
  const dir = path.resolve(__dirname, 'public/media')
  const list = (d: string): string[] =>
    fs.existsSync(d)
      ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
          if (e.name.startsWith('.') || e.name.endsWith('.orig')) return []
          const full = path.join(d, e.name)
          return e.isDirectory() ? list(full) : [BASE + 'media/' + path.relative(dir, full).split(path.sep).join('/')]
        })
      : []
  return {
    name: 'media-manifest',
    resolveId: (source) => (source === id ? resolved : undefined),
    load: (source) => (source === resolved ? `export default ${JSON.stringify(list(dir))}` : undefined),
    configureServer(server) {
      server.watcher.add(dir)
      const refresh = (file: string) => {
        if (!file.startsWith(dir)) return
        const mod = server.moduleGraph.getModuleById(resolved)
        if (mod) server.moduleGraph.invalidateModule(mod)
        server.ws.send({ type: 'full-reload' })
      }
      server.watcher.on('add', refresh)
      server.watcher.on('unlink', refresh)
    },
  }
}

export default defineConfig(({ mode }) => {
  // server-only env: ANTHROPIC_* is never prefixed with VITE_, so it is never bundled into the client
  const env = loadEnv(mode, process.cwd(), '')
  return {
  base: BASE,
  plugins: [react(), mediaManifest(), followupApi({ key: env.ANTHROPIC_API_KEY || undefined, model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5' })],
  server: { port: 5173, open: false },
  build: {
    outDir: '../crm/pitta',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          r3f: ['@react-three/fiber', '@react-three/drei', '@react-three/postprocessing', 'postprocessing'],
          motion: ['gsap', 'framer-motion', 'lenis'],
        },
      },
    },
  },
}
})
