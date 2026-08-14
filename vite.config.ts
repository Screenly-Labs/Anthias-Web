import { copyFileSync } from 'node:fs'
import { join } from 'node:path'

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages project sites serve from a subpath, so every URL the app
// builds at runtime has to go through import.meta.env.BASE_URL. The
// custom-domain build is the same command with VITE_BASE=/.
const base = process.env.VITE_BASE ?? '/Anthias-Web/'

// A static host cannot rewrite `…/manage/settings` to index.html, and
// the routes are real paths. GitHub Pages answers anything it cannot
// find under the site with 404.html, so that file is the app itself:
// the deep link renders the page it names, at the URL it was given.
//
// The status is 404 rather than 200, which is the price of a host with
// no rewrite rules. It only applies to a cold visit, since the service
// worker answers navigations from the precached shell once installed.
function notFoundPage() {
  return {
    name: 'anthias-404',
    apply: 'build' as const,
    writeBundle(options: { dir?: string }) {
      const outDir = options.dir ?? 'dist'
      copyFileSync(join(outDir, 'index.html'), join(outDir, '404.html'))
    },
  }
}

export default defineConfig({
  base,
  // Honour an assigned PORT so the dev server can move off 5173 when
  // something else has it.
  server: { port: Number(process.env.PORT) || 5173 },
  css: {
    preprocessorOptions: {
      scss: {
        // The vendored Anthias stylesheet uses the legacy @import chain.
        // Same silences upstream's own build applies.
        silenceDeprecations: [
          'import',
          'global-builtin',
          'color-functions',
          'if-function',
        ],
        quietDeps: true,
      },
    },
  },
  plugins: [
    react(),
    tailwind(),
    notFoundPage(),
    VitePWA({
      // injectManifest hands us the precache list and compiles our own
      // service worker. The runtime is hand-rolled (no workbox) because
      // the interesting part is range-serving media out of OPFS, which
      // no generic strategy covers.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // Registration happens explicitly in main.tsx so the scope matches
      // `base` on both hosting layouts.
      injectRegister: null,
      manifest: {
        name: 'Anthias Web',
        short_name: 'Anthias',
        description: 'Digital signage player that runs in the browser',
        theme_color: '#270035',
        background_color: '#270035',
        display: 'fullscreen',
        orientation: 'landscape',
        start_url: base,
        scope: base,
        icons: [
          {
            src: 'icons/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          // Maskable icons are cropped to whatever shape the launcher
          // uses, so this one carries the background the round crop
          // would otherwise leave transparent.
          {
            src: 'icons/favicon-solid.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,woff2,svg,png}'],
        // hls.js is half a megabyte and only ever needed for a stream,
        // which needs the network anyway. It loads on demand instead of
        // being pushed to every device at install.
        // 404.html only ever redirects, and the worker does that job
        // itself once installed, so caching it would be dead weight.
        globIgnores: ['**/hls-*.js', '**/404.html'],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
})
