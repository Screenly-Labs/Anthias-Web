import { describe, expect, test } from 'bun:test'

import { hashRedirectTarget } from './hashRedirect.ts'

const BASE = '/Anthias-Web/'

describe('hashRedirectTarget', () => {
  test('turns a path route into its hash equivalent', () => {
    expect(hashRedirectTarget(`${BASE}manage/settings`, '', '', BASE)).toBe(
      `${BASE}#/manage/settings`,
    )
  })

  test('leaves the app itself alone', () => {
    expect(hashRedirectTarget(BASE, '', '', BASE)).toBeNull()
    expect(hashRedirectTarget(`${BASE}index.html`, '', '', BASE)).toBeNull()
  })

  test('carries the query string across', () => {
    expect(hashRedirectTarget(`${BASE}manage`, '?kiosk=1', '', BASE)).toBe(
      `${BASE}#/manage?kiosk=1`,
    )
  })

  test('defers to a hash the link already carries', () => {
    expect(
      hashRedirectTarget(`${BASE}manage`, '', '#/manage/system', BASE),
    ).toBeNull()
  })

  test('ignores anything outside the app, so it cannot capture a sibling site', () => {
    expect(hashRedirectTarget('/other/thing', '', '', BASE)).toBeNull()
  })

  test('works when the app is at the domain root', () => {
    expect(hashRedirectTarget('/manage/settings', '', '', '/')).toBe(
      '/#/manage/settings',
    )
    expect(hashRedirectTarget('/', '', '', '/')).toBeNull()
  })
})
