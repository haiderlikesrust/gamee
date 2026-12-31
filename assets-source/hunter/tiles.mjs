// Cloth, leather and felt out of our own reference pictures: small pieces laid side by side so that no seam shows, endless in both directions.
// node tiles.mjs <folder of the pictures> <folder for the results>
import sharp from 'sharp'; sharp.concurrency(2)
const [REF, OUT] = process.argv.slice(2), N = 512
let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
// name: pieces [picture, x, y, w, h], zoom of the source, block
const T = {
  wax: { from: [['C-details', 1122, 722, 296, 196], ['C-details', 1104, 574, 340, 74], ['C-details', 604, 664, 150, 124]], zoom: 1.5, block: 110, flat: 22 },
  pack: { from: [['D-rucksack-hat', 268, 612, 130, 262], ['D-rucksack-hat', 236, 66, 130, 80], ['D-rucksack-hat', 730, 700, 180, 150]], zoom: 1.5, block: 110, flat: 26 },
  strap: { from: [['C-details', 820, 730, 36, 100], ['C-details', 804, 870, 40, 90], ['D-rucksack-hat', 228, 600, 24, 70], ['D-rucksack-hat', 408, 600, 26, 74]], zoom: 2, block: 46, flat: 14 },
  glove: { from: [['C-details', 1094, 232, 132, 104], ['C-details', 1348, 262, 48, 90]], zoom: 2, block: 88, flat: 16 },
  boot: { from: [['C-details', 82, 704, 112, 86]], zoom: 2, block: 88, flat: 14 },
  mud: { from: [['C-details', 60, 832, 78, 66], ['C-details', 362, 856, 96, 50]], zoom: 2, block: 72, flat: 18 },
  felt: { from: [['C-details', 624, 48, 190, 50], ['D-rucksack-hat', 1272, 748, 86, 110], ['D-rucksack-hat', 1176, 390, 34, 90]], zoom: 1.7, block: 72, flat: 16 },
  knit: { from: [['C-details', 162, 238, 206, 84], ['C-details', 640, 234, 270, 40]], zoom: 1.7, block: 100, flat: 14 },
  cord: { from: [['C-details', 594, 352, 100, 56]], zoom: 2, block: 84, flat: 14 },
  blanket: { from: [['D-rucksack-hat', 256, 358, 160, 116], ['D-rucksack-hat', 256, 872, 164, 100]], zoom: 1.6, block: 100, flat: 18 },
}
async function piece([n, x, y, w, h], zoom, flat) {
  const q = sharp(`${REF}/${n}.png`).extract({ left: x, top: y, width: w, height: h }).removeAlpha(), W = Math.round(w * zoom), H = Math.round(h * zoom), d = await q.resize(W, H, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer(), low = await sharp(await sharp(d, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer()).blur(flat * zoom).removeAlpha().raw().toBuffer()
  // Light and shade of the photographed fold go, the cloth stays.
  const o = new Float32Array(W * H * 3); for (let c = 0; c < 3; c++) { let m = 0; for (let i = 0; i < W * H; i++) m += low[i * 3 + c]; m /= W * H; for (let i = 0; i < W * H; i++) o[i * 3 + c] = d[i * 3 + c] * ((m + 4) / (low[i * 3 + c] + 4)) } return { W, H, o }
}
function quilt(src, B) {
  const step = N / Math.round(N / (B * 0.66)), S = Math.round(step), out = new Float32Array(N * N * 3), have = new Uint8Array(N * N), O = B - S, k = Math.round(N / S)
  for (let by = 0; by < k; by++) for (let bx = 0; bx < k; bx++) {
    const ox = Math.round(bx * N / k), oy = Math.round(by * N / k), at = (x, y) => ((oy + y) % N) * N + ((ox + x) % N); let best = 1e30, pick = null
    for (let t = 0; t < 420; t++) {
      const p = src[Math.floor(rnd() * src.length)]; if (p.W < B || p.H < B) continue; const px = Math.floor(rnd() * (p.W - B + 1)), py = Math.floor(rnd() * (p.H - B + 1)), f = rnd() > 0.5 && !p.cord; let e = 0, c = 0
      for (let y = 0; y < B; y += 3) for (let x = 0; x < B; x += 3) { const a = at(x, y); if (!have[a]) continue; const q = ((py + y) * p.W + px + (f ? B - 1 - x : x)) * 3; for (let i = 0; i < 3; i++) e += (out[a * 3 + i] - p.o[q + i]) ** 2; c++ }
      e /= c || 1; if (!c) e = rnd(); if (e < best) { best = e; pick = { p, px, py, f } }
    }
    const { p, px, py, f } = pick, sq = (x, y, i) => p.o[((py + y) * p.W + px + (f ? B - 1 - x : x)) * 3 + i], err = (x, y) => { const a = at(x, y); if (!have[a]) return 0; let e = 0; for (let i = 0; i < 3; i++) e += (out[a * 3 + i] - sq(x, y, i)) ** 2; return e }
    // The cheapest line through each strip where pieces lie over each other.
    const cut = (get) => { const D = Array.from({ length: B }, () => new Float32Array(O)), line = new Int32Array(B); for (let y = 0; y < B; y++) for (let x = 0; x < O; x++) D[y][x] = get(x, y) + (y ? Math.min(D[y - 1][x], D[y - 1][Math.max(0, x - 1)], D[y - 1][Math.min(O - 1, x + 1)]) : 0); let x = D[B - 1].indexOf(Math.min(...D[B - 1])); for (let y = B - 1; y >= 0; y--) { line[y] = x; if (y) { let b = x; for (const q of [x - 1, x + 1]) if (q >= 0 && q < O && D[y - 1][q] < D[y - 1][b]) b = q; x = b } } return line }
    const L = bx ? cut((x, y) => err(x, y)) : null, U = by ? cut((x, y) => err(y, x)) : null, R = bx === k - 1 ? cut((x, y) => err(B - 1 - x, y)) : null, D = by === k - 1 ? cut((x, y) => err(y, B - 1 - x)) : null
    for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
      const a = at(x, y); let w = 1; const e = (d) => Math.max(0, Math.min(1, d / 3 + 0.5)); if (have[a]) { if (L && x < O) w = Math.min(w, e(x - L[y])); if (U && y < O) w = Math.min(w, e(y - U[x])); if (R && B - 1 - x < O) w = Math.min(w, e(B - 1 - x - R[y])); if (D && B - 1 - y < O) w = Math.min(w, e(B - 1 - y - D[x])) }
      for (let i = 0; i < 3; i++) out[a * 3 + i] = out[a * 3 + i] * (1 - w) + sq(x, y, i) * w; have[a] = 1
    }
  }
  return out
}
for (const [n, t] of Object.entries(T)) {
  const src = []; for (const f of t.from) { const p = await piece(f, t.zoom, t.flat); p.cord = n === 'cord'; src.push(p) }
  // Every piece gets the same mean and spread.
  const mean = [0, 0, 0]; let c = 0; for (const p of src) for (let i = 0; i < p.o.length; i += 3) { for (let k = 0; k < 3; k++) mean[k] += p.o[i + k]; c++ } mean.forEach((_, k) => (mean[k] /= c)); for (const p of src) for (let k = 0; k < 3; k++) { let m = 0; const q = p.o.length / 3; for (let i = 0; i < q; i++) m += p.o[i * 3 + k]; m /= q; for (let i = 0; i < q; i++) p.o[i * 3 + k] += mean[k] - m }
  const B = Math.min(t.block, ...[Math.max(...src.map((p) => Math.min(p.W, p.H)))]), o = quilt(src, B); await sharp(Buffer.from(Uint8ClampedArray.from(o)), { raw: { width: N, height: N, channels: 3 } }).png().toFile(`${OUT}/${n}.png`); console.log(n, B, mean.map((v) => Math.round(v)).join(' '))
}
