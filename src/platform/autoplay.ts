// Autoplay policy.
//
// Chrome refuses to start media with sound until the origin has enough
// engagement or a policy says otherwise, and a signage device has
// neither a user clicking around nor, usually, anyone to click. The
// player therefore starts muted and this module reports whether sound
// is actually available, so the UI can say so rather than leaving an
// operator wondering why a video is silent.
//
// The real fixes are deployment-side: the AutoplayAllowed policy on
// managed devices, or --autoplay-policy=no-user-gesture-required. See
// docs/autoplay.md.

export type AutoplayState = 'unknown' | 'allowed' | 'muted-only'

/** A one-frame silent WAV. Enough for the browser to apply its autoplay
 * policy to, and small enough to inline. */
const SILENCE =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA='

export async function probeAutoplay(): Promise<AutoplayState> {
  const audio = document.createElement('audio')
  audio.src = SILENCE
  audio.volume = 0.001

  try {
    await audio.play()
    audio.pause()
    return 'allowed'
  } catch {
    return 'muted-only'
  }
}
