import { useEffect, type RefObject } from 'react'

const STOPS = 'button:not(:disabled), a[href], [role=slider]'

/**
 * Pressing "Remove" takes the pressed button away too, and then somebody without a mouse would start again
 * at the top of the page. Whatever is now in its place gets the focus, or the closest thing around it.
 */
export function useKeptFocus(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current
    if (!el) return
    /** What had the focus, and everything around it up to the root, each with its place in its parent. */
    let trail: { el: Element; parent: Element; at: number }[] = []
    const remember = (e: FocusEvent) => {
      trail = []
      for (let x = e.target as Element; x !== el && x.parentElement; x = x.parentElement) trail.push({ el: x, parent: x.parentElement, at: [...x.parentElement.children].indexOf(x) })
    }
    const watch = new MutationObserver(() => {
      if (document.activeElement !== document.body || !trail[0] || trail[0].el.isConnected) return
      const gone = trail.findLastIndex((x) => !x.el.isConnected)
      for (const { parent, at } of trail.slice(gone)) {
        const here = parent.children[Math.min(at, parent.children.length - 1)]
        const next = here?.matches(STOPS) ? here : here?.querySelector(STOPS) ?? parent.querySelector(STOPS)
        if (next) return (next as HTMLElement).focus({ preventScroll: true })
      }
    })
    el.addEventListener('focusin', remember)
    watch.observe(el, { childList: true, subtree: true })
    return () => { el.removeEventListener('focusin', remember); watch.disconnect() }
  }, [root])
}
