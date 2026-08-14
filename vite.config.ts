import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages project sites serve from a subpath, so every URL the app
// builds at runtime has to go through import.meta.env.BASE_URL. The
// custom-domain build is the same command with VITE_BASE=/.
const base = process.env.VITE_BASE ?? '/Anthias-Web/'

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
        globIgnores: ['**/hls-*.js'],
      },
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
})
