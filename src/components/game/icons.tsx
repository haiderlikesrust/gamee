import type { ReactNode } from 'react'

// One drawing style: 20 unit box, 1.75 stroke, round ends.
function Icon({ children, className = 'size-5' }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  )
}

type P = { className?: string }

export const SoundIcon = (p: P) => <Icon {...p}><path d="M3.5 8v4h2.8l3.7 3V5L6.3 8zM13 7.5a3.5 3.5 0 0 1 0 5M15.3 5.2a6.8 6.8 0 0 1 0 9.6" /></Icon>
export const MutedIcon = (p: P) => <Icon {...p}><path d="M3.5 8v4h2.8l3.7 3V5L6.3 8zM13.2 8l4 4m0-4-4 4" /></Icon>
export const ExpandIcon = (p: P) => <Icon {...p}><path d="M7.5 3.5h-4v4M12.5 3.5h4v4M7.5 16.5h-4v-4M12.5 16.5h4v-4" /></Icon>
export const ShrinkIcon = (p: P) => <Icon {...p}><path d="M3.5 7.5h4v-4M16.5 7.5h-4v-4M3.5 12.5h4v4M16.5 12.5h-4v4" /></Icon>
export const PlayIcon = (p: P) => <Icon {...p}><path d="M6.8 4.9v10.2l8.2-5.1z" fill="currentColor" /></Icon>
export const ShareIcon = (p: P) => <Icon {...p}><path d="M10 12V3.5M6.9 6.6 10 3.5l3.1 3.1M6.5 9h-1a2 2 0 0 0-2 2v3.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2h-1" /></Icon>
export const HomeScreenIcon = (p: P) => <Icon {...p}><path d="M7.5 3.5h5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM10 7.7v4.6M7.7 10h4.6" /></Icon>
export const CheckIcon = (p: P) => <Icon {...p}><path d="m5 10.5 3.3 3.3L15 7" /></Icon>
export const BackIcon = (p: P) => <Icon {...p}><path d="M12 4.5 6.5 10l5.5 5.5" /></Icon>
export const DownIcon = (p: P) => <Icon {...p}><path d="m5.5 8 4.5 4.5L14.5 8" /></Icon>
export const CopyIcon = (p: P) => <Icon {...p}><path d="M7.5 7.5v-2a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M5.5 7.5h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z" /></Icon>
export const SlidersIcon = (p: P) => <Icon {...p}><path d="M3.5 6.5h7m4 0h2M3.5 13.5h2m4 0h7M12.5 8.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.5 15.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" /></Icon>
