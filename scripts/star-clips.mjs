// Puts the footage of the three star games into the site: node scripts/star-clips.mjs <folder>
// The folder has star-<id>.mp4 and, as far as they exist, the same clip smaller and larger: -small (960 wide), the plain
// one (1920) and -xl (2560), and for upright phones all of them once more with -tall. Everything goes to
// public/brand/stars. A set that is new takes the place of the old one completely, so sizes of two films never mix.
// Then it makes what the page needs besides: two light clips for phones, a sharp picture of the beginning, and one of the
// moment the star section starts at. Needs ffmpeg. What the folder does not have stays as it is.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'

/** The same number as SCENE_AT in src/lib/server/stars.ts. */
const SCENE_AT = 2.5
/** What a phone gets: the small windows of its first screen, and the large ones. The first screen has to stay below 1.5 MB there. */
const PHONE = { wide: [['-mini', 512, 200e3], ['-phone', 768, 480e3]], tall: [['-phone', 648, 1e6]] }
const from = process.argv[2], to = path.join(import.meta.dirname, '../public/brand/stars')
if (!from || !existsSync(from)) throw new Error('Say which folder the clips are in.')
mkdirSync(to, { recursive: true })
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', '-threads', '2', ...args], { stdio: 'inherit' })
const width = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim())

const PART = /^(star-[a-z]+(?:-tall)?)(-mini|-phone|-small|-xl)?\.mp4$/
const here = readdirSync(from), sets = Map.groupBy(here.filter((f) => PART.test(f)), (f) => PART.exec(f)[1])
for (const [name, files] of sets) {
  for (const old of readdirSync(to)) if (PART.exec(old)?.[1] === name || [`${name}.webp`, `${name}-scene.webp`].includes(old)) rmSync(path.join(to, old))
  for (const f of files) copyFileSync(path.join(from, f), path.join(to, f))
  const at = (end) => path.join(to, name + end), sizes = files.map((f) => ({ f: path.join(to, f), w: width(path.join(to, f)) })).sort((a, b) => a.w - b.w)
  const best = sizes.at(-1).f, picture = (file, ...when) => ffmpeg(...when, '-i', best, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709:in_range=tv,format=bgra', '-c:v', 'libwebp', '-quality', '86', '-compression_level', '6', file)
  // Through bgra, because webp has other colours than a film has. The still must not jump when the clip starts over it.
  // The server makes all smaller pictures out of these, so they are as large as the largest clip.
  picture(at('.webp'))
  picture(at('-scene.webp'), '-ss', String(SCENE_AT))
  // Out of the next larger one that is there, so the picture is made smaller and never larger.
  for (const [end, w, most] of PHONE[name.endsWith('-tall') ? 'tall' : 'wide']) {
    const source = sizes.find((x) => x.w >= w * 1.2) ?? sizes.at(-1)
    if (existsSync(at(`${end}.mp4`)) || source.w < w) continue
    for (let crf = 26; crf <= 36 && !(statSync(at(`${end}.mp4`), { throwIfNoEntry: false })?.size <= most); crf += 2) ffmpeg('-i', source.f, '-an', '-vf', `fps=30,scale=${w}:-2:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-threads', '2', '-movflags', '+faststart', at(`${end}.mp4`))
  }
  console.log(name, sizes.map((s) => s.w).join(', '))
}
if (!sets.size) throw new Error(`No star-<name>.mp4 in ${from}`)
