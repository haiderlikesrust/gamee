import { BACKS, backOf, drawBack, RIVAL } from './backs.js'
import { CARDS, card } from './cards.js'
import { Engraver } from './engraver.js'
import { canvas, drawFace, texture } from './faces.js'
import { burningMaterial, paperMaterial } from './pieces.js'

// Prints cards once and keeps them. A face takes a few milliseconds, so warm() prints one per
// frame on the title screen and during the first seconds of a run instead of all at once.

export class Printer {
  constructor(ctx) {
    this.ctx = ctx; this.engraver = new Engraver(ctx); this.faces = new Map(); this.power = 1
    this.back = paperMaterial(texture(drawBack(BACKS[0])), 0.16); this.back.roughness = 0.5
    this.rivalBack = paperMaterial(texture(drawBack(RIVAL)), 0.16); this.rivalBack.roughness = 0.5
    this.look = '0false'
    this.burning = burningMaterial()
    this.blank = paperMaterial(texture(canvas(4, 4)))
    this.queue = CARDS.map((c) => c.id)
    // The first one takes longer, because the graphics card learns how to draw them.
    this.face(this.queue[0], true)
  }

  /** Front material of a card. mine shows the attack your creatures really have. */
  face(id, mine = false) {
    const power = mine ? this.power : 1, key = `${id}|${power}`
    let m = this.faces.get(key)
    if (!m) { const c = card(id); m = paperMaterial(texture(drawFace(c, this.engraver, c.spell ? 0 : Math.round(c.attack * power)))); this.faces.set(key, m) }
    return m
  }
  /** Your creatures' attack multiplier, from the shop. */
  setPower(power) { if (power === this.power) return; this.power = power; this.queue = CARDS.map((c) => c.id) }

  /** Backs of your cards: skin from the shop, gold from the top rank. */
  dress(skin, gold) {
    const look = `${skin}${gold}`
    if (look === this.look) return
    this.look = look
    const t = texture(drawBack(backOf(skin), gold)), old = this.back.map
    this.back.map = this.back.emissiveMap = t; this.back.metalness = gold ? 0.25 : 0
    old.dispose()
  }

  /** Backs of the cards of somebody else at the table. 0 is the back that all rivals have. */
  dressRival(skin) {
    if (skin === (this.rivalLook ?? 0)) return
    this.rivalLook = skin
    const old = this.rivalBack.map
    this.rivalBack.map = this.rivalBack.emissiveMap = texture(drawBack(skin ? backOf(skin) : RIVAL)); old.dispose()
  }

  /** Puts a card on fire. Returns the material to use and a function to set how far it has burnt. */
  burn(id, mine) { const f = this.face(id, mine); this.burning.map = this.burning.emissiveMap = f.map; this.burning.burn.value = 0; return this.burning }

  /** Prints the next card that is still missing. Call it in every update. Returns false when all are done. */
  warm(first = []) {
    // Once per picture on the screen, also when a slow machine does several updates for one.
    const shot = this.ctx.renderer.three.info.render.frame
    if (shot === this.shot) return true
    this.shot = shot
    for (const id of first) if (!this.faces.has(`${id}|${this.power}`)) { this.face(id, true); return true }
    while (this.queue.length) { const id = this.queue.shift(); if (this.faces.has(`${id}|${this.power}`)) continue; const m = this.face(id, true); this.ctx.renderer.three.initTexture(m.map); return true }
    return false
  }
}
