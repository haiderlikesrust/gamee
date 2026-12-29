import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import config from '../next.config'

test('the footage of the create page is not asked for again on every visit', async () => {
  const rows = await config.headers!(), of = (source: string) => rows.find((r) => r.source === source)?.headers
  expect(of('/brand/stage/:file')).toEqual(of('/brand/clips/:file'))
  expect(of('/brand/stage/:file')).toBeTruthy()
  // The front of the server has the same rule for itself.
  expect(readFileSync('web/files.ts', 'utf8')).toContain('(clips|stars|stage)')
})

test('every page keeps to the secure connection and does not say what it runs on', async () => {
  const all = await config.headers!(), pages = all.find((h) => h.source.startsWith('/((?!'))!
  const value = (key: string) => pages.headers.find((h) => h.key === key)?.value
  expect(value('Strict-Transport-Security')).toBe('max-age=15552000')
  expect(value('X-Content-Type-Options')).toBe('nosniff')
  expect(value('Content-Security-Policy')).toContain("frame-src 'self'")
  expect(config.poweredByHeader).toBe(false)
})
