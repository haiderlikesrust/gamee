/** Class names put together. Here and not in ui.tsx, because that file belongs to the browser and a page made on the server cannot call into it. */
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')
