import { describe, expect, test } from 'vitest'
import { fit, gameName, LINE, partLine, readyLine, wantedIn, type Part, type Start } from '../src/lib/parts'

// Before a launch, without a model: which parts a prompt asks for, which of them fit the starting game, and what the
// creator reads about the others. With small made-up labels.

const part = (id: string, name: string, o: Partial<Part> = {}): Part => ({
  id, v: 1, name, what: `${name} in the game.`, from: 'own', files: [`${id}.js`], how: 'take', look: ['real'], tried: ['fps'], needs: [], gives: [], holds: [],
  params: {}, dials: [], moments: [], prove: null, points: { second: 0, run: 0 }, cost: 1, matches: true, touch: true, words: [], use: [], close: [], mistakes: '', ...o,
})
const carry = part('carry', 'Carry a case', { needs: ['operation'], words: ['(?:carry|deliver|bring|steal|fetch)(?:s|ing)? (?:a|the) (?:\\w+ )?(?:case|crate|bomb)'] })
const charge = part('charge', 'Place a charge', { needs: ['operation'], words: ['(?:plant|place)(?:s|ing)? (?:a|the) (?:charge|bomb)'] })
const gun = part('car-gun', 'Shoot from the car', { how: 'set', from: 'gunrace', tried: ['gunrace'], matches: false, touch: false, words: ['(?:gun|guns) on (?:the|your|a) (?:car|bonnet)', 'shoot(?:s|ing)? from (?:the|a) car'] })
const all = [carry, charge, gun], shooter: Start = { template: 'fps', look: 'real', matches: false }

describe('what a prompt asks for', () => {
  test.each([
    ['A shooter where you steal the red case and run', ['carry']], ['You are carrying the   CASE home, then plant a bomb', ['carry', 'charge']], ['Race with guns on the car', ['car-gun']],
    ['A shooter in the snow', []], ['A cosy farm with a suitcase shop', []], ['', []], ['Take the town. Never carry a case.', []], ['A shooter without carrying a crate', []], ["You don't have to place the bomb", []], ['No crates! You carry a case', ['carry']],
  ])('%s', (text, ids) => { expect(wantedIn(text, all).map((p) => p.id)).toEqual(ids) })
  test('a broken pattern or one that finds nothing at all stops nobody', () => {
    expect(wantedIn('carry a case', [part('x', 'Broken', { words: ['(((', 'z*'] }), carry]).map((p) => p.id)).toEqual(['carry'])
  })
})

describe('what is said about it', () => {
  test('nothing without parts', () => { expect(fit([], shooter)).toEqual({ ready: [], no: [] }); expect(readyLine([], all)).toBeNull() })
  test('what fits is ready', () => {
    const { ready, no } = fit([carry, charge, carry], shooter)
    expect([ready, no]).toEqual([['carry', 'charge'], []])
    expect(readyLine(ready, all)).toBe('Ready for this game: carry a case, place a charge.')
  })
  test('another starting game has it, but only one that people can choose', () => {
    const says = (open?: string[]) => fit([gun], { ...shooter, open }).no[0]!.says
    expect(says(['fps'])).toBe('Shoot from the car: this does not work in the shooter.')
    expect(says()).toBe(says(['fps', 'gunrace']))
    expect(says(['fps', 'gunrace'])).toBe('Shoot from the car: this does not work in the shooter. This one has it: the armed race.')
    expect(fit([gun], { template: 'gunrace', look: 'real', matches: false })).toEqual({ ready: ['car-gun'], no: [] })
  })
  test('another look, playing together, a phone', () => {
    expect(fit([carry], { ...shooter, look: 'soft' }).no[0]!.says).toContain('another look')
    const alone = { ...carry, matches: false, touch: false }
    expect(fit([alone], shooter).ready).toEqual(['carry'])
    expect(fit([alone], { ...shooter, matches: true }).no[0]!.says).toBe('Carry a case: this part works alone only. Matches would be switched off.')
    expect(fit([alone], { ...shooter, touch: true }).no[0]!.says).toContain('does not work on a phone')
  })
  test('what it needs is only asked when the parts of the game are known', () => {
    const missions = part('missions', 'Missions', { how: 'set', gives: ['operation'], cost: 3 })
    expect(fit([carry], { ...shooter, has: [] }).no[0]!.says).toContain('operation')
    expect(fit([carry, missions], { ...shooter, has: [missions] })).toEqual({ ready: ['carry', 'missions'], no: [] })
  })
  test('only one can have the camera, and there is room for ten', () => {
    const a = part('a', 'High view', { holds: ['camera'], cost: 3 }), b = part('b', 'Side view', { holds: ['camera'] })
    expect(fit([a, b], shooter)).toEqual({ ready: ['a'], no: [{ id: 'b', says: 'Side view: this does not go together with “high view”. A game can only have one of them.' }] })
    expect(fit([b], { ...shooter, has: [{ ...a, how: 'set' }] }).no).toHaveLength(1)
    const heavy = ['c', 'd', 'e', 'f'].map((id) => part(id, `Part ${id}`, { cost: 3 }))
    expect(fit(heavy, shooter)).toMatchObject({ ready: ['c', 'd', 'e'], no: [{ id: 'f', says: expect.stringContaining('no room left') }] })
    // What the game is made of costs nothing extra.
    expect(fit([carry], { ...shooter, has: ['c', 'd', 'e', 'f'].map((id) => part(id, id, { cost: 3, how: 'set', gives: ['operation'] })) }).ready).toEqual(['carry'])
  })
  test('games have names, and a line stays short', () => {
    expect([gameName('fps'), gameName('gunrace'), gameName('nothing')]).toEqual(['the shooter', 'the armed race', 'this game'])
    expect(partLine({ ...carry, what: 'Fetch it. '.repeat(40) }).length).toBeLessThanOrEqual(LINE)
    expect(partLine(gun)).toBe('car-gun (car-gun.js): Shoot from the car in the game.')
  })
})
