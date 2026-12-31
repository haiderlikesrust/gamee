import { clamp } from '@ploot/engine'

// Keys, gamepad and thumbs. The engine gives full power by itself, so a beginner only has to turn. Whoever takes the gas into his own hand has it from then on, as in the other races.

export const settings = { bonnet: false, help: true, /** Down lifts the nose, as with the stick of a real plane. */ invert: false, /** 0 easy, 1 normal, 2 hard: what the player has chosen. -1: nothing yet. */ level: -1, /** Races he has finished alone. */ races: 0 }
export const LEVELS = ['easy', 'normal', 'hard'], LEVEL_NAMES = ['Easy', 'Normal', 'Hard']
/** Letters as they stand on this keyboard, where the browser tells. */
const letters = { W: 'W', A: 'A', S: 'S', D: 'D', R: 'R', C: 'C', V: 'V', F: 'F', Q: 'Q', E: 'E' }
/** What to press, in the words of what he holds in his hands. */
export const presses = (device) => (device === 'touch' ? { drive: 'Slide your left thumb to fly', free: 'Slide your left thumb to fly', off: 'Slide your thumb up to lift off', back: 'press Back' } : device === 'pad' ? { drive: 'Hold the right trigger for gas, left stick to turn', free: 'Right trigger is gas, left stick flies, A is smoke', off: 'Push the left stick up to lift off', back: 'press X' } : { drive: `Hold ${letters.W} for gas, ${letters.A} and ${letters.D} to turn, between the pylons`, free: `${letters.W} gas, ${letters.A} ${letters.D} turn, ${upKey()} up, ${downKey()} down, ${letters.F} smoke, ${letters.Q} ${letters.E} roll`, off: `Hold ${upKey()} to lift off`, back: `press ${letters.R}` })
const upKey = () => (settings.invert ? '↓' : '↑'), downKey = () => (settings.invert ? '↑' : '↓')
/** Gas while nobody holds it: enough to stay in the air, too little to win. On a phone the gas goes by itself. */
const CRUISE = 0.5
/** How fast the stick comes back by itself, 1/s: slower than it goes out, so that a tap turns the plane a little instead of only shaking it. */
const BACK = 3

/** usual: how good the computers are when nobody has chosen. The first race is one step easier. */
export const levelFor = (usual) => (settings.level >= 0 ? settings.level : clamp(usual - (settings.races ? 0 : 1), 0, 2))

