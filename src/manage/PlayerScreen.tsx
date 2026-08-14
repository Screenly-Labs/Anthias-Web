// The root route: the player, fullscreen, with the ways into the
// management UI.
//
// In kiosk there is no second window and often no keyboard, so there
// are two doors: Ctrl+M (or Escape, which is harmless in kiosk since
// there is nothing to exit) and five taps in the top-right corner.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react'
import { useNavigate } from 'react-router-dom'

import type { Library } from '../data/library.ts'
import type { DocumentStore } from '../data/store.ts'
import { Heartbeat } from '../player/heartbeat.ts'
import { Player } from '../player/player.ts'
import { storeSource } from '../player/scheduler.ts'
import { listenForExtension } from '../platform/extension.ts'
import { ScreenWakeLock } from '../platform/wakeLock.ts'
import { useApp, useLibrary } from './state.tsx'
import { usePageTitle } from './useTitle.ts'

/** Everything one run of the player owns, held so that a StrictMode
 * remount can adopt it instead of rebuilding it. */
type PlaybackSession = {
  store: DocumentStore
  library: Library
  player: Player
  stop: () => void
  pendingStop: ReturnType<typeof setTimeout> | null
}

/** Stops the session on the next macrotask, unless a setup that runs
 * first claims it. A real unmount has nothing to claim it, so the
 * teardown lands a tick later than it otherwise would. */
function deferStop(
  session: PlaybackSession,
  ref: MutableRefObject<PlaybackSession | null>,
): void {
  session.pendingStop = setTimeout(() => {
    session.stop()
    if (ref.current === session) ref.current = null
  }, 0)
}

const TAP_TARGET_FRACTION = 0.2
const TAPS_REQUIRED = 5
const TAP_WINDOW_MS = 3000

export function PlayerScreen() {
  const { store } = useApp()
  const library = useLibrary()
  const navigate = useNavigate()
  const hostRef = useRef<HTMLDivElement | null>(null)
  const playerRef = useRef<Player | null>(null)
  const sessionRef = useRef<PlaybackSession | null>(null)
  const taps = useRef<number[]>([])
  const [hint, setHint] = useState(false)

  // No page part on the player: the tab is just the screen's name.
  usePageTitle()

  const openManage = useCallback(() => navigate('/manage'), [navigate])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    // React runs an effect setup, cleanup and setup again in
    // development, which would tear the player down and build it back up
    // a few milliseconds after the page loads. Nothing breaks, but the
    // debug log fills with paired start/stop lines that read like a
    // fault, and every asset's first turn is cut short.
    //
    // So the session outlives a cleanup by one macrotask: an immediate
    // second setup adopts it, and a real unmount lets the teardown run.
    // The refs survive because a StrictMode remount replays effects
    // without recreating the component's DOM.
    const held = sessionRef.current
    if (held) {
      if (held.pendingStop !== null) {
        clearTimeout(held.pendingStop)
        held.pendingStop = null
      }
      if (held.store === store && held.library === library) {
        playerRef.current = held.player
        return () => deferStop(held, sessionRef)
      }
      // Different document or library: this is a genuine restart, so the
      // old session goes now rather than being adopted.
      held.stop()
      sessionRef.current = null
    }

    listenForExtension()

    const wakeLock = new ScreenWakeLock()
    void wakeLock.start()

    // A main thread that goes quiet for half a minute has stopped being
    // a signage player. Reloading is the strongest thing the page can do
    // to itself; anything beyond it needs the extension.
    //
    // Both of these are created before the player, because start()
    // calls onAsset synchronously.
    const heartbeat = new Heartbeat()
    heartbeat.start({
      onStall: (gapMs) => {
        void library
          .logError({
            at: Date.now(),
            asset_id: null,
            kind: 'stall',
            message: `Main thread stalled for ${Math.round(gapMs / 1000)}s, reloading`,
          })
          .finally(() => window.location.reload())
      },
    })

    const player = new Player(host, storeSource(store), {
      onAsset: (asset) => heartbeat.update({ assetId: asset?.asset_id ?? null }),
      onFailure: (assetId, kind, message) => {
        void library.logError({
          at: Date.now(),
          asset_id: assetId,
          kind,
          message,
        })
      },
      onDisable: (assetId, reason) => {
        // Taking a broken asset out of rotation is a change to the
        // playlist, so it is written to the document and shows up in
        // the schedule as disabled rather than silently skipped.
        void library.setEnabled(assetId, false)
        void library.logError({
          at: Date.now(),
          asset_id: assetId,
          kind: 'unknown',
          message: reason,
        })
      },
    })
    playerRef.current = player
    player.start()

    const session: PlaybackSession = {
      store,
      library,
      player,
      pendingStop: null,
      stop: () => {
        player.destroy()
        if (playerRef.current === player) playerRef.current = null
        void wakeLock.stop()
        heartbeat.stop()
      },
    }
    sessionRef.current = session

    return () => deferStop(session, sessionRef)
  }, [store, library])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') playerRef.current?.skip()
      else if (event.key === 'ArrowLeft') playerRef.current?.back()
      else if (event.key === 'Escape' || (event.ctrlKey && event.key === 'm')) {
        openManage()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openManage])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const inCorner =
        event.clientX > window.innerWidth * (1 - TAP_TARGET_FRACTION) &&
        event.clientY < window.innerHeight * TAP_TARGET_FRACTION
      if (!inCorner) {
        taps.current = []
        return
      }

      const now = event.timeStamp
      taps.current = [...taps.current, now].filter(
        (stamp) => now - stamp < TAP_WINDOW_MS,
      )

      if (taps.current.length >= TAPS_REQUIRED) {
        taps.current = []
        openManage()
        return
      }

      // Only acknowledge once the operator is clearly doing it on
      // purpose, so a passer-by touching the screen sees nothing.
      if (taps.current.length >= 3) {
        setHint(true)
        setTimeout(() => setHint(false), 1200)
      }
    },
    [openManage],
  )

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: '#000' }}
      onPointerDown={onPointerDown}
    >
      <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />

      {hint && (
        <div
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            padding: '0.4rem 0.7rem',
            borderRadius: '999px',
            background: 'rgba(0,0,0,0.6)',
            color: '#fff',
            font: '600 0.75rem "Plus Jakarta Sans", sans-serif',
            pointerEvents: 'none',
          }}
        >
          Keep tapping to open settings
        </div>
      )}
    </div>
  )
}
