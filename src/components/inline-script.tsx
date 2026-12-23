'use client'

/**
 * A script that runs while the browser reads the page, before anything is drawn. React never runs a script that it
 * draws itself and warns about it, so in the browser this is plain text. See node_modules/next/dist/docs, "Preventing Flash".
 */
export function InlineScript({ code }: { code: string }) {
  return <script type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: code }} />
}
