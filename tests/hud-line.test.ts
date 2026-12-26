import { chromium, type Browser } from 'playwright-core'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { CSS } from '../games/engine/hud.css'

// The line at the top of a game on a phone, "4th of 6" or how far it still is. It once kept room for its bar when it
// had none, and a short line was cut off after the first letter.

let browser: Browser
beforeAll(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] }) })
afterAll(async () => { await browser?.close() })

/** How much of the words cannot be seen, in pixels. */
async function hidden(width: number, words: string, bar: boolean) {
  const page = await browser.newPage({ viewport: { width, height: 844 } })
  await page.setContent(`<style>${CSS}</style><div class="cg touch"><div class="cg-hud on"><div class="cg-tc"><div class="cg-panel cg-wave"><span>${words}</span><div class="cg-bar"${bar ? '' : ' hidden'}><i></i></div></div></div></div></div>`)
  const over = await page.evaluate(() => { const e = document.querySelector('.cg-wave>span')!; return e.scrollWidth - e.clientWidth })
  await page.close()
  return over
}

test('short lines are whole on a phone, with a bar and without one', async () => {
  for (const words of ['1st of 6', '4th of 6', 'Wave 3', '2nd, 412 m to the gate']) for (const bar of [false, true]) expect(await hidden(390, words, bar), `${words}, ${bar}`).toBeLessThanOrEqual(1)
  // One that is too long ends in dots and does not leave the screen.
  expect(await hidden(390, 'A very long line that no phone on earth could ever show in one piece', false)).toBeGreaterThan(50)
})
