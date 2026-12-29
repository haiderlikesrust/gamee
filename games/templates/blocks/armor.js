import { thingMaterial } from '@ploot/engine'
import { boxes, release } from './boxes.js'

const suits = [
  ['leather', '#c27443', '#673e35', 18, 3],
  ['iron', '#b4d4e5', '#485475', 32, 6],
  ['gold', '#ffcb4c', '#944321', 46, 7],
]
export const coats = {}, tailoring = []
for (const [id, color, dark, protection, count] of suits) {
  const make = id + '_armor'
  coats[make] = {
    stack: 1, text: 'Wear in your bag. Blocks ' + protection + '% of damage.',
    paint(p) {
      p.rect(1, 3, 14, 6, dark).rect(3, 6, 10, 9, dark).rect(2, 3, 12, 4, color).rect(4, 6, 8, 7, color)
      p.rect(6, 3, 4, 3, dark).rect(4, 11, 8, 1, dark).rect(7, 10, 2, 3, '#ffebaa').rect(3, 3, 2, 1, '#fff1d9')
    },
  }
  tailoring.push({ make, from: { [id]: count }, at: 'workbench' })
}

function fit(rank, chest, head, hand, material) {
  if (!rank) return []
  const [, c, d] = suits[rank - 1], trim = '#fff1bb'
  if (hand) {
    const cuff = boxes([[0, 0, 0.25, 0.226, 0.226, 0.18, c], [0, 0, 0.2, 0.235, 0.235, 0.04, d]], material)
    hand.wear(cuff)
    return [cuff]
  }
  const vest = boxes([
    [0, 0.31, 0, 0.53, 0.55, 0.34, c], [0, 0.1, 0, 0.54, 0.09, 0.36, d],
    [0, 0.42, 0, 0.54, 0.05, 0.355, d], [0, 0.37, 0, 0.12, 0.15, 0.38, trim],
    ...[-1, 1].map((s) => [s * 0.34, 0.54, 0, 0.21, 0.16, 0.38, c]),
  ], material)
  const helm = boxes([[0, 0.49, 0, 0.59, 0.23, 0.59, c], [0, 0.37, 0, 0.59, 0.055, 0.59, d], [0, 0.46, 0, 0.09, 0.2, 0.61, trim]], material)
  vest.receiveShadow = helm.receiveShadow = true
  chest.add(vest); head.add(helm)
  return [vest, helm]
}

// The best coat in the bag is worn. The two free pose bits carry that choice
// with the player's position, including for late arrivals.
export function armor(ctx, bag) {
  const worn = new Map(), { room } = ctx
  let rank = 0
  function dress(n, level, body, hand) {
    let suit = worn.get(n)
    const anchor = hand ?? body
    if (!suit) worn.set(n, suit = { material: thingMaterial(), parts: [] })
    if (suit.anchor !== anchor || suit.level !== level) {
      suit.parts.forEach(release)
      Object.assign(suit, { anchor, level, parts: anchor ? fit(level, body?.bones.chest, body?.bones.head, hand, suit.material) : [] })
    }
    // Vest and helm are as light as the body in them, the cuff has the material of the arm.
    if (!hand && level && body?.material.lit) suit.material.lit.value = body.material.lit.value
  }
  ctx.run.own({ dispose() { for (const suit of worn.values()) { suit.parts.forEach(release); suit.material.dispose() } } })
  return {
    protect(p) {
      // The engine subtracts shield before health in this same hit.
      p.onHurt = (amount) => { if (rank) p.shield += amount * suits[rank - 1][3] / 100 }
    },
    update(body, hand) {
      const best = bag.count('gold_armor') ? 3 : bag.count('iron_armor') ? 2 : bag.count('leather_armor') ? 1 : 0
      if (rank !== best) {
        rank = best
        if (rank) ctx.hud.toast(bag.info(suits[rank - 1][0] + '_armor').name + ' on')
      }
      dress(-1, rank, body, hand)
      if (!room.together) return
      room.hands.act = rank
      for (const s of room.seats) if (!s.me && !s.gone && s.player?.body) dress(s.n, s.player.pose?.act ?? 0, s.player.body)
    },
  }
}
