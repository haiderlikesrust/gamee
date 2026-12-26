// What a newcomer has to know, one line at a time, at the moment when it helps, and never again once he has done it.

const WORDS = {
  keys: { boost: 'Hold Shift to boost', jump: 'Space jumps. Press it again with W and the car flips into the ball', view: 'C turns the camera away from the ball' },
  pad: { boost: 'Hold B to boost', jump: 'A jumps. Again with the stick forward, it flips into the ball', view: 'Y turns the camera away from the ball' },
  touch: { boost: 'Hold Boost to go faster', jump: 'Tap Jump, then again with the stick forward, to flip into the ball', view: 'Camera turns it away from the ball' },
}

export function createTips(ctx, g) {
  const done = new Set(), { player } = g
  let next = 0, seen = 0
  const say = (id, text, seconds = 3.4) => { if (done.has(id) || ctx.time.now < next) return; done.add(id); next = ctx.time.now + seconds + 3; ctx.hud.toast(text, { seconds }) }
  return {
    update(dt, phase) {
      if (ctx.bot.active || seen > 75) return
      seen += dt
      const w = WORDS[ctx.input.device] ?? WORDS.keys, p = g.ball.position, near = Math.hypot(p.x - player.position.x, p.z - player.position.z)
      if (player.burning) done.add('boost'); if (player.flip > 0) done.add('jump'); if (!player.camera.onBall) done.add('view')
      if (phase === 'count') say('boost', w.boost, 2.6)
      if (phase !== 'play') return
      if (player.fuel < 6) say('fuel', 'Out of boost. Drive over the lit rings on the floor to fill up')
      if (near < 24 && seen > 7) say('jump', w.jump, 4)
      if (seen > 26) say('view', w.view)
    },
  }
}
