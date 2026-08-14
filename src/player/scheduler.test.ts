import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_SETTINGS,
  createAsset,
  type Asset,
  type Settings,
} from '../data/types.ts'
import {
  RESHUFFLE_AFTER_CYCLES,
  Scheduler,
  WINDOWED_DEADLINE_CAP_SECONDS,
  computeDeadline,
  generateAssetList,
  type SchedulerSource,
} from './scheduler.ts'
import { isActive } from './activeWindow.ts'

function local(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
): Date {
  return new Date(year, month - 1, day, hour, minute, 0, 0)
}

const NOW = local(2026, 8, 13, 12)

function asset(name: string, partial: Partial<Asset> = {}): Asset {
  return createAsset({
    asset_id: name,
    name,
    is_enabled: true,
    start_date: local(2026, 1, 1).toISOString(),
    end_date: local(2027, 1, 1).toISOString(),
    ...partial,
  })
}

function names(assets: Asset[]): string[] {
  return assets.map((item) => item.name ?? '')
}

/** Deterministic stand-in for the crypto shuffle: reverses in place, so
 * "did a shuffle happen" is observable without randomness. */
function reverseShuffle<T>(items: T[]): void {
  items.reverse()
}

/** A shuffle that produces a different permutation on each call.
 * An end-of-cycle reshuffle is skipped when the new order happens to
 * match the current one, so a fixed permutation would make a real
 * reshuffle invisible. */
function rotatingShuffle() {
  let calls = 0
  return <T>(items: T[]): void => {
    calls += 1
    if (items.length < 2) return
    const offset = calls % items.length
    items.push(...items.splice(0, offset))
  }
}

class FakeSource implements SchedulerSource {
  assets: Asset[]
  settings: Settings
  revision = 0

  constructor(assets: Asset[], settings: Partial<Settings> = {}) {
    this.assets = assets
    this.settings = { ...DEFAULT_SETTINGS, ...settings }
  }

  snapshot() {
    return {
      assets: this.assets,
      settings: this.settings,
      revision: this.revision,
    }
  }

  getAsset(assetId: string): Asset | undefined {
    return this.assets.find((item) => item.asset_id === assetId)
  }

  /** Stand-in for a write through DocumentStore. */
  commit(assets: Asset[]): void {
    this.assets = assets
    this.revision += 1
  }
}

describe('generateAssetList', () => {
  test('keeps only active assets, ordered by play_order', () => {
    const assets = [
      asset('third', { play_order: 2 }),
      asset('first', { play_order: 0 }),
      asset('disabled', { play_order: 1, is_enabled: false }),
      asset('second', { play_order: 1 }),
      asset('undated', { play_order: 3, end_date: null }),
    ]

    const { playlist } = generateAssetList(assets, DEFAULT_SETTINGS, NOW)

    expect(names(playlist)).toEqual(['first', 'second', 'third'])
  })

  test('shuffles only when the setting is on', () => {
    const assets = [asset('a', { play_order: 0 }), asset('b', { play_order: 1 })]

    const plain = generateAssetList(assets, DEFAULT_SETTINGS, NOW, reverseShuffle)
    const shuffled = generateAssetList(
      assets,
      { ...DEFAULT_SETTINGS, shuffle_playlist: true },
      NOW,
      reverseShuffle,
    )

    expect(names(plain.playlist)).toEqual(['a', 'b'])
    expect(names(shuffled.playlist)).toEqual(['b', 'a'])
  })
})

