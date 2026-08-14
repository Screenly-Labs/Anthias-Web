import { describe, expect, test } from 'bun:test'

import { DEFAULT_SETTINGS, createAsset, type Settings } from '../data/types.ts'
import { Player } from './player.ts'
import { VideoRenderer } from './renderers/video.ts'
import type { SchedulerSource } from './scheduler.ts'

/** The player asks the source for a snapshot on every turn of the loop,
 * so settings can be changed underneath it the way the Settings page
 * does. */
function source(settings: Partial<Settings> = {}): SchedulerSource {
  const merged = { ...DEFAULT_SETTINGS, ...settings }
  return {
    snapshot: () => ({ assets: [], settings: merged, revision: 1 }),
    getAsset: () => undefined,
  }
}

/** One turn of the loop, plus a margin. Nothing is scheduled in these
 * tests, so the loop reaches the splash branch immediately. */
function afterATurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50))
}

describe('player settings', () => {
  test('shows the splash with the player name when show_splash is on', async () => {
    const root = document.createElement('div')
    const player = new Player(
      root,
      source({ show_splash: true, player_name: 'Lobby screen 3' }),
    )

    player.start()
    await afterATurn()

    expect(root.textContent).toContain('Nothing scheduled right now')
    expect(root.textContent).toContain('Lobby screen 3')
    // An empty screen is when somebody needs to find the way in.
    expect(root.textContent).toContain('Press Esc or Ctrl+M')
    player.destroy()
  })

  test('leaves the screen black when show_splash is off', async () => {
    const root = document.createElement('div')
    const player = new Player(root, source({ show_splash: false }))

    player.start()
    await afterATurn()

    // A frozen last frame reads as a crashed player to anyone walking
    // past, so the stage is cleared rather than left as it was.
    expect(root.textContent).not.toContain('Nothing scheduled')
    expect(root.querySelector('img')).toBeNull()
    player.destroy()
  })

  test('omits the name line when no player name is set', async () => {
    const root = document.createElement('div')
    const player = new Player(
      root,
      source({ show_splash: true, player_name: '' }),
    )

    player.start()
    await afterATurn()

    expect(root.textContent).toContain('Nothing scheduled right now')
    // The status line and the hint, with no empty name line between.
    expect(root.querySelectorAll('p')).toHaveLength(2)
    player.destroy()
  })

  test('applies screen_rotation to the stage', async () => {
    const root = document.createElement('div')
    const player = new Player(root, source({ screen_rotation: 90 }))

    player.start()
    await afterATurn()

    const stage = root.firstElementChild as HTMLElement
    expect(stage.style.transform).toContain('rotate(90deg)')
    // A quarter turn swaps the axes, or the picture is letterboxed into
    // the wrong shape.
    expect(stage.style.width).toBe('100vh')
    expect(stage.style.height).toBe('100vw')
    player.destroy()
  })

  test('fills the screen the normal way round at 0 degrees', async () => {
    const root = document.createElement('div')
    const player = new Player(root, source({ screen_rotation: 0 }))

    player.start()
    await afterATurn()

    const stage = root.firstElementChild as HTMLElement
    expect(stage.style.transform).toContain('rotate(0deg)')
    expect(stage.style.width).toBe('100vw')
    expect(stage.style.height).toBe('100vh')
    player.destroy()
  })
})

describe('audio_muted', () => {
  const context = (settings: Partial<Settings>) => ({
    settings: { ...DEFAULT_SETTINGS, ...settings },
    onError: () => {},
  })

  test('mutes the video element when the setting is on', () => {
    const renderer = new VideoRenderer(
      createAsset({ uri: 'https://example.com/clip.mp4', mimetype: 'video/mp4' }),
      context({ audio_muted: true }),
    )

    expect((renderer.element as HTMLVideoElement).muted).toBe(true)
    renderer.destroy()
  })

  test('leaves sound on when the setting is off', () => {
    const renderer = new VideoRenderer(
      createAsset({ uri: 'https://example.com/clip.mp4', mimetype: 'video/mp4' }),
      context({ audio_muted: false }),
    )

    expect((renderer.element as HTMLVideoElement).muted).toBe(false)
    renderer.destroy()
  })
})
