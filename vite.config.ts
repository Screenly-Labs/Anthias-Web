import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import { version } from './package.json' with { type: 'json' }

// Cloudflare Pages serves the app at the root of web.anthias.io.
const base = '/'

// Stamped into the build for the analytics event's version_name,
// branch and commit_short (src/platform/analytics.ts). The env vars win
// so a CI job can name the ref itself.
function git(...args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  version: string
}
const build = {
  version: process.env.VITE_APP_VERSION ?? pkg.version,
  branch:
    process.env.VITE_GIT_BRANCH ??
    process.env.GITHUB_REF_NAME ??
    git('rev-parse', '--abbrev-ref', 'HEAD'),
  commit: process.env.VITE_GIT_COMMIT ?? git('rev-parse', '--short', 'HEAD'),
}

export default defineConfig({
  base,
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(build.version),
    'import.meta.env.VITE_GIT_BRANCH': JSON.stringify(build.branch),
    'import.meta.env.VITE_GIT_COMMIT': JSON.stringify(build.commit),
  },
  build: { sourcemap: process.env.SENTRY_AUTH_TOKEN ? 'hidden' : false },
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
      // the application base.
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
        // The worker builds after the Sentry upload hook and has no SDK.
        // Do not leave a worker map in the published artifact.
        sourcemap: false,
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
    // With no token, do not generate maps or contact Sentry at build time.
    ...(process.env.SENTRY_AUTH_TOKEN ? [sentryVitePlugin({
      org: 'screenly-labs',
      project: 'anthias-web',
      authToken: process.env.SENTRY_AUTH_TOKEN,
      telemetry: false,
      release: { name: version, create: true, finalize: true },
      sourcemaps: { filesToDeleteAfterUpload: ['dist/**/*.map'] },
    })] : []),
  ],
})