describe('computeDeadline', () => {
  test('is null when nothing changes in the future', () => {
    const assets = [
      asset('past', {
        start_date: local(2020, 1, 1).toISOString(),
        end_date: local(2030, 1, 1).toISOString(),
      }),
    ]
    // end_date is in the future, so it is the deadline; drop it and
    // there is nothing left to wait for.
    const active = [true]
    expect(computeDeadline(assets, active, NOW)?.getFullYear()).toBe(2030)

    const expired = [
      asset('expired', {
        start_date: local(2020, 1, 1).toISOString(),
        end_date: local(2021, 1, 1).toISOString(),
      }),
    ]
    expect(computeDeadline(expired, [false], NOW)).toBeNull()
  })

  test('takes the soonest boundary', () => {
    const assets = [
      asset('ends-soon', {
        end_date: local(2026, 8, 13, 18).toISOString(),
      }),
      asset('ends-later', {
        end_date: local(2026, 8, 20).toISOString(),
      }),
      asset('starts-tomorrow', {
        start_date: local(2026, 8, 14).toISOString(),
        end_date: local(2026, 8, 20).toISOString(),
      }),
    ]

    const deadline = computeDeadline(assets, [true, true, false], NOW)

    expect(deadline?.getTime()).toBe(local(2026, 8, 13, 18).getTime())
  })

  test('caps at 60 seconds while a windowed asset is in range', () => {
    const assets = [
      asset('windowed', {
        play_time_from: '09:00:00',
        play_time_to: '17:00:00',
        end_date: local(2027, 1, 1).toISOString(),
      }),
    ]

    const deadline = computeDeadline(assets, [true], NOW)

    expect(deadline?.getTime()).toBe(
      NOW.getTime() + WINDOWED_DEADLINE_CAP_SECONDS * 1000,
    )
  })

  test('ignores the cap for a windowed asset outside its date range', () => {
    const assets = [
      asset('future-windowed', {
        play_days: [1],
        start_date: local(2026, 9, 1).toISOString(),
        end_date: local(2026, 10, 1).toISOString(),
      }),
    ]

    const deadline = computeDeadline(assets, [false], NOW)

    expect(deadline?.getTime()).toBe(local(2026, 9, 1).getTime())
  })
})

describe('Scheduler iteration', () => {
  test('cycles through the playlist and wraps', () => {
    const source = new FakeSource([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1 }),
    ])
    const scheduler = new Scheduler(source, { now: () => NOW })

    expect(scheduler.next()?.name).toBe('a')
    expect(scheduler.next()?.name).toBe('b')
    expect(scheduler.next()?.name).toBe('a')
  })

  test('returns null for an empty playlist', () => {
    const scheduler = new Scheduler(new FakeSource([]), { now: () => NOW })

    expect(scheduler.next()).toBeNull()
    expect(scheduler.currentAssetId).toBeNull()
  })

  test('stepBack replays the previous asset', () => {
    const source = new FakeSource([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1 }),
      asset('c', { play_order: 2 }),
    ])
    const scheduler = new Scheduler(source, { now: () => NOW })

    scheduler.next() // a
    scheduler.next() // b
    scheduler.stepBack()

    expect(scheduler.next()?.name).toBe('a')
    expect(scheduler.next()?.name).toBe('b')
  })

  test('navigateTo jumps to an asset outside the rotation', () => {
    const source = new FakeSource([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1 }),
    ])
    const scheduler = new Scheduler(source, { now: () => NOW })
    scheduler.navigateTo('b')

    expect(scheduler.next()?.name).toBe('b')
    // The rotation itself is untouched by the detour.
    expect(scheduler.next()?.name).toBe('a')
  })

  test('navigateTo skips an asset that is still processing', () => {
    const source = new FakeSource([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1, is_processing: true }),
    ])
    const scheduler = new Scheduler(source, { now: () => NOW })
    scheduler.navigateTo('b')

    expect(scheduler.next()?.name).toBe('a')
  })
})

