'use client'

// A logo for somebody who has no picture yet: the first letter of the coin on a colour of its own.
// It is drawn to fit the coin, so one press is enough and nothing has to be cropped.

/** Dark enough for a white letter. No yellow, because on this site yellow is the coin itself. */
const COLOURS = ['#1f5f4a', '#2456a6', '#7a3fb0', '#b4402c', '#0f6c7c', '#9b2f63', '#4a4f8f', '#8a4b12']

/** The same name always gets the same colour. */
export const colourOf = (name: string) => COLOURS[[...name].reduce((n, c) => (n * 31 + c.codePointAt(0)!) >>> 0, 7) % COLOURS.length]!
/** "Burnt Toast" is B, "$RAT 9000" is R, "東京" is 東. Empty when there is nothing to draw. */
export const letterOf = (name: string) => (/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '').toLocaleUpperCase('en-US')

export function letterLogo(name: string, size: number): Promise<File | null> {
  const letter = letterOf(name)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')
  if (!letter || !g) return Promise.resolve(null)
  g.fillStyle = colourOf(name)
  g.fillRect(0, 0, size, size)
  g.strokeStyle = 'rgb(255 255 255 / 0.28)'
  g.lineWidth = size * 0.022
  g.beginPath()
  g.arc(size / 2, size / 2, size * 0.41, 0, Math.PI * 2)
  g.stroke()
  g.fillStyle = '#fff'
  g.textAlign = 'center'
  g.font = `700 ${Math.round(size * 0.52)}px ${getComputedStyle(document.querySelector('h1, h2') ?? document.body).fontFamily}`
  // By its real height, so that a "g" stands in the middle as well as an "L".
  const m = g.measureText(letter)
  g.fillText(letter, size / 2, size / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2)
  return new Promise((done) => canvas.toBlob((b) => done(b && new File([b], 'logo.png', { type: 'image/png' })), 'image/png'))
}
