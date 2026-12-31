import { firstPicture, type Picture, type Pictures } from '../../src/lib/picture'
import { Pace } from './pace'

// The first picture of this visit, shared by the light and the realistic renderer. The realistic one takes over from the light one.

let kept: Picture | null = null, real = false, made: Picture | null = null

/** Called once before the renderer is made. */
export function openWith(pictures: Pictures | null | undefined, look: string) { real = look === 'real'; kept = (real ? pictures?.real : pictures?.light) ?? null; made = null }

export function startPicture(gl: WebGLRenderingContext | WebGL2RenderingContext, touch: boolean): Picture {
  if (made) return made
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return (made = firstPicture({ card: String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), cores: navigator.hardwareConcurrency || 0, touch, real }, kept))
}

/** The one that keeps an eye on the time. It may go above the guess, as a name says only so much. */
export function paceOf(r: { scale: number; quality: number; touch: boolean; software: boolean }, least?: number): Pace {
  const p = new Pace({ scale: r.scale, quality: r.quality, least, ...(!r.software && { top: r.touch ? 1 : 2, most: made?.most }) })
  if (made?.chosen) p.hold(r.quality)
  return p
}
