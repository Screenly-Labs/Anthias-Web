// Serialises writes so the player tab and a management tab can't
// interleave a read-modify-write on the same document.
//
// navigator.locks is cross-tab; the promise-chain fallback only covers
// this context, which is enough for tests and for the odd runtime that
// hasn't got the Web Locks API.

const chains = new Map<string, Promise<unknown>>()

export async function withLock<T>(
  name: string,
  fn: () => Promise<T>,
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return (await navigator.locks.request(name, fn)) as T
  }

  const previous = chains.get(name) ?? Promise.resolve()
  const next = previous.then(fn, fn)
  chains.set(
    name,
    next.catch(() => {}),
  )
  return next
}
