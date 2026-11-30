import { readFileSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'

import { nginxConf, parseHeaders } from './nginx-conf.ts'

const headers = readFileSync('public/_headers', 'utf8')
const redirects = readFileSync('public/_redirects', 'utf8')

describe('nginxConf', () => {
  const conf = nginxConf(headers, redirects)

  // nginx drops inherited add_header in any block with its own, so every
  // location must repeat every `/*` header.
  test('sends every /* header from every location', () => {
    const global = parseHeaders(headers)
      .filter((rule) => rule.path === '/*')
      .flatMap((rule) => rule.headers)
    expect(global.map(([name]) => name)).toContain('Content-Security-Policy')
    const locations = conf.split('location ').slice(1)
    expect(locations.length).toBe(4)
    for (const block of locations) {
      for (const [name] of global) {
        expect(block).toContain(`add_header ${name} `)
      }
    }
  })

  test('keeps frame-ancestors, which a <meta> CSP cannot carry', () => {
    expect(conf).toContain("frame-ancestors 'none'")
  })

  test('maps path rules to locations', () => {
    expect(conf).toContain('location = /sw.js {')
    expect(conf).toContain('location = /manifest.webmanifest {')
    expect(conf).toContain('location ^~ /assets/ {')
    expect(conf).toContain(
      'add_header Cache-Control "public, max-age=31536000, immutable";',
    )
  })

  test('falls back to index.html for app routes only', () => {
    expect(conf).toMatch(/location \/ \{[^}]*try_files \$uri \/index\.html;/)
    expect(conf).toMatch(/location \^~ \/assets\/ \{[^}]*try_files \$uri =404;/)
  })

  test('refuses syntax it would otherwise drop', () => {
    expect(() => nginxConf('/:id\n  X-A: b\n', redirects)).toThrow()
    expect(() => nginxConf(headers, '/old /new 301\n')).toThrow()
    expect(() => nginxConf('/*\n  X-A: $host\n', redirects)).toThrow()
  })
})
