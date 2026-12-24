import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { engineParts, guidePage, guidesOf, pagesFor, partsOf, templateGuide } from '../src/lib/server/ai/guides'
import { systemPrompt } from '../src/lib/server/ai/prompts'
import { fileTool, type Workspace } from '../src/lib/server/ai/tools'
import { manifestSchema, TEMPLATE_IDS, type GameLook } from '../src/lib/types'

// A small job gets the pages its game is made of. Nothing may be lost on the way: what it did not get it can ask for.

const templates = TEMPLATE_IDS.filter((t) => readdirSync('games/templates').includes(t))
const engine = readFileSync('games/ENGINE.md', 'utf8').replaceAll('\r\n', '\n')
const names = engineParts().map((p) => p.name)
const codeOf = (t: string) => readdirSync(`games/templates/${t}`).filter((f) => f.endsWith('.js')).map((f) => readFileSync(`games/templates/${t}/${f}`, 'utf8')).join('\n')
const lookOf = (t: string) => manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8'))).look

test('the marks in the reference are complete, and the whole reference is only the reference without them', () => {
  expect(engine.match(/<!-- part /g)!.length).toBe(engine.match(/<!-- end -->/g)!.length)
  const whole = pagesFor(templateGuide('fps'), false).engine
  expect(whole).toBe(engine.replace(/<!-- .* -->\n/g, ''))
  expect(whole).not.toContain('<!--')
  for (const p of engineParts()) { expect(p.text, p.name).not.toContain('<!--'); expect(p.text.match(/```/g)?.length ?? 0, `${p.name} has half an example`).toSatisfy((n: number) => n % 2 === 0) }
})

/** Calls that are explained in a part of the reference. */
const CALLS: Record<string, RegExp> = {
  'world-pieces': /\bworld\.(ground|box|ramp|stairs|wall|crate|barrel|pillar|arch|tower|building|lamp|fence|pipe|banner|tree|bush|rock|cliff|ruin|island|prop|place|scatter|terrain|grass|water|horizon|piece|road)\(/,
  sculpt: /\bsculpt\(|new Sculpt\b/, bodies: /\b(humanoid|creature|weapon|vehicle)\(/,
  players: /\.(firstPerson|thirdPerson|vehicle|runner)\(|extends (Player|Vehicle)\b/, 'first-person': /\.firstPerson\(/, 'third-person': /\.thirdPerson\(/,
  vehicle: /\.vehicle\(|extends Vehicle\b/, runner: /\.runner\(/, 'first-person-gun': /\.viewModel\(/,
  physics: /physics\.(raycast|groundAt|overlap|sees|add|moveBall)\(/, enemies: /mobs\.(add|nearest|inArc|blast|count|list)\b|pickups\.add\(|\.waves\(|\.nav\(/,
}
test.each(templates)('%s names every part of the reference its code is written with', (t) => {
  const parts = partsOf(templateGuide(t).text)!, code = codeOf(t)
  expect(parts.filter((p) => !names.includes(p))).toEqual([])
  expect(Object.keys(CALLS).filter((p) => !names.includes(p))).toEqual([])
  expect(Object.entries(CALLS).filter(([, call]) => call.test(code)).map(([p]) => p).filter((p) => !parts.includes(p))).toEqual([])
})

test.each(templates)('%s: a small job is told of every page it did not get, and read_guide has it', (t) => {
  const guide = templateGuide(t), prompt = systemPrompt(t, true), list = prompt.slice(prompt.indexOf('# Pages you do not have'), prompt.indexOf('# The template this game started from'))
  for (const p of engineParts().filter((p) => p.name !== 'guide-list')) {
    const has = prompt.includes(p.text.split('\n\n')[0]!)
    expect(has, p.name).toBe(partsOf(guide.text)!.includes(p.name))
    if (!has) expect(list, p.name).toContain(`${p.name} (`)
    expect(guidePage(p.name, guide.look)).toEqual({ text: p.text })
  }
  for (const n of guidesOf(guide.text).slice(1)) { expect(list, n).toContain(`${n} (`); expect(guidePage(n, guide.look), n).toHaveProperty('text') }
  // 32 KB of files, the task and the tools come on top, and all of it is paid with 42 cents.
  expect(Buffer.byteLength(prompt), 'too long for a first build').toBeLessThan(64_000)
  const big = systemPrompt(t, false)
  for (const p of engineParts()) expect(big, p.name).toContain(p.text.split('\n\n')[0]!)
})

test('a page belongs to the look of the game, and a wrong name lists the right ones', async () => {
  const ask = (look: GameLook, name: unknown) => fileTool({ root: '.', original: { look } } as Workspace, 'read_guide', { name })
  expect(await ask('real', 'real-town')).toContain('# Realistic towns')
  expect(await ask('real', 'docs/real.md')).toContain('import { air, burning'); expect(await ask('real', 'real')).not.toContain('<!--')
  await expect(ask('soft', 'real-town')).rejects.toThrow(/There is no page with that name. There are: .*world-pieces.*movers/)
  await expect(ask('real', 'models')).rejects.toThrow('real-guns')
  for (const bad of ['../../.env', 'older/fps-soft', '..\\ENGINE', '', undefined, 7, '__proto__']) await expect(ask('real', bad)).rejects.toThrow('There is no page')
  expect(lookOf('fps')).toBe('real')
})

test('a first build reads the game and the pages out of one room, and an empty room is said before anything is read', async () => {
  const ws = { root: 'games/templates/fps', original: { look: 'real' }, readRoom: 24_000 } as Workspace, page = await fileTool(ws, 'read_guide', { name: 'physics' }) as string
  expect(ws.readRoom).toBe(24_000 - page.length)
  const part = await fileTool(ws, 'read_file', { path: 'manifest.json', from: 1, to: 20 }) as string
  expect(ws.readRoom).toBe(24_000 - page.length - part.length)
  ws.readRoom = page.length - 1
  await expect(fileTool(ws, 'read_guide', { name: 'physics' })).rejects.toThrow('Not read')
  expect(ws.readRoom).toBe(page.length - 1)
  // Later work on a live game has no such room.
  expect(await fileTool({ ...ws, readRoom: undefined }, 'read_guide', { name: 'physics' })).toBe(page)
})