export function createControls(ctx, { usual = 1, rivals = 7 } = {}) {
  const { input, hud } = ctx, soft = (x) => Math.sign(x) * Math.min(1, Math.abs(x)) ** 1.7
  const kept = ctx.save({ keep: { chosen: -1, races: 0, bonnet: false, help: true, invert: false } }).keep; for (const k of Object.keys(kept)) settings[k === 'chosen' ? 'level' : k] = kept[k]; settings.level = clamp(Math.round(settings.level), -1, 2)
  /** Remembered until next time. */
  const keep = () => { for (const k of Object.keys(kept)) kept[k] = settings[k === 'chosen' ? 'level' : k] }
  input.bind('up', { keys: ['ArrowUp'] }).bind('down', { keys: ['ArrowDown'] }).bind('higher', { keys: ['Space'] }).bind('lower', { keys: ['ShiftLeft', 'ShiftRight'] }).bind('gas', { keys: ['KeyW'], pad: [7] }).bind('steerLeft', { keys: ['ArrowLeft', 'KeyA'] }).bind('steerRight', { keys: ['ArrowRight', 'KeyD'] })
    .bind('brake', { keys: ['KeyS'], pad: [6], touch: 'Slower' }).bind('smoke', { keys: ['KeyF'], pad: [0], touch: 'Smoke' }).bind('rollLeft', { keys: ['KeyQ'], pad: [4] }).bind('rollRight', { keys: ['KeyE'], pad: [5], touch: 'Roll' })
    .bind('view', { keys: ['KeyC'], pad: [3], touch: 'View' }).bind('behind', { keys: ['KeyV'], pad: [1] }).bind('back', { keys: ['KeyR'], pad: [8, 2], touch: 'Back' })
  input.button('back', null)
  hud.touchHelp = [['Left thumb', 'Turns, up and down'], ['Power', 'Goes by itself'], ['Slower', 'Hold it'], ['Smoke', 'On and off'], ['Roll', 'Once around'], ['View', 'Behind the plane or from the seat']]
  let wheel = 0, stick = 0, held = 0, back = false
  let idle = 0
  const out = { gas: CRUISE, brake: 0, turn: 0, pull: 0, behind: false }
  keyboard(ctx); if (rivals > 0) levelChoice(ctx, usual, keep); settingsPage(ctx, keep)
  return {
    keep,
    /** Nobody has given gas for some seconds. */ get idle() { return idle > 2.5 },
    /** Something was pressed that drives. */ get used() { return out.turn !== 0 || out.pull !== 0 || out.brake > 0.1 || (input.device !== 'touch' && input.down('gas')) },
    /** Once a step. */
    read(dt) {
      const touch = input.device === 'touch', keys = (input.down('steerRight') ? 1 : 0) - (input.down('steerLeft') ? 1 : 0)
      const lift = clamp(((input.down('up') ? 1 : 0) - (input.down('down') ? 1 : 0)) * (settings.invert ? -1 : 1) + (input.down('higher') ? 1 : 0) - (input.down('lower') ? 1 : 0), -1, 1), x = input.stick?.x ?? input.move.x, y = input.stick?.y ?? 0, hand = touch || input.device === 'pad'
      out.brake = input.pull('brake'); out.gas = touch ? 1 : CRUISE + (1 - CRUISE) * input.pull('gas'); idle = out.gas > 0.6 || out.brake > 0.1 ? 0 : idle + dt; out.behind = input.down('behind')
      // A tap is a small correction, a key that is held becomes the whole stick within half a second.
      held = keys ? Math.min(1, held + dt / 0.5) : 0; const goal = keys ? keys * (0.4 + 0.6 * held) : hand ? soft(clamp(x * 1.1, -1, 1)) : 0; const quick = dt * (keys || hand ? 7 : BACK); wheel += clamp(goal - wheel, -quick, quick)
      const rise = lift ? lift : hand ? soft(clamp(y, -1, 1)) * (settings.invert ? -1 : 1) : 0; stick += clamp(rise - stick, -dt * 4.5, dt * 4.5)
      out.turn = clamp(wheel, -1, 1); out.pull = clamp(stick, -1, 1); return out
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
    if (other) for (const c of ctx.manifest.controls ?? []) c.keys = c.keys.replace(/\b[WASDRCVFQE]\b/g, (k) => letters[k] ?? k)
  }).catch(() => { /* a frame of another site is not told */ })
}

const watch = (screen, fn) => { fn(); new MutationObserver(fn).observe(screen, { childList: true, subtree: true }) }
const page = (ctx) => (typeof MutationObserver === 'undefined' ? null : ctx.hud.root.querySelector('.cg-screen'))

/** How good the others fly stands on the title, over the button that starts. Only alone: with others everybody drives as good as he is. */
function levelChoice(ctx, usual, keep) {
  const screen = page(ctx); if (!screen || ctx.room.together) return
  watch(screen, () => {
    const card = screen.classList.contains('cg-title') ? screen.querySelector('.cg-card') : null, go = card?.querySelector('.go'); if (!go || card.querySelector('.rl-level')) return
    const box = document.createElement('div'); box.className = 'rl-level'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'How good the others fly')
    const show = () => { for (const [i, b] of [...box.children].entries()) b.setAttribute('aria-pressed', String(i === levelFor(usual))) }
    LEVEL_NAMES.forEach((name, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.addEventListener('click', () => { settings.level = i; keep(); show() }); box.append(b) }); show()
    let at = go; while (at.parentElement !== card) at = at.parentElement; at.before(box)
  })
}

/** Two choices more on the page with the settings: they are of this game, so the game puts them there. */
function settingsPage(ctx, keep) {
  const screen = page(ctx); if (!screen) return
  const add = (list, text, key) => { const l = document.createElement('label'), b = document.createElement('input'); l.className = 'sw'; l.dataset.race = key; b.type = 'checkbox'; b.checked = settings[key]; b.addEventListener('change', () => { settings[key] = b.checked; keep(); settings.changed?.(key) }); l.append(text, b); list.append(l) }
  watch(screen, () => { const list = screen.querySelector('.cg-set'); if (!list || list.querySelector('[data-race]')) return; add(list, 'Flying help', 'help'); add(list, 'Down lifts the nose', 'invert'); add(list, 'Camera from the seat', 'bonnet') })
}
