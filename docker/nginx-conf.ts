// Builds the Docker image's nginx server config from public/_headers and
// public/_redirects, so the image sends exactly what Cloudflare Pages
// sends and the two cannot drift. Run by the Dockerfile:
//
//   bun docker/nginx-conf.ts > default.conf
//
// Only the subset of the _headers / _redirects syntax this repo uses is
// understood. Anything else fails the build rather than being silently
// dropped from the image.

import { readFileSync } from 'node:fs'

export interface HeaderRule {
  path: string
  headers: [name: string, value: string][]
}

export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = []
  let current: HeaderRule | undefined
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.trimEnd()
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      current = { path: line.trim(), headers: [] }
      rules.push(current)
      continue
    }
    const match = /^\s+([A-Za-z0-9-]+):\s*(.+)$/.exec(line)
    if (!current || !match) {
      throw new Error(`_headers line ${index + 1}: cannot parse "${line}"`)
    }
    current.headers.push([match[1]!, match[2]!])
  }
  return rules
}

export interface Redirect {
  from: string
  to: string
  status: number
}

export function parseRedirects(text: string): Redirect[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
    .map((line, index) => {
      const [from, to, status, ...rest] = line.split(/\s+/)
      if (!from || !to || rest.length > 0) {
        throw new Error(`_redirects rule ${index + 1}: cannot parse "${line}"`)
      }
      return { from, to, status: Number(status ?? 302) }
    })
}

// nginx expands `$name` inside header values and has no escape for it.
function quote(value: string): string {
  if (value.includes('$')) {
    throw new Error(`_headers: "$" in a header value: ${value}`)
  }
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

// Path rules become their own location blocks. nginx drops every
// inherited add_header once a block has one of its own, so each block
// repeats the `/*` headers before its own.
//
// The `/*` headers carry `always`, so a 404 still gets the CSP. The
// path rules are cache rules, which must not stick to an error.
function location(match: string, global: string[], own: [string, string][]) {
  return [
    `    location ${match} {`,
    ...global,
    ...own.map(([name, value]) => `        add_header ${name} ${quote(value)};`),
    '        try_files $uri =404;',
    '    }',
  ].join('\n')
}

export function nginxConf(headersText: string, redirectsText: string): string {
  const rules = parseHeaders(headersText)
  const global = rules
    .filter((rule) => rule.path === '/*')
    .flatMap((rule) => rule.headers)
    .map(([name, value]) => `        add_header ${name} ${quote(value)} always;`)

  const blocks = rules
    .filter((rule) => rule.path !== '/*')
    .map((rule) => {
      if (/^\/[^*:]*\/\*$/.test(rule.path)) {
        return location(`^~ ${rule.path.slice(0, -1)}`, global, rule.headers)
      }
      if (/^\/[^*:]*$/.test(rule.path)) {
        return location(`= ${rule.path}`, global, rule.headers)
      }
      throw new Error(`_headers: unsupported path pattern "${rule.path}"`)
    })

  // The app routes every path itself, so the only rewrite there is, or
  // can be, is the SPA fallback. try_files gives it the same precedence
  // Pages does: a real file wins.
  const redirects = parseRedirects(redirectsText)
  const spa = redirects.length === 1 &&
    redirects[0]!.from === '/*' &&
    redirects[0]!.to === '/index.html' &&
    redirects[0]!.status === 200
  if (!spa) {
    throw new Error('_redirects: only "/* /index.html 200" is supported')
  }

  return `# Generated from public/_headers and public/_redirects by
# docker/nginx-conf.ts. Edit those, not this.

# Added to the stock mime.types, which is missing the manifest.
types {
    application/manifest+json webmanifest;
    application/wasm wasm;
}

server {
    listen 8080;
    server_name _;
    root /usr/share/nginx/html;
    server_tokens off;

    gzip on;
    gzip_vary on;
    gzip_types text/css application/javascript application/json
        application/manifest+json image/svg+xml application/wasm;

${blocks.join('\n\n')}

    location / {
${global.join('\n')}
        try_files $uri /index.html;
    }
}
`
}

if (import.meta.main) {
  process.stdout.write(
    nginxConf(
      readFileSync('public/_headers', 'utf8'),
      readFileSync('public/_redirects', 'utf8'),
    ),
  )
}
