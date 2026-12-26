import { card } from './cards.js'

// The whole duel as plain data and a few functions. No picture, no clock, no input.
// Side 0 is the player, side 1 the rival. Every change is reported as an event in `out`;
// stage.js shows the events one after the other. Creatures have a uid above 0, the two
// people at the table have the uids -1 and -2.

export const SEATS = 5
export const HAND = 8
/** From this round on a full hand no longer keeps you from the hurt of an empty deck. */
const LATE = 18
export const hero = (side) => -1 - side
export const other = (side) => 1 - side

/**
 * sides: two of { health, deck: [card ids in drawing order], power (attack multiplier),
 * opening (cards), house (extra rules, see ladder.js) }. params.first is the side that begins, 0 when left out.
 * With others each screen calls its own player side 0, so everything that happens to both goes by who began.
 */
export function newDuel(sides, params, out) {
  const first = params.first ?? 0, d = { turn: 1, first, round: 0, winner: -1, uid: 0, params: { firstCandles: params.firstCandles, maxCandles: params.maxCandles, nightDamage: params.nightDamage, cardsPerTurn: params.cardsPerTurn ?? 1 }, sides: [] }
  for (const s of sides) d.sides.push({ hp: s.health, max: s.health, candles: params.firstCandles - 1 + (s.house?.candles ?? 0), lit: 0, deck: [...s.deck], hand: [], board: [], tired: 0, power: s.power ?? 1, quick: 0, played: {}, house: s.house ?? {} })
  for (const i of order(d)) for (let k = 0; k < sides[i].opening; k++) draw(d, i, out)
  for (const i of order(d)) for (const id of sides[i].house?.start ?? []) call(d, i, id, out)
  beginTurn(d, first, out)
  return d
}
/** Both sides, the one that began first. */
const order = (d) => (d.first ? [1, 0] : [0, 1])

const clone = (d) => ({ ...d, sides: d.sides.map((s) => ({ ...s, deck: [...s.deck], hand: s.hand.map((c) => ({ ...c })), board: s.board.map((u) => ({ ...u, words: [...u.words] })), played: { ...s.played } })) })

/** What one side can know: its own hand and everything on the table. Hidden cards have no name. */
export function glimpse(d, side) {
  const g = clone(d), o = g.sides[other(side)]
  o.hand = o.hand.map((c) => ({ uid: c.uid, id: null }))
  for (const s of g.sides) s.deck = s.deck.map(() => null)
  return g
}
/** A copy to try a move on. */
export const copy = clone

export function find(d, uid) {
  if (uid < 0) return { side: -1 - uid, hero: true }
  for (let s = 0; s < 2; s++) { const unit = d.sides[s].board.find((u) => u.uid === uid); if (unit) return { side: s, unit } }
  return null
}

/** Attack with everything that adds to it, as shown on the table. */
export const strength = (d, side, u) => Math.round(u.attack * d.sides[side].power)

// ---- What is allowed --------------------------------------------------------

const alive = (s) => s.board.filter((u) => u.health > 0)

/** uids a card may point at. null when it points at nothing. */
export function cardTargets(d, side, c) {
  if (!c.target) return null
  if (c.target === 'friend') return alive(d.sides[side]).map((u) => u.uid)
  const list = alive(d.sides[other(side)]).map((u) => u.uid)
  return c.target === 'foe' ? [...list, hero(other(side))] : list
}

/** '' when the card can be played, otherwise the reason in plain words. */
export function whyNot(d, side, held) {
  const c = card(held.id), s = d.sides[side]
  if (d.winner >= 0 || d.turn !== side) return 'Wait for your turn.'
  if (c.cost > s.lit) return `You need ${c.cost} ${c.cost === 1 ? 'candle' : 'candles'} and have ${s.lit || 'none'}.`
  if (!c.spell && s.board.length >= SEATS) return 'Your side of the table is full.'
  if (c.spell && c.target && !cardTargets(d, side, c).length) return c.target === 'friend' ? 'You have no creature to give this to.' : 'There is no creature to point at.'
  return ''
}

// ---- From outside: the creator's rules --------------------------------------

/** From now on the creatures of a side hit this much harder. */
export function empower(d, side, power, out) {
  const s = d.sides[side], up = power > s.power
  s.power = power
  if (s.board.length) out.push({ t: 'edge', side, up, units: s.board.map((u) => ({ uid: u.uid, attack: strength(d, side, u) })) })
}
/** Quick hands: `n` more cards at the start of each turn, and the first of them now. */
export function hurry(d, side, n, out) { const more = n > d.sides[side].quick; d.sides[side].quick = n; if (more) spare(d, side, n, out) }
/** Gives health back to the person at the table. */
export const mend = (d, side, n, out) => heal(d, hero(side), n, out)

export const canStrike = (d, side, u) => d.winner < 0 && d.turn === side && !u.struck && !u.asleep && u.health > 0 && u.attack > 0 && (!u.fresh || u.words.includes('swift'))

