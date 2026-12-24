import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { templateFromWords } from '@/lib/server/ai/plan'
import { suggested } from '@/lib/server/ai/plan-economy'
import { readRule } from '@/lib/server/ai/read'
import { plainCode, unwired } from '@/lib/server/ai/wiring'
import { blankEconomy } from '@/lib/rules'
import { manifestSchema } from '@/lib/types'

const dir = path.join(import.meta.dirname, '../games/templates/towers')
const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')))
const files = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(dir, f), 'utf8')), code = files.join('\n')

const YES = [
  'tower defense in a green valley, my frogs shoot the goblins on the road', 'td game with ice, fire and lightning towers', 'build turrets along the path so the robots dont get to my base',
  'like bloons but with bears and laser cats', 'kingdom rush style, medieval, 20 waves and a dragon boss', 'hold the gate against 30 waves of orcs. earn gold for every kill and upgrade your archers',
  'my granny defends her cookies. ants march along the garden path, i put sugar cannons next to it', 'plants vs zombies but the plants are memes',
  'waves of bears walk to the bank, put guns beside the road, sell or upgrade them, dont let them in', 'i place snipers and flame throwers on a map and enemies walk a fixed route to my castle, every wave is harder',
  'defend the last village, build catapults and walls, enemies come down the road', 'something where you set traps and cannons and then watch the horde try to reach your crystal', 'un juego de defensa de torres con gatos vikingos',
  'construye torres y no dejes que los orcos lleguen al castillo', 'jogo de defesa de torres com capivaras contra robos', 'coloque canhoes ao lado da estrada e proteja o portao das ondas de monstros',
  'un tower defense avec des grenouilles dans une vallee', 'construis des tours le long du chemin pour arreter les vagues de monstres', 'ein turmverteidigungsspiel mit zwergen', 'baue turme am weg und lass die orks nicht zum tor',
  'un gioco di difesa della torre con le rane', 'costruisci torri lungo la strada e difendi il castello dalle ondate', 'игра в жанре защита башен с медведями', 'строй башни вдоль дороги и не пускай орков к воротам',
  'kule savunma oyunu, ejderhalara karsi', 'obrona wiezy z krasnoludami i smokami', 'game pertahanan menara melawan zombie', 'game thu thanh voi ech va rong', '塔防游戏，青蛙对抗机器人', 'カエルのタワーディフェンス', '타워 디펜스 게임 개구리와 드래곤',
  'لعبة دفاع عن الأبراج مع التنانين', 'the king is asleep. monsters come up the road every night, you buy ballistas and put them on the hills', 'toilet tower defense but with ducks',
  'juego donde pongo canones junto al camino para parar zombis', 'игра где надо строить башни и отбивать волны врагов', 'un jeu ou on place des canons pour defendre le village contre des vagues de loups',
  'castle defence with snow and wolves', 'protect the treasury from thieves, upgradeable towers, boss every 5 waves',
]
/** Right, but the words alone do not settle it, so a model is asked. */
const OPEN = [
  'enemies follow a winding road and i need to stop them with cannons, archers and a frost thing', 'make a td where my mascot is the last tower standing',
  'bitcoin castle under siege, place defenders, earn coins each wave, buy better ones', 'arcade game where mice go for the cheese and you set mousetraps along the way',
  'ein spiel wo ich kanonen aufstelle und wellen von trollen aufhalte',
]
const NO = [
  'climb a tall tower, jump from ledge to ledge, dont fall', 'a wizard tower full of rooms and loot, fight the necromancer at the top', 'first person shooter where you defend the base against waves of zombies with a shotgun',
  'race through the valley, first past the castle gate wins', 'build a stone tower out of blocks, dig for iron, survive the night', 'stack boxes to make the highest tower, one tap per box',
  'i run a hotel tower, more floors, more guests, more money', 'swarms of bats come at me from every side, i level up and pick weapons, last 10 minutes', 'a samurai alone on a bridge, sword fights with 50 bandits',
  'turn based tactics, my squad takes a hill, tiles and hit chance', 'battle royale in a valley, 50 players, last one alive', 'goalkeeper game, protect the goal, football',
  'tank battle in a desert town, break through the enemy lines', 'grow crops in a green valley and fish by the river', 'keep the beat, waves of notes come down the road', 'pinball in a castle',
  'walk through a dark castle, hide from the lady in white', 'correr por la torre y saltar sobre las trampas', 'poker night in a castle', 'construir una torre alta con bloques sin que se caiga',
  'строить башню из кубиков и выжить ночью', 'tower climb, jump on platforms up the tower', 'defend yourself in a boxing ring', 'der turm brennt, kletter nach oben und spring uber lucken', 'siege tank, 1v1 against other tanks',
  'a road trip with my dog, drive to the sea', 'surf the waves', 'soccer defenders vs strikers', 'castle rooms with traps, find the key, loot chests, kill skeletons',
]