describe('Scheduler refresh', () => {
  test('picks up a new revision', () => {
    const source = new FakeSource([asset('a', { play_order: 0 })])
    const scheduler = new Scheduler(source, { now: () => NOW })
    scheduler.next()

    source.commit([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1 }),
    ])

    // The refresh happens on the next call, not on the write.
    expect(names(scheduler.assets)).toEqual(['a'])

    // Index sat at 0 (a one-item list wraps to itself), and
    // update_playlist keeps the position, so the new asset comes round
    // on the following iteration rather than immediately.
    expect(scheduler.next()?.name).toBe('a')
    expect(names(scheduler.assets)).toEqual(['a', 'b'])
    expect(scheduler.next()?.name).toBe('b')
  })

  test('keeps the position when an asset is appended', () => {
    const source = new FakeSource([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1 }),
    ])
    const scheduler = new Scheduler(source, { now: () => NOW })
    scheduler.next() // a, index -> 1

    source.commit([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1 }),
      asset('c', { play_order: 2 }),
    ])

    expect(scheduler.next()?.name).toBe('b')
  })

  test('re-evaluates when the deadline passes', () => {
    const windowed = asset('windowed', {
      play_time_from: '09:00:00',
      play_time_to: '17:00:00',
    })
    const source = new FakeSource([windowed])

    let now = local(2026, 8, 13, 16, 59)
    const scheduler = new Scheduler(source, { now: () => now })

    expect(scheduler.next()?.name).toBe('windowed')
    expect(isActive(windowed, now)).toBe(true)

    // Past 17:00 the window closes. Nothing wrote to the document, so
    // only the deadline can trigger the re-evaluation.
    now = local(2026, 8, 13, 17, 1)

    expect(scheduler.next()).toBeNull()
  })

  test('leaves the play-through alone when nothing changed', () => {
    const source = new FakeSource([
      asset('a', { play_order: 0 }),
      asset('b', { play_order: 1 }),
      asset('c', { play_order: 2 }),
    ])
    const scheduler = new Scheduler(source, { now: () => NOW })

    scheduler.next() // a
    scheduler.updatePlaylist()

    expect(scheduler.next()?.name).toBe('b')
  })
})

describe('Scheduler shuffle', () => {
  test('preserves order while membership is unchanged', () => {
    const source = new FakeSource(
      [asset('a', { play_order: 0 }), asset('b', { play_order: 1 })],
      { shuffle_playlist: true },
    )
    const scheduler = new Scheduler(source, {
      now: () => NOW,
      shuffle: reverseShuffle,
    })

    const order = names(scheduler.assets)
    // A cap-driven refresh reshuffles inside generateAssetList; the
    // membership check is what stops that reaching the play-through.
    scheduler.updatePlaylist()

    expect(names(scheduler.assets)).toEqual(order)
  })

  test('adopts field edits without reordering', () => {
    const source = new FakeSource(
      [asset('a', { play_order: 0 }), asset('b', { play_order: 1 })],
      { shuffle_playlist: true },
    )
    const scheduler = new Scheduler(source, {
      now: () => NOW,
      shuffle: reverseShuffle,
    })
    const order = names(scheduler.assets)

    source.commit([
      asset('a', { play_order: 0, duration: 42 }),
      asset('b', { play_order: 1 }),
    ])
    scheduler.updatePlaylist()

    expect(names(scheduler.assets)).toEqual(order)
    expect(
      scheduler.assets.find((item) => item.name === 'a')?.duration,
    ).toBe(42)
  })

  test('reshuffles at the end of a cycle', () => {
    const source = new FakeSource(
      [
        asset('a', { play_order: 0 }),
        asset('b', { play_order: 1 }),
        asset('c', { play_order: 2 }),
      ],
      { shuffle_playlist: true },
    )
    const scheduler = new Scheduler(source, {
      now: () => NOW,
      shuffle: rotatingShuffle(),
    })

    const before = names(scheduler.assets)
    scheduler.counter = RESHUFFLE_AFTER_CYCLES
    scheduler.refreshPlaylist()

    expect(names(scheduler.assets)).not.toEqual(before)
    expect([...names(scheduler.assets)].sort()).toEqual(['a', 'b', 'c'])
    expect(scheduler.counter).toBe(0)
  })

  test('counts a play-through each time the index wraps', () => {
    const source = new FakeSource(
      [asset('a', { play_order: 0 }), asset('b', { play_order: 1 })],
      { shuffle_playlist: true },
    )
    const scheduler = new Scheduler(source, {
      now: () => NOW,
      shuffle: reverseShuffle,
    })

    scheduler.next()
    expect(scheduler.counter).toBe(0)
    scheduler.next()
    expect(scheduler.counter).toBe(1)
  })
})
