import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

// The hunt as a creator meets it: what is offered, what is said to be impossible, and what is never sold.

Object.assign(process.env, { DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'ploot-hunt-')), AI_MODE: 'demo', PLOOT_TEST_GAMES: 'hunt' })
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { HARD, KINDS, LENGTH, moodFor } = await import('../src/lib/server/ai/ask/bank'), { LOCKS, withLocks } = await import('../src/lib/server/ai/ask/locks')
const { cannotIn, CAN, saysOf } = await import('../src/lib/server/ai/ask/can')
const { templateManifest, planFor, templateFromWords } = await import('../src/lib/server/ai/plan')
const { PROMPTS } = await import('../src/lib/server/docs-examples'), { ideas } = await import('../src/lib/server/ideas')
const { TEMPLATES } = await import('../src/lib/types')

const m = templateManifest('hunt'), found = (text: string, line = false) => cannotIn(text, line, 'real', 'hunt').map((f) => f.id).filter((id) => CAN[id].only)

test('one name everywhere, and nothing for sale', async () => {
  expect([m.title, TEMPLATES.hunt.name]).toEqual(['Quiet Wood', 'Quiet Wood'])
  const p = await planFor('a realistic deer hunting game', { mayUseModel: false }); expect(p.template).toBe('hunt'); expect(p.economy.items).toEqual([])
})

describe('wishes this hunt cannot do are named, in the words people use', () => {
  test.each([
    ['deer hunting at night', 'hunt-sky'], ['hunting in the snow', 'hunt-sky'], ['a winter hunt', 'hunt-sky'], ['deer hunting with changing weather', 'hunt-sky'], ['ein Jagdspiel bei Regen', 'hunt-sky'], ['un juego de caza de noche', 'hunt-sky'],
    ['a safari where you hunt', 'hunt-land'], ['deer hunting in the mountains', 'hunt-land'], ['hunting in Alaska', 'hunt-land'], ['open world hunting', 'hunt-land'], ['a hunting game with five different maps', 'hunt-land'], ['un juego de caza en la sabana', 'hunt-land'],
    ['hunting polar bears', 'hunt-prey'], ['a grizzly hunt', 'hunt-prey'], ['a bear that kills the hunter', 'hunt-extras'], ['bears hunt you through the forest', 'hunt-extras'], ['five bears in the wood', 'hunt-size'], ['deer hunting with werewolves', 'hunt-prey'], ['a moose hunting game', 'hunt-prey'], ['duck hunting', 'hunt-prey'], ['hunt rabbits with a rifle', 'hunt-prey'], ['hunting dinosaurs', 'hunt-prey'], ['hunt birds in the forest', 'hunt-prey'], ['ein Jagdspiel mit Hasen', 'hunt-prey'],
    ['deer hunting with a bow', 'hunt-arms'], ['bow hunting', 'hunt-arms'], ['hunting with my dog', 'hunt-arms'], ['hunt from a horse', 'hunt-arms'], ['set traps for the boars', 'hunt-arms'], ['buy a better rifle with the coin', 'hunt-arms'], ['deer hunting with many different rifles', 'hunt-arms'], ['caza de ciervos con arco', 'hunt-arms'],
    ['a hunting survival game', 'hunt-extras'], ['animals that attack the hunter', 'hunt-extras'], ['skin the deer and sell the meat', 'hunt-extras'], ['skin a wolf', 'hunt-extras'], ['sell hides for coins', 'hunt-extras'], ['collect fox pelts', 'hunt-extras'], ['deer hunting with crafting', 'hunt-extras'], ['build a camp in the wood', 'hunt-extras'], ['deer hunting with blood and guts', 'hunt-extras'], ['wolves attack the hunter without warning', 'hunt-extras'], ['wolves that kill the hunter', 'hunt-extras'], ['the hunter is hunted by wolves', 'hunt-extras'], ['wolves that hunt you through the forest', 'hunt-extras'], ['a hunter chased by a pack of wolves', 'hunt-extras'], ['blood everywhere', 'hunt-extras'],
    ['a forest with thousands of animals', 'hunt-size'], ['hunt 100 deer', 'hunt-size'], ['a pack of ten wolves', 'hunt-size'], ['a hunt of 30 minutes', 'hunt-size'], ['unlimited ammo', 'hunt-size'],
    ['against rival hunters', 'hunt-rivals'], ['stop the poachers', 'hunt-rivals'],
  ])('%s', (text, id) => { expect(found(text)).toContain(id) })

  test('and what is there is not one of them', () => {
    for (const text of ['a realistic deer hunt in a misty autumn forest at sunrise', 'stalk a stag against the wind, one clean shot through the scope', 'hunt wild boars, and one that was hit turns on you', 'follow the hoof prints of a stag', 'carry the deer to the camp on your shoulders for more points', 'a red fox trots through the fern', 'three tags and ten cartridges, ten minutes', 'the best 10 hunters of the week share the prize pot', 'every 30 minutes the best hunter wins coins', 'hunting with no blood and no gore', 'hunting wolves', 'hunting bears', 'a bear hunt in an old forest', 'a brown bear lives in the wood', 'two bears in the wood', 'a bear stands up and warns the hunter', 'a bear charges the hunter who comes too close', 'a pack of wolves attacks a deer', 'six wolves hunt the deer', 'a deer chased by a pack of wolves', 'wolves howl at sunrise', 'follow the blood trail of a stag', 'realistic blood when I hit a deer', 'old bones lie in the wood', 'a wild boar fights off the wolves', 'a hunt where the wolves attack the hunter', 'a wolf that was shot at turns on me', 'wolves guard their food', 'skin the deer', 'a hunting game with skinning like in a western', 'take the hide of a stag and bring it to the camp', 'collect pelts of deer', 'a hunt without skinning', 'wolves never attack the hunter', 'the hunter is attacked by a wolf',
      'a hunt under a grey sky', 'families of deer with their young', 'five herds in the wood and a hunt of twelve minutes', 'press the arrow keys to walk', 'a lone wolf of a hunter in an old wood', 'posters with my coin at the camp', 'hold your breath and shoot', 'the hunter crouches between the trees and does not make a sound']) expect(found(text), text).toEqual([])
  })

  test('what we say ourselves about it is not one of them', () => {
    const a = askFromWords('a realistic deer hunting game', { template: 'hunt', close: true }, m.moments, m), k = KINDS.hunt; expect(a.kind).toBe('hunt'); expect(a.questions.length).toBeGreaterThan(2)
    for (const [, ...answers] of [k.play, k.end, k.must, k.place, moodFor('real'), HARD, k.long ?? LENGTH]) for (const [text, line] of answers) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const [id, l] of Object.entries(LOCKS)) if (id.startsWith('hunt-')) for (const [text, line] of l.ways ?? []) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const e of PROMPTS.filter((x) => x.id === 'hunt')) expect(found(e.prompt), e.prompt).toEqual([])
    const own = ideas(['hunt']).map((i) => i.text); expect(own.length).toBeGreaterThan(3)
    for (const i of own) { expect(found(i), i).toEqual([]); expect(templateFromWords(i).template, i).toBe('hunt') }
  })

  test('the other games keep what they had', () => {
    for (const template of ['fps', 'royale', 'motorsport'] as const) expect(cannotIn('hunt bears with a bow in the snow at night', false, 'real', template).map((f) => f.id).filter((id) => id.startsWith('hunt-'))).toEqual([])
  })
})

