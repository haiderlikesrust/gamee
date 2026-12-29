'use client'

import Image from 'next/image'
import { useState } from 'react'
import type { BuildPicture } from '@/lib/building'

/** Two pictures of the same game in one place, with a line between them that everybody can move: mouse, finger or arrow keys. */
export function Compare({ name, before, after, sizes }: { name: string; before: BuildPicture; after: BuildPicture; sizes: string }) {
  const [at, setAt] = useState(50)
  return (
    <div>
      <div className="relative aspect-video w-full select-none overflow-hidden rounded-card bg-sunken has-[input:focus-visible]:outline-[2.5px] has-[input:focus-visible]:outline-offset-4 has-[input:focus-visible]:outline-ink">
        <Image src={after.src} alt={`${name} after this build, version ${after.n}`} fill sizes={sizes} className="object-cover" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}>
          <Image src={before.src} alt={`${name} before this build, version ${before.n}`} fill sizes={sizes} className="object-cover" />
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-y-0 w-[3px] -translate-x-1/2 bg-white" style={{ left: `${at}%` }}>
          <span className="absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-black shadow-float">
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 6 3.5 10 7 14M13 6l3.5 4-3.5 4" /></svg>
          </span>
        </div>
        <input type="range" min={0} max={100} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label={`${name}: how much of the picture shows the version before`} aria-valuetext={`${at} percent before`}
          className="absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0" />
      </div>
      {/* Under the picture, because games show their numbers in its corners. */}
      <p aria-hidden className="num mt-2.5 flex justify-between px-1 text-[15px] text-ink-2"><span><span className="font-semibold text-ink">Before</span>, version {before.n}</span><span><span className="font-semibold text-ink">After</span>, version {after.n}</span></p>
    </div>
  )
}
