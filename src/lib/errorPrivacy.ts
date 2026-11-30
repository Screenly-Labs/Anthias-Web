import type { Breadcrumb, ErrorEvent, StackFrame } from '@sentry/react'

// Only application bundle locations are useful for symbolication. Media,
// blob/data URLs and operator hosts must never enter the offline queue.
export function bundleUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value, location.origin)
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return undefined
    if (!/\/assets\/[^/]+\.js$/.test(url.pathname)) return undefined
    return `${url.origin}${url.pathname}`
  } catch {
    return undefined
  }
}

function frameLocation(frame: StackFrame): StackFrame {
  return {
    filename: bundleUrl(frame.filename),
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: frame.in_app,
    debug_id: frame.debug_id,
  }
}

// Drop all breadcrumbs, including fetch/XHR to operator hosts, console text,
// DOM interactions and navigation (whose fragments can contain reset tokens).
export function beforeBreadcrumb(_breadcrumb: Breadcrumb): null {
  return null
}

// Build an allowlist rather than trying to anticipate every place the SDK
// or a future caller might put content. Error messages can quote asset names,
// URLs or documents, so only standard error types and code locations survive.
export function beforeSend(event: ErrorEvent): ErrorEvent | null {
  if (!event.exception?.values?.length) return null
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    release: event.release,
    environment: event.environment,
    exception: {
      values: event.exception.values.map(exception => ({
        type: /^(Error|TypeError|RangeError|ReferenceError|SyntaxError|URIError|EvalError|AggregateError)$/.test(exception.type ?? '')
          ? exception.type : 'Error',
        value: 'Error message removed for screen content privacy',
        mechanism: exception.mechanism ? {
          type: exception.mechanism.type,
          handled: exception.mechanism.handled,
        } : undefined,
        stacktrace: exception.stacktrace ? {
          frames: exception.stacktrace.frames?.map(frameLocation),
        } : undefined,
      })),
    },
    debug_meta: event.debug_meta ? {
      images: event.debug_meta.images?.flatMap(image => {
        const code_file = bundleUrl(image.code_file)
        return code_file && image.type === 'sourcemap'
          ? [{ type: 'sourcemap' as const, debug_id: image.debug_id, code_file }] : []
      }),
    } : undefined,
  }
}
