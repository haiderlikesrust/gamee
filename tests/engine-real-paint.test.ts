import { Color, SRGBColorSpace } from 'three'
import { expect, test } from 'vitest'
import { paint } from '../games/engine-real/gunparts'
import { NOTHING } from '../games/engine-real/soldier'

const hsl = (c: Color) => c.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace)

test('the colours of a coin become paint: same hue, no toy', () => {
  for (const c of ['#00e08a', '#ff2bd6', '#ffd400', '#2f6bff', '#ff5a1f', '#ffffff']) {
    const p = paint(c), a = hsl(new Color(c)), b = hsl(p), light = 0.2126 * p.r + 0.7152 * p.g + 0.0722 * p.b
    if (a.s > 0) expect(Math.abs(a.h - b.h), c).toBeLessThan(0.06)
    expect(light, c).toBeLessThanOrEqual(0.421); expect(b.s, c).toBeLessThan(0.85)
  }
  // A dull colour stays as it is.
  expect(paint('#4d5a3c').getHexString()).toBe('4d5a3c')
})

test('what stands in for bodies and hands while a game loads gets the same shader as they do', () => {
  // three.js makes another shader for shapes without normals. The right one was then made in the middle of a fight, half a second long.
  for (const a of ['position', 'normal', 'skinIndex', 'skinWeight']) expect(NOTHING.getAttribute(a), a).toBeTruthy()
})
