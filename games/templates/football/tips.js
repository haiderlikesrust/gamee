// What a newcomer has to know, one line at a time, at the moment when it helps, and never again once he has done it.

const WORDS = {
  keys: { move: 'W A S D runs, Shift sprints', pass: 'Space passes to whoever you point at', shot: 'Hold the left button or K to shoot. The longer, the harder and higher', tackle: 'Space goes for the ball, E changes to another figure', long: 'Right click or L plays it high and far' },
  pad: { move: 'The stick runs, RB sprints', pass: 'A passes to whoever you point at', shot: 'Hold X or B to shoot. The longer, the harder and higher', tackle: 'A goes for the ball, LB changes to another figure', long: 'Y plays it high and far' },
  touch: { move: 'Push the stick to the edge to sprint', pass: 'Pass goes to whoever you point at', shot: 'Hold Shoot and let go. The longer, the harder and higher', tackle: 'Pass goes for the ball, Change takes another figure', long: 'Long plays it high and far' },
}

export function createTips(ctx, g) {
  const done = new Set()
  let next = 0, seen = 0
  const say = (id, text, seconds = 3.6) => { if (done.has(id) || ctx.time.now < next) return; done.add(id); next = ctx.time.now + seconds + 1.5; ctx.hud.toast(text, { seconds }) }
  return {
    did(id) { done.add(id) },
    update(dt, phase) {
      if (ctx.bot.active || seen > 80) return
      seen += dt
      const w = WORDS[ctx.input.device] ?? WORDS.keys, f = g.me.fig, h = g.holder, ours = h?.side === g.side
      if (phase === 'count') say('move', w.move, 3)
      if (phase !== 'play' || !f) return
      if (ours && Math.abs(g.ball.position.z - (g.side ? -1 : 1) * g.arena.HL) < 17) say('shot', w.shot, 4.2)
      if (ours) say('pass', w.pass)
      if (h && !ours) say('tackle', w.tackle, 4)
      if (ours && seen > 30) say('long', w.long)
    },
  }
}
