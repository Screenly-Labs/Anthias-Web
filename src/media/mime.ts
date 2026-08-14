// Mimetype and extension handling for uploads and URL assets.
//
// A browser's File.type is often blank (an unknown extension, a file
// dragged from a network share), so the extension is the fallback. The
// mimetype decides which renderer plays the asset, which is why it's
// resolved once at upload rather than guessed at playback.

const BY_EXTENSION: Record<string, string> = {
  // Images
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  // Video
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  ogv: 'video/ogg',
  // Streams
  m3u8: 'application/x-mpegurl',
  mpd: 'application/dash+xml',
}

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'video/quicktime': 'mov',
  'video/x-msvideo': 'avi',
  'video/mpeg': 'mpg',
  'video/ogg': 'ogv',
}

export function extensionOf(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim())
  return match?.[1]?.toLowerCase() ?? ''
}

/** File.type wins when the browser filled it in; otherwise fall back to
 * the extension, then to a generic binary type. */
export function resolveMimetype(file: {
  name: string
  type?: string
}): string {
  const declared = (file.type ?? '').toLowerCase().split(';')[0]?.trim()
  if (declared) return declared

  const byExtension = BY_EXTENSION[extensionOf(file.name)]
  return byExtension ?? 'application/octet-stream'
}

/** Extension to store the file under in OPFS. Derived from the resolved
 * mimetype so the service worker can serve a correct Content-Type even
 * for a file uploaded with no extension at all. */
export function storageExtension(mimetype: string, name: string): string {
  const byMime = EXTENSION_BY_MIME[mimetype.toLowerCase()]
  if (byMime) return byMime
  return extensionOf(name) || 'bin'
}

export function isImage(mimetype: string): boolean {
  return mimetype.toLowerCase().startsWith('image/')
}

export function isVideo(mimetype: string): boolean {
  return mimetype.toLowerCase().startsWith('video/')
}

/** Formats a browser can never decode, whatever the hardware. Rejecting
 * these at upload beats a black screen at 3am. */
const NEVER_DECODABLE = new Set([
  'video/x-matroska',
  'video/x-msvideo',
  'video/mpeg',
  'image/heic',
  'image/heif',
])

export function isKnownUndecodable(mimetype: string): boolean {
  return NEVER_DECODABLE.has(mimetype.toLowerCase())
}

/** Suggested re-encode for a format we refuse. */
export function suggestionFor(mimetype: string): string {
  if (isImage(mimetype)) return 'Convert it to PNG, JPEG or WebP.'
  return 'Re-encode it as H.264 in an MP4 container.'
}
