import { expect, test } from 'vitest'
import config from '../next.config'

test('every page keeps to the secure connection and does not say what it runs on', async () => {
  const all = await config.headers!(), pages = all.find((h) => h.source.startsWith('/((?!'))!
  const value = (key: string) => pages.headers.find((h) => h.key === key)?.value
  expect(value('Strict-Transport-Security')).toBe('max-age=15552000')
  expect(value('X-Content-Type-Options')).toBe('nosniff')
  expect(value('Content-Security-Policy')).toContain("frame-src 'self'")
  expect(config.poweredByHeader).toBe(false)
})
