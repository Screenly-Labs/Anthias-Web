// The playback loop.
//
// Ask the scheduler for the next asset, show it, block until its turn
// is over, repeat. Skips are an abort on the current asset rather than
// a separate code path, so a remote-control press takes effect
// mid-video without unwinding the loop.

import type { Asset } from '../data/types.ts'
import { debugLog } from '../lib/log.ts'
import { anySignal } from '../lib/signals.ts'
import { applyRotation, type Rotation } from './rotation.ts'
import { wait } from './renderers/index.ts'
import {
  Scheduler,
  type SchedulerSource,
  type Shuffle,
} from './scheduler.ts'
import { createSplash } from './splash.ts'
import { Stage } from './stage.ts'
import { Watchdog, classifyFailure, type FailureKind } from './watchdog.ts'

/** How long the splash sits before the scheduler is asked again. Short
 * enough that adding the first asset feels immediate. */
const EMPTY_POLL_MS = 3000

/** Pause after an asset fails to prepare, so a playlist where every
 * entry is broken doesn't spin the CPU. */
const FAILURE_PAUSE_MS = 1000

export type PlayerOptions = {
  now?: () => Date
  shuffle?: Shuffle
  fadeMs?: number
  onError?: (message: string, asset: Asset | null) => void
  onAsset?: (asset: Asset | null) => void
  /** Every playback failure, whether or not it disables the asset. */
  onFailure?: (assetId: string, kind: FailureKind, message: string) => void
  /** An asset that failed often enough to be taken out of rotation. */
  onDisable?: (assetId: string, reason: string) => void
}

export class Player {
  #source: SchedulerSource
  #scheduler: Scheduler
  #stage: Stage
  #container: HTMLDivElement
  #options: PlayerOptions
  #loop: AbortController | null = null
  #current: AbortController | null = null
  #rotation: Rotation | null = null
  #watchdog: Watchdog

  constructor(
    root: HTMLElement,
    source: SchedulerSource,
    options: PlayerOptions = {},
  ) {
    this.#source = source
    this.#options = options
    this.#scheduler = new Scheduler(source, {
      now: options.now,
      shuffle: options.shuffle,
    })

    this.#container = document.createElement('div')
    root.append(this.#container)

    this.#watchdog = new Watchdog({
      onFailure: (assetId, kind, message) =>
        options.onFailure?.(assetId, kind, message),
      onDisable: (assetId, reason) => options.onDisable?.(assetId, reason),
    })

    this.#stage = new Stage(this.#container, {
      fadeMs: options.fadeMs,
      onError: (message, asset) => options.onError?.(message, asset),
    })
  }

  start(): void {
    if (this.#loop) return
    // Bracketing the run makes a restart legible in the log: in
    // development React mounts effects twice, so a pair of identical
    // lines is the framework, not the player playing something twice.
    debugLog('player', 'Player started')
    this.#loop = new AbortController()
    void this.#run(this.#loop.signal)
  }

  stop(): void {
    if (this.#loop) debugLog('player', 'Player stopped')
    this.#current?.abort()
    this.#current = null
    this.#loop?.abort()
    this.#loop = null
  }

  /** Cut to the next asset immediately. */
  skip(): void {
    this.#current?.abort()
  }

  /** Cut back to the previous asset. */
  back(): void {
    this.#scheduler.stepBack()
    this.#current?.abort()
  }

  navigateTo(assetId: string): void {
    this.#scheduler.navigateTo(assetId)
    this.#current?.abort()
  }

  destroy(): void {
    this.stop()
    this.#stage.destroy()
    this.#container.remove()
  }

  async #run(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      const { settings } = this.#source.snapshot()
      this.#syncRotation(settings.screen_rotation)

      const asset = this.#scheduler.next()
      this.#options.onAsset?.(asset)

      if (asset) {
        debugLog(
          'player',
          `Showing "${asset.name ?? asset.asset_id}" for ${
            asset.duration ?? settings.default_duration
          }s (${asset.mimetype ?? 'unknown type'})`,
        )
      } else {
        debugLog('player', 'Nothing scheduled')
      }

      if (!asset) {
        // With the splash off the screen goes black rather than freezing
        // on the last asset's final frame, which would read as a crashed
        // player to anyone walking past.
        if (settings.show_splash) {
          this.#stage.showElement(
            createSplash('Nothing scheduled right now', settings.player_name),
          )
        } else {
          this.#stage.clear()
        }
        await wait(EMPTY_POLL_MS, signal)
        continue
      }

      this.#current = new AbortController()
      const assetSignal = anySignal([signal, this.#current.signal])

      try {
        await this.#stage.present(asset, settings, assetSignal)
        this.#watchdog.succeeded(asset.asset_id)
      } catch (err) {
        // A skip aborts the current asset mid-prepare, which surfaces
        // here as an error. That is the operator's doing, not the
        // asset's, so it must not count towards disabling it.
        if (this.#current?.signal.aborted || signal.aborted) {
          this.#current = null
          continue
        }

        const message = String(err)
        debugLog('player', `"${asset.name ?? asset.asset_id}" failed: ${message}`)
        this.#options.onError?.(message, asset)
        this.#watchdog.failed(asset.asset_id, classifyFailure(err), message)
        await wait(FAILURE_PAUSE_MS, signal)
      } finally {
        this.#current = null
      }
    }
  }

  #syncRotation(value: unknown): void {
    const next = applyRotation(this.#container, value)
    if (next !== this.#rotation) this.#rotation = next
  }
}
