import { describe, expect, test } from 'bun:test'

import {
  extensionOf,
  isKnownUndecodable,
  resolveMimetype,
  storageExtension,
  suggestionFor,
} from './mime.ts'

describe('resolveMimetype', () => {
  test('prefers what the browser reported', () => {
    expect(resolveMimetype({ name: 'clip.bin', type: 'video/mp4' })).toBe(
      'video/mp4',
    )
  })

  test('strips codec parameters', () => {
    expect(
      resolveMimetype({ name: 'clip.mp4', type: 'video/mp4; codecs="avc1"' }),
    ).toBe('video/mp4')
  })

  test('falls back to the extension when the type is blank', () => {
    expect(resolveMimetype({ name: 'poster.PNG', type: '' })).toBe('image/png')
    expect(resolveMimetype({ name: 'stream.m3u8' })).toBe(
      'application/x-mpegurl',
    )
  })

  test('falls back to a generic type for the unknown', () => {
    expect(resolveMimetype({ name: 'mystery.xyz' })).toBe(
      'application/octet-stream',
    )
  })
})

describe('storageExtension', () => {
  test('comes from the mimetype so the worker can serve it', () => {
    expect(storageExtension('image/jpeg', 'photo')).toBe('jpg')
    expect(storageExtension('video/mp4', 'clip.MOV')).toBe('mp4')
  })

  test('falls back to the file name, then to bin', () => {
    expect(storageExtension('application/octet-stream', 'thing.dat')).toBe(
      'dat',
    )
    expect(storageExtension('application/octet-stream', 'thing')).toBe('bin')
  })
})

describe('extensionOf', () => {
  test('lowercases and ignores the rest of the name', () => {
    expect(extensionOf('My Holiday.JPEG')).toBe('jpeg')
    expect(extensionOf('archive.tar.gz')).toBe('gz')
    expect(extensionOf('noextension')).toBe('')
  })
})

describe('undecodable formats', () => {
  test('flags the containers no browser plays', () => {
    expect(isKnownUndecodable('video/x-matroska')).toBe(true)
    expect(isKnownUndecodable('image/heic')).toBe(true)
    expect(isKnownUndecodable('video/mp4')).toBe(false)
  })

  test('suggests a fix by media kind', () => {
    expect(suggestionFor('image/heic')).toMatch(/PNG/)
    expect(suggestionFor('video/x-matroska')).toMatch(/H.264/)
  })
})
