// Content key for dedupe.
//
// crypto.subtle.digest wants the whole file in memory, which is fine for
// an image and wasteful for a 2 GB video. For files above the threshold
// the key is the digest of the size plus the head and tail, which is
// enough to spot "the operator uploaded the same clip twice" without
// reading gigabytes. It is not a integrity check and shouldn't be used
// as one.

const WHOLE_FILE_LIMIT = 16 * 1024 * 1024
const SAMPLE_BYTES = 4 * 1024 * 1024

export async function computeChecksum(file: Blob): Promise<string> {
  const parts: BlobPart[] = [new TextEncoder().encode(`${file.size}:`)]

  if (file.size <= WHOLE_FILE_LIMIT) {
    parts.push(file)
  } else {
    parts.push(file.slice(0, SAMPLE_BYTES))
    parts.push(file.slice(file.size - SAMPLE_BYTES))
  }

  const buffer = await new Blob(parts).arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return toHex(digest)
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}
