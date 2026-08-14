// Storage pressure.
//
// OPFS writes fail with a QuotaExceededError once the origin's share of
// the disk is used up, and that failure lands mid-upload, after the
// operator has waited for a large file. Checking first turns it into a
// refusal with a number in it. The headroom exists because the quota is
// shared with the document, the service worker cache and, on a shared
// origin, whatever else lives there.

/** Keep this much of the quota free rather than filling it exactly. */
export const HEADROOM_BYTES = 50 * 1024 * 1024

export class StorageFullError extends Error {
  readonly needed: number
  readonly available: number

  constructor(needed: number, available: number) {
    super('Not enough storage space for this file.')
    this.name = 'StorageFullError'
    this.needed = needed
    this.available = available
  }
}

export type QuotaSnapshot = {
  usage: number | null
  quota: number | null
}

/** Bytes that can still be written, or null when the browser won't say.
 * A null answer means "go ahead": refusing an upload on a guess is
 * worse than letting the write fail. */
export function availableBytes(snapshot: QuotaSnapshot): number | null {
  if (snapshot.quota === null || snapshot.usage === null) return null
  return Math.max(0, snapshot.quota - snapshot.usage - HEADROOM_BYTES)
}

export function hasRoomFor(size: number, snapshot: QuotaSnapshot): boolean {
  const available = availableBytes(snapshot)
  return available === null || size <= available
}

export async function assertRoomFor(size: number): Promise<void> {
  if (!navigator.storage?.estimate) return

  const estimate = await navigator.storage.estimate()
  const snapshot: QuotaSnapshot = {
    usage: estimate.usage ?? null,
    quota: estimate.quota ?? null,
  }

  if (!hasRoomFor(size, snapshot)) {
    throw new StorageFullError(size, availableBytes(snapshot) ?? 0)
  }
}
