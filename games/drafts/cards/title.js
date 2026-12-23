import { cardMesh } from './pieces.js'

// The table behind the title: a duel in full swing, so the first picture shows what the game is.

const CAST = [
  { side: 0, uid: 901, id: 'furnace-bear', attack: 30, health: 25 }, { side: 0, uid: 902, id: 'ash-raven', attack: 15, health: 10 }, { side: 0, uid: 903, id: 'cinder-fox', attack: 10, health: 5 },
  { side: 1, uid: 911, id: 'grey-wolf', attack: 25, health: 15 }, { side: 1, uid: 912, id: 'hollow-stag', attack: 20, health: 25 }, { side: 1, uid: 913, id: 'hedge-hog', attack: 5, health: 20 },
]

export function setTable(night) {
  const { stage, printer } = night
  night.temper = null; night.health = 100; night.rung = 5
  stage.reset(night.people(), false)
  for (const c of CAST) stage.push([{ t: 'seat', words: [], ...c }])
  stage.push([{ t: 'turn', side: 0, round: 1, candles: 5 }]); stage.held = 5; stage.fan.set(5); stage.decks.forEach((d) => d.set(12))
  stage.hand.away = stage.hand.down = 1
  night.play.plate.root.visible = false
  night.sit(5)
  // A card on fire, too small to see, so the graphics card knows fire before the first spell burns.
  const mesh = cardMesh(printer.burn(CAST[0].id, true), printer.back); mesh.scale.setScalar(0.01); mesh.position.set(1, 0.3, 0); mesh.castShadow = false
  night.ctx.scene.add(mesh); stage.flying.push({ mesh, t: 0, tick: () => true })
}
