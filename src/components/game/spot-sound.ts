// Two quiet sounds, made on the spot: paper tearing and a card landing. No jingles.
// Only call these when the player has not turned the sound off.

let ctx: AudioContext | null = null
let paper: { gain: GainNode; source: AudioBufferSourceNode; band: BiquadFilterNode } | null = null

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

/** Uneven noise: fibres give way one after another. */
function noise(c: BaseAudioContext): AudioBuffer {
  const b = c.createBuffer(1, c.sampleRate, c.sampleRate)
  const d = b.getChannelData(0)
  let grain = 1
  for (let i = 0; i < d.length; i++) {
    if (i % 160 === 0) grain = Math.random() < 0.35 ? 1 : 0.25 + Math.random() * 0.4
    d[i] = (Math.random() * 2 - 1) * grain
  }
  return b
}

function startPaper(c: BaseAudioContext) {
  const source = c.createBufferSource()
  source.buffer = noise(c)
  source.loop = true
  const band = c.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = 2600
  band.Q.value = 0.6
  const gain = c.createGain()
  gain.gain.value = 0
  source.connect(band).connect(gain).connect(c.destination)
  source.start()
  return { source, band, gain }
}

export const packSound = {
  /** Call on every frame the strip moves. `speed` is the share of the strip per millisecond. */
  tear(speed: number) {
    const c = audio()
    if (!c) return
    paper ??= startPaper(c)
    const loud = Math.min(0.16, 0.05 + speed * 40)
    paper.band.frequency.setTargetAtTime(1900 + Math.min(speed * 5e5, 2400), c.currentTime, 0.03)
    paper.gain.gain.cancelScheduledValues(c.currentTime)
    paper.gain.gain.setTargetAtTime(loud, c.currentTime, 0.012)
    // Falls silent on its own when the hand stops.
    paper.gain.gain.setTargetAtTime(0, c.currentTime + 0.06, 0.03)
  },
  /** The strip lets go. */
  pop() { const c = audio(); if (c) note(c, c.currentTime, 170, 0.16, 0.12) },
  /** The card lands. The same for every card. */
  turn() {
    const c = audio()
    if (c) [330, 440].forEach((f, i) => note(c, c.currentTime + i * 0.09, f, 0.09, 0.7))
  },
  stop() { if (paper) { paper.source.stop(); paper = null } },
}

function note(c: BaseAudioContext, at: number, frequency: number, loud: number, seconds: number) {
  const tone = c.createOscillator()
  const gain = c.createGain()
  tone.frequency.setValueAtTime(frequency, at)
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(loud, at + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
  tone.connect(gain).connect(c.destination)
  tone.start(at)
  tone.stop(at + seconds + 0.02)
}
