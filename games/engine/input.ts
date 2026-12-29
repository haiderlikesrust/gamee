import * as THREE from 'three'
import { tape } from './tape'
import { clamp } from './math'


// Games ask about actions ("jump"), never about keys. Keyboard, mouse, gamepad,
// touch and the test bot all feed the same actions.

export interface Binding {
  /** KeyboardEvent.code values, or Mouse0 (left), Mouse1 (middle), Mouse2 (right), WheelUp, WheelDown. */
  keys?: string[]
  /** Standard gamepad button numbers. */
  pad?: number[]
  /** Label of the on-screen button on phones. Leave out for no button. */
  touch?: string
  /** Larger on-screen button for the main action. */
  big?: boolean
}

const DEFAULTS: Record<string, Binding> = {
  fire: { keys: ['Mouse0'], pad: [7] }, aim: { keys: ['Mouse2'], pad: [6] }, attack: { keys: ['Mouse0', 'KeyJ'], pad: [2] }, heavy: { keys: ['Mouse2', 'KeyK'], pad: [3] },
  jump: { keys: ['Space'], pad: [0] }, sprint: { keys: ['ShiftLeft', 'ShiftRight'], pad: [10] }, crouch: { keys: ['KeyC'], pad: [1] }, dodge: { keys: ['KeyQ'], pad: [1] },
  reload: { keys: ['KeyR'], pad: [2] }, interact: { keys: ['KeyE'], pad: [3] }, ability: { keys: ['KeyF'], pad: [4] }, special: { keys: ['KeyG'], pad: [5] }, block: { keys: ['KeyL'], pad: [6] }, boost: { keys: ['ShiftLeft', 'KeyJ'], pad: [0] }, drift: { keys: ['Space'], pad: [5] },
  slot1: { keys: ['Digit1'], pad: [14] }, slot2: { keys: ['Digit2'], pad: [15] }, slot3: { keys: ['Digit3'] }, slot4: { keys: ['Digit4'] }, next: { keys: ['WheelDown', 'KeyX'], pad: [5] }, prev: { keys: ['WheelUp'], pad: [4] },
  up: { keys: ['KeyW', 'ArrowUp'], pad: [12] }, down: { keys: ['KeyS', 'ArrowDown'], pad: [13] }, left: { keys: ['KeyA', 'ArrowLeft'], pad: [14] }, right: { keys: ['KeyD', 'ArrowRight'], pad: [15] },
}

/** What a swipe on a touch screen presses. */
export interface Swipes { left?: string; right?: string; up?: string; down?: string; /** A short touch without a swipe. */ tap?: string }

/** Finger travel in CSS pixels that makes a swipe. */
const SWIPE = 18

interface State { /** Travel of an analog trigger, 0 to 1. */ pull: number; /** The same for this update. */ pulled: number; held: boolean; pressed: boolean; released: boolean; wantPress: boolean; wantRelease: boolean; bot: boolean; touch: boolean; pad: boolean; keys: number }

export class Input {
  /** Movement, -1 to 1. x is right, y is forward. */
  readonly move = new THREE.Vector2()
  /** Turn since the last frame, radians. x is right, y is up. Controllers read it for you. */
  readonly look = new THREE.Vector2()
  readonly touch: boolean
  /** Whether the keyboard belongs to the game right now. Ask this and not the page: the answer goes on the tape, so it is the same when the run is played again. Ask a few times a second, not in every picture. */
  get focused() { return tape.focused() }
  /** Radians per pixel of mouse travel. */
  sensitivity = 0.0023
  invertY = false
  enabled = false
  /** Reads every press but reports none. The countdown before a run sets it, so keys held early count at once. */
  frozen = false
  /** Which device was used last: 'keys', 'pad' or 'touch'. */
  device: 'keys' | 'pad' | 'touch' = 'keys'
  /** Goes up whenever an action gets other keys. */
  changes = 0
  onPause: (() => void) | null = null
  onGesture: (() => void) | null = null
  private bindings = new Map<string, Binding>()
  private states = new Map<string, State>()
  private byKey = new Map<string, string[]>()
  private downKeys = new Set<string>()
  private stick = new THREE.Vector2()
  private botMove = new THREE.Vector2(); private botMoveOn = false
  private wantLock = false; private locked = false; private noLock = false
  private ui: HTMLElement | null = null
  private pads = new Map<string, HTMLElement>()
  private stickId = -1; private lookId = -1; private stickAt = { x: 0, y: 0 }; private lookAt = { x: 0, y: 0 }
  private knob: HTMLElement | null = null; private base: HTMLElement | null = null
  private flicks: Swipes | null = null; private fingers = new Map<number, { x: number; y: number; at: number; way: string; action: string | undefined }>(); private flicked = new Map<string, number>(); private listening = false; private noStick = false

