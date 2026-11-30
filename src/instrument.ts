import * as Sentry from '@sentry/react'
import { version } from '../package.json'
import { beforeBreadcrumb, beforeSend } from './lib/errorPrivacy.ts'

const defaultDsn = 'https://4c2e171ff25a302a749a369cd54f28cc@o4512299107287040.ingest.us.sentry.io/4512522722476032'
const dsn = import.meta.env?.VITE_SENTRY_DSN ?? defaultDsn

// Bun has no Vite env; happy-dom in the test runner must not enable Sentry.
if (import.meta.env?.PROD && import.meta.env.MODE !== 'test' && dsn.trim()) {
  Sentry.init({
    dsn,
    release: version,
    environment: import.meta.env.MODE,
    sendDefaultPii: false,
    sendClientReports: false,
    enableLogs: false,
    enableMetrics: false,
    tracesSampleRate: 0,
    // Explicitly opt into error capture only: no replay, DOM/console/network
    // breadcrumbs, session tracking, logs, metrics or performance collection.
    defaultIntegrations: false,
    integrations: [
      Sentry.globalHandlersIntegration(),
      Sentry.browserApiErrorsIntegration(),
      Sentry.dedupeIntegration(),
    ],
    transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport),
    beforeBreadcrumb,
    beforeSend(event, hint) {
      hint.attachments = []
      return beforeSend(event)
    },
  })
}
