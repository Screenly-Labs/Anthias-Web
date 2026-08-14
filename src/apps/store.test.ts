import { describe, expect, test } from 'bun:test'

import { isAllowedAppHost, isAllowedAppUrl } from './store.ts'

const SUFFIXES = ['.srly.io', '.signage-apps.com']

describe('isAllowedAppHost', () => {
  test('accepts a store host and the bare domain', () => {
    expect(isAllowedAppHost('weather.srly.io', SUFFIXES)).toBe(true)
    expect(isAllowedAppHost('srly.io', SUFFIXES)).toBe(true)
    expect(isAllowedAppHost('signage-apps.com', SUFFIXES)).toBe(true)
  })

  test('matches on a dotted boundary, not a string suffix', () => {
    // The whole point of the check: a look-alike domain must not pass.
    expect(isAllowedAppHost('evilsrly.io', SUFFIXES)).toBe(false)
    expect(isAllowedAppHost('srly.io.evil.com', SUFFIXES)).toBe(false)
  })

  test('rejects anything else', () => {
    expect(isAllowedAppHost('example.com', SUFFIXES)).toBe(false)
    expect(isAllowedAppHost('', SUFFIXES)).toBe(false)
  })

  test('is case insensitive', () => {
    expect(isAllowedAppHost('Weather.SRLY.io', SUFFIXES)).toBe(true)
  })
})

describe('isAllowedAppUrl', () => {
  test('checks the URL host', () => {
    expect(isAllowedAppUrl('https://clock.srly.io/?tz=UTC')).toBe(true)
    expect(isAllowedAppUrl('https://example.com/pretend-app')).toBe(false)
  })

  test('rejects a value that is not a URL', () => {
    expect(isAllowedAppUrl('clock.srly.io')).toBe(false)
    expect(isAllowedAppUrl('')).toBe(false)
  })
})