test('hunting with friends is a question, and nobody run by the computer is offered in their place', () => {
  const text = 'deer hunting with my friends online', made = { ...m, template: 'hunt', look: 'real' as const, without: m.without ?? [], rooms: [] }
  const q = withLocks(askFromWords(text, { template: 'hunt', close: true }, m.moments, m), text, { made }).questions.find((x) => x.cannot === 'together')!
  expect(q.says).toBe(saysOf('together', undefined, 'hunt')); expect(q.says).toMatch(/one player/); expect(q.answers.map((a) => a.line).join(' ')).not.toMatch(/computer/); expect(q.answers.map((a) => a.text)).toEqual(['Yes, alone in a quiet wood'])
  expect(saysOf('together', undefined, 'fps')).not.toMatch(/hunt/i)
})

test('a board that stands between the hunter and the camera is not drawn, and every other one is', async () => {
  const { between, hangPosters } = await import('../games/templates/hunt/posters.js' as string) as { between(b: object, eye: object, man: object): boolean; hangPosters(ctx: object, scene: object): { clear(eye: object, man: object): void } }
  const b = { x: 0, z: 0, s: 0, c: 1, half: 1.4 }
  expect(between(b, { x: 0.4, z: -1.5 }, { x: 0, z: 1 })).toBe(true); expect(between(b, { x: 0, z: 2 }, { x: 0.5, z: -0.5 })).toBe(true)
  expect(between(b, { x: 0, z: -4 }, { x: 0, z: -1.5 })).toBe(false); expect(between(b, { x: 3, z: -1.5 }, { x: 3, z: 1 })).toBe(false); expect(between(b, { x: 1, z: 0 }, { x: 1, z: 0 })).toBe(false)
  const made: { object: { visible: boolean } }[] = [], signs = { flag() {}, board: () => { const s = { object: { visible: true } }; made.push(s); return s } }, all = hangPosters({ signs }, { land: { height: () => 0 } })
  all.clear({ x: 9.9, z: -47 }, { x: 9.9, z: -43.5 }); expect(made.map((s) => s.object.visible)).toEqual([false, true])
  all.clear({ x: 0, z: 0 }, { x: 0, z: 0 }); expect(made.map((s) => s.object.visible)).toEqual([true, true])
})

test('only what decides takes from the chance of the run: what is seen and heard is left out when our server plays it again', async () => {
  const { readFileSync } = await import('node:fs')
  for (const file of ['sound', 'hunter', 'camera', 'scene', 'hud', 'posters', 'main']) expect([file, /Math\.random|ctx\.rng/.test(readFileSync(`games/templates/hunt/${file}.js`, 'utf8'))]).toEqual([file, false])
})
