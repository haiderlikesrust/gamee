import { hideOf } from './skin.js'
import { ANGER, BEAR, BOAR, KIND, PAY } from './tune.js'

// What an animal is worth: a stag most, a brown bear more than that, a wild boar and a fox a little less, a hind six tenths of an ordinary stag, a young one nothing. No picture and no chance in here: the same hunt gives the same points, also when our server plays it again.
// Six tenths are paid when it lies, the rest when the hunter has gone to it. Carrying it to the camp pays half of it again: his time against
// more points. Its hide alone pays less than that, and is much lighter. Walking around, waiting and shooting at trees pay nothing.

/** o: kind, zone, far (metres), q (how strong it is), alarm (of its herd when the shot fell), chain (hits in a row before), level. Gives { worth, words }. */
export function worthOf({ kind = 'red', zone, far, q, alarm, chain, level }) {
  if (kind === 'calf') return { worth: 0, words: ['Too young to be taken'] }
  const words = []; let k = kind === 'hind' ? PAY.hind : PAY[kind]?.length ? PAY[kind][0] + PAY[kind][1] * q : PAY.trophy[0] + PAY.trophy[1] * q
  k *= PAY.hit[zone] ?? PAY.hit.body; if (zone === 'lungs') words.push('Clean shot')
  const close = PAY.near.find(([m]) => far <= m); if (close) { k *= close[1]; words.push(close[2]) } else if (far >= PAY.long[0]) { k *= PAY.long[1]; words.push(PAY.long[2]) }
  if (alarm < 0.35) { k *= PAY.unseen; words.push('Unnoticed') }
  if (chain > 0) { k *= 1 + PAY.chain * Math.min(3, chain); words.push(`${chain + 1} in a row`) }
  return { worth: Math.round(PAY.base * k * PAY.level[level]), words }
}
export function createPoints(ctx, { level }) {
  const pay = (n) => ctx.run.add(Math.round(n))
  return {
    /** Struck. What is paid later is known now. */ hit(m, far, alarm, chain) { m.worth = worthOf({ kind: m.kind, zone: m.hit.zone, far, q: m.q, alarm, chain, level }); m.worth.far = far; return m.worth },
    /** A boar that comes at him is stopped by another shot. */ stopped(m) { if (!m.worth) return; if (m.kind === 'wolf' || m.kind === 'bear') { const A = m.kind === 'bear' ? BEAR : ANGER; /* It came to him, he did not stalk it: nothing for how near it was, or provoking them would pay more than hunting. */ const w = worthOf({ kind: m.kind, zone: m.hit.zone, far: A.counts, q: m.q, alarm: 1, chain: 0, level }); m.worth.worth = Math.round(w.worth * A.stopped); m.worth.words = ['Stopped its charge']; return } m.worth.worth = Math.round(m.worth.worth * BOAR.stopped); m.worth.words.push('Stopped its charge') },
    /** It lies. */ lies(m) { if (!m.worth || m.paid) return 0; m.paid = 1; return pay(m.worth.worth * PAY.fall) },
    /** He is beside it. What nobody can carry is paid in full here. */ taken(m) { if (!m.worth || m.paid !== 1) return 0; const all = !!KIND[m.kind]?.heavy; m.paid = all ? 3 : 2; return pay(m.worth.worth * (1 - PAY.fall + (all ? PAY.home : 0))) },
    /** He has brought its hide to the camp, and left the rest where it was. */ hide(m) { if (!m.worth || m.paid !== 2) return 0; m.paid = 3; return pay(m.worth.worth * PAY.hide[hideOf(m)]) },
    /** He has carried it to the camp. */ home(m) { if (!m.worth || m.paid !== 2) return 0; m.paid = 3; return pay(m.worth.worth * PAY.home) },
  }
}
