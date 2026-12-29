import manifest from './manifest.json'

// All points for the survival run pass through one budget.

export const POINTS = {
  /** First time each: the tools and stations. */
  first: { wood_pick: 60, workbench: 60, stone_pick: 120, torch: 60, stone_sword: 80, stone_axe: 60, furnace: 80, copper_pick: 150, copper_sword: 120, roast: 80, bread: 60, iron_pick: 300, iron_sword: 250, opal_pick: 500, opal_sword: 500 },
  ore: { coal_ore: 5, copper_ore: 10, iron_ore: 15, gold_ore: 30, opal_ore: 40 },
  beaten: { trudger: 60, springer: 80, lampling: 80, lurker: 100, briar: 250, kiln: 250, chime: 250, mossback: 4000 },
  beacon: { forest: 1000, desert: 2000, snow: 3000, peak: 4000 },
  /** A night pays its number times this. A win pays nightLeft for every night that is left, seven at most. */
  chest: 120, place: 150, night: 400, win: 5000, nightLeft: 1200,
}

export function createPoints(ctx, bag, casual = false) {
  const seen = new Set(), tally = { beaten: 0, nights: 0, beacons: 0, ore: 0 }
  let credited = 0
  const add = (n, at) => {
    if (casual) return 0
    const { maxPerRun, maxPerSecond } = manifest.scoring
    const room = Math.min(maxPerRun, Math.floor(maxPerSecond * ctx.run.seconds)) - credited
    const amount = Math.min(n, Math.floor(room / Math.max(1, ctx.run.multiplier)))
    if (amount <= 0) return 0
    const got = ctx.run.add(amount)
    // In a team every screen hears of every kill. What somebody else did pays nothing here and uses up nothing.
    if (got) credited += Math.round(amount * ctx.run.multiplier)
    if (at && got) ctx.fx.number(at, `+${got}`, { color: '#ffe08a', big: n >= 1000 })
    return got
  }
  return {
    tally, add,
    /** Pays only the first time in a run. Returns true when it did. */
    once(key, n, text) { if (seen.has(key)) return false; seen.add(key); const got = add(n); if (POINTS.first[key]) ctx.moment('made', key); if (key === 'iron_pick') ctx.moment('iron-pick'); if (text) ctx.hud.toast(got ? `+${got} ${text}` : text, { tone: 'good' }); return true },
    /** Looks for new things in the bag. Returns true when there was one. */
    made() { let any = false; for (const s of bag.slots) if (s && POINTS.first[s.id] && !seen.has(s.id)) any = this.once(s.id, POINTS.first[s.id], bag.info(s.id).name)
      return any
    },
  }
}
