// The repository the UI talks to.
//
// There is no API layer, so this is the boundary: the SPA calls these
// methods, they apply a pure mutation to the document and persist it.

import {
  exportBackup,
  readBackup,
  type ExportProgress,
  type RestoreResult,
} from './backup.ts'
import { clampRefreshInterval } from '../player/renderers/web.ts'
import { isAllowedAppUrl } from '../apps/store.ts'
import type { AppManifest, SettingValues } from '../apps/types.ts'
import { mediaFileName, sweepOrphans } from './gc.ts'
import {
  addAsset,
  appendError,
  clearErrors,
  patchAsset,
  removeAsset,
  reorderAssets,
  updateSettings,
  type AssetPatch,
} from './mutations.ts'
import type { DocumentStore } from './store.ts'
import {
  createAsset,
  type Asset,
  type PlaybackError,
  type Settings,
} from './types.ts'
import { OpfsVfs, type Vfs } from './vfs.ts'
import { MEDIA_DIR, MEDIA_PREFIX, mediaUrl } from '../platform/paths.ts'
import { assertRoomFor } from '../platform/quota.ts'
import { computeChecksum } from '../media/checksum.ts'
import { resolveMimetype, storageExtension } from '../media/mime.ts'
import { probe } from '../media/probe.ts'

export type UploadOptions = {
  name?: string
  /** Seconds. Images fall back to the default_duration setting when
   * this is omitted; videos use their own length. */
  duration?: number
}

export class Library {
  #store: DocumentStore
  #vfs: Vfs

  constructor(store: DocumentStore, vfs: Vfs = new OpfsVfs()) {
    this.#store = store
    this.#vfs = vfs
  }

  assets(): Asset[] {
    return [...this.#store.get().assets].sort(
      (a, b) => a.play_order - b.play_order,
    )
  }

  asset(assetId: string): Asset | undefined {
    return this.#store.get().assets.find((item) => item.asset_id === assetId)
  }

  settings(): Settings {
    return this.#store.get().settings
  }

  errors(): PlaybackError[] {
    return this.#store.get().errors
  }

