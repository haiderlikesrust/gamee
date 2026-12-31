import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { MANIFEST, sandbox } from './builder-helpers'

const project = path.resolve(import.meta.dirname, '..')
// The whole library, also the games that a server only shows when it is told to.
const root = sandbox({ AI_MODE: 'demo', PLOOT_TEST_GAMES: 'gunrace,hunt' })
const { GENRES } = await import('../src/lib/server/ai/genres')
const { nearestOf, templateProblem, templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { effectProblems, planFor, templateFromWords } = await import('../src/lib/server/ai/plan')
const { strictFranchisesIn } = await import('../src/lib/server/ai/flavor')
const { publishTemplate } = await import('../src/lib/server/ai/versions')
const { run, get } = await import('../src/lib/server/db')
const { gameById } = await import('../src/lib/server/games')
const { economySchema, EFFECTS, TEMPLATE_IDS, TEMPLATES } = await import('../src/lib/types')

const folder = (id: string) => path.join(root, 'games/templates', id)
const words = { mayUseModel: false }
const rows = readFileSync(path.join(project, 'docs/TEMPLATES.md'), 'utf8').match(/^\| [a-z]+ \| .*\|$/gm)!.slice(1).map((l) => l.split('|').map((x) => x.trim()))
  .map(([, id, name, line, catches]) => ({ id: id!, name: name!, line: line!, catches: catches!.split(', ') }))

test('the library is the list in docs/TEMPLATES.md, and every template has a cover', () => {
  expect(rows).toHaveLength(31)
  expect(rows.map(({ id, name, line }) => ({ id, name, blurb: `${line}.` }))).toEqual(TEMPLATE_IDS.map((id) => ({ id, name: TEMPLATES[id].name, blurb: TEMPLATES[id].blurb })))
  for (const id of TEMPLATE_IDS) expect(existsSync(path.join(project, 'public', TEMPLATES[id].cover)), id).toBe(true)
})

test('every phrase the docs promise points at its template, and only bare ordinary words leave it open', () => {
  const open: string[] = []
  for (const { id, catches } of rows) for (const phrase of catches) {
    const r = templateFromWords(phrase)
    // Two templates list this one.
    if (phrase !== 'loot') expect(r.template, phrase).toBe(id)
    if (!r.clear) open.push(phrase)
  }
  expect(open).toEqual(['souls', 'loot', 'loot', 'dragon', 'survival', 'building', 'animals', 'shop', 'brain', 'beat', 'magic'])
})

/** Written by somebody who never saw the word lists. Every template that would do, or nothing when none of them is that kind of game. */
const OWNERS: [accept: string, prompt: string][] = [
  ['fps', 'halo type game on mars, my mascot vs aliens, plasma guns and a big final wave'],
  ['fps', 'cod zombies where u board up the windows and see what round u can get to'],
  ['fps', 'youre on a rooftop with a scope. hold breath. one bullet one bear'],
  ['slasher', 'angry chef with two giant knives cuts up an army of killer vegetables. camera behind him, combos, roll out of the way'],
  ['slasher', 'big dad with an axe kills gods one after another, each one is the size of a building'],
  ['bikerace', 'eight superbikes racing, riders hang off the side with a knee on the asphalt, wheelies out of every bend'],
  ['boatrace', 'offshore boats smashing over big waves, first one round all the buoys takes the money'],
  ['hunt', 'creep up on a herd of deer against the wind, then one shot with a hunting rifle'],
  ['planerace', 'little propeller planes racing between tall pylons, the fastest pilot takes the pot'],
  ['carball', 'rocket league with vintage taxis, three a side, crowd goes wild when somebody scores'],
  ['racer', 'need for speed, tokyo at night, sideways round every corner'],
  ['racer', 'chase the ghost of my own best time around a snowy mountain circuit on a superbike, leaderboard for fastest holder'],
  ['motorsport', 'super realistic racing game on a road by the sea, real physics, everybody starts at the red lights'],
  ['gunrace', 'a realistic race with guns on the cars'],
  ['runner', 'sonic but hes a green candle'],
  ['runner', 'only up. climb floating junk, slip once and ur back at the bottom'],
  ['runner', 'platfromer like celeste'],
  ['survivors', 'megabonk clone pls'],
  ['survivors', 'one thumb game, my guy attacks on his own, i just walk. thousands of bugs. every level i choose 1 of 3 upgrades'],
  ['survivors', 'view from above, paperhands swarm u from every side, see how many minutes u last'],
  ['royale', '100 jeets jump out of a plane and only one goes home'],
  ['skies', 'x wing vs tie fighter'],
  ['skies', 'ride a dragon and fight other dragon riders up in the clouds'],
  ['tanks', 'pirate ships, cannons out the side, sink the other crew'],
  ['tanks', 'slow armored thing with a cannon, u gotta hit it from the side, 3v3 hold the point'],
  ['tanks', 'artilery game, lob shells over the wall, big boom'],
  ['fighter', 'ufc elon vs zuck in the cage'],
  ['fighter', 'mike tysons punch out but ur fighting bears'],
  ['fighter', 'sumo frogs slap each other out of the ring'],
  ['dungeon', 'path of exile lite'],
  ['dungeon', 'pick knight mage or archer then clear rooms until the big dragon'],
  ['horror', 'granny but its the sec looking for u'],
  ['horror', 'you wake up in an empty hospital with a weak torch. something is walking in the hallway. find a way out and stay quiet'],
  ['horror', 'i want ppl to scream on stream'],
  ['dash', 'guard chases a kid down the train tracks, swipe left right up down'],
  ['dash', 'flappy bird but a whale'],
  ['towers', 'btd6 but the balloons are fud'],
  ['towers', 'bears walk down a road to my bank, i put cannons and ice guns next to the road so none get in. money for each kill, upgrade or sell, boss now and then'],
  ['blocks', 'mincraft but everything is gold'],
  ['blocks', 'chop a tree, make a pickaxe, get a hut up before dark cos thats when the monsters come'],
  ['blocks', 'rust / ark kinda, wake up on a beach w nothing, gather wood and stone, make a base'],
  ['blocks,farm', 'plant crops in the day, at night zombies come and u defend the cabin u built'],
  ['farm', 'fly fishing on a quiet lake, different fish, sell them, better rod'],
  ['farm', 'My holders are stressed so I want something relaxing. You inherit grandmas land, grow tomatoes and pumpkins, milk the cows, talk to the neighbours and do small favours for them. No enemies, no dying. Rain some days, snow in winter. In the evening you take everything to the market.'],
  ['tycoon', 'be the boss of a car wash, hire ppl, open a second one'],
  ['tycoon', 'aquarium store, i sell fish tanks, customers line up, at first im alone and later i have staff and 3 floors'],
  ['tactics', '4 mercs with different jobs. i move, then the enemy moves. hide behind walls, it tells me 70% to hit and i still miss lol'],
  ['tactics', 'no reflexes pls im old. a small army on tiles, each side goes after the other, high ground matters'],
  ['football', 'five a side under floodlights, keeper dives, extra time if its level'],
  ['football', 'fifa but everybody is a penguin'],
  ['football', 'shoot hoops with pepe'],
  ['football', 'messi vs ronaldo'],
  ['football', 'un juego de futbol callejero con ranas, 4 contra 4'],
  ['golf', 'putt putt with windmils'],
  ['golf', 'u flick a little ball through a crazy course, ramps and tunnels and lava, try to get it in the cup with the least hits. every level looks different'],
  ['puzzle', 'race against time, 60 sec to pop as many candies as u can by swapping them'],
  ['puzzle', 'shapes fall down, fill the row and it dissapears'],
  ['party', 'takeshis castle, big red balls knock u in to the water'],
  ['party', 'squid game, red light green light, loads of ppl, fail and ur out'],
  ['rhythm', 'tap the tiles in time with my phonk track'],
  ['rhythm', 'you are behind the decks in a sweaty club. stuff slides towards you and u have to press exactly when it lands. get it right and everybody goes nuts, get it wrong too much and they walk out. wait for the drop'],
  ['city', 'simpsons hit and run w dogs'],
  ['city', 'uber eats rider, grab the food, get it there hot, get off the bike and walk to the door, bad tips'],
  ['cards', 'a battle but with cards. u summon dragons and knights, both players have 30 life, draw one every turn'],
  ['', 'roulette n slots 100x'],
  ['', 'dating sim where u romance ceos'],
  ['', 'skribbl, one draws the others guess'],
  ['', 'among us but the imposter is a dev who rugs'],
  ['', 'a detective story. read the letters, question the suspects, decide who did it. lots of dialogue, no action at all'],
]

test('prompts as people type them get a template that fits, and a kind of game nobody made stays open', () => {
  expect(OWNERS).toHaveLength(69)
  expect(new Set(OWNERS.flatMap(([accept]) => accept.split(','))).size).toBe(TEMPLATE_IDS.length + 1)
  const picks = OWNERS.map(([accept, prompt]) => ({ accept, prompt, ...templateFromWords(prompt) }))
  expect(picks.filter((p) => p.accept ? !p.accept.split(',').includes(p.template) : p.clear).map((p) => `${p.prompt} (got ${p.template})`)).toEqual([])
  // Every open one costs a question to a model.
  expect(picks.filter((p) => p.accept && !p.clear).length).toBeLessThanOrEqual(6)
})

test('chat spelling, typos and other languages are understood, and a word that is also a title is only a title where one belongs', () => {
  const sure = (prompt: string) => { const r = templateFromWords(prompt); return r.clear ? r.template : `${r.template}?` }
  expect(['mincraft with frogs', 'a platfromer', 'putt putt with windmils', 'artilery duel'].map(sure)).toEqual(['blocks', 'runner', 'golf', 'tanks'])
  expect(['br w/ ducks', 'the car that finishes 1st wins, 3 laps'].map(sure)).toEqual(['royale', 'racer'])
  expect(['un juego de carreras de coches', 'jeu de course de voitures', 'fussball mit katzen', 'un juego de terror en un hotel abandonado'].map(sure)).toEqual(['racer', 'racer', 'football', 'horror'])
  expect(sure('granny but in my school')).toBe('horror')
  expect(sure('granny bakes cookies and pies for the whole street')).not.toMatch(/horror/)
  expect(sure('something like rust')).toBe('blocks')
  expect(sure('an old robot full of rust')).not.toBe('blocks')
  // Asking for something else than a genre is not asking for it.
  expect(templateFromWords('no zombies, no guns, just racing').template).toBe('racer')
})

test('no game, genre name or thing a player does belongs to two genres', () => {
  const owner = new Map<string, string>()
  for (const id of TEMPLATE_IDS) {
    const g = GENRES[id]
    for (const w of [...g.famous.flatMap(([, ...names]) => names), ...(g.titles ?? []), ...g.does.flat(), ...g.abroad]) {
      expect(owner.get(w), w).toBeUndefined()
      owner.set(w, id)
    }
  }
})

test('famous games are protected names, and ordinary phrases that happen to be titles are not', () => {
  expect(strictFranchisesIn('Mario Kart meets GTA 6, with Roblox avatars and Pokémon cards')).toEqual(['mario kart', 'gta 6', 'roblox', 'pokémon cards'])
  expect(strictFranchisesIn('A dinosaur game. It takes two to outrun the police. Civilization grows and I grow a garden. A satisfactory portal to an inside peak.')).toEqual([])
})

test('every genre has words, neighbours, a shop that works and three ranks', async () => {
  for (const id of TEMPLATE_IDS) {
    const g = GENRES[id]
    expect(g.does.length, id).toBeGreaterThan(0)
    expect(g.near.length, id).toBeGreaterThan(0)
    expect([...g.near, ...(g.has ?? [])], id).not.toContain(id)

    // The shop as the creator sees it, for a prompt that only asks for this genre.
    const { economy } = await planFor(`${rows.find((r) => r.id === id)!.catches[0]!} game please`, words)
    expect(economySchema.safeParse(economy).error?.issues, id).toBeUndefined()
    expect(effectProblems(economy.items), id).toEqual([])
    expect(economy.tiers.slice(1).map((t) => t.name), id).toEqual(g.ranks)
    expect(economy.items.map((i) => i.description), id).toEqual(g.shop.map((i) => i[1]))

    // Every car of the race drives the same, so there is nothing to sell yet. See sellsNothing() in src/lib/base-limits.ts.
    if (id === 'motorsport' || id === 'gunrace' || id === 'boatrace' || id === 'planerace' || id === 'bikerace' || id === 'hunt') { expect(economy.items).toEqual([]); continue }
    const by = (kind: string) => economy.items.filter((i) => i.kind === kind)
    expect([by('consumable').length, by('unlock').length, by('cosmetic').length], id).toEqual([2, 2, 1])
    for (const i of by('consumable')) expect(i.price, i.name).toBeLessThanOrEqual(50_000)
    for (const i of [...by('unlock'), ...by('cosmetic')]) { expect(i.price, i.name).toBeGreaterThanOrEqual(200_000); expect(i.price, i.name).toBeLessThanOrEqual(1_000_000) }

    const text = g.shop.map(([name, line]) => `${name}. ${line}`).concat(g.ranks).join(' ')
    expect(strictFranchisesIn(text), id).toEqual([])
    expect(text, id).not.toMatch(/!|\u2014|\b(?:win|wins|winner|guaranteed|unbeatable|invincible|random|packs?|boosters?|loot box|crates?|profit)\b/i)
  }
})

test('the shop speaks the language of its genre', () => {
  const shop = (id: (typeof TEMPLATE_IDS)[number]) => GENRES[id].shop.map(([name, line]) => `${name}. ${line}`).join(' ')
  for (const id of ['golf', 'farm', 'puzzle', 'tycoon', 'rhythm', 'football', 'party', 'dash'] as const) expect(shop(id), id).not.toMatch(/\b(?:damage|rounds?|bullets?|weapons?|shells?|strikes?)\b/i)
  // The number in the text is the number that is sold.
  for (const id of TEMPLATE_IDS) for (const [name, line, key, value] of GENRES[id].shop) {
    if (key === 'skin' || key === 'lives') continue
    expect(Number(/(\d+)/.exec(line)?.[1]), `${id}: ${name}`).toBe(key === 'health' ? value : Math.round((value - 1) * 100))
  }
  expect(Object.keys(EFFECTS)).toEqual(['damage', 'speed', 'health', 'lives', 'score', 'skin'])
})

/** Writes one file of a template. */
function put(id: string, file: string, text: string) {
  mkdirSync(folder(id), { recursive: true })
  writeFileSync(path.join(folder(id), file), text)
}
const manifestOf = (template: string) => JSON.stringify({ ...MANIFEST, template })

test('a folder counts once every file it needs is there, and is seen at once', () => {
  const steps: [file: string, text: string, problem: string | null][] = [
    ['manifest.json', manifestOf('golf'), 'main.js is missing.'],
    ['main.js', '', 'main.js is missing.'],
    ['main.js', "import { ball } from './ball.js'\nimport manifest from './manifest.json'\n", 'TEMPLATE.md is missing.'],
    ['TEMPLATE.md', '# Golf', 'ball.js is missing.'],
    ['ball.js', "export { spin } from './spin.js'\n", 'spin.js is missing.'],
    ['spin.js', 'export const spin = 1\n', null],
    // It can also break later.
    ['ball.js', "export { spin } from './spin.js'\nimport './wind.js'\n", 'wind.js is missing.'],
    ['ball.js', 'export const ball = 1\n', null],
    ['manifest.json', '{ broken', 'manifest.json cannot be read'],
    ['manifest.json', '{}', 'manifest.json is not valid'],
    // Somebody copied another template and has not finished changing it.
    ['manifest.json', manifestOf('fps'), 'manifest.json belongs to the fps template.'],
    ['manifest.json', manifestOf('golf'), null],
  ]
  put('not-a-template', 'main.js', '1')
  for (const [file, text, problem] of steps) {
    put('golf', file, text)
    if (problem) expect(templateProblem('golf')).toContain(problem)
    else expect(templateProblem('golf')).toBeNull()
    expect(templatesOnDisk()).toEqual(problem ? ['fps'] : ['fps', 'golf'])
  }
  rmSync(folder('golf'), { recursive: true })
  expect(templatesOnDisk()).toEqual(['fps'])
})

test('the nearest template is itself, then a neighbour, and there is always one', () => {
  for (const want of TEMPLATE_IDS) {
    expect(nearestOf(want, TEMPLATE_IDS)).toBe(want)
    expect(nearestOf(want, TEMPLATE_IDS.filter((t) => t !== want))).toBe(GENRES[want].near[0])
    for (const only of TEMPLATE_IDS) expect(nearestOf(want, [only])).toBe(only)
    expect(nearestOf(want, [])).toBeUndefined()
  }
  // What each one falls back to while only the first four exist.
  const now = Object.fromEntries(TEMPLATE_IDS.slice(4).map((t) => [t, nearestOf(t, ['fps', 'slasher', 'racer', 'runner'])]))
  expect(now).toEqual({
    survivors: 'fps', royale: 'fps', skies: 'racer', tanks: 'fps', fighter: 'slasher', dungeon: 'slasher', horror: 'fps', dash: 'runner', towers: 'fps', blocks: 'runner',
    farm: 'runner', tycoon: 'runner', tactics: 'runner', football: 'runner', carball: 'racer', motorsport: 'racer', gunrace: 'racer', boatrace: 'racer', planerace: 'racer', bikerace: 'racer', hunt: 'fps', golf: 'runner', puzzle: 'runner', party: 'runner', rhythm: 'runner', city: 'racer', cards: 'runner',
  })
})

test('a launched game keeps its template, and one that is not on disk cannot be started', async () => {
  const launched = (id: string, template: string) => run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at)
    VALUES(?,?,'launching','golf on the moon',?,'claude','Moon Golf','GOLF','','/uploads/x.webp','{}','c','t',1,1)`, id, id, template)
  const prompt = 'golf on the moon'
  const plan = await planFor(prompt, words)
  expect(plan).toMatchObject({ template: 'fps', fit: 'loose' })
  launched('one', plan.template)
  launched('two', 'golf')
  await expect(publishTemplate(gameById('two')!)).rejects.toThrow('The golf template is not ready. main.js is missing.')

  put('golf', 'manifest.json', manifestOf('golf'))
  put('golf', 'TEMPLATE.md', '# Golf')
  expect(await planFor(prompt, words)).toEqual(plan)
  put('golf', 'main.js', 'export default {}\n')
  expect(await planFor(prompt, words)).toMatchObject({ template: 'golf', fit: 'good' })
  await publishTemplate(gameById('one')!)
  expect(get<{ template: string }>('SELECT template FROM games WHERE id = ?', 'one')!.template).toBe('fps')
  expect(JSON.parse(readFileSync(path.join(root, 'data/games/one/v1/manifest.json'), 'utf8')).template).toBe('fps')
  // The one that had to wait gets its game as soon as the folder is complete.
  await publishTemplate(gameById('two')!)
  expect(JSON.parse(readFileSync(path.join(root, 'data/games/two/v1/manifest.json'), 'utf8')).template).toBe('golf')
})
