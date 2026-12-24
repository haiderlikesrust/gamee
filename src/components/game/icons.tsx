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
export const ChatIcon = (p: P) => <Icon {...p}><path d="M5.5 4h9a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2H10L6.5 16.5v-3h-1a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM7 7.7h6M7 10.2h3.5" /></Icon>
export const MutedIcon = (p: P) => <Icon {...p}><path d="M3.5 8v4h2.8l3.7 3V5L6.3 8zM13.2 8l4 4m0-4-4 4" /></Icon>
export const ExpandIcon = (p: P) => <Icon {...p}><path d="M7.5 3.5h-4v4M12.5 3.5h4v4M7.5 16.5h-4v-4M12.5 16.5h4v-4" /></Icon>
export const ShrinkIcon = (p: P) => <Icon {...p}><path d="M3.5 7.5h4v-4M16.5 7.5h-4v-4M3.5 12.5h4v4M16.5 12.5h-4v4" /></Icon>
export const PlayIcon = (p: P) => <Icon {...p}><path d="M6.8 4.9v10.2l8.2-5.1z" fill="currentColor" /></Icon>
export const ShareIcon = (p: P) => <Icon {...p}><path d="M10 12V3.5M6.9 6.6 10 3.5l3.1 3.1M6.5 9h-1a2 2 0 0 0-2 2v3.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2h-1" /></Icon>
export const HomeScreenIcon = (p: P) => <Icon {...p}><path d="M7.5 3.5h5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM10 7.7v4.6M7.7 10h4.6" /></Icon>
export const CheckIcon = (p: P) => <Icon {...p}><path d="m5 10.5 3.3 3.3L15 7" /></Icon>
export const BackIcon = (p: P) => <Icon {...p}><path d="M12 4.5 6.5 10l5.5 5.5" /></Icon>
export const CopyIcon = (p: P) => <Icon {...p}><path d="M7.5 7.5v-2a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M5.5 7.5h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z" /></Icon>
export const SlidersIcon = (p: P) => <Icon {...p}><path d="M3.5 6.5h7m4 0h2M3.5 13.5h2m4 0h7M12.5 8.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.5 15.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" /></Icon>
export const PauseIcon = (p: P) => <Icon {...p}><path d="M7.3 5v10M12.7 5v10" strokeWidth="2.6" /></Icon>
export const SparkIcon = (p: P) => <Icon {...p}><path d="M9 3.8c.6 3.4 1.9 4.7 5.3 5.3-3.4.6-4.7 1.9-5.3 5.3-.6-3.4-1.9-4.7-5.3-5.3C7.1 8.5 8.4 7.2 9 3.8zM15 12.7c.2 1.2.7 1.7 1.9 1.9-1.2.2-1.7.7-1.9 1.9-.2-1.2-.7-1.7-1.9-1.9 1.2-.2 1.7-.7 1.9-1.9z" /></Icon>
export const TrophyIcon = (p: P) => <Icon {...p}><path d="M6.5 3.5h7v4.2a3.5 3.5 0 0 1-7 0zM6.5 5H4v1a2.7 2.7 0 0 0 2.7 2.7M13.5 5H16v1a2.7 2.7 0 0 1-2.7 2.7M10 11.2v2.6M7 16.5h6M8 16.5c0-1.6.8-2.7 2-2.7s2 1.1 2 2.7" /></Icon>
export const CalendarIcon = (p: P) => <Icon {...p}><path d="M5.5 4.8h9a2 2 0 0 1 2 2v7.4a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V6.8a2 2 0 0 1 2-2zM3.5 8.6h13M7 3v3M13 3v3" /></Icon>
export const WrenchIcon = (p: P) => <Icon {...p}><path d="m11.2 7.2 1.6-3.4a4 4 0 0 0-4.9 5.3l-4.1 4.1a1.6 1.6 0 0 0 0 2.2l.8.8a1.6 1.6 0 0 0 2.2 0l4.1-4.1a4 4 0 0 0 5.3-4.9l-3.4 1.6z" /></Icon>
export const FlameIcon = (p: P) => <Icon {...p}><path d="M10 17a5 5 0 0 0 5-5c0-3.6-3.4-4.6-3-9-3 1.3-4.2 3.9-3.9 6.2-.9-.4-1.5-1.2-1.6-2.2C5.5 8.3 5 10 5 12a5 5 0 0 0 5 5z" /></Icon>
export const LockIcon = (p: P) => <Icon {...p}><path d="M6 9h8a1.5 1.5 0 0 1 1.5 1.5v4A1.5 1.5 0 0 1 14 16H6a1.5 1.5 0 0 1-1.5-1.5v-4A1.5 1.5 0 0 1 6 9zM7 9V6.8a3 3 0 0 1 6 0V9" /></Icon>
export const SearchIcon = (p: P) => <Icon {...p}><path d="M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM13.2 13.2l3.3 3.3" /></Icon>
export const RightIcon = (p: P) => <Icon {...p}><path d="m8 5.5 4.5 4.5L8 14.5" /></Icon>
export const BagIcon = (p: P) => <Icon {...p}><path d="M5 7h10l.8 8a1.5 1.5 0 0 1-1.5 1.6H5.7A1.5 1.5 0 0 1 4.2 15zM7.3 9V6.2a2.7 2.7 0 0 1 5.4 0V9" /></Icon>
export const ChartIcon = (p: P) => <Icon {...p}><path d="m3.5 13.5 4-4.3 3 2.6 6-6.6M12.8 5.2h3.7v3.7" /></Icon>
export const PinIcon = (p: P) => <Icon {...p}><path d="M7.2 3.5h5.6M8 3.5v4.3L5.5 11v1h9v-1L12 7.8V3.5M10 12v4.5" /></Icon>
export const FlagIcon = (p: P) => <Icon {...p}><path d="M5.5 17V3.5M5.5 4.5c3-1.5 5.5 1.5 9 0v7c-3.5 1.5-6-1.5-9 0" /></Icon>
export const PicturesIcon = (p: P) => <Icon {...p}><path d="M4.5 3.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1zM12.5 3.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1zM4.5 11.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1zM12.5 11.5h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1z" /></Icon>
export const RowsIcon = (p: P) => <Icon {...p}><path d="M3.5 5.5h.01M7.5 5.5h9M3.5 10h.01M7.5 10h9M3.5 14.5h.01M7.5 14.5h9" /></Icon>
export const AgainIcon = (p: P) => <Icon {...p}><path d="M4.2 8.2A6.2 6.2 0 1 1 3.8 11M4 4.2v4h4" /></Icon>
export const DownIcon = (p: P) => <Icon {...p}><path d="m5.5 8 4.5 4.5L14.5 8" /></Icon>
export const PeopleIcon = (p: P) => <Icon {...p}><path d="M7.5 9.5a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zM2.5 16c.3-2.6 2.3-4.2 5-4.2s4.7 1.6 5 4.2M13 4.3a2.6 2.6 0 0 1 0 4.9M14.7 12.2c1.6.6 2.6 1.9 2.8 3.8" /></Icon>
