import { card } from './cards.js'

// Words on cards and what they mean. The rules text is written from the card's data,
// so it always says what the card does.

/** The three tempers. ink colours the frame, glow the eyes and sparks. */
export const TEMPERS = {
  ember: { name: 'Ember', say: 'Strikes first and burns fast.', ink: '#9c3b1c', dark: '#4c1c10', glow: '#ff7a2a' },
  root: { name: 'Root', say: 'Stands firm and wins late.', ink: '#5d6b2c', dark: '#2b3216', glow: '#d8c24e' },
  dusk: { name: 'Dusk', say: 'Slips past and plays tricks.', ink: '#3f5474', dark: '#1b2536', glow: '#8fc4ff' },
}

/** say explains the word. {temper} becomes the temper of the card it stands on, see meaning(). */
export const WORDS = {
  guard: { name: 'Guard', say: 'Rivals must strike this creature first.' },
  swift: { name: 'Swift', say: 'May strike in the turn it is played.' },
  winged: { name: 'Winged', say: 'Flies past guards.' },
  drain: { name: 'Drain', say: 'Damage it deals heals you.' },
  venom: { name: 'Venom', say: 'Destroys any creature it wounds.' },
  arrive: { name: 'Arrival', say: 'Happens when you play it from your hand.' },
  parting: { name: 'Parting', say: 'Happens when it falls.' },
  dawn: { name: 'Dawn', say: 'Happens at the start of your turn.' },
  kin: { name: 'Kindred', say: 'Happens if you played another {temper} card this turn.' },
  sleep: { name: 'Asleep', say: 'Cannot strike, or strike back, until its next turn is over.' },
}

/** What a word means on this card. */
export const meaning = (word, c) => WORDS[word].say.replace('{temper}', TEMPERS[c.temper]?.name ?? '')

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many)
const COUNT = ['no', 'a', 'two', 'three', 'four', 'five']

/** Who an effect meets, for a card that points at something or not. */
function who(e, c) {
  if (e.who === 'target') return c.target === 'friend' ? 'one of your creatures' : c.target === 'foe' ? 'any enemy' : 'an enemy creature'
  return { self: 'it', me: 'you', rival: 'your rival', friends: 'your creatures', beasts: 'all enemy creatures' }[e.who]
}

function phrase(e, c, first) {
  const w = first ? who(e, c) : e.who === 'target' ? 'it' : who(e, c)
  switch (e.do) {
    case 'hurt': return `deal ${e.n} damage to ${w}`
    case 'heal': return e.who === 'me' ? `heal ${e.n}` : `heal ${w} by ${e.n}`
    case 'grow': {
      const gain = [e.attack ? `${e.attack} attack` : '', e.health ? `${e.health} health` : ''].filter(Boolean).join(' and ')
      return e.who === 'self' ? `gains ${gain}` : `give ${w} ${gain}`
    }
    case 'draw': return e.n === 1 ? 'draw a card' : `draw ${COUNT[e.n] ?? e.n} cards`
    case 'call': return `call ${COUNT[e.n] ?? e.n} ${plural(e.n, card(e.card).name)}`
    case 'sleep': return `put ${w} to sleep`
    case 'destroy': return `destroy ${w}`
    case 'back': return `return ${w} to ${c.target === 'friend' ? 'your' : 'your rival\'s'} hand`
    case 'give': return e.who === 'self' ? `gains ${WORDS[e.word].name}` : `give ${w} ${WORDS[e.word].name}`
    case 'light': return `relight ${COUNT[e.n] ?? e.n} ${plural(e.n, 'candle')}`
  }
  return ''
}

const sentence = (list, c) => {
  const s = list.map((e, i) => phrase(e, c, i === 0)).join(' and ')
  return s ? s[0].toUpperCase() + s.slice(1) + '.' : ''
}

/** Rules text as lines: [{ word: 'Arrival', text: 'Heal 15.' }]. */
export function describe(c) {
  const out = []
  if (c.words.length) out.push({ word: c.words.map((w) => WORDS[w].name).join(', '), text: '' })
  for (const k of ['arrive', 'kin', 'dawn', 'parting']) if (c[k]) out.push({ word: WORDS[k].name, text: sentence(c[k], c) })
  if (c.cast) out.push({ word: '', text: sentence(c.cast, c) })
  return out
}

/** Words that have room for their explanation on the card itself. */
export const printed = (c) => (describe(c).length < 2 && c.words.length < 3 ? c.words : [])

/** Every word on a card that deserves an explanation. */
export function wordsOf(c, unit) {
  const list = [...new Set([...(unit ? unit.words : c.words)])]
  for (const k of ['arrive', 'kin', 'dawn', 'parting']) if (c[k]) list.push(k)
  const all = [...(c.arrive ?? []), ...(c.cast ?? []), ...(c.kin ?? [])]
  if (unit?.asleep || all.some((e) => e.do === 'sleep')) list.push('sleep')
  for (const e of all) if (e.do === 'give' && !list.includes(e.word)) list.push(e.word)
  return list
}
