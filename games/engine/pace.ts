// Decides how sharp and how rich the picture may be, from the time between two
// frames. No three.js and no browser in here, so a test can play a slow phone
// or a 50 Hz screen to it.

/** The slowest rate that still counts as a screen's own (40 Hz). Anything steadier but slower is looked at as a machine in trouble first. */
const SLOWEST = 25.6
const LOOK = 40

export class Pace {
  /** Share of full resolution, 0.5 to 1. */
  scale: number
  /** 2 high, 1 medium, 0 low. */
  quality: number
  private top: number
  /** The player has picked the quality. Then only the sharpness follows the computer. */
  held = false
  /** A quality above this one was too much here. 2 while nothing was. */
  most = 2
  /** Pictures that took longer than a quarter of a second, one after the other. */
  private stuck = 0; private stuckFor = 0
  private slow = 0; private fast = 0; private mean = 16.7; private settle = 2.5; private wait = 5
  /** Time between two pictures of this screen, once it is known. */
  private beat = 0
  private seen: number[] = []; private even = false
  /** Where the way down began, to see whether it helped at all. */
  private from: { mean: number; scale: number; quality: number } | null = null
  /** The step before the last raise, in case it was too much. */
  private back: { scale: number; quality: number; left: number } | null = null
  /** A pace no lower picture can change: a phone that saves power, a browser held at 30. */
  private accept = 0
  /** Time in scripts, evened out, and whether the scripts are what holds the pictures up. Drawing calls are scripts too. */
  private work = 0; private heavy = false

  /** `least` is how small the picture gets before shadows and depth go too. */
  constructor(o: { scale?: number; quality?: number; least?: number; top?: number; most?: number } = {}) { this.scale = o.scale ?? 1; this.quality = o.quality ?? 2; this.top = Math.max(this.quality, o.top ?? this.quality); this.most = o.most ?? 2; this.least = o.least ?? 0.6 }
  private readonly least: number

  /** The frame time it aims at, in milliseconds. Never better than 60 a second. */
  get aim() { return Math.max(16.7, this.beat, this.accept) }

  /** Holds one quality, or lets it follow the computer again. */
  hold(quality: number | null) { this.held = quality !== null; if (quality !== null) this.quality = quality; else this.most = 2; this.from = this.back = null; this.accept = this.slow = this.fast = 0; this.wait = 5; this.settle = 1 }

  /**
   * Once per frame: time since the last frame and time spent in scripts, in milliseconds. Tells whether scale or quality has changed.
   * calm: nobody is playing right now. A higher quality builds shaders, and that second must not come in the middle of a run.
   */
  step(frame: number, script: number, calm = true): 'scale' | 'quality' | null {
    // One long picture is a hidden tab or a level being built. Several in a row are a computer that cannot do this at all.
    if (frame > 250) { if (frame > 4000) return null; this.stuck++; this.stuckFor += frame; return this.stuck >= 3 && this.stuckFor > 1500 ? this.fall() : null }
    this.stuck = this.stuckFor = 0
    this.work += (Math.min(script, frame) - this.work) * 0.05
    this.learn(frame)
    if (this.settle > 0) { this.settle -= frame / 1000; this.mean = Math.min(frame, this.aim); return null }
    this.mean += (frame - this.mean) * 0.05
    const dt = frame / 1000, aim = this.aim
    if (this.back && (this.back.left -= dt) <= 0) { this.back = null; this.wait = Math.max(5, this.wait * 0.7) }
    if (this.mean > Math.max(18.4, aim * 1.12) ) { if (!this.slow) this.heavy = this.work >= aim * 0.66; this.slow += dt; this.fast = 0 } else if (this.mean < Math.max(17.2, aim * 1.05)) { this.fast += dt; this.slow = 0 } else this.slow = this.fast = 0
    if (this.slow > 1) return this.down()
    // Fast again: a pace that was accepted because nothing helped is over.
    if (this.accept && this.mean < this.accept * 0.8) this.accept = 0
    if (this.fast > this.wait) return this.up(calm)
    return null
  }

  /** Straight to the lightest picture. */
  private fall() {
    this.stuck = this.stuckFor = 0; this.back = this.from = null
    const was = { scale: this.scale, quality: this.quality }
    this.scale = Math.min(this.scale, 0.5); if (!this.held) this.quality = 0
    return this.changed(was)
  }
  private down() {
    const was = { scale: this.scale, quality: this.quality }
    // Twice too slow is not a matter of small steps: every one of them is a second of a game nobody can play.
    const far = this.mean > this.aim * 1.9
    if (this.back) { if (this.back.quality < this.quality) this.most = this.back.quality; this.scale = this.back.scale; this.quality = this.back.quality; this.back = null; this.wait = Math.min(120, this.wait * 2); return this.changed(was) }
    if (!this.from) { this.from = { mean: this.mean, ...was }; this.wait = Math.min(60, this.wait * 2) }
    // A slow processor gains nothing from fewer dots, only from fewer things to draw.
    if (this.heavy) { if (this.lower) this.quality = far ? 0 : this.quality - 1; else this.settled() }
    else if (this.scale > this.least + 0.02) { this.scale = far ? this.least : Math.max(this.least, this.scale * 0.85); if (far && this.lower) this.quality-- }
    else if (this.lower) this.quality--
    else if (this.scale > 0.5) this.scale = 0.5
    else this.settled()
    return this.changed(was)
  }
  private get lower() { return this.quality > 0 && !this.held }
  private settled() {
    const f = this.from!; this.from = null; this.slow = 0; this.accept = this.mean
    // The whole way down has changed nothing. Then it is not the picture, and the player gets it back.
    if (this.mean > f.mean * 0.94) { this.scale = f.scale; this.quality = f.quality }
  }
  private up(calm: boolean) {
    const was = { scale: this.scale, quality: this.quality }
    this.from = null
    if (this.scale < 1) this.scale = Math.min(1, this.scale / 0.85)
    else if (this.quality < Math.min(this.top, this.most) && !this.held) { if (!calm) return null; this.quality++ }
    else { this.fast = 0; return null }
    this.back = { ...was, left: 12 }
    return this.changed(was)
  }
  private changed(was: { scale: number; quality: number }) {
    this.slow = this.fast = 0
    if (was.scale === this.scale && was.quality === this.quality) return null
    this.settle = 0.5
    return was.quality === this.quality ? 'scale' : 'quality'
  }

  /** The rhythm of the screen shows in the frames that come evenly. */
  private learn(frame: number) {
    this.seen.push(frame)
    if (this.seen.length < LOOK) return
    const s = this.seen.sort((a, b) => a - b), mid = s[LOOK >> 1]!
    this.even = s[(LOOK * 3) >> 2]! - s[LOOK >> 2]! < 1.6 && s[LOOK - 4]! - s[3]! < 5
    this.seen = []
    // A processor that is busy all the time comes evenly too: that is no screen.
    if (!this.even || mid > SLOWEST || mid < 3 || (this.work > mid * 0.6 && mid > this.beat)) return
    if (!this.beat || mid < this.beat * 0.97) { this.beat = mid; return }
    // Two or three times the known beat is a machine that misses pictures. Anything between is another screen, or one that saves power.
    const times = mid / this.beat
    if (Math.abs(times - Math.round(times)) > 0.06) this.beat = mid
  }
}
