import * as THREE from 'three'
import { tape } from './tape'
import type { Manifest } from '../../src/lib/types'
import type { AudioEngine } from './audio'
import { askSpot, type Coin, type Item } from './coin'
import type { Effects } from './fx'
import { CSS } from './hud.css'
import { esc, ICON, icon, inkOn, mmss, num, Pieces, short, svg, type HudActions, type Screen } from './hud2'
import { ownLine, playButtons, wantOf } from './room-ui'
import { GO_ON, goOnButtons } from './save'
import type { TogetherMenu } from '../../src/lib/rooms'
import type { Input } from './input'
import { clamp, hex, shade, toColor, toVec, type PointLike } from './math'
import type { Physics } from './physics'

// Menus and in-game display, drawn as normal page elements over the 3D view.
// Games only push values in. The markup and the look are the same in every game.
// Pieces that games add themselves, such as bars, cards and talks, are in hud2.ts.

const iconFor = (i: Item) => { const own: keyof typeof ICON | undefined = ({ damage: 'bolt', speed: 'wind', health: 'heart', lives: 'heart', score: 'star', shield: 'shield' } as const)[i.effect.key as 'damage'], k = `${i.effect.key} ${i.id}`; return svg(own ? ICON[own] : /heal|health|life|heart|med/.test(k) ? ICON.heart : /shield|armor|armour|guard/.test(k) ? ICON.shield : /speed|boost|dash|jump|run/.test(k) ? ICON.wind : /blade|sword|axe|attack/.test(k) ? ICON.blade : /damage|power|weapon|gun|rifle/.test(k) ? ICON.bolt : i.kind === 'cosmetic' ? ICON.star : ICON.gift, 24) }
/** Pictures made for the shop. Keys the platform does not know get the gift box. */
const PICTURES = ['damage', 'speed', 'health', 'lives', 'score', 'skin', 'gold']
const pictureFor = (i: Item) => { const k = i.effect.key; return `/game-assets/icons/${PICTURES.includes(k) ? k : k.startsWith('gold') ? 'gold' : k.includes('skin') || i.kind === 'cosmetic' ? 'skin' : 'empty'}.png` }
/** Shop pictures by address: true once shown, false when there is none. */
const pictures = new Map<string, boolean>()

export type { HudActions, Screen }
export interface Settings { volume: number; music: number; look: number; invert: boolean; shake: boolean; /** Seconds the music is heard late. Only shown in games with a song. */ delay: number; /** 2 high, 1 medium, 0 low, -1 as this computer can. */ picture: number }

export class Hud extends Pieces {
  settings: Settings = { volume: 0.9, music: 0.5, look: 1, invert: false, shake: true, delay: 0, picture: -1 }
  private from: Screen = 'title'
  private over: { score: number; best: boolean; facts: [string, string][]; title: string } = { score: 0, best: false, facts: [], title: '' }
  private error = ''
  private nums: { el: HTMLElement; at: THREE.Vector3; t: number; dx: number; big: boolean }[] = []
  private marks = new Map<string, { el: HTMLElement; at: THREE.Vector3; seen: boolean; edge: boolean; tag: string; color: string | undefined; icon: string | undefined; bar: number; low: boolean }>()
  private hurts: { el: HTMLElement; yaw: number; t: number }[] = []
  private hitT = 0
  private map: { ctx: CanvasRenderingContext2D; range: number; t: number } | null = null
  /** Dots on the minimap: { x, z, color, big }. Replace the list every update. */
  blips: { x: number; z: number; color?: string; big?: boolean }[] = []
  private busy = ''
  /** What to do on a phone, for the Controls page: a sentence, or rows such as [['Drag a card', 'Play it'], ['Tap a creature', 'Attack']]. Without it the page goes by the keys in manifest.json. */
  touchHelp: string | readonly (readonly [string, string])[] | null = null
  /** More ways to play, as buttons under Play. Set it in setup, for example [{ id: 'calm', label: 'Build in peace' }], and ask ctx.run.mode in startRun. */
  modes: readonly { id: string; label: string; /** Default: on the title and on the result. */ on?: readonly ('title' | 'over')[]; /** Nothing counts in it: no points, no rules of the creator, no time limit, and no item is used up. */ casual?: boolean }[] = []
  /** The way the player chose last. '' for the Play button. */
  mode = ''
  /** Nothing counts in the way the player chose. */
  get casual() { return !!this.modes.find((m) => m.id === this.mode)?.casual }
  /** The engine says here whether this player has progress to go on from. Then there are two ways to play. */
  further = () => false
  /** The player chose to go on from it. */
  goesOn = false
  /** True from the moment a menu opens until it is pressed. A finger that was already down then does not count. */
  private fresh = false
  private fx!: Effects
  private scoreShown = 0; private scoreGoal = 0

