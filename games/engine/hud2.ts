import { tape } from './tape'
import * as THREE from 'three'
import type { AudioEngine } from './audio'
import type { Tap } from './beat'
import type { Input } from './input'
import { clamp, toColor } from './math'


// Bigger display pieces: bars to pick from, hands of cards, cards to choose,
// talks, bags, fights, turns, teams and rhythm lanes. A game calls the pieces that
// stay on screen in every update. They compare with what is shown and only touch
// the page when something changed. The answer comes back from the same call.

export const svg = (d: string, size = 22, fill = false) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'}>${d}</svg>`
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const num = (n: number) => Math.round(n).toLocaleString('en-US')
export const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k` : num(n))
/** 61 becomes 1:01. */
export const mmss = (s: number) => { const n = Math.max(0, Math.ceil(s - 0.001)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` }
export const nth = (n: number) => { const t = n % 100, o = n % 10; return t > 10 && t < 14 ? 'th' : o === 1 ? 'st' : o === 2 ? 'nd' : o === 3 ? 'rd' : 'th' }

// ---- Icons --------------------------------------------------------------------

export const ICON = {
  heart: '<path d="M12 20.5S3.5 15.6 3.5 9.4A4.7 4.7 0 0 1 12 6.7a4.7 4.7 0 0 1 8.500 2.700C20.500 15.600 12 20.500 12 20.500Z"/>', shield: '<path d="M12 3.500 5 6v5.500c0 4.300 2.900 7.600 7 9 4.100-1.400 7-4.700 7-9V6Z"/>', bolt: '<path d="M13 3 5.500 13.500H12L11 21l7.500-10.500H12Z"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', back: '<path d="M14.500 5.500 8 12l6.500 6.500"/>',
  sound: '<path d="M4.500 9.500v5H8l4.500 4v-13L8 9.500Z"/><path d="M16 9a4.200 4.200 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11"/>', mute: '<path d="M4.500 9.500v5H8l4.500 4v-13L8 9.500Z"/><path d="m16.500 9.500 5 5m0-5-5 5"/>', gear: '<path d="M5 7h7m5 0h2M5 17h2m5 0h7"/><circle cx="14.500" cy="7" r="2.500"/><circle cx="9.500" cy="17" r="2.500"/>', pause: '<path d="M9 6v12M15 6v12"/>',
  blade: '<path d="M19.500 4.500 9 15M7 13l4 4M8.500 15.500l-4 4M19.500 4.500 15 5.500"/>', wind: '<path d="M4 9h10a2.500 2.500 0 1 0-2.500-2.500M4 13h14a2.500 2.500 0 1 1-2.500 2.500M4 17h7"/>', star: '<path d="m12 4 2.400 5 5.600.700-4.100 3.800 1 5.500-4.900-2.700L7.100 19l1-5.500L4 9.700 9.600 9Z"/>', gift: '<path d="M4.500 10h15v9.500h-15ZM4 7h16v3H4Zm8 0v12.500M12 7S7.500 6.500 8 4.500 12 7 12 7Zm0 0s4.500-.500 4-2.500S12 7 12 7Z"/>',
  coin: '<circle cx="12" cy="12" r="8.200"/><path d="M12 8.800v6.400"/>', key: '<circle cx="8" cy="15.500" r="3.900"/><path d="m11 12.500 8-8M15.700 7.800l3 3M12.800 10.700l1.900 1.900"/>', lock: '<rect x="5" y="10.500" width="14" height="9.500" rx="3"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>', talk: '<path d="M5.500 5h13A2 2 0 0 1 20.500 7v7.500a2 2 0 0 1-2 2H12L7.500 20v-3.500h-2a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/>',
  question: '<path d="M8.300 9.200a3.700 3.700 0 1 1 5.300 3.300c-1.100.600-1.600 1.300-1.600 2.500M12 18.800v.100"/>', alert: '<path d="M12 4.500v9.500M12 18.800v.100"/>', bow: '<path d="M7 4c7.500 1 12 5.500 13 13L7 4ZM4 20 14 10M4 20v-3.800M4 20h3.800"/>', bomb: '<circle cx="10.500" cy="14" r="6.300"/><path d="m15 9.500 1.800-1.800c1.200-1.700 2.700-1.700 3.700-.700M7.500 13.500a3 3 0 0 1 2-2.300"/>',
  fire: '<path d="M12.500 3c.500 4 5.500 5.500 5.500 11.200a6 6 0 0 1-12 0c0-2.700 1.500-3.700 2-5.200 1.200.600 1.800 1.500 1.900 2.600C12 9.800 13 6.500 12.500 3Z"/>', snow: '<path d="M12 3.500v17M4.600 7.800l14.800 8.400M19.400 7.800 4.600 16.200M9.600 4.800 12 6.800l2.400-2M9.600 19.200l2.400-2 2.400 2"/>', skull: '<path d="M12 4a7.500 7.500 0 0 0-7.500 7.500c0 2.500 1.200 4.300 3.200 5.400V20h8.600v-3.100c2-1.100 3.200-2.900 3.200-5.400A7.500 7.500 0 0 0 12 4ZM9.200 11.300v1M14.800 11.300v1M12 17.800V20"/>',
  clock: '<circle cx="12" cy="12" r="8.200"/><path d="M12 7.500V12l3 2"/>', flag: '<path d="M6 20.500V4M6 5h12l-2.700 4 2.700 4H6"/>', home: '<path d="M4 11.500 12 4.500l8 7M6.300 10v9.500h11.400V10M10.200 19.500v-5h3.600v5"/>', cart: '<path d="M3.500 5H6l2 10h9.500l2-7H6.700"/><circle cx="9.300" cy="19" r="1.200"/><circle cx="16.500" cy="19" r="1.200"/>', hammer: '<path d="m12.800 10.800-8 8a1.500 1.500 0 0 0 2.200 2.200l8-8M9.500 7.500l4-4c2-.500 3.500 0 5 1.500l2.500 2.500-3.500 3.500-1.500-1.300-2 2Z"/>',
  pickaxe: '<path d="M6 5.500C12 3.500 20.500 12 18.500 18 17.500 13.500 10.500 6.500 6 5.500ZM13 11l-8.500 8.500"/>', axe: '<path d="m12.700 8.300-8.200 11.200M11 6c2.500-3 8-1.500 9 5-2.500 1.700-5 1.700-6.500.200L11 9Z"/>', leaf: '<path d="M6.500 17.500C2.500 9.500 9 4.500 19.500 4.500 19.500 15 14.500 21 6.500 17.500ZM4.500 20 14 10.500"/>', sprout: '<path d="M12 20.500V12M12 12.500C12 8 9 6 4 6c0 4.700 3 7 8 6.500ZM12 15c0-4 3-6 8-6 0 4.500-3 6.500-8 6Z"/>',
  wheat: '<path d="M12 21V4.500M12 10c-2.600 0-4-1.600-4-4.200M12 10c2.600 0 4-1.600 4-4.200M12 15c-2.600 0-4-1.600-4-4.200M12 15c2.600 0 4-1.600 4-4.200M12 20c-2.600 0-4-1.600-4-4.200M12 20c2.600 0 4-1.600 4-4.200"/>', drop: '<path d="M12 3.500c3.700 4 6.300 7 6.300 10.600a6.300 6.300 0 0 1-12.600 0c0-3.600 2.600-6.600 6.300-10.600Z"/>', fish: '<path d="M3 12c3.500-5.500 10-6 13.800-1.500L21 7.500v9l-4.200-3C13 18 6.500 17.500 3 12ZM8 11.300v.100"/>',
  food: '<path d="M12 8.300c-2.200-1.800-7-1.200-7 4 0 5 4 7.700 7 7 3 .700 7-2 7-7 0-5.200-4.800-5.800-7-4ZM12 8.300C12 6 13 4.300 15 3.800"/>', egg: '<path d="M12 3.800c3.200 0 6.200 5 6.200 9.700a6.200 6.200 0 0 1-12.400 0c0-4.700 3-9.700 6.200-9.700Z"/>', milk: '<path d="M9 3.500h6M9.500 3.500V8L7 11.500V19a1.500 1.500 0 0 0 1.500 1.500h7A1.500 1.500 0 0 0 17 19v-7.500L14.500 8V3.500M7 14.500h10"/>', wood: '<circle cx="7.600" cy="15.800" r="4"/><circle cx="16.400" cy="15.800" r="4"/><circle cx="12" cy="8.200" r="4"/>',
  stone: '<path d="m4 16.500 2.500-7.200L12 6l5.700 3 2.300 7-3 3.500H7ZM6.500 9.300l5.300 3.500L17.700 9M11.800 12.800v6.700"/>', gem: '<path d="M7.500 5h9L20.500 10 12 20 3.500 10ZM3.500 10h17M9.300 10 12 20l2.700-10L12 5Z"/>', pin: '<path d="M12 21s-6.700-5.700-6.700-10.800a6.700 6.700 0 0 1 13.400 0C18.700 15.300 12 21 12 21Z"/><circle cx="12" cy="10.200" r="2.300"/>', box: '<path d="M4.500 8 12 4l7.500 4v8.500L12 20.500l-7.500-4ZM4.500 8l7.500 4 7.500-4M12 12v8.500"/>',
  ammo: '<path d="M4.500 19.500v-10C4.500 7 5.500 5.300 6.300 4.500 7 5.300 8 7 8 9.500v10ZM10.300 19.500v-10c0-2.500 1-4.200 1.700-5 .800.800 1.800 2.500 1.800 5v10ZM16 19.500v-10c0-2.500 1-4.200 1.800-5 .700.800 1.700 2.500 1.700 5v10Z"/>', target: '<circle cx="12" cy="12" r="7.700"/><circle cx="12" cy="12" r="2.500"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', eye: '<path d="M2.800 12c4.200-7.500 14.200-7.500 18.400 0-4.200 7.500-14.200 7.500-18.400 0Z"/><circle cx="12" cy="12" r="2.800"/>',
  boot: '<path d="M7 4h6.500v7.500l5 2.300c1.700.800 2.300 2 2.300 4v1.700H7ZM7 16h13.500"/>', magic: '<path d="m4.500 19.500 9-9M16.500 3.500l1 2.900 2.900 1-2.900 1-1 2.900-1-2.900-2.900-1 2.900-1ZM19 14.500v3.500M17.300 16.300h3.500M7.500 4.500V8M5.800 6.300h3.500"/>', potion: '<path d="M9.300 3.800h5.400M10.300 3.800V9L6 16.300A2.700 2.700 0 0 0 8.300 20.300h7.400a2.700 2.700 0 0 0 2.300-4L13.700 9V3.800M7.500 14.300h9"/>', scroll: '<path d="M7 4.500h9.500A1.500 1.500 0 0 1 18 6v10M7 4.500A2 2 0 0 0 5 6.500V8h4M7 4.500a2 2 0 0 1 2 2V17a2.500 2.500 0 0 0 5 0v-1h6.500v1a2.500 2.500 0 0 1-2.500 2.500h-6.500M12.300 8.500h2.700M12.300 12h2.700"/>',
  crown: '<path d="M4.800 17 3.500 7.500l5 4L12 5l3.500 6.500 5-4L19.200 17ZM5 20.500h14"/>', note: '<path d="M9 17.500V6.500l10-2.300v11"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.200" r="2.500"/>', ball: '<circle cx="12" cy="12" r="8.200"/><path d="m12 8.500 3.300 2.400-1.300 3.900h-4l-1.300-3.900ZM12 3.800v4.700M15.300 10.900l4.400-1.400M14 14.800l2.700 3.700M10 14.800l-2.700 3.700M8.700 10.900 4.300 9.500"/>', car: '<path d="M5.500 17H3.800v-4.500l2-1.200L7.700 7h8l2.800 4.300 1.900 1.200V17h-1.600M9.400 17h5.400M6 11.300h12.300"/><circle cx="7.500" cy="17" r="1.900"/><circle cx="16.800" cy="17" r="1.900"/>',
  tank: '<path d="M4.500 13.500h15a3 3 0 0 1 0 6h-15a3 3 0 0 1 0-6ZM7 13.500V9.500h7.500v4M14.500 11h7M7.500 16.500h9"/>', plane: '<path d="M12 3c1.200 1 1.500 2.500 1.500 5.500l7 4.500v2l-7-2v4l2.500 2v1.500L12 19.500l-4 1V19l2.500-2v-4l-7 2v-2l7-4.500C10.500 5.500 10.800 4 12 3Z"/>', rocket: '<path d="M12 3c3.500 2.500 4.500 6.500 4 12H8c-.500-5.500.500-9.500 4-12ZM8.200 11 5 14.500V18l3-3M15.800 11l3.200 3.500V18l-3-3M12 18v3"/><circle cx="12" cy="9.500" r="1.500"/>', tower: '<path d="M6.500 20.500 7.800 10h8.400l1.300 10.500ZM6 10V4.500h2.800v2h1.800v-2h2.800v2h1.800v-2H18V10Z"/>',
  wall: '<path d="M4 5.500h16v13H4ZM4 9.800h16M4 14.200h16M9.500 5.500v4.300M14.500 9.800v4.400M9.500 14.200v4.300"/>', trap: '<path d="M4 18h16M5 18l2.300-9L9.700 18M9.700 18 12 7l2.300 11M14.300 18l2.400-9L19 18"/>', turret: '<path d="M8 13.500h8l2 6.500H6ZM12 13.500V11M7 5.500h7v5.500H7ZM14 7h6.500v2.500H14"/>', book: '<path d="M12 6.500C9.500 4.700 6.500 4.500 3.800 5.300v13c2.700-.800 5.700-.600 8.200 1.200 2.500-1.800 5.500-2 8.200-1.200v-13c-2.700-.800-5.700-.600-8.200 1.200ZM12 6.500v13"/>', moon: '<path d="M19.500 14.500A8.200 8.200 0 1 1 9.500 4.500a6.500 6.500 0 0 0 10 10Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.800V5M12 19v2.200M2.800 12H5M19 12h2.200M5.500 5.500 7 7M17 17l1.500 1.500M18.500 5.500 17 7M7 17l-1.500 1.500"/>', battery: '<path d="M4.500 7.500h12A1.500 1.500 0 0 1 18 9v6a1.500 1.500 0 0 1-1.500 1.500h-12A1.500 1.500 0 0 1 3 15V9a1.500 1.500 0 0 1 1.500-1.500ZM21 10.500v3M7 10.800v2.400M10.500 10.800v2.400"/>', light: '<path d="M4 9.500h6l4.500-3v11l-4.500-3H4ZM18 8.500l2.500-1.500M18.500 12h3M18 15.500l2.500 1.500"/>', door: '<path d="M6 20.500V5a1.500 1.500 0 0 1 1.500-1.500h9A1.500 1.500 0 0 1 18 5v15.500M3.500 20.500h17M14.500 12v.500"/>',
  up: '<path d="M12 19.500V5M5.500 11.500 12 5l6.500 6.500"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12.500 4.700 4.700L19.500 7"/>', refresh: '<path d="M19.500 12a7.500 7.500 0 1 1-2.200-5.300L19.500 9M19.500 4.500V9H15"/>', person: '<circle cx="12" cy="8" r="3.800"/><path d="M5 20c0-4 3-6.300 7-6.300s7 2.300 7 6.300"/>', team: '<circle cx="9" cy="8.500" r="3.300"/><path d="M3 19c0-3.500 2.500-5.500 6-5.500s6 2 6 5.500M15.500 5.500a3.300 3.300 0 0 1 0 6M17.500 14c2.200.700 3.500 2.400 3.500 5"/>',
  card: '<rect x="8.500" y="4.500" width="10.500" height="14" rx="2.200"/><path d="M8.500 7.500 5.300 8.400a1.800 1.800 0 0 0-1.200 2.200l2.300 8.200a1.800 1.800 0 0 0 2.200 1.200l1-.300"/>', trophy: '<path d="M7.500 4h9v6a4.500 4.500 0 0 1-9 0ZM7.500 6H4c0 3 1 5 4 5.300M16.500 6H20c0 3-1 5-4 5.300M12 14.500v3M8 20.500c0-2 1.500-3 4-3s4 1 4 3Z"/>', bag: '<path d="M6 8.500h12l1.500 10a1.800 1.800 0 0 1-1.800 2H6.300a1.800 1.800 0 0 1-1.800-2ZM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>', paw: '<path d="M12 12.500c-2.700 0-5.200 2.300-5.200 4.800 0 2.700 2.700 2.200 5.200 2.200s5.200.500 5.200-2.200c0-2.500-2.500-4.800-5.200-4.800Z"/><circle cx="4.800" cy="11" r="1.200"/><circle cx="9.200" cy="6.300" r="1.400"/><circle cx="14.800" cy="6.300" r="1.400"/><circle cx="19.200" cy="11" r="1.200"/>',
} as const
export type IconName = keyof typeof ICON
const ALIAS: Record<string, IconName> = { sword: 'blade', melee: 'blade', attack: 'blade', health: 'heart', life: 'heart', heal: 'heart', speed: 'wind', dash: 'wind', damage: 'bolt', power: 'bolt', energy: 'bolt', lightning: 'bolt', armor: 'shield', armour: 'shield', block: 'shield', money: 'coin', cash: 'coin', gold: 'coin', cost: 'coin', water: 'drop', ice: 'snow', freeze: 'snow', frost: 'snow', flame: 'fire', rock: 'stone', ore: 'stone', tree: 'leaf', plant: 'sprout', seed: 'sprout', crop: 'wheat', apple: 'food', hunger: 'food', meat: 'food', user: 'person', enemy: 'skull', chat: 'talk', npc: 'talk', shop: 'cart', store: 'cart', house: 'home', base: 'home', time: 'clock', timer: 'clock', music: 'note', gun: 'ammo', arrow: 'bow', archer: 'bow', aim: 'target', crosshair: 'target', run: 'boot', jump: 'boot', spell: 'magic', wand: 'magic', king: 'crown', cannon: 'turret', spikes: 'trap', brick: 'wall', build: 'hammer', tool: 'hammer', dig: 'pickaxe', mine: 'pickaxe', chop: 'axe', night: 'moon', day: 'sun', flashlight: 'light', torch: 'light', lamp: 'light', upgrade: 'up', add: 'plus', done: 'check', reload: 'refresh', people: 'team', crate: 'box', chest: 'box', inventory: 'bag', animal: 'paw', win: 'trophy', diamond: 'gem', map: 'pin' }
/** An icon by name, a picture from assets/ or /game-assets/, a picture the game drew itself (canvas.toDataURL()), or one or two letters. */
export function icon(name: string, size = 26, fill = false): string {
  const d = (ICON as Record<string, string>)[name] ?? ICON[ALIAS[name]!]
  if (d) return svg(d, size, fill)
  if (/^(assets|\/game-assets)\/[\w./-]+$/.test(name) || /^data:image\/(png|webp|jpeg);base64,[\w+/=]+$/.test(name)) return `<img src="${esc(name)}" width="${Math.round(size * 1.5)}" height="${Math.round(size * 1.5)}" alt="" draggable="false">`
  if ([...name].length <= 2) return `<b style="font-size:${Math.round(size * 0.8)}px">${esc(name)}</b>`
  throw new Error(`Unknown icon "${name.slice(0, 60)}". Use a picture in assets/ or one of: ${Object.keys(ICON).join(', ')}`)
}
const told = new Set<string>()
/** A sum that went wrong shows as 0 and is reported once, instead of NaN on the screen. */
export const real = (v: number, what: string) => { if (typeof v === 'number' && !Number.isNaN(v)) return v; if (!told.has(what)) { told.add(what); console.error(`${what} got ${String(v)} instead of a number`) } return 0 }
/** Dark or white, whichever reads better on a colour. */
export const inkOn = (color: string) => { const c = toColor(color); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.22 ? '#1d1a14' : '#ffffff' }
const paint = (e: HTMLElement, color: string | undefined) => { if (color) { e.style.setProperty('--c', color); e.style.setProperty('--ci', inkOn(color)) } else { e.style.removeProperty('--c'); e.style.removeProperty('--ci') } }
const tint = (color: string | undefined) => (color ? ` style="--c:${esc(color)};--ci:${inkOn(color)}"` : '')

