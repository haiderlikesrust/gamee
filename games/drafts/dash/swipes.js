// Swipes on phones, and drags with the mouse. A move starts while the finger is
// still travelling, after a few millimetres, not when it leaves the glass.
// The engine has no swipes: its touch stick would answer the same finger, so
// touches on the picture stop here.

/** Finger travel in CSS pixels that counts as a swipe. */
const TRAVEL = 18

export function createSwipes(ctx, playing) {
  const { input, renderer } = ctx, held = new Map()
  const go = (x, y) => input.botPress(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'jump')
  const mine = (e) => e.target === renderer.canvas && playing()

  addEventListener('pointerdown', (e) => {
    if (!mine(e)) return
    if (e.pointerType !== 'mouse') { e.stopPropagation(); e.preventDefault() }
    held.set(e.pointerId, { x: e.clientX, y: e.clientY, last: '' })
  }, { capture: true, passive: false })
  addEventListener('pointermove', (e) => {
    const f = held.get(e.pointerId)
    if (!f) return
    // Phones bundle several positions into one event. The first one that is far enough counts.
    const path = e.getCoalescedEvents?.() ?? []
    for (const q of path.length ? path : [e]) {
      const x = q.clientX - f.x, y = q.clientY - f.y, far = Math.max(Math.abs(x), Math.abs(y)), way = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'r' : 'l') : y > 0 ? 'd' : 'u'
      // The same direction again in one stroke needs a longer way, so one swipe never counts twice.
      if (far < (way === f.last ? TRAVEL * 5 : TRAVEL)) continue
      go(x, y); f.last = way; f.x = q.clientX; f.y = q.clientY
    }
    if (f.last) { f.x += (e.clientX - f.x) * 0.25; f.y += (e.clientY - f.y) * 0.25 }
  }, { capture: true, passive: true })
  const end = (e) => held.delete(e.pointerId)
  addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true)

  // The stick in the corner would only promise a control this game does not have.
  const stick = document.querySelector('.cg-stick')
  if (stick) stick.style.display = 'none'
}