/** uids a creature may strike. Guards come first unless it has wings. */
export function strikeTargets(d, side, u) {
  const foes = alive(d.sides[other(side)]), guards = foes.filter((f) => f.words.includes('guard'))
  if (guards.length && !u.words.includes('winged')) return guards.map((g) => g.uid)
  return [...foes.map((f) => f.uid), hero(other(side))]
}

/** Every move: { play: uid, target } or { strike: uid, target }. */
export function moves(d, side) {
  const list = [], s = d.sides[side]
  for (const h of s.hand) {
    if (!h.id || whyNot(d, side, h)) continue
    const t = cardTargets(d, side, card(h.id))
    if (!t || !t.length) list.push({ play: h.uid })
    else for (const target of t) list.push({ play: h.uid, target })
  }
  for (const u of s.board) if (canStrike(d, side, u)) for (const target of strikeTargets(d, side, u)) list.push({ strike: u.uid, target })
  return list
}

// ---- Moves ------------------------------------------------------------------

export function doMove(d, side, m, out) {
  if (m.play) return playCard(d, side, m.play, m.target, out)
  if (m.strike) return strike(d, side, m.strike, m.target, out)
  return false
}

export function playCard(d, side, uid, target, out) {
  const s = d.sides[side], i = s.hand.findIndex((h) => h.uid === uid), held = s.hand[i]
  if (!held || whyNot(d, side, held)) return false
  const c = card(held.id), choices = cardTargets(d, side, c)
  if (choices?.length && !choices.includes(target)) return false
  if (!choices?.length) target = undefined
  s.hand.splice(i, 1)
  s.lit -= c.cost
  const kin = (s.played[c.temper] ?? 0) > 0
  s.played[c.temper] = (s.played[c.temper] ?? 0) + 1
  out.push({ t: 'play', side, uid, id: c.id, target, spell: !!c.spell, lit: s.lit })
  if (c.spell) for (const e of c.cast) effect(d, side, e, null, target, out)
  else {
    const u = seat(d, side, c, uid, out)
    for (const e of c.arrive ?? []) effect(d, side, e, u, target, out)
    if (kin && c.kin) { out.push({ t: 'kin', side, uid }); for (const e of c.kin) effect(d, side, e, u, target, out) }
  }
  settle(d, out)
  return true
}

export function strike(d, side, uid, target, out) {
  const u = d.sides[side].board.find((x) => x.uid === uid)
  if (!u || !canStrike(d, side, u) || !strikeTargets(d, side, u).includes(target)) return false
  u.struck = true
  out.push({ t: 'strike', side, uid, target })
  const foe = find(d, target), mine = strength(d, side, u)
  if (foe.hero) { hurt(d, target, mine, out); if (u.words.includes('drain')) heal(d, hero(side), mine, out) }
  else {
    const theirs = foe.unit.asleep ? 0 : strength(d, foe.side, foe.unit)
    wound(d, side, u, foe.unit, mine, out)
    if (theirs) wound(d, foe.side, foe.unit, u, theirs, out)
  }
  settle(d, out)
  return true
}

export function endTurn(d, out) {
  if (d.winner >= 0) return
  const s = d.sides[d.turn]
  for (const u of s.board) { u.fresh = false; if (u.asleep) { u.asleep--; if (!u.asleep) out.push({ t: 'wake', side: d.turn, uid: u.uid }) } }
  beginTurn(d, other(d.turn), out)
}

// ---- Inside -----------------------------------------------------------------

function beginTurn(d, side, out) {
  const s = d.sides[side]
  d.turn = side
  if (side === d.first) d.round++
  s.candles = Math.min(d.params.maxCandles, s.candles + 1)
  s.lit = s.candles; s.played = {}
  for (const u of s.board) { u.struck = false; u.fresh = false }
  out.push({ t: 'turn', side, round: d.round, candles: s.candles })
  draw(d, side, out)
  spare(d, side, d.params.cardsPerTurn - 1 + s.quick, out)
  if (s.house.dawn) for (const e of s.house.dawn) effect(d, side, e, null, undefined, out)
  for (const u of [...s.board]) for (const e of card(u.id).dawn ?? []) if (u.health > 0) effect(d, side, e, u, undefined, out)
  settle(d, out)
}

function draw(d, side, out) {
  const s = d.sides[side]
  const full = s.hand.length >= HAND
  if (full && s.deck.length && d.round < LATE) { out.push({ t: 'full', side }); return }
  if (full || !s.deck.length) {
    // An empty deck costs more every turn, and so does a full hand once it is late. No duel lasts for ever.
    s.tired++
    out.push({ t: 'tired', side, late: s.deck.length > 0 })
    hurt(d, hero(side), s.tired * d.params.nightDamage, out)
    return
  }
  const c = { uid: ++d.uid, id: s.deck.shift() }
  s.hand.push(c)
  out.push({ t: 'draw', side, uid: c.uid, id: c.id })
}