// ---- What games pass in ---------------------------------------------------------

export interface BarItem { id: string; name: string; icon?: string; cost?: number; count?: number; disabled?: boolean; /** Letter or digit. Default: 1 to 9 in order. */ key?: string; /** 1 just used, 0 ready again. */ cool?: number; color?: string }
export interface BarOptions { /** What the player can spend. Dearer items turn grey. */ money?: number; /** Every press counts once, for skills. Without it one item stays selected, for building. */ tap?: boolean; /** One item is always selected, for tools. */ keep?: boolean; /** The mouse wheel changes the selection. */ wheel?: boolean; /** Hears every press on an item. on is false when the press let it go. With this a gamepad can press the lit item too, with up on the cross. */ onPress?: (id: string, on: boolean) => void }
export interface HandCard { name: string; text?: string; icon?: string; cost?: number; color?: string; disabled?: boolean; /** For creatures: shown in the lower corners. They may change while the card is in the hand. */ attack?: number; health?: number }
export interface Played<T> { card: T; i: number; /** Where it was let go, in pixels. The middle of the screen when it was not dragged. */ x: number; y: number; dragged: boolean }
export interface ChooseCard { name: string; text?: string; icon?: string; tag?: string; color?: string; cost?: number; disabled?: boolean }
export interface ChooseOptions<T extends ChooseCard> { title: string; sub?: string; /** One to four. */ cards: readonly T[]; onPick: (card: T, i: number) => void; /** Adds a button to take nothing. */ skip?: string; onSkip?: () => void }
export type Line = string | { who?: string; text: string; icon?: string; color?: string }
export interface DialogOptions { /** Speaker of every line that names none. */ who?: string; icon?: string; color?: string; /** Buttons after the last line. */ choices?: readonly string[]; onPick?: (i: number, choice: string) => void; /** After the last line when there are no choices. */ onEnd?: () => void }
export interface BagItem { name: string; icon?: string; count?: number; text?: string; color?: string; /** Worn or in use. */ on?: boolean }
export interface BagOptions<T extends BagItem> { title?: string; /** Your own array, null for an empty place. Moving items changes it. */ slots: (T | null)[]; cols?: number; /** Buttons for the selected item. */ actions?: readonly string[] | ((item: T, i: number) => readonly string[]); onAction?: (action: string, item: T, i: number) => void; onClose?: () => void; /** A line under the title, for example the weight. */ note?: () => string }
export interface Side { name: string; /** 0 to 1. */ health: number; power?: number; /** Rounds won. */ wins?: number; color?: string }
export interface Team { name: string; score: number | string; color?: string; /** The player's own. */ me?: boolean }
export interface TurnOptions { n?: number; label?: string; /** Actions left and of how many. */ points?: number; max?: number; /** Text of the button. Default "End turn". */ button?: string; /** False while others move. */ mine?: boolean }
export interface LaneOptions { /** KeyboardEvent.code per lane. */ keys?: readonly string[]; colors?: readonly string[]; /** Where each lane ends in the world. The buttons then stand below those points. */ at?: readonly THREE.Vector3[] }
export type Goal = string | { text: string; done?: boolean; count?: number; of?: number }