  constructor(parent: HTMLElement, private manifest: Manifest, private coin: Coin, act: HudActions) {
    super(act)
    const t = manifest.theme, a = toColor(t.accent), lum = 0.2126 * a.r + 0.7152 * a.g + 0.0722 * a.b
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style)
    const root = this.root
    root.className = `cg${t.time === 'night' || t.time === 'dusk' ? ' dark' : ''}`
    root.style.setProperty('--a', t.accent); root.style.setProperty('--a2', hex(shade(t.accent, lum > 0.2 ? -0.1 : 0.12))); root.style.setProperty('--ai', lum > 0.22 ? '#1d1a14' : '#ffffff'); root.style.setProperty('--bg', t.fog)
    root.innerHTML = `<div class="cg-hud"><div class="cg-nums"></div><div class="cg-marks"></div>
<div class="cg-tl"><canvas class="cg-map" width="276" height="276" hidden></canvas><div class="cg-stats" style="display:grid;gap:10px;justify-items:start"></div></div>
<div class="cg-tc"><div class="cg-panel cg-wave" hidden><span></span><div class="cg-bar" hidden><i></i></div></div><div class="cg-panel cg-boss" hidden><span></span><div class="cg-bar" style="--c:#e8564a"><u></u><i></i></div></div></div>
<div class="cg-tr"><div class="cg-panel cg-pts" hidden><small></small><div class="num">0</div></div><div class="cg-combo" hidden><span></span><i></i></div><div class="cg-panel cg-clock" hidden><small>Time left</small><b class="num"></b></div><div class="cg-fx"></div></div>
<div class="cg-bl"><div class="cg-panel cg-lives" hidden></div><div class="cg-panel cg-hp cg-main" hidden>${svg(ICON.heart, 26, true)}<div class="num">0</div><div class="cg-meters"><div class="cg-bar cg-sh" style="--c:#4aa3ef" hidden><i></i></div><div class="cg-bar cg-life" style="--c:#ec5b52"><u></u><i></i></div></div><span class="cg-more" hidden></span></div><div class="cg-pausebtn"><button type="button" aria-label="Pause" data-a="pause">${svg(ICON.pause)}</button></div></div>
<div class="cg-br"><div class="cg-slots" hidden></div><div class="cg-panel cg-am" hidden><small></small><div class="cg-ammo"><span class="num"></span><span class="num"></span></div></div></div>
<div class="cg-cross" hidden><b></b><b></b><b></b><b></b><b></b></div><div class="cg-hit"><b></b><b></b><b></b><b></b></div><div class="cg-hurt"><i></i><i></i><i></i></div>
<div class="cg-prompt" hidden></div><div class="cg-banner" role="status"><b></b><span></span></div><div class="cg-practice" hidden></div><div class="cg-lock" hidden>Click to look around</div></div>
<div class="cg-screen" role="dialog" aria-modal="true"></div><div class="cg-toasts" aria-live="polite"></div><div class="cg-load"><div></div><p role="status"></p><i hidden></i></div>`
    parent.appendChild(root)
    const q = (s: string) => root.querySelector(s) as HTMLElement
    for (const [k, s] of Object.entries({ hud: '.cg-hud', screen: '.cg-screen', toasts: '.cg-toasts', load: '.cg-load', wave: '.cg-wave', boss: '.cg-boss', pts: '.cg-pts', combo: '.cg-combo', hp: '.cg-main', sh: '.cg-sh', lives: '.cg-lives', more: '.cg-more', am: '.cg-am', slots: '.cg-slots', cross: '.cg-cross', hit: '.cg-hit', prompt: '.cg-prompt', banner: '.cg-banner', practice: '.cg-practice', lock: '.cg-lock', nums: '.cg-nums', marks: '.cg-marks', stats: '.cg-stats', map: '.cg-map', tl: '.cg-tl', tr: '.cg-tr', clock: '.cg-clock', fx: '.cg-fx' })) this.el[k] = q(s)
    this.hurts = [...root.querySelectorAll('.cg-hurt i')].map((el) => ({ el: el as HTMLElement, yaw: 0, t: 0 }))
    for (let i = 0; i < 18; i++) { const el = document.createElement('b'); this.el.nums!.appendChild(el); this.nums.push({ el, at: new THREE.Vector3(), t: 9, dx: 0, big: false }) }
    this.el.pts!.querySelector('small')!.textContent = manifest.scoring.label
    this.el.screen!.addEventListener('pointerdown', () => { this.fresh = false })
    // detail is 0 for a key, a screen reader and code. Those never began before the menu was there.
    this.el.screen!.addEventListener('click', (e) => { if (this.fresh && tape.trusted(e) && e.detail > 0) return; const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null; if (b) this.click(b.dataset.a!, b.dataset.id, e.isTrusted) })
    this.el.screen!.addEventListener('input', (e) => this.setting(e.target as HTMLInputElement))
    q('.cg-pausebtn button').addEventListener('click', () => this.pauseTap?.())
    this.build()
    // The creator can switch a pack on or off while the pause menu is open. Coins alone change nothing in it, and it stays as it is.
    coin.on('change', () => { const s = this.screen; if (s === 'shop' || s === 'title' || ((s === 'pause' || s === 'over') && this.offered !== this.offerHtml().join())) this.draw(); this.practiceNote() })
    addEventListener('keydown', (e) => this.menuKey(e))
    // The page may get the keyboard only after the menu was drawn. Then Enter has to work on Play all the same.
    addEventListener('focus', () => { if (this.input && !this.refocus()) this.wake() })
  }
  onSettings: ((s: Settings) => void) | null = null
  /** Wired by the engine once the other systems exist. */
  attach(input: Input, audio: AudioEngine, fx: Effects) {
    this.input = input; this.audio = audio; this.fx = fx
    if (input.touch) this.root.classList.add('touch')
    fx.onNumber = (at, text, o) => this.number(at, text, o)
  }
  /** Says on the loading screen what is being made. share is how much of it is done, 0 to 1. */
  loading(text: string, share?: number) { const [p, i] = [this.el.load!.querySelector('p')!, this.el.load!.querySelector('i')!]; p.textContent = text; i.hidden = share === undefined; if (share !== undefined) i.style.setProperty('--k', String(clamp(share))) }
  loaded() { this.el.load!.classList.add('off'); setTimeout(() => this.el.load!.remove(), 700) }

  /** The logo of the coin, in place of the drawn coin in the menus. It is a background and moves nothing, because the menus of a run that is played again are laid out without it. */
  face(picture: string | null) { this.root.classList.toggle('coined', !!picture); if (picture) this.root.style.setProperty('--coin', `url("${picture}")`); else this.root.style.removeProperty('--coin') }

  // ---- Screens --------------------------------------------------------------

  show(s: Screen) {
    if (s === 'pause' && this.quiet) return
    if (s === 'title' || s === 'over' || s === 'error') this.dropModals()
    if (s === 'title' || s === 'pause' || s === 'over') this.from = s
    if (s !== this.screen) this.fresh = true
    this.screen = s
    this.draw()
    const first = this.el.screen!.querySelector<HTMLElement>('.go, button')
    if (s && this.input?.device !== 'touch' && tape.focused()) first?.focus({ preventScroll: true })
    if (!s && this.modal) this.redraw()
  }
  showOver(score: number, best: boolean, title: string, facts: [string, string][]) { this.audio.stopSong(); this.over = { score, best, facts, title }; this.show('over'); this.countUp(score) }
  showError(text: string) { this.error = text; this.show('error') }
  private countUp(to: number) { const el = this.el.screen!.querySelector('.cg-score'); if (!el) return; const t0 = performance.now(), run = () => { if (!el.isConnected) return; const k = clamp((performance.now() - t0) / 900); el.textContent = num(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(run) }; run() }

  /** Opens the shop in the middle of a run: from a button of your base, a merchant or between two waves. The game stands still. Closing the shop goes straight back into it, then onClose runs. False when there is nothing to buy or no run. */
  openShop(onClose?: () => void): boolean {
    if (!this.hasShop || this.screen) return false
    if (!this.modal && !this.still()) return false
    this.from = null; this.closed = onClose ?? null
    this.show('shop'); this.age = 0
    return true
  }
  private closed: (() => void) | null = null
  /** False when this coin sells nothing. Then hide your own shop button. */
  get hasShop() { return this.coin.items.length > 0 || this.coin.spotsIn('shop').length > 0 }
  /** Leaves a page of the menu: to the menu it came from, or back into the game. */
  private leave() {
    if (this.from !== null) return this.show(this.from)
    const fn = this.closed; this.closed = null
    if (fn) this.next(fn)
    if (this.modal) this.show(null); else this.act.resume()
  }
  protected override leaveShop() { if (this.screen === 'shop' && this.from === null) this.leave() }

  private keysHtml(limit = 99) { const all = this.manifest.controls, n = all.length > limit ? limit - 1 : limit; return `<div class="cg-keys">${all.slice(0, n).map((c) => `<span>${c.keys.split(/\s*[+/,]\s*|\s+or\s+/i).filter(Boolean).map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</span><span>${esc(c.action)}</span>`).join('')}</div><p class="cg-rest" data-n="${Math.max(0, all.length - n)}">${rest(all.length - n)}</p>` }
  /** The first card shows as many keys as fit and says how many more there are. */
  private fitKeys() {
    const card = this.el.screen!.querySelector<HTMLElement>('.cg-card'), list = card?.querySelector<HTMLElement>('.cg-keys'), note = card?.querySelector<HTMLElement>('.cg-rest')
    if (!card || !list || !note) return
    let left = Number(note.dataset.n)
    while (list.children.length > 6 && card.scrollHeight > card.clientHeight + 1) { list.lastElementChild!.remove(); list.lastElementChild!.remove(); note.textContent = rest(++left) }
  }
  private touchHtml() {
    const h = this.touchHelp
    if (typeof h === 'string') return `<p>${esc(h)}</p>`
    if (h) return `<div class="cg-keys">${h.map(([k, v]) => `<span><kbd>${esc(k)}</kbd></span><span>${esc(v)}</span>`).join('')}</div>`
    // Only a game with a figure to walk with has a stick and a side to look around on.
    const all = this.manifest.controls, moves = all.some((c) => /\bW\b|\bA\s*[,/ ]?\s*D\b|WASD/i.test(c.keys)), looks = all.some((c) => /mouse/i.test(c.keys) && /look|aim|turn/i.test(c.action))
    return `<p style="margin-bottom:18px">${moves ? `Left thumb moves.${looks ? ' Drag on the right to look.' : ''} Buttons do the rest.` : 'Tap and drag on the picture. The buttons on the screen do the rest.'}</p>${this.keysHtml()}`
  }
  private head(title: string, extra = '') { return `<div class="cg-head"><h2>${esc(title)}</h2><div class="cg-row" style="flex-wrap:nowrap">${extra}<button type="button" class="icon" data-a="close" aria-label="Close">${svg(ICON.close)}</button></div></div>` }
  private purse() { const c = this.coin; return c.hosted ? `<span class="cg-pill"><span class="cg-coin"></span><span class="num">${short(c.balance)} ${esc(c.symbol)}</span><small>${esc(c.tier.name)}</small></span>` : `<span class="cg-pill"><span class="cg-coin"></span>Practice<small>no coins used</small></span>` }

  /** Draws the open screen again, after something it shows has changed from outside. */
  refresh() { if (this.screen) this.draw() }
  private draw() {
    const e = this.el.screen!, s = this.screen, m = this.manifest, touch = this.input?.touch
    e.className = 'cg-screen' + (s ? ' on' : '') + (s === 'title' ? ' cg-title' : s ? ' mid dim' : '')
    this.el.hud!.classList.toggle('under', !!s || !!this.modal)
    if (!s) { e.innerHTML = ''; return }
    const scroll = e.querySelector('.cg-card')?.scrollTop ?? 0
    // Drawing again replaces every button, so the one the keyboard was on gets the focus back.
    const at = e.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null
    const [shop, packs] = this.offerHtml()
    this.offered = [shop, packs].join()
    if (s === 'title') e.innerHTML = `<div class="cg-card"><div class="cg-stack" style="gap:13px"><h1>${esc(m.title)}</h1>${m.tagline ? `<p>${esc(m.tagline)}</p>` : ''}</div>${goOnButtons(playButtons(this.together), { further: this.further(), practice: this.coin.practice })}${ownLine(this.together)}${this.modesHtml()}<div class="cg-row">${shop}<button type="button" data-a="controls">Controls</button></div>${packs}${touch ? '' : this.keysHtml(6)}</div><div class="cg-top">${this.purse()}<button type="button" class="icon" data-a="mute" aria-label="${this.audio?.muted ? 'Turn sound on' : 'Turn sound off'}">${svg(this.audio?.muted ? ICON.mute : ICON.sound)}</button><button type="button" class="icon" data-a="settings" aria-label="Settings">${svg(ICON.gear)}</button></div>`
    else if (s === 'pause') e.innerHTML = `<div class="cg-card"><div class="cg-head"><h2>Paused</h2></div><div class="cg-stack"><button type="button" class="go" data-a="resume">Resume</button><div class="cg-row">${shop}<button type="button" data-a="controls">Controls</button></div>${packs}<div class="cg-row"><button type="button" data-a="settings">Settings</button><button type="button" data-a="end">End run</button></div></div></div>`
    else if (s === 'over') e.innerHTML = `<div class="cg-card cg-stack" style="gap:20px"><div class="cg-stack" style="gap:6px"><p style="font-size:17px;font-weight:600">${esc(this.over.title)}</p>${this.casual ? '<div class="cg-row"><span class="cg-tag">Not ranked</span></div>' : `<div class="cg-score num">${num(this.over.score)}</div><div class="cg-row" style="align-items:center"><p>${esc(m.scoring.label)}</p>${this.over.best ? '<span class="cg-tag" style="background:var(--a);color:var(--ai)">Your best</span>' : ''}${this.coin.practice ? '<span class="cg-tag">Practice, not ranked</span>' : this.goesOn ? '<span class="cg-tag">Not ranked</span>' : ''}</div>`}</div>${this.over.facts.length ? `<div class="cg-facts">${this.over.facts.slice(0, 6).map(([k, v]) => `<div><b class="num">${esc(v)}</b><small>${esc(k)}</small></div>`).join('')}</div>` : ''}<div class="cg-stack">${goOnButtons(playButtons(this.together, true), { further: this.further(), after: this.goesOn ? 'carried' : 'start' })}${this.modesHtml()}<div class="cg-row">${shop}${this.coin.hosted ? '<button type="button" data-a="board">Leaderboard</button>' : '<button type="button" data-a="title">Menu</button>'}</div></div></div>`
    else if (s === 'controls') e.innerHTML = `<div class="cg-card">${this.head('Controls')}${touch ? this.touchHtml() : this.keysHtml()}${touch ? '' : '<p style="margin-top:20px;font-size:14.5px">A gamepad works too. Press any button on it to start using it.</p>'}</div>`
    else if (s === 'settings') { const v = this.settings, r = (k: string, label: string, x: number, max = 1) => `<label>${label}<input type="range" min="0" max="${max}" step="${max < 1 ? 0.01 : 0.05}" value="${x}" data-s="${k}" style="--v:${(x / max) * 100}%"></label>`, c = (k: string, label: string, on: boolean) => `<label class="sw">${label}<input type="checkbox" data-s="${k}" ${on ? 'checked' : ''}></label>`; e.innerHTML = `<div class="cg-card">${this.head('Settings')}<div class="cg-set">${r('volume', 'Sound', v.volume)}${r('music', 'Music', v.music)}${r('look', 'Look speed', v.look, 2)}${this.audio.current ? r('delay', 'Sound delay, for wireless headphones', v.delay, 0.4) : ''}${c('invert', 'Invert up and down', v.invert)}${c('shake', 'Screen shake', v.shake)}<label>Picture<select data-s="picture">${[[-1, 'Automatic'], [2, 'High'], [1, 'Medium'], [0, 'Low, for older computers']].map(([q, name]) => `<option value="${q}" ${q === v.picture ? 'selected' : ''}>${name}</option>`).join('')}</select></label></div></div>` }
    else if (s === 'shop') e.innerHTML = `<div class="cg-card wide">${this.head('Shop', this.purse().replace('cg-pill"', 'cg-pill" style="background:var(--sunk)"'))}${this.shopNote()}<div class="cg-items">${this.coin.items.map((i) => this.itemHtml(i)).join('')}${this.coin.spotsIn('shop').map((s) => `<div class="cg-item"><div><i>${svg(ICON.card, 34)}</i><div><b>${esc(s.title)}</b><small>Paid in USDC</small></div></div><p>${esc(s.line || 'Open a pack of collectible cards.')}</p><button type="button" data-a="spot" data-id="${esc(s.id)}">See the pack</button></div>`).join('')}</div>${this.coin.hosted ? `<div class="cg-row" style="margin-top:18px"><button type="button" data-a="more">Get more ${esc(this.coin.symbol)}</button></div>` : ''}</div>`
    else e.innerHTML = `<div class="cg-card cg-stack" style="gap:16px" role="alert"><h2>This game hit a problem</h2><p>${esc(this.error)}</p><div class="cg-row"><button type="button" class="go" data-a="play">Try again</button></div></div>`
    e.setAttribute('aria-label', { title: m.title, pause: 'Paused', over: 'Run finished', controls: 'Controls', settings: 'Settings', shop: 'Shop', error: 'Problem' }[s])
    const card = e.querySelector('.cg-card'); if (card) card.scrollTop = scroll
    if (at?.a) [...e.querySelectorAll<HTMLElement>(`[data-a="${at.a}"]`)].find((b) => b.dataset.id === at.id)?.focus({ preventScroll: true })
    if (s === 'shop') this.loadPictures(); else if (s === 'title') this.fitKeys()
  }
  private modesHtml() { return this.modes.filter((m) => !m.on || (m.on as readonly unknown[]).includes(this.screen)).map((m) => `<button type="button" class="cg-mode" data-a="play" data-id="${esc(m.id)}">${esc(m.label)}</button>`).join('') }
  private offered = ''
  private offerHtml(): [string, string] { return [this.hasShop ? `<button type="button" data-a="shop">Shop</button>` : '', this.packsHtml()] }
  /** Pack spots for the menu. The page around the game shows what is in a pack and what it costs. */
  private packsHtml() { const l = this.coin.spotsIn('menu'); return l.length ? `<div class="cg-row cg-packs">${l.map((s) => `<button type="button" data-a="spot" data-id="${esc(s.id)}">${svg(ICON.card, 24)}<span>${esc(s.title)}${s.line ? `<small>${esc(s.line)}</small>` : ''}</span></button>`).join('')}</div>` : '' }
  private shopNote() { const c = this.coin, d = c.tier.perks.discount; if (!c.hosted) return '<div class="cg-note">Practice mode. These are sample items and cost nothing.</div>'; if (c.practice) return `<div class="cg-note">You are in practice. Connect a wallet on the page around the game to buy items with ${esc(c.symbol)}.</div>`; return d > 0 ? `<div class="cg-note">${esc(c.tier.name)} holders pay ${d}% less. Prices below include it.</div>` : '' }
  /** The drawn icon stays until the picture is there, and for good when there is none. */
  private loadPictures() {
    for (const e of this.el.screen!.querySelectorAll<HTMLElement>('[data-pic]')) {
      const src = e.dataset.pic!; if (pictures.has(src) || e.querySelector('img')) continue
      const img = new Image(56, 56); img.alt = ''; img.onload = () => { pictures.set(src, true); for (const x of this.el.screen!.querySelectorAll<HTMLElement>(`[data-pic="${src}"]`)) if (!x.querySelector('img')) { x.querySelector('svg')?.remove(); x.prepend(img.cloneNode()) } }
      img.onerror = () => { pictures.set(src, false) }; img.src = src
    }
  }
  private itemHtml(i: Item) {
    const c = this.coin, p = c.price(i), own = c.has(i.id) && i.kind !== 'consumable', n = c.count(i.id), busy = this.busy === i.id
    const kind = i.kind === 'cosmetic' ? 'Looks only' : i.kind === 'consumable' ? (n ? `You have ${num(n)}` : 'One use each') : 'Yours for good'
    return `<div class="cg-item"><div><i data-pic="${pictureFor(i)}">${pictures.get(pictureFor(i)) ? `<img src="${pictureFor(i)}" width="56" height="56" alt="">` : iconFor(i)}${i.kind === 'consumable' && n ? `<em class="num">${short(n)}</em>` : ''}</i><div><b>${esc(i.name)}</b><small>${kind}</small></div></div><p>${esc(i.description)}</p>${own ? '<button type="button" class="own" disabled>Owned</button>' : `<button type="button" data-a="buy" data-id="${esc(i.id)}" ${busy || this.busy ? 'disabled' : ''}>${busy ? 'Waiting...' : `<span class="num">${num(p)}</span> ${esc(c.symbol)}${p < i.price ? ` <s class="num">${num(i.price)}</s>` : ''}`}</button>`}</div>`
  }

  /** The button that was used last. A window of the page over the game makes the browser forget which one had the keyboard. */
  private used: { a: string; id: string | undefined } | null = null
  /** What the page offers next to Play, when people can play this game together. */
  together: TogetherMenu | null = null
  private click(a: string, id?: string, real = false) {
    this.used = { a, id }
    this.audio?.unlock(); this.audio?.play('click')
    if (a === 'play') { if (this.screen !== 'error') { this.goesOn = id === GO_ON; this.mode = this.goesOn ? '' : id ?? '' } this.act.play() } else if (a === 'resume') { if (this.modal) this.show(null); else this.act.resume() } else if (a === 'end') this.act.end(); else if (a === 'close') this.leave(); else if (a === 'title') this.show('title')
    else if (a === 'shop' || a === 'controls' || a === 'settings') this.show(a); else if (a === 'more') this.coin.open('trade'); else if (a === 'board') this.coin.open('leaderboard'); else if (a === 'mute') { this.audio.mute(!this.audio.muted); this.coin.send({ t: 'muted', muted: this.audio.muted }); this.draw() }
    else if (a === 'with') this.coin.send({ t: 'together', ...wantOf(id) })
    // Code can press a button too, but only a person may ask for a pack.
    else if (a === 'spot' && id) { if (real) askSpot(this.coin, id) }
    else if (a === 'buy' && id && !this.busy) {
      this.busy = id; this.draw()
      void this.coin.buy(id).then((r) => { this.busy = ''; if (this.screen === 'shop') this.draw(); this.audio.play(r.ok ? 'buy' : 'deny'); const item = this.coin.items.find((i) => i.id === id); this.toast(r.ok ? r.reason ?? `${item?.name ?? 'Item'} is yours.` : r.reason ?? 'The purchase did not go through.', { tone: r.ok ? 'good' : 'bad' }) })
    }
  }
  private setting(i: HTMLInputElement | HTMLSelectElement) { const k = i.dataset.s as keyof Settings | undefined; if (!k) return; (this.settings as unknown as Record<string, unknown>)[k] = i instanceof HTMLInputElement && i.type === 'checkbox' ? i.checked : Number(i.value); if (k === 'delay') this.audio.delay = this.settings.delay; if (i instanceof HTMLInputElement && i.type === 'range') i.style.setProperty('--v', `${(Number(i.value) / Number(i.max)) * 100}%`); this.onSettings?.(this.settings) }
  private menuKey(e: KeyboardEvent) {
    // Nothing else may hear a key that answered a choice, or the player would jump as well.
    if (this.modalKey(e)) { e.stopImmediatePropagation(); return }
    if (!this.screen) return
    // A key that is still held from the game must not press the first button.
    if (e.repeat && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); return }
    const list = [...this.el.screen!.querySelectorAll<HTMLElement>('button:not([disabled]),input')], i = list.indexOf(document.activeElement as HTMLElement)
    const go = (d: number) => { e.preventDefault(); list[(i + d + list.length) % list.length]?.focus() }
    // A tablet with a keyboard has no button in focus. Enter presses the main one there.
    if (i < 0 && (e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); this.el.screen!.querySelector<HTMLElement>('.go')?.click(); return }
    if ((document.activeElement as HTMLInputElement)?.type === 'range' && /Left|Right/.test(e.code)) return
    if (e.code === 'ArrowDown' || e.code === 'ArrowRight') go(1); else if (e.code === 'ArrowUp' || e.code === 'ArrowLeft') go(-1); else if (e.code === 'Tab' && list.length && !this.coin.hosted) {
      // On its own the game keeps the focus. Inside the page Tab goes on to the page's own buttons, or a keyboard could never get back there.
      if (e.shiftKey ? i <= 0 : i === list.length - 1) { e.preventDefault(); list[e.shiftKey ? list.length - 1 : 0]!.focus() } }
  }
  /** The page has closed what lay over the game. In a menu the keyboard goes on where it was. False when no menu is open. */
  refocus() {
    if (!this.screen) return false
    const e = this.el.screen!
    if (this.input.device === 'touch' || !tape.focused() || e.contains(document.activeElement)) return true
    const was = [...e.querySelectorAll<HTMLElement>('[data-a]')].find((b) => b.dataset.a === this.used?.a && b.dataset.id === this.used?.id);
    (was ?? e.querySelector<HTMLElement>('.go, button'))?.focus({ preventScroll: true })
    return true
  }
  /** Escape or the pause key inside a sub screen goes back one level. */
  back() { if (this.backModal()) return true; if (this.screen === 'shop' || this.screen === 'controls' || this.screen === 'settings') { this.leave(); return true } return false }

  // ---- In game --------------------------------------------------------------

  setPlaying(on: boolean) { this.el.hud!.classList.toggle('on', on); if (on) this.practiceNote() }
  private practiceNote() { const p = this.el.practice!; p.hidden = !this.coin.practice; p.textContent = 'Practice run' }

  /** Clears every display. Called when a run starts. */
  reset() {
    this.asked = [null, '']; this.clearPieces(); this.cache.clear(); for (const k of ['wave', 'boss', 'pts', 'combo', 'hp', 'sh', 'lives', 'am', 'slots', 'cross', 'prompt', 'lock', 'clock']) this.el[k]!.hidden = true
    this.el.fx!.replaceChildren()
    this.el.stats!.innerHTML = ''; this.el.marks!.innerHTML = ''; this.marks.clear(); this.blips = []; this.scoreShown = this.scoreGoal = 0; for (const n of this.nums) { n.t = 9; n.el.style.opacity = '0' } this.el.banner!.classList.remove('on'); this.root.style.removeProperty('--bn')
  }
  health(v: number, max = 100) { const k = clamp(v / max), n = Math.max(0, Math.ceil(v)); this.once('hp', `${n}/${max}`, () => { const e = this.el.hp!; if (e.hidden) { e.hidden = false; this.el.lives!.hidden = true } e.querySelector('.num')!.textContent = String(n); (e.querySelector('.cg-life') as HTMLElement).style.setProperty('--k', String(k)); e.classList.toggle('cg-low', k <= 0.3 && n > 0) }) }
  shield(v: number, max = 100) { const k = clamp(v / max); this.once('sh', Math.round(k * 100), () => { this.el.sh!.hidden = v <= 0; this.el.sh!.style.setProperty('--k', String(k)) }) }
  /** What a spare life is called here and its picture, for example { icon: 'shield', one: 'escape', many: 'escapes' }. */
  lifeAs: { icon?: string; one: string; many: string } = { one: 'life', many: 'lives' }
  /** Spare lives: beside the health bar, or as hearts when the game has no health bar. */
  lives(n: number) { this.once('lives', n, () => { const a = this.lifeAs, bar = !this.el.hp!.hidden; this.el.more!.hidden = n <= 0; this.el.more!.innerHTML = `+${n}<span> ${esc(n === 1 ? a.one : a.many)}</span>`; this.el.lives!.hidden = n <= 0 || bar; this.el.lives!.innerHTML = (a.icon ? icon(a.icon, 22, true) : svg(ICON.heart, 22, true)).repeat(Math.min(8, Math.max(0, n))) }) }
  /** Magazine, reserve and weapon name. Pass null to hide. Reserve Infinity hides the second number. */
  ammo(mag: number | null, reserve = Infinity, name = '') { this.once('am', `${mag}/${reserve}/${name}`, () => { const e = this.el.am!, n = e.querySelectorAll('.num'); e.hidden = mag === null; if (mag === null) return; n[0]!.textContent = String(mag); n[1]!.textContent = Number.isFinite(reserve) ? `/ ${reserve}` : ''; e.querySelector('small')!.textContent = name }) }
  /** Weapon or ability slots: slots(['Rifle', 'Pistol'], 0). */
  slots(names: string[], active: number, keys?: string[]) { this.once('slots', names.join('|') + active, () => { const e = this.el.slots!; e.hidden = names.length < 2; e.innerHTML = names.map((n, i) => `<div class="${i === active ? 'on' : ''}"><kbd>${esc(keys?.[i] ?? i + 1)}</kbd>${esc(n)}</div>`).join('') }) }
  score(v: number) { this.el.pts!.hidden = false; this.scoreGoal = v }
  /** Top centre label, for example wave('Wave 3', 0.4). progress is optional, 0 to 1. */
  wave(label: string | null, progress?: number) { this.once('wave', `${label}|${progress === undefined ? '' : Math.round(progress * 100)}`, () => { const e = this.el.wave!, b = e.querySelector('.cg-bar') as HTMLElement; e.hidden = !label; e.querySelector('span')!.textContent = label ?? ''; b.hidden = progress === undefined; b.style.setProperty('--k', String(clamp(progress ?? 0))) }) }
  boss(name: string | null, health01 = 1) { this.once('boss', `${name}|${Math.round(health01 * 300)}`, () => { const e = this.el.boss!; e.hidden = !name; e.querySelector('span')!.textContent = name ?? ''; (e.querySelector('.cg-bar') as HTMLElement).style.setProperty('--k', String(clamp(health01))) }) }
  /** Multiplier badge. left is the time remaining, 0 to 1. Hidden at 1 or less. */
  combo(mult: number, left = 1) { this.once('combo', mult, () => { this.el.combo!.hidden = mult <= 1; this.el.combo!.querySelector('span')!.textContent = `x${Number.isInteger(mult) ? mult : mult.toFixed(1)}` }); this.once('comboT', Math.round(left * 60), () => this.el.combo!.style.setProperty('--k', String(clamp(left)))) }
  /** Time until the run ends by itself. The engine shows it when the creator has set a longest run. Null hides it. */
  clock(seconds: number | null) { const s = seconds === null ? null : Math.max(0, Math.ceil(seconds)); this.once('clock', s, () => { const e = this.el.clock!; e.hidden = s === null; if (s === null) return; e.querySelector('b')!.textContent = mmss(s); e.classList.toggle('cg-low', s <= 10 && s > 0) }) }
  /** Boosts from rules that run out. left is 0 to 1. */
  boosts(list: readonly { kind: 'damage' | 'speed' | 'score'; times: number; left: number }[]) {
    this.once('fx', list.map((b) => b.kind + b.times).join(), () => { this.el.fx!.innerHTML = list.map((b) => `<div>${svg(ICON[({ damage: 'bolt', speed: 'wind', score: 'star' } as const)[b.kind]], 18)}<span>${{ damage: 'Damage', speed: 'Speed', score: 'Score' }[b.kind]} x${+b.times.toFixed(2)}</span><i></i></div>`).join(''); this.tidyT = 0 })
    list.forEach((b, i) => { const k = Math.round(clamp(b.left) * 80) / 80; this.once(`fx${i}`, k, () => (this.el.fx!.children[i] as HTMLElement | undefined)?.style.setProperty('--k', String(k))) })
  }
  /** Small labelled number at the top left: stat('speed', 'Speed', '124'). Pass null to remove. */
  stat(id: string, label: string, value: string | number | null) { this.once(`st-${id}`, value === null ? null : `${label}|${value}`, () => { let e = this.el.stats!.querySelector<HTMLElement>(`[data-id="${CSS_escape(id)}"]`); if (value === null) { e?.remove(); return } if (!e) { e = document.createElement('div'); e.className = 'cg-panel cg-stat'; e.dataset.id = id; e.innerHTML = '<small></small><b class="num"></b>'; this.el.stats!.appendChild(e) } e.querySelector('small')!.textContent = label; e.querySelector('b')!.textContent = String(value) }) }
  /** 'cross', 'dot', 'circle' or null. */
  crosshair(kind: 'cross' | 'dot' | 'circle' | null) { this.once('cross', kind, () => { this.el.cross!.hidden = !kind; this.el.cross!.className = `cg-cross ${kind ?? ''}` }) }
  /** Crosshair gap in pixels. */
  spread(px: number) { this.once('gap', Math.round(px), () => this.el.cross!.style.setProperty('--g', `${Math.round(px)}px`)) }
  hitMarker(kind: 'hit' | 'crit' | 'kill' = 'hit') { this.hitT = kind === 'kill' ? 0.32 : 0.18; this.el.hit!.style.setProperty('--h', kind === 'hit' ? '#fff' : kind === 'crit' ? '#ffcf4a' : '#ff6a5c'); this.el.hit!.style.transform = `scale(${kind === 'hit' ? 1 : 1.35})` }
  /** Red arc pointing at whatever hurt the player. */
  hurtFrom(at: { x: number; z: number }, player: { x: number; z: number }) { const h = this.hurts.reduce((a, b) => (a.t < b.t ? a : b)); h.yaw = Math.atan2(at.x - player.x, at.z - player.z); h.t = 0.9 }
  /** Key hint under the crosshair: prompt('E', 'Open the gate'). Pass null to hide. */
  prompt(key: string | null, text = '') { this.asked = [key, text]; if (!this.holding) this.hint(key, text) }
  private asked: [string | null, string] = [null, '']; private holding = false
  /** A hint of the engine's own. It goes before the game's until it is taken back with null. On phones it is a button. */
  hold(text: string | null, key = '', tap?: () => void) {
    if (text === null) { if (this.holding) { this.holding = false; this.el.prompt!.classList.remove('tap'); this.cache.delete('prompt'); this.hint(...this.asked) } return }
    this.holding = true
    if (!this.input.touch) return this.hint(this.input.device === 'pad' ? 'View' : key, text)
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.addEventListener('click', (e) => { this.audio?.unlock(); if (tape.trusted(e)) tap?.() })
    this.cache.delete('prompt'); this.el.prompt!.hidden = false; this.el.prompt!.classList.add('tap'); this.el.prompt!.replaceChildren(b)
  }
  private hint(key: string | null, text: string) { this.once('prompt', key === null ? null : key + text, () => { this.el.prompt!.hidden = key === null; this.el.prompt!.innerHTML = key === null ? '' : `${key ? `<kbd>${esc(key)}</kbd>` : ''}${esc(text)}` }) }
  /** Big centred announcement. */
  banner(title: string, sub = '', seconds = 2.2) { const e = this.el.banner!; e.querySelector('b')!.textContent = title; e.querySelector('span')!.textContent = sub; e.style.setProperty('--t', `${seconds}s`); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on')
    // On phones messages stand below the banner for as long as it is there.
    const s = this.root.style; s.setProperty('--bn', `${e.offsetTop + e.offsetHeight + 12}px`); e.onanimationend = () => { e.classList.remove('on'); s.removeProperty('--bn') } }
  toast(text: string, o: { tone?: 'plain' | 'good' | 'bad'; seconds?: number } = {}) { const d = document.createElement('div'); d.className = o.tone ?? 'plain'; d.textContent = text; const t = this.el.toasts!; while (t.children.length > 3) t.firstChild!.remove(); t.appendChild(d); setTimeout(() => d.remove(), (o.seconds ?? 3.2) * 1000) }
  /** Floating marker over a place in the world. Call every update to keep it. Off-screen markers stick to the edge. icon shows a badge, bar a small bar from 0 to 1. */
  marker(id: string, at: PointLike | null, o: { label?: string; color?: string; edge?: boolean; icon?: string; bar?: number } = {}) {
    if (!at) return
    let m = this.marks.get(id)
    if (!m) { const el = document.createElement('div'); el.innerHTML = '<i></i><span></span><u class="cg-bar" hidden><i></i></u>'; this.el.marks!.appendChild(el); m = { el, at: new THREE.Vector3(), seen: true, edge: true, tag: '', color: '', icon: undefined, bar: -1, low: id.startsWith('seat') }; this.marks.set(id, m) }
    toVec(at, m.at); m.seen = true; m.edge = o.edge ?? true
    const tag = o.label ?? '', bar = o.bar === undefined ? -1 : Math.round(clamp(o.bar) * 100)
    if (m.color !== o.color || m.icon !== o.icon) { m.color = o.color; m.icon = o.icon; m.el.style.setProperty('--c', o.color ?? 'var(--a)'); m.el.style.setProperty('--ci', o.color ? inkOn(o.color) : 'var(--ai)'); m.el.classList.toggle('badge', !!o.icon); m.el.firstElementChild!.innerHTML = o.icon ? icon(o.icon, 20) : '' }
    if (m.tag !== tag) { m.tag = tag; m.el.querySelector('span')!.textContent = tag }
    if (m.bar !== bar) { m.bar = bar; const b = m.el.querySelector('u')!; b.hidden = bar < 0; b.style.setProperty('--k', String(bar / 100)) }
  }
  // Counted in updates, not in drawn frames: a fast screen draws several frames per update.
  override step(dt: number) { super.step(dt); for (const [id, m] of this.marks) { if (!m.seen) { m.el.remove(); this.marks.delete(id) } m.seen = false } }
  private number(at: THREE.Vector3, text: string, o: { color?: string; big?: boolean }) { const n = this.nums.reduce((a, b) => (a.t > b.t ? a : b)); n.at.copy(at); n.t = 0; n.dx = (tape.aside(Math.random) - 0.5) * 46; n.big = !!o.big; n.el.textContent = text; n.el.style.color = o.color ?? '#fff'; n.el.style.fontSize = o.big ? '27px' : '19px' }

  /** Shows a round map. range is metres from the centre to the edge. Fill `blips` for dots. */
  minimap(range: number | null) { const c = this.el.map as HTMLCanvasElement; c.hidden = range === null; this.map = range === null ? null : { ctx: c.getContext('2d')!, range, t: 0 } }
  private drawMap(p: { x: number; z: number }, yaw: number, physics: Physics) {
    const { ctx: g, range } = this.map!, S = 276, k = S / 2 / range, dark = this.root.classList.contains('dark')
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.translate(S / 2, S / 2); g.rotate(yaw + Math.PI); g.scale(-1, 1)
    // The view is mirrored back so right on the map is right on screen.
    g.scale(-1, 1); g.fillStyle = dark ? 'rgba(255,255,255,.17)' : 'rgba(60,72,92,.24)'
    for (const c of physics.colliders) { if (c.kind === 'field' || c.layer !== 'world' || !c.solid || c.height < 0.7) continue; const x = (c.pos.x - p.x) * k, z = (c.pos.z - p.z) * k; if (Math.abs(x) - c.ex * k > S / 2 || Math.abs(z) - c.ez * k > S / 2) continue; g.save(); g.translate(x, z); if (c.kind === 'box' || c.kind === 'ramp') { g.rotate(-c.turn); g.beginPath(); g.roundRect(-c.hx * k, -c.hz * k, c.hx * 2 * k, c.hz * 2 * k, Math.min(4, c.hx * k, c.hz * k)); g.fill() } else { g.beginPath(); g.arc(0, 0, c.radius * k, 0, 7); g.fill() } g.restore() }
    for (const b of this.blips) { let x = (b.x - p.x) * k, z = (b.z - p.z) * k; const d = Math.hypot(x, z), lim = S / 2 - 14; if (d > lim) { x *= lim / d; z *= lim / d } g.fillStyle = b.color ?? '#ec5b52'; g.beginPath(); g.arc(x, z, b.big ? 12 : 7.5, 0, 7); g.fill() }
    g.setTransform(1, 0, 0, 1, S / 2, S / 2); g.fillStyle = dark ? '#fff' : '#17191f'; g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.fill()
  }

  frame(dt: number, camera: THREE.PerspectiveCamera, player: { x: number; z: number } | null, physics: Physics, needsClick: boolean) {
    const W = innerWidth, H = innerHeight
    if (Math.abs(this.scoreGoal - this.scoreShown) > 0.5) this.scoreShown += (this.scoreGoal - this.scoreShown) * (1 - Math.exp(-14 * dt)); else this.scoreShown = this.scoreGoal
    this.once('score', Math.round(this.scoreShown), () => { this.el.pts!.querySelector('.num')!.textContent = num(this.scoreShown) })
    this.once('lock', needsClick, () => { this.el.lock!.hidden = !needsClick })
    if (this.hitT > -1) { this.hitT -= dt; this.el.hit!.style.opacity = String(clamp(this.hitT * 8)); if (this.hitT <= 0) this.hitT = -1 }
    const yaw = Math.atan2(-camera.matrixWorld.elements[8]!, -camera.matrixWorld.elements[10]!)
    for (const h of this.hurts) if (h.t > 0) { h.t -= dt; h.el.style.opacity = String(clamp(h.t * 1.8)); h.el.style.transform = `rotate(${-(h.yaw - yaw)}rad) translateY(${-Math.min(W, H) * 0.23}px)` }
    for (const n of this.nums) {
      if (n.t > 0.85) continue
      n.t += dt; V.copy(n.at).project(camera)
      const k = n.t / 0.85, pop = n.big ? 1 + Math.max(0, 0.16 - n.t) * 4 : 1 + Math.max(0, 0.1 - n.t) * 3
      n.el.style.opacity = V.z > 1 || k >= 1 ? '0' : String(clamp((1 - k) * 2.4)); n.el.style.transform = `translate(${((V.x + 1) / 2) * W + n.dx * k}px,${((1 - V.y) / 2) * H - 18 - 52 * (1 - (1 - k) ** 2)}px) translate(-50%,-50%) scale(${pop})`
    }
    const names: { el: HTMLElement; x: number; y: number; z: number; w: number }[] = []
    for (const m of this.marks.values()) {
      V.copy(m.at).project(camera)
      let x = V.x, y = V.y; const behind = V.z > 1
      if (behind) { x = -x; y = -Math.abs(y) - 1 }
      const edge = Math.min(0.92, 1 - (m.low ? 130 : Math.max(60, 16 + m.tag.length * 8)) / W), off = behind || Math.abs(x) > edge || Math.abs(y) > 0.88
      m.el.style.opacity = off && !m.edge ? '0' : '1'
      if (off) { const s = Math.min(edge / Math.abs(x || 1e-6), 0.8 / Math.abs(y || 1e-6)); if (s < 1 || behind) { x *= s; y *= s } if (m.low) y = Math.max(y, -0.5) }
      m.el.style.transform = `translate(${((x + 1) / 2) * W}px,${((1 - y) / 2) * H}px) translate(-50%,-50%)`
      if (m.low) names.push({ el: m.el.children[1] as HTMLElement, x: ((x + 1) / 2) * W, y: ((1 - y) / 2) * H, z: m.edge ? -2 : behind ? 2 : V.z, w: m.tag.length * 3.6 + 4 })
    }
    // Names of other people that would lie on each other: first whoever is down or far away, then the nearest. The others keep their dot.
    names.sort((a, b) => a.z - b.z).forEach((n, i) => { n.el.style.visibility = names.some((o, k) => k < i && o.el.style.visibility !== 'hidden' && Math.abs(o.x - n.x) < o.w + n.w && Math.abs(o.y - n.y) < 24) ? 'hidden' : '' })
    this.framePieces(dt, camera, player !== null)
    if (this.map && player) { this.map.t -= dt; if (this.map.t <= 0) { this.map.t = 0.05; this.drawMap(player, yaw, physics) } }
  }
}
const V = new THREE.Vector3()
/** The line below a list of keys that is not complete. */
const rest = (n: number) => (n > 0 ? `${n} more under Controls` : '')
const CSS_escape = (s: string) => s.replace(/["\\]/g, '')
