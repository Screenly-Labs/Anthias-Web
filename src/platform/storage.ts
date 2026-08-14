// Storage diagnostics and the persistence request.
//
// OPFS is evictable by default: if the device runs low on disk the
// origin's data can be cleared, taking the playlist and every uploaded
// file with it. A player that has been asked to run unattended for
// months should hold the persistent grant, and should say so loudly
// when it doesn't.

export type StorageInfo = {
  supported: boolean
  persisted: boolean
  usage: number | null
  quota: number | null
}

export async function getStorageInfo(): Promise<StorageInfo> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { supported: false, persisted: false, usage: null, quota: null }
  }

  const [persisted, estimate] = await Promise.all([
    navigator.storage.persisted?.() ?? Promise.resolve(false),
    navigator.storage.estimate?.() ?? Promise.resolve({}),
  ])

  return {
    supported: typeof navigator.storage.getDirectory === 'function',
    persisted,
    usage: estimate.usage ?? null,
    quota: estimate.quota ?? null,
  }
}

/** Ask for the persistent bucket. In an installed PWA or a kiosk session
 * this is normally granted without a prompt; in a plain tab it may be
 * refused, which is worth surfacing rather than retrying. */
export async function requestPersistence(): Promise<boolean> {
  if (!navigator.storage?.persist) return false
  return await navigator.storage.persist()
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null) return 'unknown'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KiB', 'MiB', 'GiB', 'TiB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
}
