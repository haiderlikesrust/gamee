import * as THREE from 'three'
import type { Hud } from './hud'
import { clamp } from './math'

// Aiming marks drawn over the picture: brackets around the target, a ring where
// to shoot so a moving target is hit, a small ring where a slow gun points.

export type Mark = 'target' | 'lead' | 'gun'
const CSS = `.cg-aim{position:absolute;inset:0;pointer-events:none;overflow:hidden}.cg-aim>div{position:absolute;left:0;top:0;will-change:transform;opacity:0}
.cg-aim .lead{width:26px;height:26px;margin:-13px;border-radius:50%;border:3.5px solid var(--a);box-shadow:0 0 0 1.5px rgba(16,19,27,.45),inset 0 0 0 1.5px rgba(16,19,27,.45)}.cg-aim .lead::after{content:"";position:absolute;inset:7px;border-radius:50%;background:var(--a)}
.cg-aim .gun{width:14px;height:14px;margin:-7px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 1.5px rgba(16,19,27,.45)}
.cg-aim .target i{position:absolute;width:11px;height:11px;border:3px solid #ff6a5c;filter:drop-shadow(0 0 1.5px rgba(16,19,27,.7))}.cg-aim .target i:nth-child(1){left:0;top:0;border-right:0;border-bottom:0;border-top-left-radius:6px}.cg-aim .target i:nth-child(2){right:0;top:0;border-left:0;border-bottom:0;border-top-right-radius:6px}.cg-aim .target i:nth-child(3){left:0;bottom:0;border-right:0;border-top:0;border-bottom-left-radius:6px}.cg-aim .target i:nth-child(4){right:0;bottom:0;border-left:0;border-top:0;border-bottom-right-radius:6px}
.cg-aim .target b{position:absolute;left:0;right:0;bottom:-11px;height:5px;border-radius:3px;background:rgba(16,19,27,.45);overflow:hidden}.cg-aim .target b::after{content:"";position:absolute;inset:0;background:#ff6a5c;transform-origin:left;transform:scaleX(var(--k,1))}
.cg-aim .target span{position:absolute;left:50%;bottom:-31px;transform:translateX(-50%);font-size:12px;font-weight:700;color:#fff;text-shadow:0 1px 4px rgba(16,19,27,.9);white-space:nowrap}`
const V = new THREE.Vector3()

export class Reticle {
  private root = document.createElement('div'); private el: Record<Mark, HTMLElement>; private last = ''
  constructor(hud: Hud) {
    this.root.className = 'cg-aim'
    this.root.innerHTML = `<style>${CSS}</style><div class="target"><i></i><i></i><i></i><i></i><b></b><span></span></div><div class="lead"></div><div class="gun"></div>`
    const q = (s: string) => this.root.querySelector(s) as HTMLElement
    this.el = { target: q('.target'), lead: q('.lead'), gun: q('.gun') }
    const box = hud.root.querySelector('.cg-hud') ?? hud.root; box.insertBefore(this.root, box.firstChild)
  }
  /** Call every frame after the camera moved. at null hides the mark. radius is the size of the target in metres. */
  put(kind: Mark, at: THREE.Vector3 | null, cam: THREE.PerspectiveCamera, o: { radius?: number; label?: string; health?: number } = {}) {
    const el = this.el[kind]
    if (at) V.copy(at).project(cam)
    if (!at || V.z > 1 || Math.abs(V.x) > 1.05 || Math.abs(V.y) > 1.05) { el.style.opacity = '0'; return }
    el.style.opacity = '1'
    const x = ((V.x + 1) / 2) * innerWidth, y = ((1 - V.y) / 2) * innerHeight
    if (kind === 'target') {
      const s = clamp(((o.radius ?? 1) * innerHeight * 1.25) / (cam.position.distanceTo(at) * Math.tan((cam.fov * Math.PI) / 360)), 32, 170)
      el.style.width = el.style.height = `${Math.round(s)}px`; el.style.transform = `translate(${x - s / 2}px,${y - s / 2}px)`
      const key = `${o.label}|${Math.round((o.health ?? 1) * 40)}`
      if (key !== this.last) { this.last = key; el.querySelector('span')!.textContent = o.label ?? ''; (el.querySelector('b') as HTMLElement).style.setProperty('--k', String(clamp(o.health ?? 1))) }
    } else el.style.transform = `translate(${x}px,${y}px)`
  }
  dispose() { this.root.remove() }
}
