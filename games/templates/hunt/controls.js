import { clamp } from '@ploot/engine'
import { RIFLE } from './tune.js'

// Keys, gamepad and thumbs, what is remembered between visits, and the choice of the level on the title.

export const settings = { /** 0 easy, 1 normal, 2 hard: what the player has chosen. -1: nothing yet. */ level: -1, /** Hunts that were played to their end. */ hunts: 0 }
export const LEVEL_NAMES = ['Easy', 'Normal', 'Hard']
/** The first hunt is one step easier. */
export const levelFor = (usual) => (settings.level >= 0 ? settings.level : clamp(usual - (settings.hunts ? 0 : 1), 0, 2))
/** What to press, in the words of what he holds in his hands. */
export const presses = (device) => (device === 'touch' ? { walk: 'Left thumb to walk, right thumb to look', low: 'Low', aim: 'Tap Aim', shoot: 'Shoot, and hold Breath to be still', use: 'Use' } : device === 'pad' ? { walk: 'Left stick to walk, press it to run', low: 'B', aim: 'Hold the left trigger', shoot: 'Right trigger shoots, hold A to be still', use: 'Y' } : { walk: 'W A S D to walk, Shift to run', low: 'C', aim: 'Hold the right mouse button', shoot: 'Left mouse shoots, hold Space to be still', use: 'E' })

export function createControls(ctx, { usual }) {
  const { input, hud } = ctx, kept = ctx.save({ keep: { chosen: -1, hunts: 0 } }).keep; settings.level = clamp(Math.round(kept.chosen), -1, 2); settings.hunts = kept.hunts
  const keep = () => { kept.chosen = settings.level; kept.hunts = settings.hunts }
  input.bind('fire', { touch: 'Shoot', big: true }).bind('aim', { touch: 'Aim' }).bind('crouch', { keys: ['KeyC', 'ControlLeft'], touch: 'Low' }).bind('interact', { keys: ['KeyE', 'KeyF'], touch: 'Use' }).bind('sprint', { touch: 'Run' })
    .bind('breath', { keys: ['Space'], pad: [0], touch: 'Breath' }).bind('glass', { keys: ['WheelUp', 'WheelDown', 'KeyQ'], pad: [11, 5], touch: 'Zoom' })
  for (const b of ['interact', 'breath', 'glass', 'fire']) input.button(b, null)
  hud.touchHelp = [['Left thumb', 'Walks'], ['Right thumb', 'Looks around'], ['Low', 'Crouch: they see and hear you less'], ['Aim', 'Rifle up and down again'], ['Breath', 'Hold it to be still'], ['Shoot', 'When the cross is on it']]
  let held = false, shown = ''
  levelChoice(ctx, usual, keep)
  return {
    keep, /** A new hunt. */ begin() { held = false },
    /** Once a step: tells the hunter what the hands do. Gives { fire, use }. */
    read(man) {
      const w = man.wish, touch = input.device === 'touch', hand = touch || input.device === 'pad', x = input.stick?.x || input.move.x, y = input.stick?.y || input.move.y; w.x = x; w.y = y
      if (touch) { if (input.pressed('aim')) held = !held } else held = input.down('aim')
      w.aim = held; w.run = input.down('sprint') && y > -0.3; w.hold = input.down('breath'); if (input.pressed('crouch') && !man.beside && !man.load) man.crouched = !man.crouched
      // Whoever runs gets up.
      if (w.run && Math.hypot(x, y) > 0.5 && input.pressed('sprint')) man.crouched = false
      if (input.pressed('glass')) w.zoom = man.scoped ? (w.zoom + 1) % RIFLE.glass.length : 0; if (!man.aiming) w.zoom = 0
      void hand; return { fire: input.pressed('fire'), use: input.pressed('interact') }
    },
    /** Buttons on the glass of a phone only stand there when they do something. */
    buttons(man, near, does = 'Use') { const s = `${man.aiming ? 1 : 0}${near ? does : 0}`; if (s === shown) return; shown = s; input.button('fire', man.aiming ? 'Shoot' : null); input.button('breath', man.aiming ? 'Breath' : null); input.button('glass', man.aiming ? 'Zoom' : null); input.button('interact', near ? does : null) },
  }
}

/** How watchful the deer are stands on the title, over the button that starts. */
function levelChoice(ctx, usual, keep) {
  const screen = typeof MutationObserver === 'undefined' ? null : ctx.hud.root.querySelector('.cg-screen'); if (!screen) return
  const put = () => {
    const card = screen.classList.contains('cg-title') ? screen.querySelector('.cg-card') : null, go = card?.querySelector('.go'); if (!go || card.querySelector('.hu-level')) return
    const box = document.createElement('div'); box.className = 'hu-level'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'How watchful the deer are')
    const show = () => { for (const [i, b] of [...box.children].entries()) b.setAttribute('aria-pressed', String(i === levelFor(usual))) }
    LEVEL_NAMES.forEach((name, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.addEventListener('click', () => { settings.level = i; keep(); show() }); box.append(b) }); show()
    let at = go; while (at.parentElement !== card) at = at.parentElement; at.before(box)
  }
  put(); new MutationObserver(put).observe(screen, { childList: true, subtree: true })
}