/** What the engine lets the display do. */
export interface HudActions { play(): void; resume(): void; end(): void }
export type Screen = 'title' | 'pause' | 'over' | 'shop' | 'controls' | 'settings' | 'error' | null

interface Slot { el: HTMLButtonElement; id: string; name: string; icon: string | undefined; color: string | undefined; key: string; action: string; cost: number | undefined; count: number | undefined; off: boolean; on: boolean; cool: number }
interface Held { el: HTMLElement; card: HandCard; name: string; text: string | undefined; icon: string | undefined; cost: number | undefined; off: boolean; x: number; up: boolean; stats: string }
/** A card of your own that stops the game, for hud.open. draw fills it, a click on something with data-m="x" calls press('x'), auto answers for the playtest. */
export interface Modal { kind: 'choose' | 'dialog' | 'bag'; draw(e: HTMLElement): void; press(data: string): void; key?(code: string): boolean; frame?(dt: number): void; /** Undefined when it cannot be left without an answer. */ leave?: () => void; auto(first?: boolean): void }
const V = new THREE.Vector3()
const LANES: Record<number, { keys: string[]; pad: number[] }> = {
  1: { keys: ['Space'], pad: [0] }, 2: { keys: ['KeyF', 'KeyJ'], pad: [14, 1] }, 3: { keys: ['KeyF', 'Space', 'KeyJ'], pad: [14, 0, 1] }, 4: { keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'], pad: [14, 15, 2, 1] }, 5: { keys: ['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK'], pad: [14, 15, 0, 2, 1] }, 6: { keys: ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'], pad: [14, 13, 15, 2, 0, 1] },
}
const LANE_COLORS = ['#ff6f91', '#ffc94a', '#4fd1b5', '#5aa9ff', '#b388ff', '#ff9a4d']
const keyName = (code: string) => code.replace(/^(Key|Digit|Arrow)/, '')

export abstract class Pieces {
  readonly root: HTMLDivElement = document.createElement('div')
  screen: Screen = null
  /** Markers and pieces stand still while the game is paused. */
  paused_ = false
  pauseTap: (() => void) | null = null
  /** The card the player is dragging, to show where it would go. ready turns true once letting go plays it. */
  held: { card: HandCard; i: number; x: number; y: number; ready: boolean } | null = null
  protected el: Record<string, HTMLElement> = {}
  protected cache = new Map<string, unknown>()
  protected input!: Input; protected audio!: AudioEngine
  protected modal: Modal | null = null
  /** True while something that stops the game is open: a choice, a talk, a bag. */
  get asking() { return this.modal !== null }
  /** Set while the engine is paused for a choice, so the pause menu stays away. */
  protected quiet = false
  private queue: Modal[] = []; private later: (() => void)[] = []; private leaving = false; protected age = 0
  private slots_: Slot[] = []; private chosen = ''; private wish = ''; private force = ''; private hover = ''
  private cards_: Held[] = []; private up = -1; private playAt: { i: number; x: number; y: number; dragged: boolean } | null = null; private grab: { id: number; i: number; x: number; y: number; moved: boolean } | null = null; private fan = ''
  private ended = false; private bound = new Set<string>()
  private laneN = 0; private laneKeys: readonly string[] = []; private laneEls: HTMLElement[] = []; private laneAt: readonly THREE.Vector3[] | undefined; private laneOn: boolean[] = []; private taps: Tap[] = []; private said: Tap[] = []
  private count: { left: number; shown: number; hold: boolean; go: string; onGo?: () => void } | null = null
  private walking = false; protected tidyT = 0
  private ticked = new Set<string>(); private scores = new Map<string, number | string>()
  private padWas = 0; private padT = 0; private at: HTMLElement | null = null
  private bot = TESTER && /[?&]bot=1/.test(location.search)

  constructor(protected act: HudActions) {}

  protected once(key: string, v: unknown, fn: () => void) { if (this.cache.get(key) === v) return; this.cache.set(key, v); fn() }