  constructor(private canvas: HTMLCanvasElement, private root: HTMLElement) {
    this.touch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && matchMedia('(hover: none)').matches)
    if (this.touch) this.device = 'touch'
    for (const [n, b] of Object.entries(DEFAULTS)) this.bind(n, b)
    const gesture = () => this.onGesture?.()
    addEventListener('keydown', (e) => {
      gesture()
      if (e.repeat) return
      if (e.code === 'Escape' || e.code === 'KeyP') { this.onPause?.(); return }
      if (!this.enabled || e.metaKey) return
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault()
      this.device = 'keys'; this.key(e.code, true)
    })
    addEventListener('keyup', (e) => this.key(e.code, false))
    addEventListener('blur', () => this.release())
    addEventListener('pointerdown', gesture, true)
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener('mousedown', (e) => {
      if (this.touch && e.detail === 0) return
      if (!this.enabled || this.device === 'touch') return
      this.device = 'keys'
      if (this.wantLock && !this.locked) this.lock()
      this.key(`Mouse${e.button}`, true)
    })
    addEventListener('mouseup', (e) => this.key(`Mouse${e.button}`, false))
    addEventListener('mousemove', (e) => {
      if (!this.enabled || (this.wantLock && !this.locked && !this.noLock) || this.device === 'touch') return
      if (!this.wantLock && !(e.buttons & 3)) return
      // Some browsers report one huge jump right after locking.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return
      this.look.x += e.movementX * this.sensitivity; this.look.y -= e.movementY * this.sensitivity * (this.invertY ? -1 : 1)
    })
    canvas.addEventListener('wheel', (e) => { if (!this.enabled) return; e.preventDefault(); const c = e.deltaY > 0 ? 'WheelDown' : 'WheelUp'; this.key(c, true); this.key(c, false) }, { passive: false })
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked
      this.locked = document.pointerLockElement === canvas
      if (was && !this.locked && this.enabled && this.wantLock) this.onPause?.()
    })
    // Where the mouse cannot be captured, moving it still turns the view.
    document.addEventListener('pointerlockerror', () => { if (++this.refused >= 3) this.noLock = true })
    if (this.touch) this.touchUi()
  }

  /** Adds an action or changes its keys. touch gives it an on-screen button. */
  bind(action: string, b: Binding) {
    const old = this.bindings.get(action), n = { ...old, ...b }
    this.bindings.set(action, n)
    if (!this.states.has(action)) this.states.set(action, { pull: 0, pulled: 0, held: false, pressed: false, released: false, wantPress: false, wantRelease: false, bot: false, touch: false, pad: false, keys: 0 })
    this.byKey.clear(); this.changes++
    for (const [a, q] of this.bindings) for (const k of q.keys ?? []) { const l = this.byKey.get(k); if (l) l.push(a); else this.byKey.set(k, [a]) }
    if (this.ui && n.touch) this.touchButton(action, n)
    return this
  }
  /**
   * Swipes on a touch screen press actions: swipes({ left: 'left', right: 'right', up: 'jump', down: 'crouch' }).
   * The thumb stick is gone then and the whole picture takes swipes. A swipe counts while the finger is still
   * moving, and one long stroke may hold several. null brings the stick back.
   */
  swipes(o: Swipes | null) {
    for (const a of Object.values(o ?? {})) if (a) this.state(a)
    this.flicks = o; this.fingers.clear(); this.stickShown()
    if (!o || this.listening) return this
    this.listening = true
    const c = this.canvas
    c.addEventListener('pointerdown', (e) => { if (!this.flicks || !this.enabled || e.pointerType === 'mouse') return; e.preventDefault(); this.device = 'touch'; c.setPointerCapture(e.pointerId); this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, at: e.timeStamp, way: '', action: undefined }) })
    c.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId)
      if (!f || !this.flicks) return
      // Phones bundle several positions into one event.
      const all = e.getCoalescedEvents?.() ?? []
      for (const q of all.length ? all : [e]) {
        const x = q.clientX - f.x, y = q.clientY - f.y, far = Math.max(Math.abs(x), Math.abs(y)), way = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up'
        // The same way again in one stroke needs a longer path, so one swipe never counts twice.
        if (far < (way === f.way ? SWIPE * 5 : SWIPE)) continue
        f.way = way; f.x = q.clientX; f.y = q.clientY; f.action = this.flicks[way]; this.flick(f.action)
      }
      // A finger that rests forgets where it came from, so the next swipe starts fresh.
      if (f.way) { f.x += (e.clientX - f.x) * 0.25; f.y += (e.clientY - f.y) * 0.25 }
    })
    const end = (e: PointerEvent) => { const f = this.fingers.get(e.pointerId); if (!f) return; this.fingers.delete(e.pointerId); if (e.type === 'pointerup' && !f.way && e.timeStamp - f.at < 350) this.flick(this.flicks?.tap) }
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end)
    return this
  }
  private flick(action: string | undefined) { if (!action || !this.enabled) return; const s = this.state(action); s.wantPress = s.touch = true; this.flicked.set(action, 12) }
  /** False takes the thumb stick off the screen, for games without a figure to walk with. Every finger on the picture then turns the view. */
  get thumbStick() { return !this.noStick }
  set thumbStick(on: boolean) { this.noStick = !on; this.stickShown() }
  private stickShown() { this.root.classList.toggle('nostick', this.noStick || !!this.flicks) }
  private state(action: string) {
    const s = this.states.get(action)
    if (!s) throw new Error(`Unknown input action "${action}". Add it with ctx.input.bind("${action}", { keys: ["KeyG"] }).`)
    return s
  }
  /** True while held. */
  down(action: string) { return this.state(action).held }
  /** How far a trigger of the gamepad is pulled, 0 to 1. Keys, buttons and fingers give 0 or 1. */
  pull(action: string) { return this.state(action).pulled }
  /** True for one update when it goes down. */
  pressed(action: string) { return this.state(action).pressed }
  released(action: string) { return this.state(action).released }
  /** The first of these keys that no action uses, not counting the actions in but. */
  freeKey(keys: readonly string[], but: readonly string[] = []) { return keys.find((k) => (this.byKey.get(k) ?? []).every((a) => but.includes(a))) ?? keys.at(-1)! }
  /** An action can only be pressed with this key. */
  needs(code: string) { return (this.byKey.get(code) ?? []).some((a) => this.bindings.get(a)!.keys!.length === 1) }
  /** Like pressed, but nothing else hears that press: every action on the same key or button is cleared for this update. */
  take(action: string) {
    if (!this.pressed(action)) return false
    const b = this.bindings.get(action)!
    for (const [a, o] of this.bindings) if (a === action || (this.device === 'pad' ? o.pad?.some((x) => b.pad?.includes(x)) : o.keys?.some((x) => b.keys?.includes(x)))) this.states.get(a)!.pressed = false
    return true
  }

  private key(code: string, on: boolean) {
    if (on === this.downKeys.has(code)) return
    if (on) this.downKeys.add(code); else this.downKeys.delete(code)
    for (const a of this.byKey.get(code) ?? []) { const s = this.states.get(a)!; s.keys += on ? 1 : -1; if (on) s.wantPress = true }
  }
  private release() { this.downKeys.clear(); this.fingers.clear(); this.flicked.clear(); this.stick.set(0, 0); for (const s of this.states.values()) { s.keys = s.pull = 0; s.touch = s.pad = false } }

  /** Captures the mouse. The engine does this for first and third person controllers. */
  capture(on: boolean) { this.wantLock = on; if (!on && this.locked) document.exitPointerLock() }
  lock() {
    // On Windows a hidden test browser would grab the real mouse of the person at the computer.
    if (tape.ask(() => (navigator.webdriver ? 1 : 0))) { this.noLock = true; return }
    if (!this.wantLock || this.touch || this.locked) return
    // Browsers refuse a new lock for about a second after Escape. The next click works.
    try { const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => {}) } catch { /* not available in this frame */ }
  }
  unlock() { if (this.locked) document.exitPointerLock() }
  get hasLock() { return this.locked || !this.wantLock || this.touch || this.noLock || this.device !== 'keys' }

  private refused = 0
  /** Forgets everything a bot or a finger of the last run left behind. */
  fresh() { this.release(); for (const s of this.states.values()) s.held = s.pressed = s.released = s.wantPress = s.bot = false; this.botMoveOn = false; this.look.set(0, 0); this.stickOn = {} }
  setEnabled(on: boolean) {
    this.enabled = on
    if (!on) { this.release(); this.look.set(0, 0) }
    if (this.ui) this.ui.style.display = on ? '' : 'none'
  }

  // ---- Test player ------------------------------------------------------------
  botHold(action: string, on: boolean) { if (!TESTER) return; const s = this.state(action); if (on && !s.bot) s.wantPress = true; s.bot = on }
  botPress(action: string) { if (TESTER) this.state(action).wantPress = true }
  botStick(x: number, y: number) { if (!TESTER) return; this.botMoveOn = true; this.botMove.set(clamp(x, -1, 1), clamp(y, -1, 1)) }
  botLook(x: number, y: number) { if (!TESTER) return; this.look.x += x; this.look.y += y }

  // ---- Per step -------------------------------------------------------------

  /** Reads the gamepad. Called once per drawn frame. */
  poll(dt: number) {
    const pad = typeof navigator.getGamepads === 'function' ? [...navigator.getGamepads()].find((p) => p && p.connected && p.mapping === 'standard') : null
    if (!pad) return
    const dz = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84), lx = dz(pad.axes[0] ?? 0), ly = dz(pad.axes[1] ?? 0), rx = dz(pad.axes[2] ?? 0), ry = dz(pad.axes[3] ?? 0)
    const any = lx || ly || rx || ry || pad.buttons.some((b) => b.pressed)
    if (any) { if (this.device !== 'pad') this.onGesture?.(); this.device = 'pad' }
    if (this.device !== 'pad') return
    this.stick.set(lx, -ly)
    if (this.enabled) { this.look.x += rx * Math.abs(rx) * 3.4 * dt; this.look.y -= ry * Math.abs(ry) * 2.4 * dt * (this.invertY ? -1 : 1) }
    for (const [a, b] of this.bindings) { const s = this.states.get(a)!, on = (b.pad ?? []).some((i) => (pad.buttons[i]?.value ?? 0) > 0.35); if (on && !s.pad && this.enabled) s.wantPress = true; s.pad = on; s.pull = 0; for (const i of b.pad ?? []) s.pull = Math.max(s.pull, pad.buttons[i]?.value ?? 0) }
    if (pad.buttons[9]?.pressed) { if (!this.startHeld) this.onPause?.(); this.startHeld = true } else this.startHeld = false
  }
  private startHeld = false

  /** Freezes the state for one fixed update, so presses are seen exactly once. */
  step() {
    // A swiped action stays down for a moment, and as long as the finger rests after the swipe.
    for (const [a, n] of this.flicked) { if (n > 0) this.flicked.set(a, n - 1); else { let rests = false; for (const f of this.fingers.values()) if (f.action === a) rests = true; if (!rests) { this.states.get(a)!.touch = false; this.flicked.delete(a) } } }
    for (const s of this.states.values()) { const was = s.held; s.held = s.keys > 0 || s.touch || s.pad || s.bot; s.pressed = s.wantPress; s.released = was && !s.held; s.wantPress = false; s.pulled = s.keys > 0 || s.touch || s.bot ? 1 : s.pull < 0.04 ? 0 : clamp((s.pull - 0.04) / 0.94) }
    const k = (a: string) => (this.states.get(a)!.keys > 0 || this.states.get(a)!.bot || (this.device === 'pad' && this.states.get(a)!.pad) ? 1 : 0)
    let x = k('right') - k('left'), y = k('up') - k('down')
    this.edge('right', this.stick.x > 0.5); this.edge('left', this.stick.x < -0.5); this.edge('up', this.stick.y > 0.6); this.edge('down', this.stick.y < -0.6)
    if (!x && !y) { x = this.stick.x; y = this.stick.y }
    if (this.botMoveOn) { x = this.botMove.x; y = this.botMove.y }
    const l = Math.hypot(x, y)
    if (l > 1) { x /= l; y /= l }
    this.move.set(x, y)
    if (this.frozen) { this.move.set(0, 0); for (const s of this.states.values()) s.held = s.pressed = s.released = false; for (const s of this.states.values()) s.pulled = 0 }
  }
  private stickOn: Record<string, boolean> = {}
  /** A flick of the stick counts as a press of that direction. */
  private edge(a: string, on: boolean) { if (on && !this.stickOn[a]) this.states.get(a)!.pressed = true; this.stickOn[a] = on }
  /** Takes the accumulated look so it is applied once. */
  takeLook(out: THREE.Vector2) { out.copy(this.look); this.look.set(0, 0); return out }

  // ---- Touch ----------------------------------------------------------------

  private touchUi() {
    const ui = (this.ui = document.createElement('div'))
    ui.className = 'cg-touch'; ui.style.display = 'none'
    ui.innerHTML = '<div class="cg-stick"><i></i></div><div class="cg-pads"></div>'
    this.root.appendChild(ui)
    this.base = ui.querySelector('.cg-stick'); this.knob = ui.querySelector('.cg-stick i')
    const area = this.canvas, end = (e: PointerEvent) => { if (e.pointerId === this.stickId) { this.stickId = -1; this.stick.set(0, 0); this.base!.classList.remove('on'); this.base!.style.cssText = ''; this.knob!.style.transform = '' } if (e.pointerId === this.lookId) this.lookId = -1 }
    area.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.flicks || e.pointerType === 'mouse') return
      this.device = 'touch'; e.preventDefault(); area.setPointerCapture(e.pointerId)
      if (!this.noStick && e.clientX < innerWidth * 0.45 && this.stickId < 0) { this.stickId = e.pointerId; this.stickAt = { x: e.clientX, y: e.clientY }; this.base!.classList.add('on'); this.base!.style.left = `${e.clientX}px`; this.base!.style.top = `${e.clientY}px`; this.base!.style.bottom = 'auto' }
      else if (this.lookId < 0) { this.lookId = e.pointerId; this.lookAt = { x: e.clientX, y: e.clientY } }
    })
    area.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) { const R = 52; let x = e.clientX - this.stickAt.x, y = e.clientY - this.stickAt.y; const l = Math.hypot(x, y); if (l > R) { x *= R / l; y *= R / l } this.stick.set(x / R, -y / R); this.knob!.style.transform = `translate(${x}px, ${y}px)` }
      else if (e.pointerId === this.lookId) { this.look.x += (e.clientX - this.lookAt.x) * 0.0062; this.look.y -= (e.clientY - this.lookAt.y) * 0.0052; this.lookAt = { x: e.clientX, y: e.clientY } }
    })
    area.addEventListener('pointerup', end); area.addEventListener('pointercancel', end)
  }
  /** What the button of an action says on a phone right now. null takes it away until there is something to do with it again. Only looks, the action itself stays. */
  button(action: string, text: string | null) {
    const el = this.pads.get(action); if (!el || el.dataset.now === String(text)) return
    el.dataset.now = String(text); el.style.display = text === null ? 'none' : ''; if (text !== null) el.textContent = text
  }
  private touchButton(action: string, b: Binding) {
    let el = this.pads.get(action)
    if (!el) {
      el = document.createElement('button'); el.setAttribute('type', 'button'); this.pads.set(action, el); this.ui!.querySelector('.cg-pads')!.appendChild(el)
      const s = this.states.get(action)!
      let id = -1, lx = 0, ly = 0
      const node = el
      node.addEventListener('pointerdown', (e) => { e.preventDefault(); this.device = 'touch'; id = e.pointerId; lx = e.clientX; ly = e.clientY; node.setPointerCapture(id); s.touch = true; s.wantPress = true; node.classList.add('on') })
      // Dragging off a button also turns the camera, so you can aim while firing.
      node.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; this.look.x += (e.clientX - lx) * 0.0062; this.look.y -= (e.clientY - ly) * 0.0052; lx = e.clientX; ly = e.clientY })
      const off = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; s.touch = false; node.classList.remove('on') }
      node.addEventListener('pointerup', off); node.addEventListener('pointercancel', off)
    }
    el.className = b.big ? 'cg-pad big' : 'cg-pad'
    el.textContent = b.touch ?? action
  }
}