/** Extra cards. They never hurt: when the hand is full or the deck empty there are none. */
function spare(d, side, n, out) { const s = d.sides[side]; for (let i = 0; i < n; i++) if (s.deck.length && s.hand.length < HAND) draw(d, side, out) }

function seat(d, side, c, uid, out) {
  const u = { uid, id: c.id, attack: c.attack, health: c.health, full: c.health, words: [...c.words], fresh: true, struck: false, asleep: 0 }
  d.sides[side].board.push(u)
  out.push({ t: 'seat', side, uid, id: c.id, attack: strength(d, side, u), health: u.health, words: [...u.words] })
  return u
}
function call(d, side, id, out) { if (d.sides[side].board.length < SEATS) seat(d, side, card(id), ++d.uid, out) }

function effect(d, side, e, self, target, out) {
  const foes = d.sides[other(side)], mine = d.sides[side]
  const at = { target: target === undefined ? [] : [target], self: self ? [self.uid] : [], me: [hero(side)], rival: [hero(other(side))], friends: alive(mine).filter((u) => u !== self).map((u) => u.uid), beasts: alive(foes).map((u) => u.uid) }[e.who] ?? []
  if (e.do === 'draw') { for (let i = 0; i < e.n; i++) if (mine.deck.length) draw(d, side, out) }
  else if (e.do === 'call') for (let i = 0; i < e.n; i++) call(d, side, e.card, out)
  else if (e.do === 'light') { mine.lit = Math.min(mine.candles, mine.lit + e.n); out.push({ t: 'light', side, lit: mine.lit }) }
  else for (const uid of at) {
    if (e.do === 'hurt') { hurt(d, uid, e.n, out); continue }
    if (e.do === 'heal') { heal(d, uid, e.n, out); continue }
    const f = find(d, uid), u = f?.unit
    if (!u) continue
    if (e.do === 'grow') { u.attack += e.attack; u.health += e.health; u.full += e.health; out.push({ t: 'grow', side: f.side, uid, attack: strength(d, f.side, u), health: u.health }) }
    else if (e.do === 'give') { if (!u.words.includes(e.word)) u.words.push(e.word); out.push({ t: 'give', side: f.side, uid, word: e.word, words: [...u.words] }) }
    else if (e.do === 'sleep') { u.asleep = 1; out.push({ t: 'sleep', side: f.side, uid }) }
    else if (e.do === 'destroy') { u.health = 0; out.push({ t: 'doom', side: f.side, uid }) }
    else if (e.do === 'back') {
      const s = d.sides[f.side]
      s.board.splice(s.board.indexOf(u), 1)
      const room = s.hand.length < HAND && !card(u.id).called
      if (room) s.hand.push({ uid, id: u.id })
      out.push({ t: 'back', side: f.side, uid, id: u.id, room })
    }
  }
}

function hurt(d, uid, n, out) {
  const f = find(d, uid)
  if (!f || n <= 0) return
  if (f.hero) { const s = d.sides[f.side]; s.hp -= n; out.push({ t: 'hurt', side: f.side, uid, n, left: Math.max(0, s.hp) }) }
  else { f.unit.health -= n; out.push({ t: 'hurt', side: f.side, uid, n, left: Math.max(0, f.unit.health) }) }
}
function heal(d, uid, n, out) {
  const f = find(d, uid)
  if (!f) return
  const v = f.hero ? d.sides[f.side] : f.unit, key = f.hero ? 'hp' : 'health', top = f.hero ? v.max : v.full, gain = Math.min(n, top - v[key])
  if (gain <= 0 || v[key] <= 0) return
  v[key] += gain
  out.push({ t: 'heal', side: f.side, uid, n: gain, left: v[key] })
}
/** One creature hits another. */
function wound(d, side, from, to, n, out) {
  hurt(d, to.uid, n, out)
  if (from.words.includes('venom') && to.health > 0) { to.health = 0; out.push({ t: 'doom', side: other(side), uid: to.uid }) }
  if (from.words.includes('drain')) heal(d, hero(side), n, out)
}

/** Takes the fallen off the table, lets their partings happen and looks for a winner. */
function settle(d, out) {
  for (let guard = 0; guard < 20; guard++) {
    const fallen = []
    for (const side of order(d)) for (const u of d.sides[side].board) if (u.health <= 0) fallen.push([side, u])
    if (!fallen.length) break
    for (const [side, u] of fallen) { const b = d.sides[side].board; b.splice(b.indexOf(u), 1); out.push({ t: 'fall', side, uid: u.uid, id: u.id }) }
    for (const [side, u] of fallen) for (const e of card(u.id).parting ?? []) effect(d, side, e, null, undefined, out)
  }
  if (d.winner >= 0) return
  const [a, b] = d.sides
  // The side whose turn it is wins when both fall at once.
  if (a.hp <= 0 || b.hp <= 0) { d.winner = a.hp <= 0 && b.hp <= 0 ? d.turn : a.hp <= 0 ? 1 : 0; out.push({ t: 'end', winner: d.winner }) }
}
