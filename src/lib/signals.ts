// Combining abort signals.
//
// This is a one-line wrapper on purpose, to keep the reasoning attached
// to it. The obvious hand-rolled version (add an abort listener to each
// input, never remove it) leaks on a long-lived signal: the player loop
// combines its loop signal with a fresh per-asset signal for every asset
// it shows, so on a device that runs for months those listeners
// accumulate on the loop signal forever. AbortSignal.any() removes its
// listeners once one of the inputs wins, and is available in every
// Chromium this project supports.

export function anySignal(signals: AbortSignal[]): AbortSignal {
  return AbortSignal.any(signals)
}
