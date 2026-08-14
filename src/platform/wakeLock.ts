// Keeps the screen awake while the player is running.
//
// A wake lock is released by the browser whenever the document is
// hidden, so it has to be re-acquired on every visibility change rather
// than requested once at boot. On a managed kiosk the OS power policy
// should be doing this anyway; the lock is what makes an unmanaged
// desktop or Chromebook behave.

export class ScreenWakeLock {
  #sentinel: WakeLockSentinel | null = null
  #wanted = false
  #onVisibility: () => void

  constructor() {
    this.#onVisibility = () => {
      if (this.#wanted && document.visibilityState === 'visible') {
        void this.#acquire()
      }
    }
  }

  get held(): boolean {
    return this.#sentinel !== null
  }

  async start(): Promise<void> {
    this.#wanted = true
    document.addEventListener('visibilitychange', this.#onVisibility)
    await this.#acquire()
  }

  async stop(): Promise<void> {
    this.#wanted = false
    document.removeEventListener('visibilitychange', this.#onVisibility)

    const sentinel = this.#sentinel
    this.#sentinel = null
    try {
      await sentinel?.release()
    } catch {
      // Already released, or the page is going away.
    }
  }

  async #acquire(): Promise<void> {
    if (this.#sentinel || !('wakeLock' in navigator)) return

    try {
      const sentinel = await navigator.wakeLock.request('screen')
      this.#sentinel = sentinel
      sentinel.addEventListener('release', () => {
        if (this.#sentinel === sentinel) this.#sentinel = null
      })
    } catch {
      // Refused (no permission, battery saver, headless). The player
      // keeps running; the screen may sleep.
    }
  }
}
