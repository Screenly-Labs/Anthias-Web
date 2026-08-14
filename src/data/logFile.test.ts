import { afterEach, describe, expect, test } from 'bun:test'

import {
  clearLog,
  debugLog,
  getLogEntries,
  setDebugLogging,
  setLogSink,
} from '../lib/log.ts'
import { LOG_PATH, LogFile, trimToTail } from './logFile.ts'
import { MemoryVfs } from './memoryVfs.ts'

class CountingVfs extends MemoryVfs {
  appends = 0
  rewrites = 0

  override async appendText(path: string, text: string): Promise<void> {
    this.appends += 1
    await super.appendText(path, text)
  }

  override async writeText(path: string, text: string): Promise<void> {
    this.rewrites += 1
    await super.writeText(path, text)
  }
}

afterEach(() => {
  setDebugLogging(false)
  setLogSink(null)
})

describe('trimToTail', () => {
  test('leaves a file that is under the cap alone', () => {
    expect(trimToTail('one\ntwo\n', 100)).toBe('one\ntwo\n')
  })

  test('drops the oldest lines and never starts mid-entry', () => {
    const text = 'first line\nsecond line\nthird line\n'

    expect(trimToTail(text, 20)).toBe('third line\n')
  })
})

describe('LogFile', () => {
  test('appends new entries instead of rewriting the history', async () => {
    const vfs = new CountingVfs()
    const file = new LogFile(vfs)
    await file.start()
    setDebugLogging(true)

    debugLog('player', 'one')
    await file.flush()
    debugLog('player', 'two')
    await file.flush()

    // Two appends (the first carries the "logging on" entry with it) and
    // no rewrite: a write costs the length of what was logged, not the
    // length of the file.
    expect(vfs.appends).toBe(2)
    expect(vfs.rewrites).toBe(0)

    const text = (await vfs.readText(LOG_PATH)) ?? ''
    expect(text.trim().split('\n').map((line) => line.split('] ')[1])).toEqual([
      'Debug logging on',
      'one',
      'two',
    ])
    file.stop()
  })

  test('batches a burst into one write', async () => {
    const vfs = new CountingVfs()
    const file = new LogFile(vfs)
    await file.start()
    setDebugLogging(true)

    for (let index = 0; index < 20; index += 1) debugLog('player', `${index}`)
    await file.flush()

    expect(vfs.appends).toBe(1)
    expect(((await vfs.readText(LOG_PATH)) ?? '').trim().split('\n')).toHaveLength(21)
    file.stop()
  })

  test('trims itself once it crosses the cap, keeping the newest half', async () => {
    const vfs = new CountingVfs()
    const file = new LogFile(vfs, 4000)
    await file.start()
    setDebugLogging(true)

    for (let index = 0; index < 200; index += 1) {
      debugLog('player', `entry ${index}`)
      await file.flush()
    }

    const text = (await vfs.readText(LOG_PATH)) ?? ''
    expect(text.length).toBeLessThanOrEqual(4000)
    expect(text).toContain('entry 199')
    expect(text).not.toContain('entry 0 ')
    // The oldest surviving line is whole, not a fragment of one.
    expect(text.split('\n')[0]).toMatch(/^\S+ \[player\] entry \d+$/)
    file.stop()
  })

  test('writes what was logged before it started, so startup is on disk', async () => {
    const vfs = new CountingVfs()
    // Logging is switched on before the file is ready: startup happens in
    // that window, and startup is what someone reads after a crash.
    setDebugLogging(true)
    debugLog('player', 'Player started')

    const file = new LogFile(vfs)
    await file.start()
    debugLog('player', 'Showing "Lobby loop"')
    await file.flush()

    const text = (await vfs.readText(LOG_PATH)) ?? ''
    expect(text.trim().split('\n').map((line) => line.split('] ')[1])).toEqual([
      'Debug logging on',
      'Player started',
      'Showing "Lobby loop"',
    ])
    file.stop()
  })

  test('does not write the history it just read back out again', async () => {
    const vfs = new CountingVfs()
    const before = new LogFile(vfs)
    await before.start()
    setDebugLogging(true)
    debugLog('player', 'first session')
    await before.flush()
    before.stop()

    // A reload, then the double mount React does in development.
    setDebugLogging(false)
    setDebugLogging(true)
    const after = new LogFile(vfs)
    // Overlapping, the way React's double mount calls it: both start
    // before either has finished reading the file.
    await Promise.all([after.start(), after.start()])
    debugLog('player', 'second session')
    await after.flush()

    const messages = ((await vfs.readText(LOG_PATH)) ?? '')
      .trim()
      .split('\n')
      .map((line) => line.split('] ')[1])
    expect(messages).toEqual([
      'Debug logging on',
      'first session',
      'Debug logging on',
      'second session',
    ])
    after.stop()
  })

  test('brings the previous session back after a reload', async () => {
    const vfs = new CountingVfs()
    const before = new LogFile(vfs)
    await before.start()
    setDebugLogging(true)
    debugLog('player', 'before the reload')
    await before.flush()
    before.stop()

    // A reload: the buffer is gone, the file is not.
    setDebugLogging(false)
    setDebugLogging(true)
    debugLog('player', 'after the reload')
    const after = new LogFile(vfs)
    await after.start()

    expect(getLogEntries().map((entry) => entry.message)).toEqual([
      'Debug logging on',
      'before the reload',
      'Debug logging on',
      'after the reload',
    ])
    after.stop()
  })

  test('deletes the file when logging is switched off', async () => {
    const vfs = new CountingVfs()
    const file = new LogFile(vfs)
    await file.start()
    setDebugLogging(true)
    debugLog('player', 'one')
    await file.flush()

    expect(await vfs.exists(LOG_PATH)).toBe(true)

    clearLog()
    await file.flush()

    expect(await vfs.exists(LOG_PATH)).toBe(false)
    file.stop()
  })

  test('drops queued entries rather than writing them after a clear', async () => {
    const vfs = new CountingVfs()
    const file = new LogFile(vfs)
    await file.start()
    setDebugLogging(true)
    debugLog('player', 'queued but unwanted')

    clearLog()
    await file.flush()

    expect(await vfs.exists(LOG_PATH)).toBe(false)
    file.stop()
  })

  test('keeps logging when the write fails', async () => {
    const vfs = new CountingVfs()
    vfs.crashAfter = 0
    const file = new LogFile(vfs)
    await file.start()
    setDebugLogging(true)

    debugLog('player', 'one')
    await file.flush()
    debugLog('player', 'two')
    await file.flush()

    expect(getLogEntries().map((entry) => entry.message)).toEqual([
      'Debug logging on',
      'one',
      'two',
    ])
    file.stop()
  })
})
