// App state.
//
// There is no server, so there is nothing to fetch, cache or
// invalidate: the document is already in memory and DocumentStore
// notifies on every write. useSyncExternalStore is exactly that
// contract, which is why this project doesn't carry a query library.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'

import { Library } from '../data/library.ts'
import { LogFile } from '../data/logFile.ts'
import { setDebugLogging } from '../lib/log.ts'
import { startTelemetry } from '../platform/analytics.ts'
import { DocumentStore } from '../data/store.ts'
import type { AnthiasDb, Asset, Settings } from '../data/types.ts'
import { OpfsVfs } from '../data/vfs.ts'

const vfs = new OpfsVfs()
const logFile = new LogFile(vfs)

export function debugLogFile(): LogFile {
  return logFile
}

type AppState = {
  store: DocumentStore
  library: Library
}

const AppContext = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    let opened: DocumentStore | null = null

    void (async () => {
      try {
        opened = await DocumentStore.open(vfs)
        if (!live) {
          opened.close()
          return
        }
        const library = new Library(opened, vfs)
        setState({ store: opened, library })

        // Files left behind by an interrupted upload or delete.
        await library.sweepOrphans()
      } catch (err) {
        setFailure(String(err))
      }
    })()

    return () => {
      live = false
      opened?.close()
    }
  }, [])

  if (failure) {
    return (
      <div className="app-container" style={{ padding: '2rem' }}>
        <div className="surface" style={{ padding: '1.5rem' }}>
          <h1 className="page-header">Storage unavailable</h1>
          <p>{failure}</p>
          <p style={{ opacity: 0.7 }}>
            The player needs a secure context (HTTPS or localhost) with
            OPFS available.
          </p>
        </div>
      </div>
    )
  }

  if (!state) return null

  return (
    <AppContext.Provider value={state}>
      <DebugLoggingSync />
      <Telemetry store={state.store} />
      {children}
    </AppContext.Provider>
  )
}

/** Mirrors the setting into the logger. A component rather than an
 * effect in AppProvider, because the settings live behind the context
 * this provider is establishing. */
function DebugLoggingSync() {
  const { debug_logging: debugLogging } = useSettings()

  useEffect(() => {
    if (!debugLogging) {
      setDebugLogging(false)
      logFile.stop()
      void logFile.remove()
      return
    }

    // Enable first, load the file second: reading is asynchronous, and
    // startup is precisely what someone investigating a crash loop
    // needs. The previous session's entries are prepended when they
    // arrive.
    setDebugLogging(true)
    void logFile.start()
    return () => logFile.stop()
  }, [debugLogging])

  return null
}

/** The daily usage event. Reads the document at send time, so turning
 * on the opt-out takes effect from the next tick without a restart.
 * Here rather than in the player so an origin counts once whichever
 * route its tabs are on. */
function Telemetry({ store }: { store: DocumentStore }) {
  useEffect(() => startTelemetry(() => store.get()), [store])
  return null
}

export function useApp(): AppState {
  const state = useContext(AppContext)
  if (!state) throw new Error('useApp outside AppProvider')
  return state
}

export function useLibrary(): Library {
  return useApp().library
}

export function useDocument(): AnthiasDb {
  const { store } = useApp()
  const subscribe = useCallback(
    (onChange: () => void) => store.subscribe(onChange),
    [store],
  )
  return useSyncExternalStore(subscribe, () => store.get())
}

export function useAssets(): Asset[] {
  const doc = useDocument()
  return useMemo(
    () => [...doc.assets].sort((a, b) => a.play_order - b.play_order),
    [doc],
  )
}

export function useSettings(): Settings {
  return useDocument().settings
}

/** Re-renders on a timer so relative phrases ("ends in 3 days") don't
 * go stale on a screen nobody touches for a week. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])

  return now
}