  /** Adds the pieces to the page. Called once by Hud. */
  protected build() {
    const add = (parent: string, name: string, cls: string, html = '') => { const e = document.createElement('div'); e.className = cls; e.hidden = true; e.innerHTML = html; (this.root.querySelector(parent) as HTMLElement).appendChild(e); this.el[name] = e; return e }
    const hud = '.cg-hud'
    add(hud, 'lanes', 'cg-lanes'); add(hud, 'tims', 'cg-tims').hidden = false; add(hud, 'countEl', 'cg-count num')
    const bc = add(hud, 'bc', 'cg-bc'); bc.hidden = false
    add('.cg-br', 'turn', 'cg-turn', `<div class="cg-panel"><small></small><div class="cg-pips"></div></div><button type="button" tabindex="-1" data-turn><span></span><kbd>T</kbd></button>`)
    add('.cg-bc', 'barName', 'cg-barname'); add('.cg-bc', 'bar', 'cg-picks'); add('.cg-bc', 'hand', 'cg-hand')
    add('.cg-tl', 'goals', 'cg-panel cg-goals'); add('.cg-bl', 'mets', 'cg-panel cg-mets'); add('.cg-br', 'place', 'cg-place num', '<b></b><sup></sup><span></span>')
    const side = '<div class="cg-side"><div><b></b><span class="cg-pips"></span></div><div class="cg-bar cg-hpb"><u></u><i></i></div><div class="cg-bar cg-pow"><i></i></div></div>'
    add('.cg-tc', 'versus', 'cg-versus', side + '<div class="cg-panel num cg-vt"></div>' + side); this.root.querySelector('.cg-tc')!.prepend(this.el.versus!)
    add('.cg-tc', 'teams', 'cg-panel cg-teams'); add('.cg-tr', 'ranks', 'cg-panel cg-ranks')
    const m = (this.el.modal = document.createElement('div')); m.className = 'cg-screen cg-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); this.root.querySelector('.cg-screen')!.after(m)

    this.el.bar!.addEventListener('scroll', () => this.barEnds(), { passive: true })
    m.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('[data-m]') as HTMLElement | null; if (b && this.age > 0.3) this.modal?.press(b.dataset.m!) })
    this.el.hud!.addEventListener('pointerdown', (e) => this.down(e))
    bc.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') this.hover = ((e.target as HTMLElement).closest('[data-bar]') as HTMLElement | null)?.dataset.bar ?? '' })
    bc.addEventListener('pointerleave', () => { this.hover = '' })
    // Screen readers press without a pointer.
    this.el.hud!.addEventListener('click', (e) => { if (e.detail !== 0) return; const t = e.target as HTMLElement, b = t.closest('[data-bar]') as HTMLElement | null; if (b) this.wish = b.dataset.bar!; else if (t.closest('[data-turn]')) this.ended = true })
    addEventListener('pointermove', (e) => this.drag(e)); addEventListener('pointerup', (e) => this.drop(e, false)); addEventListener('pointercancel', (e) => this.drop(e, true))
    addEventListener('resize', () => { this.fan = ''; this.tidyT = 0 })
    const lane = (e: PointerEvent, on: boolean) => { const b = (e.target as HTMLElement).closest('[data-lane]') as HTMLElement | null; if (!b) return; e.preventDefault(); if (on) b.setPointerCapture(e.pointerId); this.tap(Number(b.dataset.lane), on, e.timeStamp / 1000) }
    const L = this.el.lanes!; L.addEventListener('pointerdown', (e) => lane(e, true)); L.addEventListener('pointerup', (e) => lane(e, false)); L.addEventListener('pointercancel', (e) => lane(e, false))
    // The time of the event itself, not of the next update, so timing is judged fairly.
    const key = (e: KeyboardEvent) => { if (!this.laneN || e.repeat || !this.input?.enabled) return; const i = this.laneKeys.indexOf(e.code); if (i < 0) return; e.preventDefault(); this.tap(i, e.type === 'keydown', e.timeStamp / 1000) }
    addEventListener('keydown', key); addEventListener('keyup', key)
    addEventListener('blur', () => { for (let i = 0; i < this.laneN; i++) if (this.laneOn[i]) this.tap(i, false, performance.now() / 1000) })
  }
  private bind(action: string, keys: string[], pad?: number[]) { if (this.bound.has(action)) return; this.bound.add(action); this.input.bind(action, { keys, pad }) }

  // ---- Bar ------------------------------------------------------------------

  /** Bar of things to build, tools or skills. Call it every update. Returns the selected item, or with tap the one pressed just now. */
  bar<T extends BarItem>(items: readonly T[] | null, o: BarOptions = {}): T | null {
    const e = this.el.bar!, list = this.slots_
    if (!items?.length) { if (!e.hidden) { e.hidden = this.el.barName!.hidden = true; this.chosen = this.wish = this.force = ''; this.tidyT = 0 } return null }
    if (e.hidden) { e.hidden = false; this.tidyT = 0; this.bind('barUse', [], [12]); this.bind('barNext', [], [5]); this.bind('barPrev', [], [4]); this.bind('barTurn', [], [2]) }
    const hand = !this.el.hand!.hidden, input = this.input, free = !this.count?.hold
    let want = this.wish, sure = false
    if (this.force) { want = this.force; sure = true }
    this.wish = this.force = ''
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!, s = list[i] ?? this.slot(i), key = it.key ?? (i < 9 && !hand ? String(i + 1) : ''), off = !!it.disabled || (o.money !== undefined && (it.cost ?? 0) > o.money), cool = Math.ceil(clamp(it.cool ?? 0) * 60)
      if (s.el.hidden) s.el.hidden = false
      if (s.id !== it.id || s.name !== it.name || s.icon !== it.icon || s.color !== it.color || s.key !== key) {
        s.id = it.id; s.name = it.name; s.icon = it.icon; s.color = it.color; s.key = key; s.cost = s.count = undefined; s.action = key ? `pick${key}` : ''
        if (key) this.bind(s.action, [/^\d$/.test(key) ? `Digit${key}` : key.length === 1 ? `Key${key.toUpperCase()}` : key])
        s.el.dataset.bar = it.id; s.el.setAttribute('aria-label', it.name); paint(s.el, it.color)
        s.el.innerHTML = `<i>${it.icon ? icon(it.icon) : esc(it.name.slice(0, 2))}</i><s></s><em class="num"></em><kbd>${esc(key)}</kbd><small class="num"></small>`; s.el.querySelector('kbd')!.hidden = !key
      }
      if (s.cost !== it.cost || s.count !== it.count) { s.cost = it.cost; s.count = it.count; const c = s.el.querySelector('em')!, p = s.el.querySelector('small')!; c.textContent = it.count === undefined ? '' : short(it.count); p.textContent = it.cost === undefined ? '' : short(it.cost); s.el.classList.toggle('paid', it.cost !== undefined) }
      if (s.cool !== cool) { s.cool = cool; s.el.style.setProperty('--k', String(cool / 60)) }
      if (s.off !== off) { s.off = off; s.el.classList.toggle('off', off); s.el.setAttribute('aria-disabled', String(off)) }
      if (s.action && free && input.pressed(s.action)) want = it.id
    }
    for (let i = items.length; i < list.length; i++) if (!list[i]!.el.hidden) { list[i]!.el.hidden = true; list[i]!.id = '' }
    const n = items.length, now = () => { for (let i = 0; i < n; i++) if (list[i]!.id === this.chosen) return i; return -1 }
    if (free) {
      const pad = input.device === 'pad', d = (o.wheel && input.pressed('next')) || (pad && input.pressed(this.walking ? 'barNext' : 'barTurn')) ? 1 : (o.wheel && input.pressed('prev')) || (pad && this.walking && input.pressed('barPrev')) ? -1 : 0
      if (d) { let i = now(); for (let k = 0; k < n; k++) { i = i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n; if (!list[i]!.off) { this.chosen = list[i]!.id; this.audio.play('click', { volume: 0.5 }); break } } }
      if ((o.tap || o.onPress) && pad && input.pressed('barUse') && this.chosen) want = this.chosen
    }
    let got: T | null = null
    if (want) {
      let i = -1; for (let k = 0; k < n; k++) if (list[k]!.id === want) i = k
      if (i < 0) { /* gone since it was pressed */ }
      else if (list[i]!.off || (o.tap && list[i]!.cool > 0)) { this.audio.play('deny', { volume: 0.6 }); this.nudge(list[i]!.el) }
      else if (o.tap) { got = items[i]!; this.pop(list[i]!.el); o.onPress?.(want, true) }
      else { this.chosen = want === this.chosen && !o.keep && !sure ? '' : want; this.audio.play('click', { volume: 0.6 }); o.onPress?.(want, this.chosen !== '') }
    }
    if (!o.tap) {
      let i = now()
      if (i < 0 || (list[i]!.off && !o.keep)) { this.chosen = ''; i = -1 }
      if (i < 0 && o.keep) for (let k = 0; k < n; k++) if (!list[k]!.off) { this.chosen = list[k]!.id; i = k; break }
      if (i >= 0) got = items[i]!
    }
    let label = ''
    for (let i = 0; i < n; i++) { const s = list[i]!, on = s.id === this.chosen && (!o.tap || input.device === 'pad'); if (s.on !== on) { s.on = on; s.el.classList.toggle('on', on) } if (s.id === this.hover || (on && !label)) label = s.name }
    this.once('barName', label, () => { const b = this.el.barName!; b.hidden = !label; b.textContent = label })
    return got
  }
  /** Selects or presses an item of the bar as if the player did. Pass null to let go. For bots and tutorials. */
  select(id: string | null) { if (id === null) this.chosen = ''; else this.force = id }
  private slot(i: number): Slot { const el = document.createElement('button'); el.type = 'button'; el.tabIndex = -1; el.className = 'cg-pick'; this.el.bar!.appendChild(el); return (this.slots_[i] = { el, id: '', name: '', icon: undefined, color: undefined, key: '', action: '', cost: undefined, count: undefined, off: false, on: false, cool: 0 }) }
  private nudge(e: HTMLElement) { e.classList.remove('no'); void e.offsetWidth; e.classList.add('no') }
  private pop(e: HTMLElement) { e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop') }

  // ---- Hand of cards ----------------------------------------------------------

  /** Fan of up to ten cards at the bottom. Call it every update. Returns the card played just now. Take it out of your list yourself. */
  hand<T extends HandCard>(cards: readonly T[] | null, o: { /** Dearer cards turn grey. */ energy?: number; /** The player may look but not play. */ locked?: boolean } = {}): Played<T> | null {
    const e = this.el.hand!, list = this.cards_
    if (!cards) { if (!e.hidden) { e.hidden = true; this.up = -1; this.held = this.grab = this.playAt = null; for (const c of list) c.el.remove(); list.length = 0; this.fan = ''; this.tidyT = 0 } return null }
    if (e.hidden) { e.hidden = false; this.tidyT = 0; for (let i = 1; i < 10; i++) this.bind(`pick${i}`, [`Digit${i}`]); this.bind('playCard', ['Enter'], [0]); this.bind('dropCard', ['Backspace'], [1]); this.bind('cardLeft', [], [14]); this.bind('cardRight', [], [15]) }
    const input = this.input, n = Math.min(10, cards.length)
    // Follow cards that moved up when an earlier one was played.
    for (let i = 0; i < n; i++) {
      const c = cards[i]!; let h = list[i]
      if (!h || h.card !== c) {
        const j = list.findIndex((x, k) => k > i && x.card === c)
        if (j > 0) { for (const gone of list.splice(i, j - i)) this.throwOut(gone.el); if (this.up >= i) this.up = -1; h = list[i]! }
        else if (h && h.name === c.name && h.text === c.text && h.icon === c.icon && h.cost === c.cost) h.card = c
        else { h = this.dealt(c); list.splice(i, 0, h) }
      }
      const off = !!c.disabled || !!o.locked || (o.energy !== undefined && (c.cost ?? 0) > o.energy)
      if (h.off !== off) { h.off = off; h.el.classList.toggle('off', off) }
      const stats = c.attack === undefined && c.health === undefined ? '' : `${c.attack ?? ''}|${c.health ?? ''}`
      if (h.stats !== stats) { h.stats = stats; const s = h.el.querySelectorAll('s'); s[0]!.textContent = c.attack === undefined ? '' : String(c.attack); s[1]!.textContent = c.health === undefined ? '' : String(c.health) }
    }
    while (list.length > n) this.throwOut(list.pop()!.el)
    if (this.up >= n) this.up = -1
    let play = this.playAt; this.playAt = null
    for (let i = 0; i < n && i < 9; i++) if (input.pressed(PICK[i]!)) { if (this.up === i) play = this.middle(i); else this.raise(i) }
    if (input.device === 'pad' && n) { const d = (input.pressed('cardRight') ? 1 : 0) - (input.pressed('cardLeft') ? 1 : 0); if (d) this.raise(this.up < 0 ? (d > 0 ? 0 : n - 1) : (this.up + d + n) % n) }
    if (this.up >= 0 && input.pressed('playCard')) play = this.middle(this.up)
    if (input.pressed('dropCard')) this.up = -1
    this.layCards()
    if (!play || !list[play.i]) return null
    if (list[play.i]!.off) { this.audio.play('deny', { volume: 0.6 }); this.nudge(list[play.i]!.el.firstElementChild as HTMLElement); return null }
    this.audio.play('card'); this.up = -1; this.held = null
    return { card: cards[play.i]!, i: play.i, x: play.x, y: play.y, dragged: play.dragged }
  }
  /** Plays a card as if the player did. For bots and tutorials. */
  playCard(i: number) { this.playAt = this.middle(i) }
  private middle(i: number) { return { i, x: innerWidth / 2, y: innerHeight * 0.42, dragged: false } }
  private raise(i: number) { if (this.up !== i) { this.up = i; this.audio.play('flip', { volume: 0.4 }) } }
  private throwOut(e: HTMLElement) { e.classList.add('gone'); e.removeAttribute('data-card'); setTimeout(() => e.remove(), 260) }
  private dealt(c: HandCard): Held {
    const el = document.createElement('div'); el.className = 'cg-hcard new'; paint(el, c.color)
    el.innerHTML = `<div>${c.cost === undefined ? '' : `<em class="num">${esc(c.cost)}</em>`}<i>${c.icon ? icon(c.icon, 34) : ''}</i><b>${esc(c.name)}</b><p>${esc(c.text)}</p><s class="num" style="--s:#b5542a"></s><s class="num" style="--s:#b0333a"></s></div>`
    this.el.hand!.appendChild(el); this.fan = ''; requestAnimationFrame(() => el.classList.remove('new'))
    return { el, card: c, name: c.name, text: c.text, icon: c.icon, cost: c.cost, off: false, x: 0, up: false, stats: '' }
  }
  private layCards() {
    const list = this.cards_, n = list.length, g = this.grab, key = `${n}|${this.up}|${g?.moved ? g.i : ''}`
    if (this.fan === key) return
    this.fan = key
    const small = innerWidth < 700 || innerHeight < 480, w = small ? 88 : 124, room = Math.min(innerWidth - 20, small ? 520 : 760) - w, gap = n > 1 ? Math.min(w * 0.86, room / (n - 1)) : 0, turn = Math.min(small ? 4 : 5, 26 / Math.max(1, n))
    this.el.hand!.style.width = `${w + gap * (n - 1)}px`
    list.forEach((h, i) => {
      const k = i - (n - 1) / 2, up = i === this.up && !(g?.moved && g.i === i)
      // The neighbours of a raised card make room for it.
      const push = this.up >= 0 && !up ? Math.sign(i - this.up) * Math.max(0, w * 0.8 - gap) * (Math.abs(i - this.up) === 1 ? 0.8 : 0.4) : 0
      h.x = k * gap + push; h.el.dataset.card = String(i); h.el.style.zIndex = up ? '30' : String(i + 1)
      h.el.style.transform = `translate(calc(${h.x}px - 50%),${up ? (small ? -78 : -58) : Math.abs(k) ** 1.6 * 4}px) rotate(${up ? 0 : k * turn}deg) scale(${up ? (small ? 1.5 : 1.28) : 1})`
      h.el.classList.toggle('up', up); h.el.classList.toggle('held', !!(g?.moved && g.i === i))
    })
  }
  private down(e: PointerEvent) {
    if (e.button > 0) return
    const t = e.target as HTMLElement, pick = t.closest('[data-bar]') as HTMLElement | null, card = t.closest('[data-card]') as HTMLElement | null, turn = t.closest('[data-turn]')
    if (!pick && !card && !turn) return
    // Keeps the keyboard on the game.
    e.preventDefault(); this.input.device = e.pointerType === 'mouse' ? 'keys' : 'touch'
    if (pick) this.wish = pick.dataset.bar!
    else if (turn) { this.ended = true }
    else if (card) { const i = Number(card.dataset.card); this.grab = { id: e.pointerId, i, x: e.clientX, y: e.clientY, moved: false } }
  }
  private drag(e: PointerEvent) {
    const g = this.grab
    if (!g || g.id !== e.pointerId) return
    const h = this.cards_[g.i]; if (!h) { this.grab = null; return }
    if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) > 12) { g.moved = true; this.up = -1; this.fan = ''; this.layCards() }
    if (!g.moved) return
    const box = this.el.hand!.getBoundingClientRect(), ready = e.clientY < tape.ask(() => box.top) - 10 && !h.off
    h.el.style.transform = `translate(calc(${e.clientX - box.left - box.width / 2}px - 50%),${e.clientY - box.bottom + 60}px) rotate(0) scale(${ready ? 0.82 : 1.05})`; h.el.classList.toggle('ready', ready)
    this.held = { card: h.card, i: g.i, x: e.clientX, y: e.clientY, ready }
  }
  private drop(e: PointerEvent, cancel: boolean) {
    const g = this.grab
    if (!g || g.id !== e.pointerId) return
    this.grab = null; this.fan = ''
    const h = this.held; this.held = null
    this.cards_[g.i]?.el.classList.remove('ready')
    if (cancel) return
    if (g.moved) { if (h?.ready || (h && e.clientY < tape.ask(() => this.el.hand!.getBoundingClientRect().top) - 10)) this.playAt = { i: g.i, x: e.clientX, y: e.clientY, dragged: true } }
    else if (this.up === g.i) this.playAt = this.middle(g.i); else this.raise(g.i)
  }

  // ---- Turns ------------------------------------------------------------------

  /** Whose turn it is, actions left and an End turn button (T, or Y on a gamepad). Call it every update. True when it was pressed. */
  turn(o: TurnOptions | null): boolean {
    const e = this.el.turn!, pressed = this.ended; this.ended = false
    if (!o) { if (!e.hidden) { e.hidden = true; this.tidyT = 0 } return false }
    if (e.hidden) { e.hidden = false; this.tidyT = 0; this.bind('endTurn', ['KeyT'], [3]); if (this.input.touch) this.el.bc!.appendChild(e) }
    const mine = o.mine ?? true, label = o.label ?? (mine ? 'Your turn' : 'Enemy turn')
    this.once('turnL', o.n === undefined ? label : `${label}|${o.n}`, () => { e.querySelector('small')!.textContent = o.n === undefined ? label : `${label}, round ${o.n}`; if (this.cache.has('turnMine')) this.pop(e.firstElementChild as HTMLElement) })
    this.once('turnP', o.points === undefined ? '' : o.points * 100 + (o.max ?? o.points), () => { const p = e.querySelector<HTMLElement>('.cg-pips')!, max = Math.max(o.points ?? 0, o.max ?? 0); p.hidden = o.points === undefined; p.innerHTML = max > 8 ? `<b class="num">${esc(o.points)} / ${max}</b>` : Array.from({ length: max }, (_, i) => `<i class="${i < o.points! ? 'on' : ''}"></i>`).join('') })
    this.once('turnB', o.button ?? 'End turn', () => { e.querySelector('button span')!.textContent = o.button ?? 'End turn' })
    this.once('turnMine', mine, () => { (e.querySelector('button') as HTMLButtonElement).disabled = !mine; e.classList.toggle('wait', !mine) })
    this.once('turnDry', mine && o.points === 0, () => e.classList.toggle('dry', mine && o.points === 0))
    const go = mine && (pressed || this.input.pressed('endTurn'))
    if (go) this.audio.play('click')
    return go
  }

  // ---- Lanes for rhythm games ---------------------------------------------------

  /** One button per lane, 1 to 6. Call it every update. Returns presses and releases with their exact time, for chart.play(). null hides it. The list is reused. */
  lanes(n: number | null, o: LaneOptions = {}): readonly Tap[] {
    const out = this.said; out.length = 0
    if (!n) { if (this.laneN) { this.laneN = 0; this.el.lanes!.hidden = true; this.taps.length = 0; this.root.classList.remove('lanes'); this.tidyT = 0 } return out }
    const plan = LANES[n]; if (!plan) throw new Error('hud.lanes: use 1 to 6 lanes')
    if (this.laneN !== n) {
      this.laneN = n; this.laneKeys = o.keys ?? plan.keys; this.laneOn = Array.from({ length: n }, () => false); this.root.classList.add('lanes'); this.tidyT = 0
      const e = this.el.lanes!; e.hidden = false; e.innerHTML = Array.from({ length: n }, (_, i) => `<div data-lane="${i}"${tint(o.colors?.[i] ?? LANE_COLORS[i])}><i><kbd>${esc(keyName(this.laneKeys[i] ?? ''))}</kbd></i></div>`).join('')
      this.laneEls = [...e.children] as HTMLElement[]
      for (let i = 0; i < n; i++) this.bind(`lane${i + 1}`, [], [plan.pad[i]!])
    }
    this.laneAt = o.at
    const now = performance.now() / 1000
    // Gamepad and bots come in through the actions lane1, lane2 and so on.
    for (let i = 0; i < n; i++) { const a = LANE[i]!; if (this.input.pressed(a)) { this.tap(i, true, now); if (!this.input.down(a)) this.tap(i, false, now) } else if (this.input.released(a)) this.tap(i, false, now) }
    for (const t of this.taps) out.push(t)
    this.taps.length = 0
    return out
  }
  private tap(lane: number, down: boolean, at: number) { if (this.laneOn[lane] === down || this.paused_) return; this.laneOn[lane] = down; this.laneEls[lane]?.classList.toggle('on', down); this.taps.push({ lane, down, at }) }
  /** The word after a hit: timing('Perfect', lane). */
  timing(word: string, lane?: number, color?: string) {
    const e = document.createElement('b'), box = this.el.tims!; while (box.children.length > 5) box.firstChild!.remove()
    e.textContent = word; e.style.color = color ?? ({ Perfect: '#ffe08a', Great: '#8df0c4', Good: '#a9d4ff', Held: '#8df0c4' }[word] ?? (word === 'Miss' || word === 'Let go' ? '#ffb0a8' : '#fff'))
    const l = lane === undefined ? undefined : this.laneEls[lane]?.firstElementChild?.getBoundingClientRect()
    if (l) { e.style.left = `${l.left + l.width / 2}px`; e.style.top = `${l.top - 46}px` }
    box.appendChild(e); setTimeout(() => e.remove(), 620)
  }

  // ---- Things that only show ------------------------------------------------------

  /** Goals at the top left: objective(['Find the key', { text: 'Coins', count: 3, of: 5 }]). A tick appears and sounds when one is done. null hides it. */
  objective(list: readonly Goal[] | null, title = 'Goals') {
    const e = this.el.goals!
    let key = title; if (list) for (const g of list) key += typeof g === 'string' ? `|${g}` : `|${g.text}${g.done ? '+' : ''}${g.count ?? ''}/${g.of ?? ''}`
    this.once('goals', list ? key : null, () => {
      e.hidden = !list?.length; if (!list) return
      const done = list.map((g) => typeof g !== 'string' && (g.done ?? (g.of !== undefined && (g.count ?? 0) >= g.of)))
      e.innerHTML = `<small>${esc(title)}</small>` + list.map((g, i) => { const t = typeof g === 'string' ? g : g.text; return `<div class="${done[i] ? 'done' : ''}"><i>${done[i] ? svg(ICON.check, 13) : ''}</i><span>${esc(t)}</span>${typeof g !== 'string' && g.of !== undefined ? `<b class="num">${num(Math.min(g.count ?? 0, g.of))}/${num(g.of)}</b>` : ''}</div>` }).join('')
      const fresh = list.filter((g, i) => done[i] && !this.ticked.has(typeof g === 'string' ? g : g.text)); if (fresh.length && this.cache.has('goalsSeen')) this.audio.play('pickup')
      for (const g of fresh) this.ticked.add(typeof g === 'string' ? g : g.text)
      this.cache.set('goalsSeen', true)
    })
  }
  /** Small bar with a label, for stamina, hunger, power, battery, fuel. value is 0 to 1, null removes it. */
  meter(id: string, label: string, value: number | null, o: { icon?: string; color?: string; /** Blinks below this. Default 0.2, 0 for never. */ low?: number } = {}) {
    if (value !== null) value = real(value, `hud.meter "${id}"`)
    this.once(`mt-${id}`, value === null ? null : Math.round(clamp(value) * 100), () => {
      const box = this.el.mets!; let e = [...box.children].find((x) => (x as HTMLElement).dataset.id === id) as HTMLElement | undefined
      if (value === null) { e?.remove(); box.hidden = !box.children.length; this.tidyT = 0; return }
      if (!e) { e = document.createElement('div'); e.dataset.id = id; paint(e, o.color); e.innerHTML = `${o.icon ? icon(o.icon, 19) : ''}<small>${esc(label)}</small><div class="cg-bar"><i></i></div>`; box.appendChild(e); box.hidden = false; this.tidyT = 0 }
      ;(e.querySelector('.cg-bar') as HTMLElement).style.setProperty('--k', String(clamp(value))); e.classList.toggle('low', value < (o.low ?? 0.2))
    })
  }
  /** Both sides of a fight with health, power, rounds won and the clock. null hides it. */
  versus(left: Side | null, right?: Side | null, o: { time?: number; /** Rounds needed to win. */ rounds?: number } = {}) {
    const e = this.el.versus!
    if (!left || !right) { if (!e.hidden) { e.hidden = true; this.root.classList.remove('vs') } return }
    if (e.hidden) { e.hidden = false; this.root.classList.add('vs') }
    const time = o.time === undefined ? undefined : real(o.time, 'hud.versus time')
    for (let k = 0; k < 2; k++) {
      const s = k ? right : left, hp = clamp(real(s.health, 'hud.versus health')), w = e.querySelectorAll<HTMLElement>('.cg-side')[k]!
      this.once(k ? 'vsNr' : 'vsNl', `${s.name}|${s.color}`, () => { w.querySelector('b')!.textContent = s.name; paint(w, s.color) })
      this.once(k ? 'vsHr' : 'vsHl', Math.round(hp * 300), () => { (w.querySelector('.cg-hpb') as HTMLElement).style.setProperty('--k', String(hp)); w.classList.toggle('low', hp <= 0.25 && hp > 0) })
      this.once(k ? 'vsPr' : 'vsPl', s.power === undefined ? -1 : Math.round(clamp(s.power) * 100), () => { const p = w.querySelector('.cg-pow') as HTMLElement; p.hidden = s.power === undefined; p.style.setProperty('--k', String(clamp(s.power ?? 0))); p.classList.toggle('full', (s.power ?? 0) >= 1) })
      this.once(k ? 'vsWr' : 'vsWl', (o.rounds ?? 0) * 10 + (s.wins ?? 0), () => { w.querySelector('.cg-pips')!.innerHTML = Array.from({ length: Math.min(5, o.rounds ?? 0) }, (_, i) => `<i class="${i < (s.wins ?? 0) ? 'on' : ''}"></i>`).join('') })
    }
    this.once('vsT', time === undefined ? -1 : Math.ceil(time), () => { const t = this.el.versus!.querySelector('.cg-vt') as HTMLElement; t.hidden = time === undefined; t.textContent = time === undefined ? '' : String(Math.max(0, Math.ceil(time))); t.classList.toggle('low', time !== undefined && time <= 10) })
  }
  /** Two teams stand in the top middle with the clock between them. More become a list at the right. clock is seconds or any text. */
  scoreboard(teams: readonly Team[] | null, clock?: number | string) {
    const c = clock === undefined ? '' : typeof clock === 'number' ? mmss(real(clock, 'hud.scoreboard clock')) : clock
    let key: string | null = null; if (teams?.length) { key = c; for (const t of teams) key += `|${t.name}=${t.score}${t.me ? '*' : ''}${t.color ?? ''}` }
    this.once('board', key, () => {
      const two = this.el.teams!, many = this.el.ranks!, duo = teams?.length === 2
      two.hidden = !teams?.length || (!duo && !c); many.hidden = !teams?.length || duo; if (!teams?.length) return
      const mark = (t: Team) => { const was = this.scores.get(t.name); this.scores.set(t.name, t.score); return was !== undefined && was !== t.score ? ' cg-bump' : '' }
      if (duo) two.innerHTML = teams.map((t) => `<div class="${t.me ? 'me' : ''}"${tint(t.color)}><span>${esc(t.name)}</span><b class="num${mark(t)}">${esc(t.score)}</b></div>`).join(c ? `<strong class="num">${esc(c)}</strong>` : '<strong></strong>')
      else { two.innerHTML = `<strong class="num">${esc(c)}</strong>`; many.innerHTML = teams.slice(0, 8).map((t, i) => `<div class="${t.me ? 'me' : ''}"${tint(t.color)}><small>${i + 1}</small><i></i><span>${esc(t.name)}</span><b class="num${mark(t)}">${esc(t.score)}</b></div>`).join('') }
    })
  }
  /** Whether the game shows who leads by itself. */
  get boardOn() { return !this.el.teams!.hidden || !this.el.ranks!.hidden }
  /** Position in a race or among those still in: place(2, 8). null hides it. */
  place(rank: number | null, of?: number) {
    this.once('place', rank === null ? null : rank * 1000 + (of ?? 0), () => { const e = this.el.place!, was = Number(e.querySelector('b')!.textContent || 0); e.hidden = rank === null; if (rank === null) return; e.querySelector('b')!.textContent = String(rank); e.querySelector('sup')!.textContent = nth(rank); e.querySelector('span')!.textContent = of ? `/ ${of}` : ''; if (was && was !== rank) { e.classList.remove('better', 'worse'); void e.offsetWidth; e.classList.add(rank < was ? 'better' : 'worse') } })
  }
  /** 3, 2, 1, Go. The player cannot act until Go unless hold is false. Everything else keeps moving. */
  countdown(from = 3, o: { go?: string; hold?: boolean; onGo?: () => void } = {}) { this.count = { left: from, shown: 0, hold: o.hold ?? true, go: o.go ?? 'Go', onGo: o.onGo }; if (this.count.hold) this.input.frozen = true }
  /** True until Go. */
  get counting() { return this.count !== null }

  // ---- Choices that stop the game ---------------------------------------------------

  /** Stops the game and lets the player take one of up to four cards. onPick runs once the game goes on. */
  choose<T extends ChooseCard>(o: ChooseOptions<T>) {
    const cards = o.cards.slice(0, 4), pick = (i: number) => { const c = cards[i]; if (!c) return; if (c.disabled) { this.audio.play('deny'); return } this.audio.play('buy', { volume: 0.7 }); this.shut(() => o.onPick(c, i)) }
    const skip = o.skip ? () => this.shut(() => o.onSkip?.()) : undefined
    this.open({
      kind: 'choose', leave: skip, press: (d) => (d === 'skip' ? skip?.() : pick(Number(d))), key: (code) => { const k = /^(?:Digit|Numpad)([1-4])$/.exec(code); if (k) pick(Number(k[1]) - 1); return !!k },
      auto: (first) => { const free = cards.map((c, i) => (c.disabled ? -1 : i)).filter((i) => i >= 0); if (free.length) pick(free[first ? 0 : Math.floor(Math.random() * free.length)]!); else this.shut(() => o.onSkip?.()) },
      draw: (e) => { e.classList.add('mid', 'dim'); e.innerHTML = `<div class="cg-choose"><div class="cg-ask"><h2>${esc(o.title)}</h2>${o.sub ? `<p>${esc(o.sub)}</p>` : ''}</div><div class="cg-choices" style="--n:${cards.length}">${cards.map((c, i) => `<button type="button" class="cg-choice" data-m="${i}" ${c.disabled ? 'aria-disabled="true"' : ''}${tint(c.color)}><i>${icon(c.icon ?? 'star', 34)}</i><span>${c.tag ? `<small>${esc(c.tag)}</small>` : ''}<b>${esc(c.name)}</b>${c.text ? `<em>${esc(c.text)}</em>` : ''}</span>${c.cost === undefined ? '' : `<strong class="num">${num(c.cost)}</strong>`}<kbd>${i + 1}</kbd></button>`).join('')}</div>${o.skip ? `<button type="button" class="cg-skip" data-m="skip">${esc(o.skip)}</button>` : ''}</div>` },
    })
  }
  /** Somebody talks: dialog(['Hello.', 'The gate is stuck.'], { who: 'Mira', choices: ['I will help', 'Not now'], onPick: (i) => {} }). Stops the game. */
  dialog(lines: string | readonly Line[], o: DialogOptions = {}) {
    const all = (typeof lines === 'string' ? [lines] : lines).map((l) => (typeof l === 'string' ? { text: l } : l) as { who?: string; text: string; icon?: string; color?: string }), ask = o.choices ?? []
    let i = 0, shown = 0, box: HTMLElement | null = null, full = false
    const last = () => i >= all.length - 1, done = () => { full = true; if (box) { box.querySelector('p span')!.textContent = all[i]?.text ?? ''; box.querySelector('p s')!.textContent = ''; box.classList.add('full'); if (last() && ask.length) this.focusFirst() } }
    const pick = (k: number) => { if (!full || !last() || ask[k] === undefined) return; this.audio.play('click'); this.shut(() => o.onPick?.(k, ask[k]!)) }
    const next = () => { if (!full) { done(); return } if (!last()) { i++; this.audio.play('click', { volume: 0.5 }); this.redraw() } else if (!ask.length) { this.audio.play('click', { volume: 0.5 }); this.shut(() => o.onEnd?.()) } }
    this.open({
      kind: 'dialog', press: (d) => (d === 'next' ? next() : pick(Number(d))), auto: (first) => (!full || !last() || !ask.length ? next() : pick(first ? 0 : Math.floor(Math.random() * ask.length))),
      key: (code) => { const k = /^(?:Digit|Numpad)([1-9])$/.exec(code); if (k) { pick(Number(k[1]) - 1); return true } if ((full && last() && ask.length) || !/^(Space|Enter|KeyE|Pad)$/.test(code)) return false; next(); return true },
      frame: (dt) => { const t = all[i]?.text ?? ''; if (full || !box) return; shown += dt * 62; const n = Math.min(t.length, Math.floor(shown)); if (n >= t.length) done(); else { box.querySelector('p span')!.textContent = t.slice(0, n); box.querySelector('p s')!.textContent = t.slice(n) } },
      draw: (e) => {
        const l = all[i] ?? { text: '' }, who = l.who ?? o.who, pic = l.icon ?? (l.who && l.who !== o.who ? undefined : o.icon), many = last() ? ask : []
        shown = 0; full = false; e.classList.add('low')
        e.innerHTML = `<div class="cg-talk"${tint(l.color ?? o.color)}><div data-m="next">${who ? `<div class="cg-who">${pic ? `<i>${icon(pic, 22)}</i>` : ''}<b>${esc(who)}</b></div>` : ''}<p><span></span><s>${esc(l.text)}</s></p>${many.length ? '' : `<div class="cg-next"><kbd>Space</kbd>${svg(ICON.back, 20)}</div>`}</div>${many.length ? `<div class="cg-says">${many.map((c, k) => `<button type="button" data-m="${k}"><kbd>${k + 1}</kbd>${esc(c)}</button>`).join('')}</div>` : ''}</div>`
        box = e.firstElementChild as HTMLElement
      },
    })
  }
  /** A bag of items in a grid. Stops the game. Pressing two places swaps them. */
  inventory<T extends BagItem>(o: BagOptions<T>) {
    let sel = -1
    const slots = o.slots, close = () => this.shut(() => o.onClose?.())
    const press = (d: string) => {
      if (d === 'close') { this.audio.play('click'); close(); return }
      if (d[0] === 'a') { const it = slots[sel], acts = it ? list(it) : []; const a = acts[Number(d.slice(1))]; if (it && a) { this.audio.play('click'); o.onAction?.(a, it, sel); if (!slots[sel]) sel = -1; if (this.modal) this.redraw() } return }
      const k = Number(d); this.audio.play('click', { volume: 0.5 })
      if (sel === k) sel = -1; else if (sel >= 0) { const a = slots[sel]!; slots[sel] = slots[k] ?? null; slots[k] = a; sel = -1 } else if (slots[k]) sel = k
      this.redraw(`[data-m="${k}"]`)
    }
    const list = (it: T) => (typeof o.actions === 'function' ? o.actions(it, sel) : o.actions ?? [])
    this.open({
      kind: 'bag', leave: close, press, auto: close, key: (code) => { if (code !== 'KeyI' && code !== 'Tab' && code !== 'KeyB') return false; close(); return true },
      draw: (e) => {
        const it = slots[sel], note = o.note?.(), cols = Math.min(innerWidth < 640 ? 5 : 10, o.cols ?? clamp(Math.ceil(Math.sqrt(slots.length * 1.5)), 4, 6))
        e.classList.add('mid', 'dim')
        e.innerHTML = `<div class="cg-card cg-bag" style="--cols:${cols}"><div class="cg-head"><div><h2>${esc(o.title ?? 'Bag')}</h2>${note ? `<p>${esc(note)}</p>` : ''}</div><button type="button" class="icon" data-m="close" aria-label="Close">${svg(ICON.close)}</button></div><div class="cg-grid">${slots.map((s, i) => `<button type="button" data-m="${i}" class="${i === sel ? 'sel' : ''}${s?.on ? ' worn' : ''}${s ? '' : ' none'}" aria-label="${esc(s?.name ?? 'Empty')}"${tint(s?.color)}>${s ? `<i>${s.icon ? icon(s.icon) : esc(s.name.slice(0, 2))}</i>${(s.count ?? 1) > 1 ? `<em class="num">${short(s.count!)}</em>` : ''}` : ''}</button>`).join('')}</div><div class="cg-info">${it ? `<div><b>${esc(it.name)}</b><p>${esc(it.text)}</p></div><div class="cg-row">${list(it).map((a, i) => `<button type="button" class="${i ? '' : 'go'}" data-m="a${i}">${esc(a)}</button>`).join('')}</div>` : `<p>${slots.some(Boolean) ? 'Pick something to use it or to move it.' : 'Nothing in here yet.'}</p>`}</div></div>`
      },
    })
  }

  /** Stops the game and shows a card of your own over it. shut() closes it again. The ready ones are choose, dialog and inventory. */
  open(m: Modal) { if (this.modal || this.leaving) { this.queue.push(m); return } this.appear(m) }
  private appear(m: Modal) {
    // Between runs there is nothing to choose for.
    if (!this.still()) return
    this.modal = m; this.age = 0; this.redraw(); this.audio.play('flip', { volume: 0.4 })
  }
  /** Stops the game without the pause menu. False when no run is going on. */
  protected still() {
    // With others nothing stops: only the own keys rest until the choice is made.
    if (this.live) { if (!this.live()) return false; this.input.setEnabled(false); return true }
    if (!this.paused_) { this.quiet = true; this.audio.keep = true; this.pauseTap?.(); this.quiet = this.audio.keep = false }
    return this.paused_
  }
  /** Set in a room: whether a match is going on. */
  live: (() => boolean) | null = null
  /** Runs once the game goes on. */
  protected next(fn: () => void) { this.later.push(fn) }
  /** The page has just got the keyboard: an open choice takes it. */
  protected wake() { if (this.modal && !this.input.touch && this.at?.isConnected) this.at.focus({ preventScroll: true }) }
  protected leaveShop() {}
  /** Draws the open card again. */
  protected redraw(focus?: string) {
    const e = this.el.modal!; if (!this.modal) return
    e.className = 'cg-screen cg-modal on'; this.modal.draw(e); this.el.hud!.classList.add('under'); this.el.hud!.classList.toggle('talk', this.modal.kind === 'dialog')
    if (focus) this.look(e.querySelector<HTMLElement>(focus)); else this.focusFirst()
  }
  private focusFirst() { const f = this.focusable()[0]; if (!this.input.touch) this.look(f ?? null) }
  /** Closes the open card. then runs as soon as the game goes on. */
  shut(then: () => void = () => {}) { this.modal = null; this.at = null; this.later.push(then); this.leaving = true; const e = this.el.modal!; e.className = 'cg-screen cg-modal'; e.innerHTML = ''; this.el.hud!.classList.remove('talk') }
  /** Drops every open and waiting choice. Called when a run ends or starts. */
  dropModals() { if (this.modal) this.shut(() => {}); this.queue.length = this.later.length = 0; this.leaving = false }
  /** Escape over a choice: the pause menu comes on top and goes again. */
  protected backModal() { if (!this.modal) return false; if (this.screen === 'pause') { this.show(null); return true } if (this.screen) return false; if (this.modal.leave) this.modal.leave(); else this.show('pause'); return true }
  abstract show(s: Screen): void

  // ---- Keys and gamepad in menus ------------------------------------------------------

  protected get panel(): HTMLElement | null { return this.screen ? this.el.screen! : this.modal ? this.el.modal! : null }
  private focusable() { return [...(this.panel?.querySelectorAll<HTMLElement>('button:not([disabled]),input') ?? [])].filter((e) => e.offsetParent !== null) }
  /** Puts the highlight and the keyboard on a button of the open card. */
  look(e: HTMLElement | null) { this.at?.classList.remove('at'); this.at = e; if (!e) return; if (tape.focused()) e.focus({ preventScroll: true }); e.classList.toggle('at', this.input.device === 'pad'); e.scrollIntoView({ block: 'nearest' }) }
  /** Moves the highlight to the nearest thing in a direction. */
  private steer(dx: number, dy: number) {
    const all = this.focusable(), now = this.at?.isConnected ? this.at : all.includes(document.activeElement as HTMLElement) ? (document.activeElement as HTMLElement) : null
    if (!now) { this.look(all[0] ?? null); return }
    if ((now as HTMLInputElement).type === 'range' && dx) { const r = now as HTMLInputElement; r.value = String(Number(r.value) + dx * Number(r.step)); r.dispatchEvent(new Event('input', { bubbles: true })); return }
    const a = now.getBoundingClientRect(), x = a.left + a.width / 2, y = a.top + a.height / 2; let best: HTMLElement | null = null, near = Infinity
    for (const e of all) { if (e === now) continue; const b = e.getBoundingClientRect(), ex = clamp(x, b.left, b.right) - x || (b.left + b.width / 2 - x) * 0.05, ey = clamp(y, b.top, b.bottom) - y || (b.top + b.height / 2 - y) * 0.05, along = ex * dx + ey * dy, off = Math.abs(ex * dy) + Math.abs(ey * dx); if (along < 4) continue; const d = along + off * 2.5; if (d < near) { near = d; best = e } }
    // Where a button stands depends on the fonts and on the moment. The tape keeps which one it was.
    best = all[tape.ask(() => (best ? all.indexOf(best) : -1))] ?? null
    if (best) { this.look(best); this.audio.play('click', { volume: 0.25 }) }
  }
  /** True when the key was for an open choice. */
  protected modalKey(e: KeyboardEvent): boolean {
    if (!this.modal || this.screen || e.code === 'Escape' || e.code === 'KeyP') return false
    if (e.repeat || this.age < 0.3) { e.preventDefault(); return true }
    const d = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] }[e.code]
    if (this.modal.key?.(e.code)) { /* done */ } else if (d) this.steer(d[0]!, d[1]!); else if (e.code === 'Enter' || e.code === 'Space') this.activate(); else return false
    e.preventDefault()
    return true
  }
  private activate() { const e = this.at?.isConnected ? this.at : (document.activeElement as HTMLElement | null); if (e && this.panel?.contains(e)) e.click() }
  private readPad(dt: number) {
    if (!this.panel) { this.padWas = -1; return }
    const pad = typeof navigator.getGamepads === 'function' ? [...navigator.getGamepads()].find((p) => p?.connected && p.mapping === 'standard') : null
    if (!pad) { this.padWas = 0; return }
    let now = 0; for (let i = 0; i < 16; i++) if ((pad.buttons[i]?.value ?? 0) > 0.5) now |= 1 << i
    const x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0; if (Math.abs(x) > 0.6 || Math.abs(y) > 0.6) now |= Math.abs(x) > Math.abs(y) ? (x < 0 ? 1 << 14 : 1 << 15) : y < 0 ? 1 << 12 : 1 << 13
    // Buttons that were already down when the menu opened do not count.
    let hit = this.padWas < 0 ? 0 : now & ~this.padWas; const arrows = now & 0xf000
    if (hit & 0xf000) this.padT = 0.4; else if (arrows && (this.padT -= dt) <= 0) { this.padT = 0.12; hit |= arrows }
    this.padWas = now
    if (!hit) return
    if (!this.at?.isConnected && !(hit & 2)) this.look(this.focusable()[0] ?? null)
    if (this.modal && !this.screen && this.age < 0.3) return
    if (hit & (1 << 12)) this.steer(0, -1); else if (hit & (1 << 13)) this.steer(0, 1); else if (hit & (1 << 14)) this.steer(-1, 0); else if (hit & (1 << 15)) this.steer(1, 0)
    else if (hit & 1) { if (this.modal && !this.screen && this.modal.key?.('Pad')) return; this.activate() } else if (hit & 2) this.input.onPause?.()
  }

  // ---- Called by the engine -----------------------------------------------------------

  /** Called by the engine at the start of every update of a run. */
  step(dt: number) {
    // Here, so whatever a choice moves or builds is drawn smoothly.
    if (this.later.length) for (const f of this.later.splice(0)) f()
    if (this.queue.length && !this.modal && !this.leaving) this.appear(this.queue.shift()!)
    const c = this.count
    if (!c) return
    const n = Math.ceil(c.left), e = this.el.countEl!
    if (c.left > 0 && n !== c.shown) { c.shown = n; e.hidden = false; e.textContent = String(n); e.classList.remove('go'); this.pop(e); this.audio.play('combo', { vary: 0, volume: 1.2 }) }
    c.left -= dt
    if (c.left <= 0 && c.shown > 0) { c.shown = -1; e.hidden = false; e.textContent = c.go; e.classList.add('go'); this.pop(e); this.audio.play('combo', { vary: 0, volume: 1.4, pitch: 2 }); this.count = null; this.input.frozen = false; setTimeout(() => { if (!this.count) e.hidden = true }, 800); c.onGo?.() }
  }
  protected framePieces(dt: number, camera: THREE.PerspectiveCamera, walking: boolean) {
    this.walking = walking; this.age += dt
    this.once('device', this.input.device, () => { this.root.classList.toggle('pad', this.input.device === 'pad'); if (this.input.device !== 'pad') this.at?.classList.remove('at') })
    if (this.leaving) { this.leaving = false; if (this.paused_ || this.live?.()) this.act.resume() }
    if (TESTER && this.bot && this.screen === 'shop' && this.age > 0.6) this.leaveShop()
    if (this.modal) {
      this.paused_ = !this.live; this.input.unlock(); if (!this.screen) this.modal.frame?.(dt)
      // The others play on, so nobody thinks for ever.
      if (this.live && this.age > 15) { this.age = 11; this.modal.auto(true) } else if (TESTER && this.bot && this.age > 0.6) { this.age = 0.3; this.modal.auto() } }
    this.readPad(dt)
    if (this.laneN && this.laneAt) this.standLanes(camera)
    if ((this.tidyT -= dt) <= 0) { this.tidyT = 0.5; this.tidy() }
  }
  private standLanes(camera: THREE.Camera) {
    const W = innerWidth, xs = this.laneAt!.slice(0, this.laneN).map((p) => ((V.copy(p).project(camera).x + 1) / 2) * W), n = xs.length, key = xs.map(Math.round).join()
    this.once('laneX', key, () => { for (let i = 0; i < n; i++) { const l = i ? (xs[i - 1]! + xs[i]!) / 2 : this.input.touch ? 0 : xs[0]! - 60, r = i < n - 1 ? (xs[i]! + xs[i + 1]!) / 2 : this.input.touch ? W : xs[n - 1]! + 60, e = this.laneEls[i]!; e.style.cssText += `;position:absolute;left:${l}px;width:${r - l}px`; (e.firstElementChild as HTMLElement).style.left = `${xs[i]! - l}px` } })
  }
  /** Keeps the pieces at the bottom clear of the thumb stick and buttons, and other notes clear of the pieces. */
  private tidy() {
    const c = this.el.bc!, s = this.root.style, W = innerWidth, H = innerHeight, tall = c.offsetHeight
    let lift = 0, mid = W / 2, room = W - 24
    if (this.input.touch && tall > 0) {
      const seen = (e: Element | null) => (e && (e as HTMLElement).offsetParent !== null && getComputedStyle(e).visibility !== 'hidden' ? e.getBoundingClientRect() : null)
      const stick = this.root.querySelector('.cg-stick:not(.on)'), a = seen(stick), pads = [...this.root.querySelectorAll('.cg-pad')].map(seen).filter((r) => r !== null)
      const left = a ? a.right + 10 : 12, right = pads.length ? Math.min(...pads.map((r) => r.left)) - 10 : W - 12, need = Math.max(...[...c.children].map((e) => (e as HTMLElement).scrollWidth))
      if (a || pads.length) { if (right - left >= need) { mid = (left + right) / 2; room = right - left } else lift = H - Math.min(a?.top ?? H, ...pads.map((r) => r.top)) - 4 } else if (stick?.classList.contains('on')) return
    }
    this.once('tidy', `${tall}|${this.laneN}|${Math.round(lift)}|${Math.round(mid)}|${Math.round(room)}`, () => { s.setProperty('--bc', tall ? `${Math.round(tall + lift + 14)}px` : this.laneN && !this.input.touch ? '96px' : '0px'); c.style.setProperty('--lift', `${Math.round(lift)}px`); c.style.left = `${Math.round(mid)}px`; c.style.maxWidth = `${Math.round(room)}px` })
    const m = this.el.mets!.offsetHeight, r = this.el.tr!.offsetHeight
    // The bars first: on phones the panels below them move, and only then is it known where those end.
    this.once('tidyM', m, () => s.setProperty('--mets', m ? `${m + 10}px` : '0px')); this.once('tidyR', r, () => s.setProperty('--tr', `${r + 10}px`))
    const w = this.el.tr!.offsetWidth; this.once('tidyW', w, () => s.setProperty('--trw', `${w}px`))
    const under = this.input.touch && this.el.tl!.offsetHeight ? this.below() : 0
    this.once('tidyD', under, () => { this.sunk = under; s.setProperty('--drop', `${under}px`) })
    const end = this.el.tl!.offsetHeight ? Math.round(this.el.tl!.getBoundingClientRect().bottom + 10) : 0
    this.once('tidyL', end, () => s.setProperty('--tl', `${end}px`))
    if (!this.input.touch) this.clear(W, H)
    this.barEnds()
  }
  private sunk = 0
  /** On a narrow phone the wave or the boss reaches over the numbers at the left. How far those go down then. */
  private below() {
    const n = this.el.tl!.getBoundingClientRect(), top = n.top - this.sunk
    let d = 0
    for (const e of this.root.querySelector('.cg-tc')!.children) { const a = e.getBoundingClientRect(); if (a.width && a.left < n.right + 6 && a.bottom > top) d = Math.max(d, Math.round(a.bottom + 8 - top)) }
    return d
  }
  /** A wide bar or hand would lie under the health at the left and the ammunition at the right. Those then stand above it. */
  private clear(W: number, H: number) {
    let l = 0, r = 0
    for (const k of ['bar', 'hand']) {
      const e = this.el[k]!; if (e.hidden) continue
      const b = e.getBoundingClientRect(), up = Math.round(H - b.top - 12)
      for (const [side, corner] of [['.cg-bl', 0], ['.cg-br', 1]] as const) for (const p of this.root.querySelector(side)!.children) { const a = p.getBoundingClientRect(); if (a.width && a.right + 10 > b.left && a.left - 10 < b.right) { if (corner) r = Math.max(r, up); else l = Math.max(l, up) } }
    }
    this.once('tidyUp', `${l}|${r}`, () => { this.root.style.setProperty('--up-l', `${l}px`); this.root.style.setProperty('--up-r', `${r}px`) })
  }
  /** Shows at which end of the bar more items wait, and makes them a little smaller when that is enough to fit. */
  private barEnds() {
    const e = this.el.bar!; if (e.hidden) return
    if (this.input.touch) { let n = 0; for (const s of this.slots_) if (!s.el.hidden) n++; const w = Math.floor(clamp((innerWidth - 36 - 5 * (n - 1)) / Math.max(1, n), 44, 54)); this.once('pickW', w, () => e.style.setProperty('--pick', `${w}px`)) }
    const l = e.scrollLeft > 4, r = e.scrollLeft + e.clientWidth < e.scrollWidth - 4
    this.once('barEnds', (l ? 1 : 0) + (r ? 2 : 0), () => { e.classList.toggle('more-l', l); e.classList.toggle('more-r', r) })
  }
  /** Where prompts, messages and banners stand, as a share of the height from the top: layout({ prompt: 0.3, messages: 0.8 }). Leave one out, or pass null, for the usual place. It may be called in every update. */
  layout(o: { prompt?: number | null; messages?: number | null; banner?: number | null }) {
    const at = (k: 'prompt' | 'messages' | 'banner', v: number | null | undefined) => this.once(`at-${k}`, v ?? null, () => { if (v == null) this.root.style.removeProperty(`--at-${k}`); else this.root.style.setProperty(`--at-${k}`, `${clamp(v) * 100}%`); if (k === 'messages') this.root.classList.toggle('told', v != null) })
    at('prompt', o.prompt); at('messages', o.messages); at('banner', o.banner)
  }
  /** Puts every piece away. Called when a run starts. */
  protected clearPieces() {
    this.dropModals(); this.ticked.clear(); this.scores.clear(); this.bar(null); this.hand(null); this.turn(null); this.lanes(null); this.versus(null); this.count = null; if (this.input) this.input.frozen = false
    for (const k of ['goals', 'mets', 'place', 'teams', 'ranks', 'countEl']) this.el[k]!.hidden = true
    this.el.mets!.innerHTML = this.el.tims!.innerHTML = this.el.goals!.innerHTML = this.el.ranks!.innerHTML = this.el.teams!.innerHTML = ''; this.el.place!.querySelector('b')!.textContent = ''; this.tidyT = 0
  }
}
const PICK = Array.from({ length: 9 }, (_, i) => `pick${i + 1}`), LANE = Array.from({ length: 6 }, (_, i) => `lane${i + 1}`)
