import { useId } from 'react'
import type { Settings } from '@/lib/types'

// A place in a game, drawn small: what light and weather do to it.

type Time = NonNullable<Settings['look']['time']>
type Weather = NonNullable<Settings['look']['weather']>

const LIGHT: Record<Time, { sky: [string, string]; far: string; near: string; ground: string; tree: string }> = {
  dawn: { sky: ['#e79a8f', '#fbe3c0'], far: '#b48ca0', near: '#7f6b8c', ground: '#5c5378', tree: '#443d61' },
  day: { sky: ['#6db4ea', '#dff1fb'], far: '#9ccbb0', near: '#6fae7f', ground: '#4c8f63', tree: '#2f6a49' },
  dusk: { sky: ['#47397c', '#f2906a'], far: '#7d5583', near: '#523f70', ground: '#392f58', tree: '#261f42' },
  night: { sky: ['#0f1533', '#33407a'], far: '#2a3565', near: '#1d2549', ground: '#141a37', tree: '#0b0f24' },
}

const RAIN = [[14, 10], [30, 24], [44, 6], [58, 20], [72, 9], [88, 25], [104, 12], [20, 42], [38, 50], [66, 40], [82, 52], [98, 44], [112, 36], [8, 62], [52, 64], [76, 68]] as const
const FLAKES = [[12, 12, 1.6], [28, 28, 2.1], [42, 10, 1.4], [56, 24, 1.8], [72, 14, 2.2], [90, 26, 1.5], [106, 11, 1.9], [18, 46, 2], [36, 54, 1.4], [62, 44, 1.7], [84, 50, 2.1], [104, 42, 1.5], [50, 66, 1.8], [94, 68, 1.6]] as const
const STARS = [[18, 12], [34, 22], [52, 9], [66, 20], [104, 28], [112, 12], [10, 30]] as const

export function Scene({ time = 'day', weather = 'clear', className }: { time?: Time; weather?: Weather; className?: string }) {
  const id = useId()
  const l = LIGHT[time]
  const wet = weather === 'rain' || weather === 'fog'
  return (
    <svg viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop stopColor={l.sky[0]} /><stop offset="1" stopColor={l.sky[1]} /></linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".62" /><stop offset="1" stopColor="#fff" stopOpacity=".12" /></linearGradient>
        <linearGradient id={`${id}e`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ff6a2b" stopOpacity="0" /><stop offset="1" stopColor="#ff6a2b" stopOpacity=".55" /></linearGradient>
      </defs>
      <rect width="120" height="80" fill={`url(#${id}s)`} />
      {time === 'night' && STARS.map(([x, y]) => <circle key={x} cx={x} cy={y} r=".9" fill="#fff" opacity=".85" />)}
      {time === 'night'
        ? <g><circle cx="86" cy="20" r="9" fill="#f3efdc" /><circle cx="90" cy="17.5" r="7.5" fill={l.sky[0]} opacity=".92" /></g>
        : <circle cx={time === 'dawn' ? 30 : 86} cy={{ dawn: 41, day: 20, dusk: 44 }[time]} r={time === 'day' ? 9 : 12} fill={{ dawn: '#fff0cd', day: '#fff6d2', dusk: '#ffc98c' }[time]} />}
      {wet && <rect width="120" height="80" fill={time === 'night' ? '#26304f' : '#8d9bab'} opacity=".42" />}
      <path d="M0 52 18 38l14 9 18-16 20 17 15-10 35 18v24H0z" fill={l.far} />
      <path d="M0 60c14-9 30-10 44-4s28 6 42-1 24-6 34-3v28H0z" fill={l.near} />
      <path d="M0 70c22-6 40-6 60-3s40 3 60-2v15H0z" fill={weather === 'snow' ? '#eef3f8' : l.ground} />
      {[[22, 66, 1], [32, 68, 0.75], [96, 65, 1.1]].map(([x, y, k]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${k})`} fill={l.tree}><path d="M0-19 6-8H-6zM0-13 7.5 0h-15zM-1 0h2v4h-2z" />{weather === 'snow' && <path d="M0-19 3-13.5-3-13.5zM0-13 3-8h-6z" fill="#fff" />}</g>
      ))}
      {weather === 'fog' && <><rect y="30" width="120" height="34" fill={`url(#${id}f)`} /><rect y="50" width="120" height="30" fill={`url(#${id}f)`} /></>}
      {weather === 'rain' && <g stroke="#e8f1fa" strokeWidth="1.3" strokeLinecap="round" opacity=".85">{RAIN.map(([x, y]) => <path key={`${x}-${y}`} d={`M${x} ${y}l-3 9`} />)}</g>}
      {weather === 'snow' && FLAKES.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#fff" />)}
      {weather === 'embers' && <><rect y="24" width="120" height="56" fill={`url(#${id}e)`} />{FLAKES.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y + 5} r={r * 0.8} fill={y % 4 ? '#ffb45a' : '#ff7a3c'} />)}</>}
    </svg>
  )
}