test('towers beside a road lead to the valley in many languages', () => {
  expect(YES.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template !== 'towers' || !r.clear)).toEqual([])
  expect(OPEN.filter((p) => templateFromWords(p).template !== 'towers')).toEqual([])
})
test('other games with towers, waves, castles and valleys do not', () => {
  expect(NO.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template === 'towers' && r.clear)).toEqual([])
})

/** Said the way a creator says it, and the moment of this game that is meant. */
const SAID: [string, string | null][] = [
  ['when a wave comes, say "here they come"', 'wave-comes'], ['when the player survives a wave, 500 points', 'wave-beaten'], ['when 5 waves are beaten, 1000 points', 'wave-beaten'],
  ['when a wave is held, 1000 points', 'wave-beaten'], ['wenn eine welle geschafft ist, 1000 punkte', 'wave-beaten'], ['cuando se supera una oleada, 1000 puntos', 'wave-beaten'],
  ['when a wave is called early, 1000 points', 'called-early'], ['every 50 kills give 1000 points', 'foe-beaten'], ['when an enemy is killed, 10 points', 'foe-beaten'], ['when a kite is shot down, 100 points', 'kite-down'],
  ['when the boss comes, make it night', 'boss-comes'], ['when the boss is beaten, heal the gate by 50%', 'boss-beaten'], ['when a boss dies, 5000 points', 'boss-beaten'], ['wenn der boss besiegt ist, 1000 punkte', 'boss-beaten'],
  ['cuando muere el jefe, 1000 puntos', 'boss-beaten'], ['when a tower is built, 100 points', 'tower-built'], ['when a tower is upgraded, 100 points', 'tower-upgraded'], ['when a tower is fully upgraded, 1000 points', 'tower-full'],
  ['when a tower is sold, 10 points', 'tower-sold'], ['when the rocks fall, 50 points', 'rocks-fall'], ['when the rockfall hits five enemies, 1000 points', 'rocks-hit'],
  ['when the horn is blown, towers shoot twice as fast for 10 seconds', 'horn-blown'], ['when a gift is taken, 200 points', 'gift-taken'], ['when the gate is hit, make it rain', 'gate-hit'],
  ['when the gate is almost down, heal 50%', 'gate-low'], ['when a spare gate is used, 100 points', 'spare-gate'], ['when the player wins, 5000 points', 'won'], ['when all waves are beaten, 5000 points', 'won'],
  ['when a wave is beaten without damage, 1000 points', 'clean-wave'], ['every 10 waves the player gets 2000 coins', 'wave-beaten'], ['when a car overtakes, 1000 points', null],
]
const terms = { symbol: 'MOSS', economy: blankEconomy(), moments: manifest.moments, without: manifest.without }
test('rules in plain words find the moments of this game', () => {
  const key = (s: string) => { const w = readRule(s, terms).rule?.when; return w?.on === 'moment' ? w.key : null }
  expect(SAID.map(([s]) => [s, key(s)])).toEqual(SAID)
  // Everything a rule can do has a meaning in the valley.
  for (const s of ['when a wave comes, make it rain', 'when the boss comes, make it night', 'when a boss is beaten, heal 50%', 'when the horn is blown, double damage for 10 seconds']) expect(readRule(s, terms), s).toMatchObject({ rule: { when: { on: 'moment' } }, problem: null })
})
test('the suggested rules use what happens in it', () => {
  expect(suggested([], blankEconomy().tiers, manifest.moments).rules.map((r) => (r.when.on === 'moment' ? r.when.key : r.when.on))).toEqual(['boss-beaten', 'clean-wave', 'streak'])
})
test('every dial is read by the game and every moment is told by it', async () => {
  expect(manifest).toMatchObject({ look: 'soft', packs: [] })
  for (const d of manifest.dials) expect(manifest.params[d.key], d.key).toBeTypeOf('number')
  expect(unwired(manifest, (await Promise.all(files.map(plainCode))).join('\n'))).toEqual([])
  const told = new Set([...code.matchAll(/ctx\.moment\((?:[\w.() ]+\? )?'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap((m) => (m[2] ? [m[1]!, m[2]] : [m[1]!])))
  expect([...told].sort()).toEqual(manifest.moments.map((m) => m.key).sort())
})

/** One file of the game by itself, with only what it needs of the engine: enough to press buttons. */
async function loaded(file: string) {
  const { build } = await import('esbuild')
  const stub = { name: 'stub', setup(b: import('esbuild').PluginBuild) {
    b.onResolve({ filter: /^(@ploot\/engine|\.\/.*)$/ }, (a) => (a.importer.includes('node_modules') ? undefined : { path: 'engine', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ resolveDir: dir, contents: `module.exports = { THREE: require('three'), TAU: Math.PI * 2 }` }))
  } }
  const out = await build({ entryPoints: [path.join(dir, file)], bundle: true, write: false, format: 'esm', logLevel: 'silent', plugins: [stub] })
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0]!.text).toString('base64')}`) as Promise<Record<string, new (...a: unknown[]) => never>>
}
test('rocks thrown beside the road are heard from a real place', async () => {
  const heard: { at: { x: number; y: number; z: number } }[] = []
  const { Powers } = await loaded('powers.js')
  const ctx = { copies: () => ({}), params: manifest.params, physics: { fieldAt: () => 2 }, moment() {}, fx: { warn() {} }, audio: { play: (_: string, o: never) => heard.push(o) } }
  const powers = new Powers!(ctx, { wave: 3 }, {}) as unknown as { fall(at: object): boolean; stones: { y: number }[] }
  // What panel.js hands over for a press beside the road: no height.
  expect(powers.fall({ x: 4, z: -3 })).toBe(true)
  expect(powers.fall({ x: 4, z: -3 }), 'it has to cool down first').toBe(false)
  expect(heard).toHaveLength(1)
  expect([heard[0]!.at.x, heard[0]!.at.y, heard[0]!.at.z].every(Number.isFinite)).toBe(true)
  expect(powers.stones.every((s) => Number.isFinite(s.y))).toBe(true)
})
test('a press on "improve" that comes after its tower was put away does nothing', async () => {
  const { Panel } = await loaded('panel.js')
  const did: string[] = []
  const press = (post: object | null, id: string, on: boolean) => {
    const panel = Object.assign(Object.create(Panel!.prototype) as object, { post, asked: null, spot: null, ctx: { hud: { select() {} } }, g: { improve: (t: object, b: string) => { if (!t) throw new Error('no tower'); did.push(b) }, sell: (t: object) => { if (!t) throw new Error('no tower'); did.push('sell') } } }) as unknown as { press(id: string, on: boolean): void; pay(id: string): void; asked: string | null }
    panel.press(id, on)
    return panel
  }
  for (const id of ['a', 'b', 'sell']) { expect(press(null, id, true).asked, 'a tower that is not there cannot be asked about').toBeNull(); press(null, id, false).pay(id) }
  expect(did).toEqual([])
  press({}, 'b', false); press({}, 'sell', false)
  expect(did).toEqual(['b', 'sell'])
})
