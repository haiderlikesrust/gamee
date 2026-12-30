import { clamp } from '@ploot/engine'

// Keys, gamepad and thumbs. Keys are read one by one, so gas and steering at once are both whole.

export const settings = { bonnet: false, help: true, /** 0 easy, 1 normal, 2 hard: what the player has chosen. -1: nothing yet. */ level: -1, /** Races he has finished alone. */ races: 0 }
export const LEVELS = ['easy', 'normal', 'hard'], LEVEL_NAMES = ['Easy', 'Normal', 'Hard']
/** Letters as they stand on this keyboard, where the browser tells. */
const letters = { W: 'W', A: 'A', S: 'S', D: 'D', R: 'R', C: 'C', V: 'V' }
/** What to press, in the words of what he holds in his hands. */
export const presses = (device) => (device === 'touch' ? { drive: 'Slide your left thumb to steer. The gas goes by itself', back: 'press Back' } : device === 'pad' ? { drive: 'Hold the right trigger for power, left stick to steer', back: 'press X' } : { drive: `Hold ${letters.W} for full power, ${letters.A} and ${letters.D} to steer, between the buoys`, back: `press ${letters.R}` })

/** usual: how good the computers are when nobody has chosen. The first race is one step easier. */
export const levelFor = (usual) => (settings.level >= 0 ? settings.level : clamp(usual - (settings.races ? 0 : 1), 0, 2))

export function createControls(ctx, { usual = 1, rivals = 7 } = {}) {
  const { input, hud } = ctx, soft = (x) => Math.sign(x) * Math.min(1, Math.abs(x)) ** 1.7
  const kept = ctx.save({ keep: { chosen: -1, races: 0, bonnet: false, help: true } }).keep; for (const k of Object.keys(kept)) settings[k === 'chosen' ? 'level' : k] = kept[k]; settings.level = clamp(Math.round(settings.level), -1, 2)
  /** Remembered until next time. */
  const keep = () => { for (const k of Object.keys(kept)) kept[k] = settings[k === 'chosen' ? 'level' : k] }
  input.bind('gas', { keys: ['ArrowUp', 'KeyW'], pad: [7] }).bind('steerLeft', { keys: ['ArrowLeft', 'KeyA'] }).bind('steerRight', { keys: ['ArrowRight', 'KeyD'] })
    .bind('brake', { keys: ['ArrowDown', 'KeyS'], pad: [6], touch: 'Brake', big: true }).bind('hand', { keys: ['Space'], pad: [0, 5], touch: 'Tight' })
    .bind('view', { keys: ['KeyC'], pad: [3], touch: 'View' }).bind('behind', { keys: ['KeyV'], pad: [1, 4] }).bind('back', { keys: ['KeyR'], pad: [8, 2], touch: 'Back' })
  input.button('back', null)
  hud.touchHelp = [['Left thumb', 'Steers'], ['Gas', 'Goes by itself'], ['Brake', 'Hold it to reverse'], ['Tight', 'Turns harder, costs speed'], ['View', 'Behind the boat or over the bow'], ['Back', 'Comes when you are stuck']]
  let wheel = 0, back = false
  const out = { gas: 0, brake: 0, turn: 0, hand: 0, behind: false }
  keyboard(ctx); if (rivals > 0) levelChoice(ctx, usual, keep); settingsPage(ctx, keep)
  return {
    keep,
    /** Something was pressed that drives. */ get used() { return out.turn !== 0 || out.brake > 0.1 || (input.device !== 'touch' && out.gas > 0.1) },
    /** Once a step. */
    read(dt) {
      const touch = input.device === 'touch', keys = (input.down('steerRight') ? 1 : 0) - (input.down('steerLeft') ? 1 : 0)
      out.brake = input.pull('brake'); out.gas = touch ? (out.brake > 0.1 ? 0 : 1) : input.pull('gas'); out.hand = input.down('hand') ? 1 : 0; out.behind = input.down('behind')
      if (keys) wheel = keys; else { const x = input.stick?.x ?? input.move.x; wheel = touch ? wheel + (soft(clamp(x * 1.15, -1, 1)) - wheel) * Math.min(1, dt * 22) : input.device === 'pad' ? soft(x) : 0 }
      out.turn = clamp(wheel, -1, 1); return out
    },
    /** The Back button is only there when it helps. */
    lost(on) { if (on === back) return; back = on; input.button('back', on ? 'Back' : null) },
  }
}

/** On a French keyboard the key above S says Z. Where the browser does not tell, the arrows are named next to the letters. */
function keyboard(ctx) {
  if (typeof navigator === 'undefined' || !navigator.keyboard?.getLayoutMap) return
  navigator.keyboard.getLayoutMap().then((map) => {
    let other = false; for (const k of Object.keys(letters)) { const l = map.get(`Key${k}`)?.toUpperCase(); if (l && l !== k) { letters[k] = l; other = true } }
    if (other) for (const c of ctx.manifest.controls ?? []) c.keys = c.keys.replace(/\b[WASDRCV]\b/g, (k) => letters[k] ?? k)
  }).catch(() => { /* a frame of another site is not told */ })
}

const watch = (screen, fn) => { fn(); new MutationObserver(fn).observe(screen, { childList: true, subtree: true }) }
const page = (ctx) => (typeof MutationObserver === 'undefined' ? null : ctx.hud.root.querySelector('.cg-screen'))

/** How good the others drive stands on the title, over the button that starts. Only alone: with others everybody drives as good as he is. */
function levelChoice(ctx, usual, keep) {
  const screen = page(ctx); if (!screen || ctx.room.together) return
  watch(screen, () => {
    const card = screen.classList.contains('cg-title') ? screen.querySelector('.cg-card') : null, go = card?.querySelector('.go'); if (!go || card.querySelector('.rl-level')) return
    const box = document.createElement('div'); box.className = 'rl-level'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'How good the others drive')
    const show = () => { for (const [i, b] of [...box.children].entries()) b.setAttribute('aria-pressed', String(i === levelFor(usual))) }
    LEVEL_NAMES.forEach((name, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.addEventListener('click', () => { settings.level = i; keep(); show() }); box.append(b) }); show()
    let at = go; while (at.parentElement !== card) at = at.parentElement; at.before(box)
  })
}

/** Two choices more on the page with the settings: they are of this game, so the game puts them there. */
function settingsPage(ctx, keep) {
  const screen = page(ctx); if (!screen) return
  const add = (list, text, key) => { const l = document.createElement('label'), b = document.createElement('input'); l.className = 'sw'; l.dataset.race = key; b.type = 'checkbox'; b.checked = settings[key]; b.addEventListener('change', () => { settings[key] = b.checked; keep(); settings.changed?.(key) }); l.append(text, b); list.append(l) }
  watch(screen, () => { const list = screen.querySelector('.cg-set'); if (!list || list.querySelector('[data-race]')) return; add(list, 'Driving help', 'help'); add(list, 'Camera over the bow', 'bonnet') })
}
