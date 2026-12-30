import { describe, expect, test } from 'vitest'
import { kit } from './kit'

// The realistic race is released: it is in every list, without any setting of the server.

await kit('motorsport-live')
const { isHidden, templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { templateFromWords } = await import('../src/lib/server/ai/plan')
const { starterOf, starters } = await import('../src/lib/server/starters')
const { stars } = await import('../src/lib/server/stars')
const { ideas } = await import('../src/lib/server/ideas')

describe('the realistic race', () => {
  test('can start a coin, can be tried and is suggested', () => {
    expect(isHidden('motorsport')).toBe(false); expect(templatesOnDisk()).toContain('motorsport')
    expect(starters().map((s) => s.id)).toContain('motorsport'); expect(starterOf('motorsport')).toMatchObject({ id: 'motorsport' })
    expect(ideas(templatesOnDisk()).some((i) => i.kind === 'motorsport')).toBe(true)
  })
  test('has its Play button on the home page', () => { expect(stars().find((s) => s.id === 'car')).toMatchObject({ making: false, game: { tryPath: '/try/motorsport' } }) })
  test.each(['a super realistic racing game with supercars', 'realistic racer', 'racing simulator', 'supercar racing', 'race game with real cars', 'race supercars along a cliff road'])('"%s" gets it', (text) => { expect(templateFromWords(text)).toMatchObject({ template: 'motorsport' }) })
  test.each(['a realistic boat race', 'boat race on a river', 'speedboats racing between buoys'])('"%s" gets the boats', (text) => { expect(templateFromWords(text)).toMatchObject({ template: 'boatrace' }) })
  test.each(['a realistic plane race', 'air race between pylons', 'race planes over the sea'])('"%s" gets the planes', (text) => { expect(templateFromWords(text)).toMatchObject({ template: 'planerace' }) })
  test.each(['a realistic motorbike race', 'superbike racing on a coast road', 'fast motorcycles racing with start lights'])('"%s" gets the motorbikes', (text) => { expect(templateFromWords(text)).toMatchObject({ template: 'bikerace' }) })
  test.each(['a kart race with cats', 'racing game', 'go karts on ice', 'realistic kart race', 'Race karts along a cliff road at sunset'])('"%s" stays with the karts', (text) => { expect(templateFromWords(text)).toMatchObject({ template: 'racer' }) })
})
