import { describe, expect, test } from 'bun:test'

import { clampRotation } from './rotation.ts'

describe('clampRotation', () => {
  test('accepts the cardinal angles', () => {
    expect(clampRotation(0)).toBe(0)
    expect(clampRotation(90)).toBe(90)
    expect(clampRotation(180)).toBe(180)
    expect(clampRotation(270)).toBe(270)
  })

  test('normalises out-of-range and negative angles', () => {
    expect(clampRotation(360)).toBe(0)
    expect(clampRotation(450)).toBe(90)
    expect(clampRotation(-90)).toBe(270)
  })

  test('falls back to 0 for anything else', () => {
    expect(clampRotation(45)).toBe(0)
    expect(clampRotation('90')).toBe(90)
    expect(clampRotation('portrait')).toBe(0)
    expect(clampRotation(null)).toBe(0)
    expect(clampRotation(undefined)).toBe(0)
  })
})
