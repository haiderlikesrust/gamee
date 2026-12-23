import { SPAWN } from './level.js'

/** Creates the player for one run from manifest.params and the items they own. */
export function createPlayer(ctx) {
  const { num, coin, input } = ctx
  const player = ctx.firstPerson({
    at: SPAWN, yaw: 0,
    walk: num('walkSpeed'), sprint: num('sprintSpeed'), jump: num('jumpPower'), slide: true,
    // health is sold as extra points, so it is added. Everything else multiplies.
    health: num('playerHealth') + coin.bonus('health'), regen: num('playerRegen'), grace: 0.12,
  })
  player.speedScale = coin.effect('speed') * num('playerSpeed')
  player.onHurt = () => { player.untouched = false }
  player.onRevive = () => { ctx.mobs.blast(player.eye, 9, 60, { knock: 14 }) }
  input.bind('fire', { touch: 'Fire', big: true }).bind('jump', { touch: 'Jump' }).bind('aim', { touch: 'Aim' }).bind('reload', { touch: 'Load' }).bind('crouch', { touch: 'Slide' }).bind('next', { touch: 'Swap' })
  return player
}
