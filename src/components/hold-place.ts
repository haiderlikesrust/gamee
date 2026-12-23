/**
 * Back and forward go to the old place at once. When the page has to come from the server again, because a game was
 * opened in between, Next.js jumps to the top after that. The old place counts until somebody moves the page.
 */
export function holdPlace() {
  let place = 0
  const moves = ['pointerdown', 'touchstart', 'wheel', 'keydown', 'popstate']
  const stop = () => { clearTimeout(timer); removeEventListener('scroll', look); for (const m of moves) removeEventListener(m, stop) }
  const look = () => {
    if (scrollY > 0) place = scrollY
    else if (place > 0) { stop(); scrollTo({ top: place, behavior: 'instant' }) }
  }
  const timer = setTimeout(stop, 5000)
  addEventListener('scroll', look)
  for (const m of moves) addEventListener(m, stop, { passive: true })
}
