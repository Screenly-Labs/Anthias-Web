import { describe, expect, test } from 'bun:test'

import {
  MAX_ENTRIES,
  clearLog,
  debugLog,
  formatLog,
  getLogEntries,
  parseLog,
  primeLog,
  setDebugLogging,
  setLogSink,
} from './log.ts'

describe('debug log', () => {
  test('records nothing until it is switched on', () => {
    setDebugLogging(false)
    debugLog('player', 'ignored')

    expect(getLogEntries()).toEqual([])
  })

  test('records once enabled, and drops everything when switched off', () => {
    setDebugLogging(true)
    debugLog('player', 'showing something')

    expect(getLogEntries().map((entry) => entry.message)).toEqual([
      'Debug logging on',
      'showing something',
    ])

    setDebugLogging(false)
    expect(getLogEntries()).toEqual([])
  })

  test('is capped, so a device left logging for a week has a ceiling', () => {
    setDebugLogging(true)
    clearLog()
    for (let index = 0; index < MAX_ENTRIES + 50; index += 1) {
      debugLog('player', `entry ${index}`)
    }

    const entries = getLogEntries()
    expect(entries).toHaveLength(MAX_ENTRIES)
    expect(entries.at(-1)?.message).toBe(`entry ${MAX_ENTRIES + 49}`)
    setDebugLogging(false)
  })

  test('hands the sink new entries only, so it can append', () => {
    const written: string[] = []
    let cleared = 0
    setLogSink({
      append: (entries) => written.push(...entries.map((e) => e.message)),
      clear: () => {
        cleared += 1
      },
    })
    setDebugLogging(true)
    debugLog('player', 'one')
    debugLog('player', 'two')

    expect(written).toEqual(['Debug logging on', 'one', 'two'])

    clearLog()
    expect(cleared).toBe(1)

    setLogSink(null)
    setDebugLogging(false)
  })
})

describe('log file format', () => {
  test('round-trips through the file', () => {
    const entries = [
      { at: Date.parse('2026-08-14T10:00:00.000Z'), scope: 'player', message: 'Showing "Lobby loop"' },
      { at: Date.parse('2026-08-14T10:00:12.000Z'), scope: 'scheduler', message: '4 of 4 asset(s) are due to play now' },
    ]

    const text = formatLog(entries)
    expect(text.split('\n')).toHaveLength(2)
    expect(parseLog(text)).toEqual(entries)
  })

  test('ignores lines it cannot read', () => {
    expect(parseLog('garbage\n\nnot a log line')).toEqual([])
  })

  test('seeds the buffer from a previous session', () => {
    setDebugLogging(true)
    clearLog()
    primeLog(parseLog(formatLog([
      { at: Date.parse('2026-08-14T09:59:00.000Z'), scope: 'player', message: 'before the reload' },
    ])))

    expect(getLogEntries().map((entry) => entry.message)).toEqual([
      'before the reload',
    ])
    setDebugLogging(false)
  })
})
