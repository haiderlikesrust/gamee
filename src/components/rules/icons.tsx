import type { ReactNode } from 'react'
import type { PotId } from '@/lib/types'

// The same drawing style as the icons of the game page: 20 unit box, 1.75 stroke, round ends.
function Icon({ children, className = 'size-5' }: { children: ReactNode; className?: string }) {
  return <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
}
type P = { className?: string }

const POTS: Record<PotId, ReactNode> = {
  prizes: <path d="M6.5 3.5h7v4.2a3.5 3.5 0 0 1-7 0zM6.5 5H4v1a2.7 2.7 0 0 0 2.7 2.7M13.5 5H16v1a2.7 2.7 0 0 1-2.7 2.7M10 11.2v2.6M7 16.5h6M8 16.5c0-1.6.8-2.7 2-2.7s2 1.1 2 2.7" />,
  events: <path d="M5.5 4.8h9a2 2 0 0 1 2 2v7.4a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V6.8a2 2 0 0 1 2-2zM3.5 8.6h13M7 3v3M13 3v3M10 10.6l.7 1.3 1.5.2-1.1 1 .3 1.5-1.4-.7" />,
  build: <path d="m11.2 7.2 1.6-3.4a4 4 0 0 0-4.9 5.3l-4.1 4.1a1.6 1.6 0 0 0 0 2.2l.8.8a1.6 1.6 0 0 0 2.2 0l4.1-4.1a4 4 0 0 0 5.3-4.9l-3.4 1.6z" />,
  burn: <path d="M10 17a5 5 0 0 0 5-5c0-3.6-3.4-4.6-3-9-3 1.3-4.2 3.9-3.9 6.2-.9-.4-1.5-1.2-1.6-2.2C5.5 8.3 5 10 5 12a5 5 0 0 0 5 5z" />,
}
export const PotIcon = ({ pot, className }: { pot: PotId; className?: string }) => <Icon className={className}>{POTS[pot]}</Icon>

export const PlusIcon = (p: P) => <Icon {...p}><path d="M10 4v12M4 10h12" /></Icon>
export const CloseIcon = (p: P) => <Icon {...p}><path d="m5 5 10 10M15 5 5 15" /></Icon>
export const TickIcon = (p: P) => <Icon {...p}><path d="m5 10.5 3.3 3.3L15 7" /></Icon>
export const CopyIcon = (p: P) => <Icon {...p}><path d="M7.5 7.5v-2a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M5.5 7.5h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z" /></Icon>
export const BinIcon = (p: P) => <Icon {...p}><path d="M3.8 5.8h12.4M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.3 5.8l.7 9.3a1.5 1.5 0 0 0 1.5 1.4h5a1.5 1.5 0 0 0 1.5-1.4l.7-9.3M8.5 9v4.3M11.5 9v4.3" /></Icon>
export const SearchIcon = (p: P) => <Icon {...p}><path d="M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM13 13l3.5 3.5" /></Icon>
export const WaitIcon = (p: P) => <Icon {...p}><path d="M10 16.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM10 6.5V10l2.3 1.5" /></Icon>
export const PenIcon = (p: P) => <Icon {...p}><path d="m12.5 4.5 3 3L7 16H4v-3zM10.8 6.2l3 3" /></Icon>
export const PeopleIcon = (p: P) => <Icon {...p}><path d="M7.5 9.5a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zM2.5 16c.3-2.6 2.3-4.2 5-4.2s4.7 1.6 5 4.2M13 4.3a2.6 2.6 0 0 1 0 4.9M14.7 12.2c1.6.6 2.6 1.9 2.8 3.8" /></Icon>
