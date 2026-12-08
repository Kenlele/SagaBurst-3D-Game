import { readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'

const WEB_PWA_MANIFEST = JSON.stringify({
  name: 'SagaBurst',
  short_name: 'SagaBurst',
  start_url: './',
  scope: './',
  display: 'standalone',
  orientation: 'landscape',
  background_color: '#171411',
  theme_color: '#171411',
  icons: [
    { src: './icons/icon-180.png', sizes: '180x180', type: 'image/png', purpose: 'any' },
    { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
}, null, 2)

function createWebOnlyPwaPlugin(base: string): Plugin {
  const icon180Path = path.resolve(__dirname, 'src/platform/pwa/icon-180.png')
  const icon512Path = path.resolve(__dirname, 'src/platform/pwa/icon-512.png')
  const normalizedBase = base.endsWith('/') ? base : `${base}/`

  return {
    name: 'sagaburst-web-only-pwa',
    transformIndexHtml() {
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: './icons/icon-180.png' }, injectTo: 'head' },
      ]
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0]
        if (pathname === `${normalizedBase}manifest.webmanifest` || pathname === '/manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
          res.end(WEB_PWA_MANIFEST)
          return
        }
        if (pathname === `${normalizedBase}icons/icon-180.png` || pathname === '/icons/icon-180.png') {
          res.setHeader('Content-Type', 'image/png')
          res.end(readFileSync(icon180Path))
          return
        }
        if (pathname === `${normalizedBase}icons/icon-512.png` || pathname === '/icons/icon-512.png') {
          res.setHeader('Content-Type', 'image/png')
          res.end(readFileSync(icon512Path))
          return
        }
        next()
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: WEB_PWA_MANIFEST })
      this.emitFile({ type: 'asset', fileName: 'icons/icon-180.png', source: readFileSync(icon180Path) })
      this.emitFile({ type: 'asset', fileName: 'icons/icon-512.png', source: readFileSync(icon512Path) })
    },
  }
}

export default defineConfig(({ command, mode, isPreview }) => {
  // The desktop build is served at sagaburst://game/, never through file://.
  const base = (command === 'serve' && !isPreview) || mode === 'desktop' || mode === 'test'
    ? '/'
    : '/SagaBurst-3D-Game/'
  const enableWebPwa = mode !== 'desktop' && mode !== 'test'

  return {
    base,
    plugins: enableWebPwa ? [createWebOnlyPwaPlugin(base)] : [],
    build: { outDir: mode === 'desktop' ? 'dist-desktop' : 'dist' },
    server: { port: 5173, open: true },
  }
})
