import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { previewLine, shotFor, shows, TIMES, WEATHERS } from '../src/lib/stage'
import { STAGE_SHOTS } from '../src/lib/stage-shots'
import { TEMPLATE_IDS } from '../src/lib/types'

// The footage of the create page: all of it is there, and a coin only ever sees the game it starts from.

const looks = TEMPLATE_IDS.flatMap((template) => TIMES.flatMap((time) => WEATHERS.map((weather) => ({ template, time, weather }))))

describe('the footage', () => {
  test('every file that is listed lies in public', () => {
    const files = STAGE_SHOTS.flatMap((s) => [s.film, s.small, s.tall, s.picture, ...(s.tallPicture ? [s.tallPicture] : [])])
    expect(files.filter((f) => !existsSync(path.join('public', f)))).toEqual([])
  })
  test('is of the game that was picked, in every light', () => {
    for (const look of looks) expect([look, shotFor(look)?.template]).toEqual([look, look.template])
  })
  test('has the light it is listed with, where there is one', () => {
    for (const s of STAGE_SHOTS) { expect(shotFor(s)).toBe(s); expect(shows(s, s)).toEqual({ time: true, weather: true }) }
  })
  test('a billboard has four corners in the picture, from the top left clockwise', () => {
    for (const s of STAGE_SHOTS) for (const c of [s.sign, s.tallSign]) if (c) {
      expect(c.flat().every((n) => n >= 0 && n <= 1)).toBe(true)
      const [a, b, d, e] = c
      expect([s.film, a[0] < b[0], e[0] < d[0], a[1] < e[1], b[1] < d[1]]).toEqual([s.film, true, true, true, true])
    }
  })
})

test('a picture that did not come is not called a preview', () => {
  expect(previewLine('racer', 'racer')).toBe('A preview, not the finished game.')
  expect(previewLine('racer', 'fps')).toBe('The preview is on its way.')
  expect(previewLine('racer', null)).toBe('The preview is on its way.')
  expect(previewLine('racer', 'lost')).toBe('The preview did not load.')
})
