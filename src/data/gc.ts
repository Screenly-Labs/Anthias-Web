// Orphan sweep.
//
// Uploads write the file before the record, so an interrupted upload
// leaves a file nothing points at. Deleting an asset writes the record
// first for the same reason. Both failure modes converge here: at boot,
// any file under media/ that no asset references is removed.

import { MEDIA_DIR } from '../platform/paths.ts'
import type { Asset } from './types.ts'
import type { Vfs } from './vfs.ts'

/** File names under media/ that no asset references. Pure, so the rule
 * is testable without a filesystem. */
export function orphanNames(files: string[], assets: Asset[]): string[] {
  const referenced = new Set<string>()
  for (const asset of assets) {
    const name = mediaFileName(asset.uri)
    if (name) referenced.add(name)
  }
  return files.filter((file) => !referenced.has(file))
}

/** The media file an asset uri points at, or null for a remote URL. */
export function mediaFileName(uri: string | null): string | null {
  if (!uri) return null
  if (/^[a-z]+:\/\//i.test(uri)) return null

  const path = uri.split('?')[0]?.split('#')[0] ?? ''
  const marker = `/${MEDIA_DIR}/`
  const index = path.lastIndexOf(marker)
  if (index === -1) return null

  const name = path.slice(index + marker.length)
  return name && !name.includes('/') ? name : null
}

export async function sweepOrphans(
  vfs: Vfs,
  assets: Asset[],
): Promise<string[]> {
  const files = await vfs.list(MEDIA_DIR)
  const orphans = orphanNames(files, assets)

  for (const name of orphans) {
    await vfs.remove(`${MEDIA_DIR}/${name}`)
  }
  return orphans
}
