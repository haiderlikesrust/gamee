// After every few waves the town gives something. The player picks one of three.
// use(g) changes the run at once. g is the state from main.js.

export const GIFTS = [
  { name: 'Sharper iron', text: 'Every tower does 10% more damage.', icon: 'blade', use: (g) => (g.posts.gifts.damage *= 1.1) },
  { name: 'Oiled wheels', text: 'Every tower works 8% faster.', icon: 'refresh', use: (g) => (g.posts.gifts.speed *= 1.08) },
  { name: 'Long sights', text: 'Every tower reaches 6% farther.', icon: 'eye', use: (g) => (g.posts.gifts.reach *= 1.06) },
  { name: 'Masons', text: 'The gate gets 35 health back, even above its limit.', icon: 'hammer', use: (g) => { g.gate += 35; g.gateMax = Math.max(g.gateMax, g.gate) } },
  { name: 'Full stores', text: 'Supplies for two more towers right now.', icon: 'box', use: (g) => g.earn(170 + g.waves.n * 8) },
  { name: 'Loose cliffs', text: 'Rockfall hits 40% harder and is ready sooner.', icon: 'stone', use: (g) => { g.powers.rockScale *= 1.4; g.powers.rockWait *= 0.85 } },
  { name: 'Deep breath', text: 'The horn lasts 4 seconds longer.', icon: 'note', use: (g) => (g.powers.hornExtra += 4) },
  { name: 'Good trade', text: 'Towers and steps cost 7% less from now on.', icon: 'cart', use: (g) => (g.posts.gifts.price *= 0.93) },
]
/** Three different ones, fair for everybody because the run decides, not a purchase. */
export const offer = (rng) => rng.shuffle([...GIFTS]).slice(0, 3)
