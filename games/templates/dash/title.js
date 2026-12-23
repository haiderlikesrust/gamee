import { THREE } from '@coinop/engine'
import { dress } from './body.js'
import { LAMP } from './colors.js'
import { DARK } from './looks-roof.js'
import { Mover } from './poses.js'

// The first picture: the courier waits at the start in the rain, beside a machine
// that sells for the coin: a click on it opens the shop. The run begins on the
// same spot, so the camera only has to glide behind him. The floor ahead on the
// left stays free for a card stand, see stand().

export function titleLooks(stock) {
  stock.model('vending', 1, (s) => {
    s.box([1.15, 1.95, 0.78], { at: [0, 1.02, 0], surface: 'painted', color: '#2c4a50', rough: 0.4, metal: 0.2, round: 0.05 }); s.box([1.1, 0.1, 0.7], { at: [0, 0.05, 0], color: DARK })
    s.box([0.76, 1.24, 0.04], { at: [0.14, 1.2, -0.385], color: '#0c1012', rough: 0.12 }); s.box([0.7, 1.2, 0.012], { at: [0.14, 1.2, -0.402], color: '#3a3226', glow: 0.05, rough: 0.2 })
    // Rows of fuses behind the glass, each with its own small lamp.
    for (let r = 0; r < 4; r++) { s.box([0.72, 0.025, 0.02], { at: [0.14, 0.72 + r * 0.3, -0.415], color: '#aab3b9', metal: 0.8, rough: 0.3 }); for (let c = 0; c < 6; c++) { const x = -0.14 + c * 0.112, y = 0.83 + r * 0.3, blue = r === 3; s.cylinder(0.028, 0.028, 0.12, { at: [x, y, -0.425], color: blue ? '#7fdcf5' : '#ffb45e', glow: blue ? 1 : 0.75, seg: 10 }); for (const k of [-1, 1]) s.cylinder(0.032, 0.032, 0.03, { at: [x, y + k * 0.072, -0.425], color: '#c9a25a', metal: 1, rough: 0.25, seg: 10 }) } }
    s.box([0.2, 0.34, 0.03], { at: [-0.41, 1.25, -0.4], color: '#16191b', rough: 0.4 }); s.box([0.15, 0.09, 0.012], { at: [-0.41, 1.36, -0.42], color: '#9fe8c8', glow: 1.4 }); for (let i = 0; i < 9; i++) s.box([0.035, 0.03, 0.012], { at: [-0.455 + (i % 3) * 0.045, 1.26 - Math.floor(i / 3) * 0.042, -0.42], color: '#c9ccca' })
    s.box([0.74, 0.2, 0.05], { at: [0.14, 0.38, -0.385], color: '#0c0e10' }); s.box([1.17, 0.045, 0.04], { at: [0, 1.72, -0.4], color: LAMP, glow: 1.6 }); s.box([0.02, 1.8, 0.02], { at: [-0.57, 1, -0.39], color: LAMP, glow: 1.4 })
    s.tube([[0.4, 0.5, 0.38], [0.4, 0.1, 0.5], [0.9, 0.03, 0.6], [1.6, 0.03, 0.5]], 0.025, { color: DARK })
  })
}

export function createTitle(ctx, stock, lights, chaser) {
  const { coin, scene, hud, camera, renderer } = ctx
  // The sign on the machine shows the coin of this game.
  const paper = document.createElement('canvas'); paper.width = 512; paper.height = 112
  const sign = new THREE.CanvasTexture(paper); sign.colorSpace = THREE.SRGBColorSpace
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.232), new THREE.MeshBasicMaterial({ map: sign, color: new THREE.Color(1.2, 1.2, 1.2) }))
  const draw = () => { const p = paper.getContext('2d'); p.fillStyle = '#1a1206'; p.fillRect(0, 0, 512, 112); p.fillStyle = LAMP; p.textAlign = 'center'; p.textBaseline = 'middle'; const word = coin.symbol; p.font = `700 ${word.length > 6 ? 62 : 80}px system-ui, sans-serif`; p.fillText(word, 256, 60); sign.needsUpdate = true }
  const at = { x: -4.75, z: 8.4, turn: -0.42 + Math.PI }
  plate.rotation.y = at.turn; plate.position.set(at.x - Math.sin(at.turn) * -0.41, 1.86, at.z - Math.cos(at.turn) * -0.41)

  // Between two runs the machine is the shop. It lights up under the mouse.
  const box = new THREE.Box3(new THREE.Vector3(at.x - 0.75, 0, at.z - 0.7), new THREE.Vector3(at.x + 0.75, 2.15, at.z + 0.7)), ray = new THREE.Raycaster(), mouse = new THREE.Vector2()
  let over = false, extra = null
  const area = new THREE.Box3()
  const hit = (e) => {
    if (hud.screen !== 'title' || e.target.closest?.('button, a, input, .cg-card')) return false
    const r = renderer.canvas.getBoundingClientRect()
    ray.setFromCamera(mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
    return ray.ray.intersectsBox(box) || (!!extra?.object.visible && ray.ray.intersectsBox(area.setFromObject(extra.object)))
  }
  const light = (on) => { if (on === over) return; over = on; hud.root.style.cursor = on ? 'pointer' : ''; plate.material.color.setScalar(on ? 2.4 : 1.2) }
  addEventListener('pointermove', (e) => light(e.pointerType === 'mouse' && hit(e)), { passive: true })
  addEventListener('click', (e) => { if (!hit(e)) return; light(false); ctx.audio.play('click'); hud.show('shop') })

  let who = null, mover = null, symbol = ''
  const pose = () => {
    who = dress(ctx); mover = new Mover(who); mover.go('stand')
    for (let i = 0; i < 30; i++) mover.update(0.05)
    who.object.position.set(0, 0, 0); who.object.rotation.set(0, 0.12, 0); scene.add(who.object)
  }
  pose()
  return {
    /** A card stand beside the start. A click on it opens the shop, where its pack is listed. s is what ctx.spot gave back. */
    stand(s) { extra = s },
    /** Where the stand is while the creator has it switched on, or null. */
    get standing() { return extra?.object.visible ? extra.position : null },
    /** Puts the set back after the course was laid again. */
    begin() {
      stock.take('vending', at.x, 0, at.z, at.turn + Math.PI); stock.take('halo', at.x + 0.25, 1.3, at.z - 0.35, 0, '#6b4a26').size(2.6)
      lights.lamp(at.x + 0.9, 1.5, at.z - 1, LAMP, 7); scene.add(plate); draw()
    },
    /** A run takes the body over. After it the title asks for it again. */
    release() { who = null; light(false) },
    update(dt) {
      // A jacket bought in the shop shows at once.
      if (who !== dress(ctx)) pose()
      if (coin.symbol !== symbol) { symbol = coin.symbol; draw() }
      mover.update(dt); chaser.hover(dt, 13, 8.5, 46, 3, 0, 34)
    },
  }
}
