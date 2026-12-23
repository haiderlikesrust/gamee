import { TRAYS } from './trays.js'

// The tray as it lies there behind the title: a finished pattern with a few of the special stones in it.

const PATTERN = ['04040404', '43133134', '05255250', '41544514', '01455410', '45233254', '03511530', '40404040']
const CUTS = { 18: 'row', 21: 'col', 27: 'star', 36: 'star', 42: 'col', 45: 'row' }

export function setTitle(game) {
  const { stage, tray, card, ctx } = game, none = new Array(64).fill(0)
  const gem = PATTERN.flatMap((row, r) => [...row].map((s, c) => { const i = r * 8 + c; return { id: -1 - i, kind: 'gem', shape: Number(s), cut: CUTS[i] ?? null } }))
  gem[28] = { id: -100, kind: 'opal' }; gem[35] = { id: -101, kind: 'opal' }
  tray.lay({ plate: none, ice: none }, ctx.manifest.title, false)
  stage.set({ gem })
  card.show({ moves: TRAYS[0].moves, lines: [{ kind: 'gems', shape: 0, need: 16, have: 0 }, { kind: 'gems', shape: 3, need: 16, have: 0 }], points: 0, stars: [1, 2], note: 'Set the tray before the lamp goes out.', set: game.gems.set })
}
