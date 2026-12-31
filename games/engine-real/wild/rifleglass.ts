// The look through the hunter's telescope: the dark tube with its soft edge, the shadow that wanders in when the eye is
// not behind the middle of the glass, and the cross. It lies over the picture; the picture itself is drawn with a narrow lens.

/** Share of the height of the picture that the round field takes. */
export const FIELD = 0.9
const pane = (host: HTMLElement) => { const c = document.createElement('canvas'); c.dataset.glass = '1'; c.style.cssText = 'position:absolute;left:50%;top:50%;pointer-events:none;display:none;will-change:transform'; host.append(c); return c }
export class RifleGlass {
  private tube: HTMLCanvasElement; private cross: HTMLCanvasElement; private size = ''; private on = -1
  constructor(host: HTMLElement) { this.tube = pane(host); this.cross = pane(host) }
  private draw(w: number, h: number) {
    const r = (h * FIELD) / 2, W = Math.ceil(w + h * 0.5), H = Math.ceil(h * 1.5), t = this.tube, c = this.cross, g = t.getContext('2d')!; t.width = W; t.height = H; g.translate(W / 2, H / 2)
    // Tube, out of focus: from clear to black over a few hundredths, with a faint light on its inner wall.
    const e = g.createRadialGradient(0, 0, r * 0.8, 0, 0, r * 1.16), at = (f: number) => (f - 0.8) / 0.36
    for (const [f, a] of [[0.8, 0], [0.88, 0.05], [0.94, 0.17], [0.97, 0.36], [0.985, 0.62], [1, 0.88], [1.012, 0.97]] as const) e.addColorStop(at(f), `rgba(5,5,7,${a})`); e.addColorStop(at(1.035), 'rgb(15,15,17)'); e.addColorStop(at(1.07), 'rgb(9,9,10)'); e.addColorStop(1, 'rgb(3,3,4)'); g.fillStyle = e; g.fillRect(-W / 2, -H / 2, W, H)
    // Seam of the coated glass.
    const s = g.createRadialGradient(0, 0, r * 0.945, 0, 0, r * 0.995); s.addColorStop(0, 'rgba(70,80,190,0)'); s.addColorStop(0.7, 'rgba(80,90,200,.07)'); s.addColorStop(1, 'rgba(190,110,60,0)'); g.fillStyle = s; g.fillRect(-r, -r, 2 * r, 2 * r)
    const d = 2 * Math.ceil(r); c.width = c.height = d; const x = c.getContext('2d')!, fine = Math.max(1, h / 900), bar = h / 125; x.translate(d / 2, d / 2); x.fillStyle = 'rgba(8,8,9,.94)'
    for (let q = 0; q < 4; q++) { if (q !== 3) { x.fillRect(r * 0.3, -bar / 2, r * 0.69, bar); x.beginPath(); x.moveTo(r * 0.3, -bar / 2); x.lineTo(r * 0.285, -fine / 2); x.lineTo(r * 0.285, fine / 2); x.lineTo(r * 0.3, bar / 2); x.fill() } x.fillRect(0, -fine / 2, r * (q === 3 ? 0.97 : 0.3), fine); x.rotate(Math.PI / 2) }
  }
  /** Paints tube and cross for this size ahead of time. In the moment he aims it stopped the picture for 70 ms. Reading a dot back makes the browser paint now and not when it is shown. */
  ready(w: number, h: number) { if (this.size === `${w} ${h}` || !w || !h) return; this.size = `${w} ${h}`; this.draw(w, h); for (const c of [this.tube, this.cross]) c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1) }
  /** on 0..1; x and y: how far the eye is off the middle, 1 shuts the picture; roll turns the cross. */
  show(on: number, w = 0, h = 0, x = 0, y = 0, roll = 0) {
    const see = on > 0.02; if (see !== this.on > 0.02) for (const c of [this.tube, this.cross]) c.style.display = see ? 'block' : 'none'; this.on = on; if (!see) return
    this.ready(w, h); const m = h * 0.25, cap = (v: number) => Math.max(-m, Math.min(m, v * h * 0.45))
    this.tube.style.transform = `translate(-50%,-50%) translate(${cap(x).toFixed(1)}px,${cap(y).toFixed(1)}px)`; this.cross.style.transform = `translate(-50%,-50%) rotate(${roll}rad)`; this.tube.style.opacity = this.cross.style.opacity = String(Math.min(1, on))
  }
  dispose() { this.tube.remove(); this.cross.remove() }
}
