import { cx } from './ui'

const KEY = 'coinop:theme'

// Runs in <head> before the first paint, so there is never a flash. Until somebody
// uses the toggle it keeps following the system, including while the page is open.
export const themeScript = `(function(){var d=document.documentElement,m=matchMedia('(prefers-color-scheme: dark)');function a(){var t=null;try{t=localStorage.getItem('${KEY}')}catch(e){}d.dataset.theme=t==='light'||t==='dark'?t:m.matches?'dark':'light'}a();m.addEventListener('change',a);addEventListener('storage',a)})()`

export function ThemeToggle({ className, label }: { className?: string; label?: boolean }) {
  const flip = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // The choice still applies to this page. It just cannot be remembered.
    }
  }
  return (
    <button type="button" onClick={flip} aria-label={label ? undefined : 'Switch between light and dark'}
      className={cx('inline-flex h-11 items-center justify-center gap-3 rounded-full text-ink-2 transition hover:bg-sunken hover:text-ink dark:hover:bg-line/60', !label && 'w-11', className)}>
      {/* CSS picks the icon, so the server and the browser always agree. */}
      <svg viewBox="0 0 20 20" className="size-5 dark:hidden" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M16.5 11.6A6.8 6.8 0 0 1 8.4 3.5a6.8 6.8 0 1 0 8.1 8.1Z" />
      </svg>
      <svg viewBox="0 0 20 20" className="hidden size-5 dark:block" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
        <circle cx="10" cy="10" r="3.4" />
        <path d="M10 2.6v1.2M10 16.2v1.2M2.6 10h1.2M16.2 10h1.2M4.8 4.8l.8.8M14.4 14.4l.8.8M15.2 4.8l-.8.8M5.6 14.4l-.8.8" />
      </svg>
      {label && <><span className="dark:hidden">Dark mode</span><span className="hidden dark:inline">Light mode</span></>}
    </button>
  )
}
