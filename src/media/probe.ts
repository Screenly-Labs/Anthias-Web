// Upload-time probing and the decode gate.
//
// The gate is the point of this file: a file the device cannot decode
// must be refused while someone is standing there, with a reason and a
// fix, rather than becoming a black screen at 3am. Three checks, cheap
// to expensive: a deny list of containers no browser plays, the
// browser's own canPlayType, then actually asking it to load the file.
//
// No WASM here yet. mediainfo.js earns its place when a file gets past
// this and still fails, not before.

import { isImage, isKnownUndecodable, isVideo, suggestionFor } from './mime.ts'

export type ProbeResult = {
  width: number | null
  height: number | null
  /** Seconds, matching the asset model. Null for images and for videos
   * with an unknown duration (live streams, some fragmented MP4). */
  durationSeconds: number | null
}

export class UnplayableFileError extends Error {
  readonly suggestion: string

  constructor(message: string, suggestion: string) {
    super(message)
    this.name = 'UnplayableFileError'
    this.suggestion = suggestion
  }
}

/** How long to wait for metadata before calling the file broken. */
const PROBE_TIMEOUT_MS = 15000

export async function probe(blob: Blob, mimetype: string): Promise<ProbeResult> {
  if (isKnownUndecodable(mimetype)) {
    throw new UnplayableFileError(
      `This browser cannot decode ${mimetype}.`,
      suggestionFor(mimetype),
    )
  }

  if (isImage(mimetype)) return await probeImage(blob, mimetype)
  if (isVideo(mimetype)) return await probeVideo(blob, mimetype)

  // Anything else is treated as a web asset, which has no file to probe.
  return { width: null, height: null, durationSeconds: null }
}

export async function probeImage(
  blob: Blob,
  mimetype: string,
): Promise<ProbeResult> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob)
  } catch (err) {
    throw new UnplayableFileError(
      `The image could not be decoded (${String(err)}).`,
      suggestionFor(mimetype),
    )
  }

  const result = {
    width: bitmap.width,
    height: bitmap.height,
    durationSeconds: null,
  }
  bitmap.close()
  return result
}

export async function probeVideo(
  blob: Blob,
  mimetype: string,
): Promise<ProbeResult> {
  if (canPlay(mimetype) === '') {
    throw new UnplayableFileError(
      `This browser reports it cannot play ${mimetype}.`,
      suggestionFor(mimetype),
    )
  }

  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.preload = 'metadata'
  video.muted = true
  video.src = url

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('timed out reading metadata')),
        PROBE_TIMEOUT_MS,
      )
      const done = (err?: Error) => {
        clearTimeout(timer)
        video.removeEventListener('loadedmetadata', onLoaded)
        video.removeEventListener('error', onError)
        if (err) reject(err)
        else resolve()
      }
      const onLoaded = () => done()
      const onError = () =>
        done(new Error(video.error?.message ?? 'decode failed'))

      video.addEventListener('loadedmetadata', onLoaded, { once: true })
      video.addEventListener('error', onError, { once: true })
    })

    // A file whose metadata parses but has no video track (audio-only,
    // or a container the demuxer accepted and then gave up on) would
    // play as a black rectangle.
    if (!video.videoWidth || !video.videoHeight) {
      throw new UnplayableFileError(
        'The file has no playable video track.',
        suggestionFor(mimetype),
      )
    }

    const duration = Number.isFinite(video.duration) ? video.duration : null
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      durationSeconds: duration !== null ? Math.max(1, Math.round(duration)) : null,
    }
  } catch (err) {
    if (err instanceof UnplayableFileError) throw err
    throw new UnplayableFileError(
      `The video could not be read (${err instanceof Error ? err.message : String(err)}).`,
      suggestionFor(mimetype),
    )
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

/** '', 'maybe' or 'probably'. An empty string is a definite no, which is
 * the only answer worth acting on: 'maybe' means the browser wants to
 * see the codecs, which we only learn by loading the file. */
export function canPlay(mimetype: string): string {
  const video = document.createElement('video')
  return video.canPlayType(mimetype)
}
