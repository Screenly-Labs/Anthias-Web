import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { ErrorEvent } from '@sentry/react'
import { getClient } from '@sentry/react'
import '../instrument.ts'
import { beforeBreadcrumb, beforeSend, bundleUrl } from './errorPrivacy.ts'

describe('error monitoring privacy', () => {
  let previousUrl: string
  beforeEach(() => {
    previousUrl = location.href
    location.href = 'https://web.anthias.io/'
  })
  afterEach(() => { location.href = previousUrl })
  test('does not initialise in bun test, even with happy-dom', () => {
    expect(getClient()).toBeUndefined()
  })

  test('only keeps same-origin JS bundle URLs, without tokens', () => {
    const origin = location.origin
    expect(bundleUrl(`${origin}/Anthias-Web/assets/index-123.js?secret#reset`))
      .toBe(`${origin}/Anthias-Web/assets/index-123.js`)
    for (const value of [
      'https://operator.local/assets/private.js?token#reset',
      'https://operator.local/movie.mp4', 'blob:private', 'data:secret',
      `${origin}/media/customer.png`, `${origin}/manage?token#reset`,
    ]) expect(bundleUrl(value)).toBeUndefined()
  })

  test('removes customer content from all event fields and stack contexts', () => {
    const secret = 'CUSTOMER_SECRET'
    const event: ErrorEvent = {
      type: undefined, event_id: 'event-id', release: '26.8.0', environment: 'production',
      message: secret, logentry: { message: secret },
      request: { url: `https://operator.local/${secret}?token#reset`, headers: { Authorization: secret } },
      user: { email: secret }, extra: { media: secret }, tags: { asset: secret },
      contexts: { screen: { title: secret } }, transaction: secret,
      breadcrumbs: [{ message: secret }],
      exception: { values: [{ type: 'TypeError', value: secret,
        mechanism: { type: 'auto.browser.global_handlers.onerror', handled: false, data: { url: secret } },
        stacktrace: { frames: [{
          filename: `${location.origin}/assets/index-123.js?${secret}#reset`,
          lineno: 42, colno: 7, function: secret, vars: { asset: secret },
          context_line: secret, pre_context: [secret], post_context: [secret], abs_path: secret,
        }, { filename: `https://operator.local/${secret}.mp4` }] },
      }] },
      debug_meta: { images: [{ type: 'sourcemap', debug_id: 'debug-id',
        code_file: `${location.origin}/assets/index-123.js?${secret}#reset` }] },
    }
    const result = beforeSend(event)
    const json = JSON.stringify(result)
    expect(json).not.toContain(secret)
    expect(json).not.toContain('operator.local')
    expect(json).not.toContain('reset')
    expect(result?.exception?.values?.[0]?.stacktrace?.frames?.[0]?.lineno).toBe(42)
    expect(result?.exception?.values?.[0]?.type).toBe('TypeError')
    expect(result?.release).toBe('26.8.0')
    expect(result?.debug_meta?.images?.[0]?.debug_id).toBe('debug-id')
  })

  test('drops breadcrumbs and message-only events', () => {
    for (const category of ['xhr', 'fetch', 'console', 'ui.click', 'navigation']) {
      expect(beforeBreadcrumb({ category, data: { url: 'https://operator.local/private#token' } })).toBeNull()
    }
    expect(beforeSend({ type: undefined, message: 'customer content' })).toBeNull()
    const result = beforeSend({ type: undefined, exception: { values: [{ type: 'customer title' }] } })
    expect(result?.exception?.values?.[0]?.type).toBe('Error')
  })
})