  async create(input: Partial<Asset> = {}): Promise<Asset> {
    const asset = createAsset(input)
    await this.#store.update((draft) => {
      addAsset(draft, asset)
    })
    return this.asset(asset.asset_id) ?? asset
  }

  async update(assetId: string, patch: AssetPatch): Promise<Asset> {
    await this.#store.update((draft) => {
      patchAsset(draft, assetId, patch)
    })
    return this.asset(assetId)!
  }

  /** Removes the record first, then the file. An interrupted delete
   * leaves an orphan for the boot sweep, never a playlist entry
   * pointing at a file that is already gone. */
  async remove(assetId: string): Promise<void> {
    let uri: string | null = null
    await this.#store.update((draft) => {
      uri = removeAsset(draft, assetId)
    })

    const fileName = mediaFileName(uri)
    if (fileName) await this.#vfs.remove(`${MEDIA_DIR}/${fileName}`)
  }

  async reorder(orderedIds: string[]): Promise<void> {
    await this.#store.update((draft) => {
      reorderAssets(draft, orderedIds)
    })
  }

  async setEnabled(assetId: string, isEnabled: boolean): Promise<Asset> {
    return await this.update(assetId, { is_enabled: isEnabled })
  }

  async saveSettings(patch: Partial<Settings>): Promise<Settings> {
    let next: Settings | null = null
    await this.#store.update((draft) => {
      next = updateSettings(draft, patch)
    })
    return next!
  }

  async logError(error: PlaybackError): Promise<void> {
    await this.#store.update((draft) => {
      appendError(draft, error)
    })
  }

  async clearErrors(): Promise<void> {
    await this.#store.update((draft) => {
      clearErrors(draft)
    })
  }

  /** Upload pipeline: resolve the type, refuse what the device can't
   * decode, write the file, then create the record. The record lands
   * last so a failure anywhere above leaves nothing but a sweepable
   * file. */
  async upload(file: File, options: UploadOptions = {}): Promise<Asset> {
    // Checked before the probe: a full disk should be reported before
    // the operator waits for a large file to be examined.
    await assertRoomFor(file.size)

    const mimetype = resolveMimetype(file)
    const probed = await probe(file, mimetype)

    const assetId = crypto.randomUUID().replace(/-/g, '')
    const extension = storageExtension(mimetype, file.name)
    const path = `${MEDIA_DIR}/${assetId}.${extension}`

    await this.#vfs.writeFile(path, file)

    try {
      const checksum = await computeChecksum(file)
      const now = new Date()
      const start = new Date(now.getTime() - 60_000)
      const end = new Date(now.getTime() + 365 * 86400_000)

      return await this.create({
        asset_id: assetId,
        name: options.name ?? file.name,
        uri: mediaUrl(assetId, extension),
        mimetype,
        checksum,
        duration: options.duration ?? probed.durationSeconds,
        is_enabled: true,
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        metadata: {
          ...(probed.width ? { width: probed.width } : {}),
          ...(probed.height ? { height: probed.height } : {}),
        },
      })
    } catch (err) {
      await this.#vfs.remove(path)
      throw err
    }
  }

  /** Assets sharing a checksum. The UI warns rather than blocks: the
   * same clip in two playlist positions is legitimate. */
  duplicatesOf(checksum: string | null): Asset[] {
    if (!checksum) return []
    return this.#store
      .get()
      .assets.filter((asset) => asset.checksum === checksum)
  }

  /** Installs a signage app as an ordinary web asset.
   *
   * The launch URL is built in the UI from the manifest's template, so
   * playback, scheduling and the renderers treat an app exactly like
   * any other web page. What makes it an app is the `metadata.app`
   * stamp, which carries the setting values so the edit form can
   * reopen the configuration the operator last saw.
   *
   * The host check matters: without it, installing an app would be a
   * way to put the app badge, and its config form, on an arbitrary
   * URL. */
  async installApp(params: {
    manifest: AppManifest
    manifestUrl: string
    launchUrl: string
    values: SettingValues
    name: string
    assetId?: string
  }): Promise<Asset> {
    const { manifest, manifestUrl, launchUrl, values, name } = params

    if (!isAllowedAppUrl(launchUrl)) {
      throw new Error('That app is not from a recognised app store.')
    }
    if (manifestUrl && !isAllowedAppUrl(manifestUrl)) {
      throw new Error('That app is not from a recognised app store.')
    }

    const metadata = {
      app: {
        id: manifest.id,
        manifest_url: manifestUrl,
        manifest_version: manifest.manifestVersion,
        values: values as Record<string, unknown>,
      },
      // The manifest's playback hint reuses the per-asset auto-refresh
      // the web renderer already honours, clamped by the same helper.
      ...(manifest.playback?.refreshIntervalS
        ? {
            refresh_interval_s: clampRefreshInterval(
              manifest.playback.refreshIntervalS,
            ),
          }
        : {}),
    }

    if (params.assetId) {
      return await this.update(params.assetId, {
        name,
        uri: launchUrl,
        metadata,
      })
    }

    const now = new Date()
    const end = new Date(now)
    end.setFullYear(end.getFullYear() + 6)

    return await this.create({
      name,
      uri: launchUrl,
      mimetype: 'text/html',
      is_enabled: true,
      start_date: now.toISOString(),
      end_date: end.toISOString(),
      duration: this.settings().default_duration,
      metadata,
    })
  }

  async sweepOrphans(): Promise<string[]> {
    return await sweepOrphans(this.#vfs, this.#store.get().assets)
  }

  /** A zip of the document and every media file. */
  async exportBackup(onProgress?: ExportProgress): Promise<Blob> {
    return await exportBackup(this.#vfs, this.#store.get(), onProgress)
  }

  /** Replaces the library with the contents of an archive.
   *
   * Order matters: the archive is validated and its media written
   * first, so a corrupt file fails before anything is destroyed. Only
   * then is the document swapped, and the sweep afterwards removes the
   * media the old playlist referenced. */
  async restoreBackup(archive: Blob): Promise<RestoreResult> {
    // The compressed size is a lower bound on what the media will
    // occupy, and checking it costs nothing. Failing here beats failing
    // half way through writing the files.
    await assertRoomFor(archive.size)

    const result = await readBackup(this.#vfs, archive)

    await this.#store.update((draft) => {
      // Media URIs carry the base path they were written under, and
      // the service worker only intercepts inside its own scope. An
      // archive from a different base would point every uploaded asset
      // somewhere the worker never sees, and moving origin is exactly
      // what restore is for, so rewrite them.
      draft.assets = result.doc.assets.map((asset) => {
        const fileName = mediaFileName(asset.uri)
        return fileName ? { ...asset, uri: `${MEDIA_PREFIX}${fileName}` } : asset
      })
      draft.settings = result.doc.settings
      draft.errors = result.doc.errors
    })

    await this.sweepOrphans()
    return result
  }
}
