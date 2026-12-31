"""Puts the hunter together out of the fallen cloth and the solids.
blender --background -t 2 --python build.py -- <folder with cloth> <folder of the reference pictures> <folder for the results>"""
import bpy, sys, os, json, time
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from body import arm, leg, JOINTS, BENT_ARM
CLOTH, REF, OUT = map(os.path.abspath, sys.argv[sys.argv.index('--') + 1:][:3]); T0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True)
def cloth(n): b = np.fromfile(f'{CLOTH}/{n}.f32', '<i4', 2); return np.fromfile(f'{CLOTH}/{n}.f32', '<f4', offset=8).reshape(b[0], b[1], 3).astype(float)
def picture(path):
    i = bpy.data.images.load(path); i.colorspace_settings.name = 'Non-Color'; w, h = i.size; a = np.empty(w * h * 4, 'f'); i.pixels.foreach_get(a); return a.reshape(h, w, 4)[::-1, :, :3]
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)

# ---- Bones ----------------------------------------------------------------------------------------------------------
B = Bones(); J = {k: eng(v[1]) for k, v in JOINTS.items()}
for k in ('hips', 'spine_1', 'spine_2', 'chest', 'neck', 'head', 'shoulder.L', 'shoulder.R', 'pack'): B.add(k, frame(J[k]))
B.add('belt', frame(J['hips']))
DIG = json.load(open(CLOTH + '/solids.json')); SIDES = ((1, '.L'), (-1, '.R'))
for s, k in SIDES:
    B.add('hand' + k)
    for f, d in enumerate(DIG['digits']):
        at = V(*d['at']); q = np.array([d['x'], d['y'], d['z']]).T; mir = np.diag([-1., 1, 1])
        for j in range(3):
            m = np.eye(4); m[:3, :3] = q if s < 0 else mir @ q @ mir; m[:3, 3] = (at if s < 0 else mir @ at); B.add(f'finger{f}{j}{k}', m); at = at + V(*d['z']) * d['len'][j]
    # Where the glove meets the sleeve it follows the forearm.
    B.add('wrist' + k)
for s, k in SIDES: B.add('foot' + k, frame(J['foot' + k])); B.add('toe' + k, frame(J['toe' + k])); B.add('shin' + k)
ARM = [-.05, .03, .10, .16, .21, .25, .294, .335, .38, .425, .47, .515, .57]; LEG = [-.04, .08, .20, .30, .36, .403, .4437, .485, .53, .58, .65, .73, .82]; UP = {}
LIMB = {}
for s, k in SIDES:
    r = [eng(q) for q in arm(s)[:3]]; b = [eng(q) for q in arm(s, BENT_ARM)[:3]]; h = unit(np.cross(r[1] - r[0], r[2] - r[1])); LIMB['arm' + k] = (r, b, h, h, ARM)
    r = [eng(q) for q in leg(s)]; b = [eng(q) for q in leg(s, True)]; u = unit(r[1] - r[0]); h = unit(V(1, 0, 0) - u * u[0]); u = unit(b[1] - b[0]); hb = unit(V(1, 0, 0) - u * u[0]); LIMB['leg' + k] = (r, b, h, hb, LEG)
for n, (r, b, h, hb, ss) in LIMB.items(): UP[n] = len(B.names); [B.add(f'{n}{i}', m) for i, m in enumerate(limb(*r, h, ss))]
for s, k in SIDES: r, b, h, hb, ss = LIMB['leg' + k]; B.rest[B['shin' + k]] = limb(*r, h, [.75])[0]
def ringweights(ss, s, base):
    s = np.clip(s, ss[0], ss[-1] - 1e-6); i = np.clip(np.searchsorted(ss, s, 'right') - 1, 0, len(ss) - 2); a = np.array(ss); t = (s - a[i]) / (a[i + 1] - a[i]); b = np.zeros((len(s), 4), int); w = np.zeros((len(s), 4)); b[:, 0] = base + i; b[:, 1] = base + i + 1; w[:, 0] = 1 - t; w[:, 1] = t; return b, w
def rigid(n, name): b = np.zeros((n, 4), int) + B[name]; w = np.zeros((n, 4)); w[:, 0] = 1; return b, w
def mix(n, names, W):
    b = np.array([[B[q] for q in names]] * n); w = np.stack([np.broadcast_to(np.asarray(q, float), (n,)) for q in W], 1); o = np.argsort(-w, 1)[:, :4]; b = np.take_along_axis(b, o, 1); w = np.take_along_axis(w, o, 1)
    if b.shape[1] < 4: k = 4 - b.shape[1]; b = np.c_[b, np.zeros((n, k), int)]; w = np.c_[w, np.zeros((n, k))]
    return b, w / w.sum(1, keepdims=True)
def trunk(p, pack=None):
    """Weights for what lies on the trunk; p in the space of the file."""
    x, y = p[:, 0], p[:, 1]; z = np.zeros(len(p)); a = [(1.13, 0), (1.22, 1), (1.345, 2)]; w = [np.zeros(len(p)) for _ in range(3)]; t = np.interp(y, [q[0] for q in a], [0, 1, 2]); [np.copyto(w[i], np.clip(1 - np.abs(t - i), 0, 1)) for i in range(3)]
    sh = .62 * smooth((np.abs(x) - .06) / .11) * smooth((y - 1.36) / .11); e = 0 * y if pack is None else pack; nk = smooth((y - 1.535) / .06) * .5 * smooth((.12 - np.abs(x)) / .05); c = w[2]; return mix(len(p), ['belt', 'spine_2', 'chest', 'shoulder.L', 'shoulder.R', 'neck', 'pack'], [q * (1 - e) for q in (w[0], w[1], c * (1 - sh) * (1 - nk), c * sh * (x > 0), c * sh * (x <= 0), c * (1 - sh) * nk)] + [e])

# ---- Cloth that swings: a coarse net whose points are bones ----------------------------------------------------------
NETS = []
def net(name, P, wrap_at=None, weld_rows=0):
    """P: rows x columns in the space of the file, row 0 is held. Bones are named name_row_column."""
    m, n = P.shape[:2]; base = len(B.names)
    for F in netframes(P, wrap_at, weld_rows): B.add(f'{name}_{len(B.names) - base}', F)
    NETS.append(dict(name=name, rows=m, cols=n, first=base, half=wrap_at or 0, weld=weld_rows)); return base
def netframes(P, half=None, weld=0):
    m, n = P.shape[:2]; out = []
    for j in range(m):
        for i in range(n):
            lo, hi = (0, n - 1) if not half else ((0, half - 1) if i < half else (half, n - 1)); a, b = max(lo, i - 1), min(hi, i + 1); X = P[j, b] - P[j, a]
            if half and j < weld and i % half == half - 1: o = n - 1 if i < half else half - 1; X = (P[j, o - 1] - P[j, i - 1])
            if half and i >= half: X = -X
            Y = P[max(j - 1, 0), i] - P[min(j + 1, m - 1), i]; Y = Y / np.linalg.norm(Y); X = X - Y * X.dot(Y); X = X / np.linalg.norm(X); out.append(frame(P[j, i], X, Y, np.cross(X, Y)))
    return out
def netweights(base, m, n, r, c):
    r = np.clip(r, 0, m - 1 - 1e-6); c = np.clip(c, 0, n - 1 - 1e-6); j, i = np.floor(r).astype(int), np.floor(c).astype(int); u, v = c - i, r - j; b = np.stack([base + j * n + i, base + j * n + i + 1, base + (j + 1) * n + i, base + (j + 1) * n + i + 1], 1); return b, np.stack([(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], 1)

# ---- Shade: how much open sky a point sees ----------------------------------------------------------------------------
TREE = None
def plain_tris(m, n, wrap=False): return gridtris(range(m), range(n), n, wrap)
def tree(list_):
    global TREE; v, f, k = [], [], 0
    for p, t in list_: v.append(p); f.append(t + k); k += len(p)
    v = np.concatenate(v); f = np.concatenate(f); TREE = BVHTree.FromPolygons([tuple(q) for q in v], [tuple(int(x) for x in q) for q in f], all_triangles=True)
RAYS = []
for i in range(26): y = (i + .5) / 26; a = i * 2.399963; r = np.sqrt(1 - y * y); RAYS.append((r * np.cos(a), r * np.sin(a), y))
RAYS = np.array(RAYS)
def open_sky(p, n, far=.22, off=.005):
    p = p.reshape(-1, 3); n = n.reshape(-1, 3); a = unit(np.cross(n, np.where(np.abs(n[:, 2:3]) < .9, [[0, 0, 1.]], [[1., 0, 0]]))); b = np.cross(n, a); o = np.empty(len(p)); w = RAYS[:, 2] + .15
    for i in range(len(p)):
        D = RAYS[:, :1] * a[i] + RAYS[:, 1:2] * b[i] + RAYS[:, 2:] * n[i]; s = Vector(p[i] + n[i] * off); h = 0
        for q in range(len(D)):
            t = TREE.ray_cast(s, Vector(D[q]), far)[3]
            if t is not None: h += w[q] * (1 - t / far) ** .6
        o[i] = 1 - h / w.sum()
    return o

# ---- A garment: grid in, everything else follows ------------------------------------------------------------------------
A, M = Atlas(2048), Mesh(); QUALITY = float(os.environ.get('QUALITY', .775))
def lengths(P): u = np.linalg.norm(np.diff(P, axis=1), axis=2).mean(0); v = np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1); return np.r_[0, np.cumsum(u)], np.r_[0, np.cumsum(v)]
def around(U, W, s, seed, wide, wrap):
    """Noise that meets itself again where a tube closes."""
    if not wrap: return noise2(U, W, s, seed)
    k = smooth((U / wide - .75) / .25); return (noise2(U, W, s, seed) * (1 - k) + noise2(U - wide, W, s, seed) * k) / np.sqrt(k * k + (1 - k) ** 2)
def stitch(d, along, w=.0011, long=.0036, gap=.0014):
    """A row of stitches where d is 0: 1 on the thread."""
    return bump(d, w) * (np.mod(along, long + gap) < long)
def ridge(P, N, k, wrap):
    """How much a place stands out of its surroundings, about metres."""
    Q = P.copy()
    for _ in range(k):
        q = np.pad(Q, ((1, 1), (0, 0), (0, 0)), 'edge'); q = np.concatenate([q[:, -1:], q, q[:, :1]], 1) if wrap else np.pad(q, ((0, 0), (1, 1), (0, 0)), 'edge'); Q = (q[1:-1, 1:-1] * 2 + q[2:, 1:-1] + q[:-2, 1:-1] + q[1:-1, 2:] + q[1:-1, :-2]) / 6
    return ((P - Q) * N).sum(-1)
WEAR = {'wax': (1.62, 1.5, 1.28), 'canvas': (1.45, 1.4, 1.3), 'leather': (1.5, 1.4, 1.25), 'glove': (1.8, 1.6, 1.4), 'felt': (1.35, 1.33, 1.28), 'knit': (1.2, 1.2, 1.18), 'wool': (1.25, 1.25, 1.25), 'cord': (1.4, 1.35, 1.3), 'plain': (1.2, 1.2, 1.2), 'wood': (1.2, 1.2, 1.2)}
def garment(name, P, size, layer, weight, wrap=False, out=1, px=1.1, draw=None, tint=(1, 1, 1), rough=.8, mud=None, P2=None, unpose=None, limb_=0, lips='', thick=.0035, hole=None, wear=1., sky=None, tile=None, chart=None, turn_tile=False, clean_=False, levels=1, depth=.02, seed=1, soft=0.):
    """P: fine grid, rows x columns, work space. size: rows and columns of the finest level, each a multiple of 4 (plus the last line). weight(j, i, p): bones for places given in shares of the grid.
    lips: edges that are folded in: b first row, t last row, l first column, r last column. draw(d): paints; gets U, W in metres and the fields."""
    m, n = P.shape[:2]; N = gridnormal(P, wrap, out); s = open_sky(P[::2, ::2], N[::2, ::2]).reshape(P[::2, ::2].shape[:2]) if sky is None else np.full(P[::2, ::2].shape[:2], sky); s = soft + (1 - soft) * s; U, W = lengths(P)
    # What lies under another garment is dark, but its edge is soft and a little light stays: cloth moves.
    s = .2 + .8 * soften(s[..., None], 5)[..., 0]
    px = px * QUALITY
    if wrap: U = np.r_[U, U[-1] + np.linalg.norm(P[:, 0] - P[:, -1], axis=1).mean()]
    w, h = (int(round(U[-1] / .001 * px)), int(round(W[-1] / .001 * px))); r = chart or A.room(w, h); w, h = r[2:]
    if chart is None:
        up = lambda f, wr=wrap: resample(f, h, w, wr) if not wr else resample(f, h, w, True); SK = np.clip(up(s), 0, 1); R1, R2 = up(ridge(P, N, 5, wrap)), up(ridge(P, N, 26, wrap)); uu = np.interp(np.linspace(0, 1, w), np.linspace(0, 1, len(U)), U)[None] + np.zeros((h, 1)); ww = np.interp(np.linspace(0, 1, h), np.linspace(0, 1, m), W)[:, None] + np.zeros((1, w))
        d = dict(U=uu, W=ww, wide=U[-1], long=W[-1], sky=SK, colour=np.ones((h, w, 3)), height=np.zeros((h, w)), rough=np.zeros((h, w)), rub=np.zeros((h, w)), w=w, h=h, r1=R1, r2=R2)
        g = around(uu, ww, .05, seed, U[-1], wrap) * .5 + around(uu, ww, .012, seed + 5, U[-1], wrap) * .5; d['rub'] += np.clip(R1 / .0016, 0, 1.4) * .5 + np.clip(R2 / .007, 0, 1.2) * .4
        if draw: draw(d)
        rub = smooth((d['rub'] * wear + g * .34 - .30) / 1.15) if not clean_ else 0 * g; L = np.array(WEAR[layer]); c = d['colour'] * (1 + (L - 1) * rub[..., None] * .8); valley = np.clip(-R1 / .0016, 0, 1) * .25 + np.clip(-R2 / .008, 0, 1) * .2; shade = np.clip(SK * 1.12, 0, 1) ** 1.25 * (1 - valley); c = c * (shade * (1 + .09 * around(uu, ww, .11, seed + 9, U[-1], wrap)))[..., None]
        A.put(r, c, d['height'] * 1.0, 1 / px * .001, d['rough'] + rub * .06 + .04 * g)
    # Mesh.
    H, K = size; G = resample(np.concatenate([P, N], 2), H + 1, K if wrap else K + 1, wrap); 
    if wrap: G = np.concatenate([G, G[:, :1]], 1)
    p, nn = G[..., :3], unit(G[..., 3:]); jj, ii = np.meshgrid(np.linspace(0, 1, H + 1), np.linspace(0, 1, K + 1), indexing='ij'); q2 = None
    if P2 is not None:
        N2 = gridnormal(P2, wrap, out); G2 = resample(np.concatenate([P2, N2], 2), H + 1, K if wrap else K + 1, wrap); G2 = np.concatenate([G2, G2[:, :1]], 1) if wrap else G2; q2 = [G2[..., :3], unit(G2[..., 3:])]
    keepr, keepc = [0, H], [0, K]; rows, cols = picks(H + 1, levels, keep=keepr), picks(K + 1, levels, keep=keepc); L = [p, nn, jj, ii] + (q2 or [])
    def fold(L, axis, end):
        # Two more lines: over the edge, and back inside.
        o = []; e, q = (0, 1) if end == 0 else (-1, -2); take = lambda a, k: np.take(a, [k], axis); a_, b_ = take(L[0], e), take(L[0], q); go = unit(b_ - a_)
        for k, a in enumerate(L):
            x = take(a, e)
            if k in (0, 4): nq = take(L[k + 1], e); x1 = x - nq * thick; g_ = unit(take(a, q) - x); x2 = x1 + g_ * depth - nq * .001; add = [x1, x2]
            elif k in (1, 5): g_ = unit(take(L[k - 1], q) - take(L[k - 1], e)); add = [unit(-g_ - x * .4), -x]
            else: add = [x, x]
            add = np.concatenate(add[::-1] if end == 0 else add, axis); o.append(np.concatenate([add, a] if end == 0 else [a, add], axis))
        return o
    for c in lips:
        ax = 0 if c in 'bt' else 1; e = 0 if c in 'bl' else 1; L = fold(L, ax, e); lines = rows if ax == 0 else cols
        for l in range(3): lines[l] = ([0, 1] + [x + 2 for x in lines[l]]) if e == 0 else (lines[l] + [lines[l][-1] + 1, lines[l][-1] + 2])
        if hole is not None and ax == 1: hole = (lambda f: lambda i: f(i))(hole)
    p, nn, jj, ii = L[:4]; nr, nc = p.shape[:2]; pf, nf = eng(p.reshape(-1, 3)), eng(nn.reshape(-1, 3)); jf, iff = jj.ravel(), ii.ravel(); b, wt = weight(jf, iff, pf); extra = {}
    if q2: extra = dict(zip(('p2', 'n2'), unpose(eng(L[4].reshape(-1, 3)), eng(L[5].reshape(-1, 3)), b, wt)))
    tr = [facing(pf, nf, gridtris(rows[l], cols[l], nc, hole=None if hole is None else hole(cols[l]))) for l in range(3)]; uv = A.uv(r, iff, jf); tl = np.stack([np.interp(iff, np.linspace(0, 1, len(U)), U), np.interp(jf, np.linspace(0, 1, m), W)], -1); tl = tl[:, ::-1] if turn_tile else tl
    if wrap: q = SIZE[layer]; tl[:, 0] *= max(1, round(U[-1] / q)) * q / U[-1]
    M.add(name, pf, nf, tr, uv, tl + (seed * .37 % 1), layer, rough, 0, 1, tint, 0 if mud is None else mud(pf), b, wt, limb=limb_, **extra); return dict(P=P, N=N, chart=r, U=U, W=W, w=weight)
def at(g, j, i):
    """Place and normal on a garment, given in shares of its grid."""
    P, N = g['P'], g['N']; m, n = P.shape[:2]; y, x = np.clip(np.asarray(j, float) * (m - 1), 0, m - 1.001), np.clip(np.asarray(i, float) * (n - 1), 0, n - 1.001); a, b = y.astype(int), x.astype(int); u, v = (y - a)[..., None], (x - b)[..., None]; f = lambda Q: (Q[a, b] * (1 - v) + Q[a, b + 1] * v) * (1 - u) + (Q[a + 1, b] * (1 - v) + Q[a + 1, b + 1] * v) * u; return f(P), unit(f(N))

def soften(P, k):
    for _ in range(k): q = np.pad(P, ((1, 1), (1, 1), (0, 0)), 'edge'); P = (q[1:-1, 1:-1] * 2 + q[2:, 1:-1] + q[:-2, 1:-1] + q[1:-1, 2:] + q[1:-1, :-2]) / 6
    return P
# ---- The coat ------------------------------------------------------------------------------------------------------------
coat = cloth('coat'); Nc = coat.shape[1] // 2; halfs = [coat[:, :Nc], coat[:, Nc:]]; SL = {k: cloth('sleeve' + k) for k in 'LR'}; SB = {k: cloth('sleeve' + k + 'bent') for k in 'LR'}; LG = {k: cloth('leg' + k) for k in 'LR'}; LB = {k: cloth('leg' + k + 'bent') for k in 'LR'}; cape, scarf, sack, flap = (cloth(k) for k in ('cape', 'scarf', 'sack', 'flap'))
tree([(q.reshape(-1, 3), plain_tris(*q.shape[:2], w)) for q, w in [(halfs[0], 0), (halfs[1], 0), (SL['L'], 1), (SL['R'], 1), (LG['L'], 1), (LG['R'], 1), (cape, 0), (scarf, 1), (sack, 1), (flap, 0)]])
def lay(P, under_, wrap, gap, most=.05, out=1):
    """Lifts a garment off the one it lies on. gap: metres between the two; negative keeps it below."""
    N = gridnormal(under_, wrap, out); kd = KDTree(under_.shape[0] * under_.shape[1]); q = under_.reshape(-1, 3); [kd.insert(Vector(x), i) for i, x in enumerate(q)]; kd.balance(); n = N.reshape(-1, 3); o = P.reshape(-1, 3).copy(); move = np.zeros(len(o))
    for i, x in enumerate(o):
        near = kd.find_n(Vector(x), 4)
        if near[0][2] > most: continue
        d = np.mean([np.dot(x - q[k], n[k]) for _, k, _ in near]); move[i] = max(0, gap - d) if gap > 0 else min(0, gap - d)
    M_ = soften(soften(move.reshape(*P.shape[:2], 1), 2), 0)[..., 0]; keep = np.abs(M_) > np.abs(move.reshape(P.shape[:2])); M_ = np.where(keep, M_, move.reshape(P.shape[:2])); m_ = np.array([n[kd.find(Vector(x))[1]] for x in o]).reshape(P.shape); return P + m_ * M_[..., None]
flap = lay(flap, sack, True, .0075)
# Nothing may come through the cape when he moves: what lies under it keeps well below.
cu, cv = cape.shape[:2]
for k in 'LR': q = lay(SL[k], cape, False, -.026, .055); SB[k] = SB[k] + q - SL[k]; SL[k] = q
halfs = [(lambda a_, b_, w_: a_ * (1 - w_) + b_ * w_)(lay(q, cape, False, -.013, .04), lay(q, cape, False, -.042, .07), smooth(q[..., 1:2] / .05)) for q in halfs]
def blouse(q):
    """Worn cloth hangs a little over the belt, most at the sides, hardly under the rucksack."""
    x, y, z = q[..., 0], q[..., 1] + .012, q[..., 2]; a = np.arctan2(np.abs(x), -y); w = smooth((z - 1.128) / .035) * (1 - smooth((z - 1.19) / .19)); side = .35 + .65 * smooth(a / .7) - .75 * smooth((a - 1.9) / .7); n = around(a * .2 + .3, z, .055, 77 + int(x.mean() > 0), 9, False); o = np.stack([x, y, 0 * x], -1); o = unit(o); return q + o * (w * (.030 * side + .005 * n))[..., None] - V(0, 0, 1) * (w * .012 * side)[..., None]
halfs = [blouse(q) for q in halfs]
BELT = 1.122; ROWS, COLS = 10, 11; TOPZ = 1.10; z0, z1 = coat[..., 2].reshape(len(coat), -1).mean(1)[[0, -1]]; zs = coat[..., 2].mean(1); jtop = np.interp(TOPZ, zs, np.arange(len(zs))) / (len(zs) - 1)
net_ = []
for q in halfs: s_ = soften(q, 8); y = np.linspace(jtop, 0, ROWS) * (len(q) - 1); G = resample(s_, 400, COLS); net_.append(G[np.round(y / (len(q) - 1) * 399).astype(int)])
weld = int(np.sum(net_[0][:, 0, 2] > .865)); SK = eng(np.concatenate(net_, 1)); SKIRT = net('skirt', SK, COLS, weld)
def coatweight(h):
    def f(j, i, p):
        low = j < jtop; b, w = trunk(p); b2, w2 = netweights(SKIRT, ROWS, COLS * 2, (jtop - j) / jtop * (ROWS - 1), np.clip(i, 0, 1 - 1e-6) * (COLS - 1) + h * COLS); b[low] = b2[low]; w[low] = w2[low]; bl = (~low) & (p[:, 1] < 1.125); r = rigid(bl.sum(), 'belt'); b[bl], w[bl] = r; return b, w
    return f
def seams(d, *e):
    """e: (distance to the seam, way along it, kind). Two rows of stitches, a raised welt, puckers."""
    g = d['U'] * 0
    for q, a, kind in e:
        if kind == 'hem': s = stitch(q - .017, a) + stitch(q - .0035, a); welt = smooth((.021 - q) / .002); d['height'] += .0009 * welt * (q > -.001) + .0007 * np.sin(a * 420 + 3 * np.sin(a * 60)) * bump(q - .02, .012); d['rub'] += .9 * bump(q, .005) + .25 * welt
        else: s = stitch(np.abs(q) - .0042, a); d['height'] += .0011 * bump(q, .006) + .0005 * np.sin(a * 380 + 2 * np.sin(a * 70)) * bump(np.abs(q) - .008, .01); d['rub'] += .55 * bump(q, .0045)
        g = np.maximum(g, s); d['colour'] *= (1 - .35 * bump(np.abs(q) - (.022 if kind == 'hem' else .007), .003))[..., None]
    d['height'] -= .0004 * g; d['colour'] = d['colour'] * (1 - g[..., None]) + np.array([2.3, 1.85, 1.3]) * g[..., None]
def coatdraw(h):
    def f(d):
        U, W = d['U'], d['W']; z = d['long'] - W; seams(d, (W, U, 'hem'), (U, W, 'hem'), (d['wide'] - U, W, 'seam'), (U - .48 * d['wide'], W, 'seam')); hem = smooth((.16 - W) / .16); d['colour'] *= (1 + (np.array([1.35, 1.2, .95]) - 1) * (hem * (.5 + .5 * noise2(U, W, .04, 3)))[..., None]); d['rub'] += .25 * smooth((z - .0) / -.02)
    return f
PARTS = {}; WAX = (.60, .575, .50)
for h, (q, k) in enumerate(zip(halfs, 'LR')): PARTS['coat' + k] = garment('coat' + k, q, (72, 48), 'wax', coatweight(h), out=1 if h == 0 else -1, draw=coatdraw(h), lips='blr', rough=.8, soft=.5, tint=WAX, mud=lambda p: .42 * smooth((.68 - p[:, 1]) / .14), seed=3 + h)
print('coat', round(time.time() - T0), 's', flush=True)

# ---- Cape ----
CR, CC = 6, 25; g = resample(soften(cape, 6), 101, CC); CAPE = net('cape', eng(g[[100, 82, 62, 41, 20, 0]])); PARTS['cape'] = garment('cape', cape, (16, 96), 'wax', lambda j, i, p: netweights(CAPE, CR, CC, np.interp(j, [0, .2, .41, .62, .82, 1], [5, 4, 3, 2, 1, 0]), i * (CC - 1)), draw=lambda d: seams(d, (d['W'], d['U'], 'hem'), (d['U'], d['W'], 'hem'), (d['wide'] - d['U'], d['W'], 'hem'), (d['U'] - d['wide'] / 2, d['W'], 'seam')), lips='blr', rough=.8, seed=7, wear=1.0, soft=.35, tint=tuple(q * 1.04 for q in WAX))

# ---- Sleeves and trousers: they bend along a line and know two states, straight and bent ------------------------------
def limbpart(name, P, P2, key, size, layer, k, **o):
    r, b, h, hb, ss = LIMB[key]; base = UP[key]; line = [eng(P[j]).mean(0) for j in range(len(P))]; u, v = r[1] - r[0], r[2] - r[1]; Lu, Lv = np.linalg.norm(u), np.linalg.norm(v); s = []
    for q in line: a = np.dot(q - r[0], u) / Lu; c = np.dot(q - r[1], v) / Lv; t = smooth((a - Lu + .05) / .1); s.append(a * (1 - t) + (Lu + c) * t)
    s = np.maximum.accumulate(np.array(s)); rest, bent = np.array(B.rest[base:base + len(ss)]), np.array(limb(*b, hb, ss)); D = bent @ np.linalg.inv(rest)
    def weight(j, i, p): return ringweights(ss, np.interp(j, np.linspace(0, 1, len(s)), s), base)
    def unpose(p, n, bo, w): Q = np.einsum('ij,ijkl->ikl', w[:, :2], D[bo[:, :2] - base]); I = np.linalg.inv(Q); return (np.einsum('ikl,il->ik', I[:, :3, :3], p) + I[:, :3, 3]), unit(np.einsum('ikl,il->ik', I[:, :3, :3], n))
    return garment(name, P, size, layer, weight, wrap=True, P2=P2, unpose=unpose, limb_=k, **o)
def loosen(P, keep, big, seed):
    """Cloth buckles into even diamonds in the solver. Worn trousers do not: take most of that away and lay uneven slanting folds in."""
    S = P.copy()
    for _ in range(70): q = np.concatenate([S[:1], S, S[-1:]], 0); q = np.concatenate([q[:, -1:], q, q[:, :1]], 1); S = (q[1:-1, 1:-1] * 2 + q[2:, 1:-1] + q[:-2, 1:-1] + q[1:-1, 2:] + q[1:-1, :-2]) / 6
    N = gridnormal(S, True, out=1); c = S.mean(1, keepdims=True); N = N * np.sign(((S - c) * N).sum(-1).mean()); r = ((P - S) * N).sum(-1); mean = r.mean(1, keepdims=True); j = np.linspace(0, 1, len(P))[:, None]; i = np.linspace(0, 1, P.shape[1], endpoint=False)[None]; f = 0 * r
    for k, (tilt, lines, amp, place, wide) in enumerate([(.62, 6.1, 1.25, .86, .15), (-.7, 4.6, 1., .73, .2), (.85, 3.3, .8, .5, .22), (-.6, 8.2, .7, .92, .1), (1.3, 2.1, .55, .25, .3)]):
        # Each fold is a slack ring that sags on one side and dies out on the other.
        w = 6.283 * (lines * j + tilt * np.sin(6.283 * i + seed + 1.9 * k) + .13 * np.sin(12.566 * i + 2.3 * seed + k)); f = f + amp * (np.exp(1.6 * (np.cos(w) - 1)) * 2 - .75) * smooth(.62 + .75 * np.sin(6.283 * i + seed * 1.7 + 2.4 * k + 5 * j)) * bump(j - place, wide * 1.6)
    low = .35 + .65 * smooth((j - .4) / .3); t = np.minimum(j / .06, (1 - j) / .03).clip(0, 1); return S + N * (mean + keep * (r - mean) + big * f * low * t)[..., None]
LG = {k: loosen(LG[k], .10, .0068, 1 + 3 * n) for n, k in enumerate('LR')}; LB = {k: loosen(LB[k], .30, .0045, 1 + 3 * n) for n, k in enumerate('LR')}
def cuffdraw(d): seams(d, (d['long'] - d['W'], d['U'], 'hem'), (d['long'] - .062 - d['W'], d['U'], 'hem'), (np.abs(d['U'] - d['wide'] * .52), d['W'], 'seam')); d['rub'] += .5 * bump(d['W'] - d['long'] * .52, .06) * bump(d['U'] / d['wide'] - .55, .2)
def legdraw(d): U, W = d['U'], d['W']; seams(d, (d['long'] - W, U, 'hem'), (np.abs(U - d['wide'] * .27), W, 'seam'), (np.abs(U - d['wide'] * .77), W, 'seam')); d['colour'] *= 1 + .22 * (bump(W / d['long'] - .52, .16) * bump(np.minimum(U, d['wide'] - U) / d['wide'], .17))[..., None]
for i, k in enumerate('LR'):
    PARTS['sleeve' + k] = limbpart('sleeve' + k, SL[k], SB[k], 'arm.' + k, (48, 32), 'wax', 1 + i, soft=.72, draw=cuffdraw, lips='t', rough=.8, seed=11 + i, wear=1., tint=WAX)
    PARTS['leg' + k] = limbpart('leg' + k, LG[k], LB[k], 'leg.' + k, (56, 36), 'canvas', 3 + i, soft=.68, draw=legdraw, lips='t', rough=.96, tint=(.54, .47, .41), px=.95, mud=lambda p: .62 * smooth((.36 - p[:, 1]) / .2), seed=17 + i)
print('limbs', round(time.time() - T0), 's', flush=True)

# ---- Scarf, collar, sweater ----
def neckweight(j, i, p): t = smooth((p[:, 1] - 1.545) / .09); return mix(len(p), ['chest', 'neck', 'head'], [np.clip(1 - t * 2, 0, 1), 1 - np.abs(t * 2 - 1), np.clip(t * 2 - 1, 0, 1)])
# Pulled up at the nape, to the brim of the hat.
zt = scarf[..., 2].max(); scarf[..., 1] -= .035 * smooth(scarf[..., 1] / .05) * smooth((1.565 - scarf[..., 2]) / .035); scarf[..., 2] += .05 * smooth(scarf[..., 1] / .06) * np.clip((scarf[..., 2] - zt + .07) / .07, 0, 1)
PARTS['scarf'] = garment('scarf', scarf, (36, 48), 'knit', neckweight, wrap=True, lips='t', thick=.005, depth=.03, rough=.95, seed=23, wear=.5, px=1.2)
# Collar: its fall is a copy of the upper edge of the cape, laid on it, so it goes wherever the cape goes. Rows: inside of the stand, ridge, fall.
cs = soften(cape, 5); cn = gridnormal(cs, False, 1); NC = 113; W_ = lengths(cape)[1]; s = np.linspace(0, 1, 29)[:, None]; f = np.abs(np.linspace(-1, 1, NC))[None]; tip = smooth((f - .55) / .45); t = np.clip((s - .42) / .58, 0, 1)
down_ = t * (.066 + .030 * tip); vv = 1 - np.interp(down_, W_[-1] - W_[::-1], np.linspace(0, 1, len(W_))); ii_ = np.linspace(0, 1, NC)[None] + 0 * vv
y_, x_ = vv * (cs.shape[0] - 1), ii_ * (cs.shape[1] - 1); a_, b_ = np.clip(y_.astype(int), 0, cs.shape[0] - 2), np.clip(x_.astype(int), 0, cs.shape[1] - 2); u_, w_ = (y_ - a_)[..., None], (x_ - b_)[..., None]; pick = lambda Q: (Q[a_, b_] * (1 - w_) + Q[a_, b_ + 1] * w_) * (1 - u_) + (Q[a_ + 1, b_] * (1 - w_) + Q[a_ + 1, b_ + 1] * w_) * u_
P_, N_ = pick(cs), unit(pick(cn)); mid_ = V(0, .004, 0); inn = P_ * V(1, 1, 0) - mid_; inn = -inn / np.linalg.norm(inn, axis=-1, keepdims=True)
rise = np.interp(s, [0, .16, .30, .42, .55, .75, 1], [-.022, .004, .020, .016, .006, 0, 0])[..., None]; inside = np.interp(s, [0, .16, .30, .42, .6, 1], [.020, .016, .009, .001, 0, 0])[..., None]; off_ = np.interp(s, [0, .30, .42, .6, 1], [0, .003, .011, .0145, .0105])[..., None]
ca = P_ + N_ * off_ + inn * inside + V(0, 0, 1) * rise
def collarweight(j, i, p): q = 1 - np.clip((j - .42) / .58, 0, 1) * (.066 + .030 * smooth((np.abs(i * 2 - 1) - .55) / .45)) / W_[-1]; return netweights(CAPE, CR, CC, np.interp(q, [0, .2, .41, .62, .82, 1], [5, 4, 3, 2, 1, 0]), i * (CC - 1))
PARTS['collar'] = garment('collar', ca, (12, 56), 'cord', collarweight, out=-1, lips='tlr', rough=.92, soft=.4, draw=lambda d: seams(d, (d['long'] - d['W'], d['U'], 'hem'), (d['U'], d['W'], 'hem'), (d['wide'] - d['U'], d['W'], 'hem')), seed=29, thick=.004, tint=(.43, .43, .41), turn_tile=False)
a = np.linspace(-1, 1, 65)[None] * 1.45; z = np.linspace(1.30, 1.575, 33)[:, None]; w, d_, y = table([(1.3, .16, .128, -.008), (1.42, .165, .125, -.006), (1.5, .14, .112, 0), (1.56, .1, .092, .002), (1.6, .09, .085, .002)], z); q = 1 - .2 * smooth((np.abs(a) - .42) / .3); w = w * q; d_ = d_ * q; PARTS['sweater'] = garment('sweater', np.stack([w * np.sin(a), y - d_ * np.cos(a) + .004, z + 0 * a], -1), (8, 24), 'knit', lambda j, i, p: trunk(p), rough=.95, soft=.35, tint=(1.5, 1.5, 1.8), px=.6, wear=.3)

# ---- Pockets on the skirt ----
def pocket(name, half, j0, j1, i0, i1, k):
    """A bag and its flap, laid on the coat; they hang on the same net."""
    g = PARTS['coat' + half]; s = 1 if half == 'L' else -1; v, u = np.meshgrid(np.linspace(0, 1, 25), np.linspace(0, 1, 33), indexing='ij'); pin = coatweight(k)
    J, I = j0 + (j1 - j0) * v, i0 + (i1 - i0) * u; p, n = at(g, J, I); e = np.minimum(np.minimum(u, 1 - u) * 5.0, np.minimum(v * 5, 1)); bag = .004 + .017 * np.sqrt(smooth(e * 1.2)) * (1 - .5 * v) + .003 * np.sin(u * 9 + v * 4) * smooth(e); p = soften(p, 3) + n * bag[..., None]; w = lambda j, i, q: pin(j0 + (j1 - j0) * j, i0 + (i1 - i0) * i, q)
    garment(name, p, (12, 12), 'wax', w, tint=WAX, out=s, lips='lrb', rough=.8, px=1.0, draw=lambda d: seams(d, (d['U'], d['W'], 'hem'), (d['wide'] - d['U'], d['W'], 'hem'), (d['W'], d['U'], 'hem')), seed=31 + k, wear=1.3)
    q0, q1 = j0 + (j1 - j0) * .62, j1 + .012; J = q0 + (q1 - q0) * v; I = i0 - .008 + (i1 - i0 + .016) * u; c = np.minimum(u, 1 - u); J = J + (q1 - q0) * .22 * np.clip(1 - c / .16, 0, 1) * (1 - v); p, n = at(g, J, I); h = (.024 * np.sqrt(smooth(np.minimum(c * 7, 1))) * (1 - .8 * smooth((v - .45) / .5)) + .004 + .004 * (1 - v) * np.sin(u * 5 + 1)); p = soften(p, 3) + n * h[..., None]
    f = garment(name + 'flap', p, (8, 12), 'wax', lambda j, i, q: pin(q0 + (q1 - q0) * j, i0 + (i1 - i0) * i, q), tint=WAX, out=s, lips='lrb', rough=.8, px=1.0, draw=lambda d: seams(d, (d['U'], d['W'], 'hem'), (d['wide'] - d['U'], d['W'], 'hem'), (d['W'], d['U'], 'hem')), seed=33 + k, wear=1.4); P, N = at(f, np.array([.25]), np.array([.5])); b, w = pin(np.array([q0 + (q1 - q0) * .25]), np.array([(i0 + i1) / 2]), eng(P)); knob(name + 'snap', P[0], N[0], .0075, .004, b, w)

# ---- Small hard things ----
BRASS = (.78, .60, .33); IRON = (.42, .37, .31)
def lathe(prof, k=14):
    """prof: radius, height. Turned round z."""
    a = np.arange(k + 1) / k * 2 * np.pi; pr = np.array(prof, float); t = np.gradient(pr, axis=0); nr = unit(np.stack([t[:, 1], -t[:, 0]], 1)); p = np.stack([np.outer(pr[:, 0], np.cos(a)), np.outer(pr[:, 0], np.sin(a)), np.repeat(pr[:, 1:], k + 1, 1)], -1); n = np.stack([np.outer(nr[:, 0], np.cos(a)), np.outer(nr[:, 0], np.sin(a)), np.repeat(nr[:, 1:], k + 1, 1)], -1); return p, n
def solidgrid(name, p, n, b, w, coarse=2, **o):
    m, k = p.shape[:2]; pf, nf = eng(p.reshape(-1, 3)), eng(n.reshape(-1, 3)); R = [list(range(m)), sorted(set(range(0, m, coarse)) | {m - 1}), sorted(set(range(0, m, coarse * 2)) | {m - 1})]; C = [list(range(k)), sorted(set(range(0, k, 2)) | {k - 1}), sorted(set(range(0, k, 4)) | {k - 1})]; M.add(name, pf, nf, [facing(pf, nf, gridtris(R[l], C[l], k)) if l < 2 or o.get('far') else np.zeros((0, 3), int) for l in range(3)], bone=np.broadcast_to(b, (len(pf), 4)).copy(), weight=np.broadcast_to(w, (len(pf), 4)).copy(), **{q: v for q, v in o.items() if q != 'far'})
def place(p, n, at_, Z, X=None): Z = unit(np.asarray(Z, float)); X = unit(np.cross([0, 0, 1.] if abs(Z[2]) < .9 else [0, 1., 0], Z)) if X is None else unit(X - Z * np.dot(X, Z)); R = np.stack([X, np.cross(Z, X), Z], 1); return p @ R.T + at_, n @ R.T
def knob(name, at_, N, r, h, b, w, tint=BRASS): p, n = lathe([(r, -.001), (r, h * .5), (r * .85, h * .85), (r * .45, h), (0, h * 1.03)], 10); p, n = place(p, n, at_, N); solidgrid(name, p, n, b, w, tile=boxmap(p.reshape(-1, 3), n.reshape(-1, 3)), rough=.42, metal=1, tint=tint, shade=.9)
def buckle(name, c, X, Y, w, h, r, b, wt, tint=BRASS, tongue=True):
    """A frame of round bar, w wide along X, h high along Y."""
    X, Y = unit(X), unit(Y); Z = np.cross(X, Y); k = 24; a = np.arange(k + 1) / k * 2 * np.pi; sq = lambda v: np.sign(v) * np.abs(v) ** .35; path = c + np.outer(sq(np.cos(a)) * w / 2, X) + np.outer(sq(np.sin(a)) * h / 2, Y); t = unit(np.roll(path[:-1], -1, 0) - np.roll(path[:-1], 1, 0)); t = np.r_[t, t[:1]]; s_ = np.cross(t, Z); q = np.arange(7) / 6 * 2 * np.pi; n = s_[:, None] * np.cos(q)[None, :, None] + Z * np.sin(q)[None, :, None]; solidgrid(name, path[:, None] + n * r, n, b, wt, tile=np.zeros(((k + 1) * 7, 2)), rough=.45, metal=1, tint=tint, shade=.85)
    if tongue: L = np.linspace(0, 1, 5)[:, None]; pa = c - X * w * .5 + X * w * 1.02 * L + Z * r * 1.2; n = Y[None, None] * np.cos(q)[None, :, None] + Z * np.sin(q)[None, :, None] + 0 * L[..., None]; solidgrid(name + 't', pa[:, None] + n * r * .6, n, b, wt, tile=np.zeros((35, 2)), rough=.45, metal=1, tint=tint, shade=.85)
def ribbon(name, path, up, wide, thick, weight, layer='leather', rough=.62, tint=(1, 1, 1), holes=(), px=1.2, step=1, wear=1., closed=False, seed=5, ends=False):
    """A flat strap along a line. up: which way its outside looks. weight(share along, p)."""
    px = px * QUALITY; path = np.asarray(path, float); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]; T = unit(np.gradient(path, axis=0)); up = unit(up - T * (up * T).sum(1)[:, None]); S = np.cross(up, T); b = min(thick * .45, .0016); w = wide / 2
    sec = [(-w, 0, -1, -.1), (-w, thick - b, -1, .35), (-w + b, thick, -.35, 1), (-w * .45, thick * 1.0 + .0004, 0, 1), (w * .45, thick * 1.0 + .0004, 0, 1), (w - b, thick, .35, 1), (w, thick - b, 1, .35), (w, 0, 1, -.1), (w, 0, 0, -1), (-w, 0, 0, -1)]; c = np.array(sec); wd = np.ones(len(path)) * 1.
    if ends: q = np.minimum(L, L[-1] - L); wd = np.where(L > L[-1] / 2, np.sqrt(np.clip(1 - (1 - np.clip(q / (wide * .5), 0, 1)) ** 2, 0, 1)) * .96 + .04, 1)
    p = path[:, None] + S[:, None] * (c[:, 0] * wd[:, None])[..., None] + up[:, None] * c[None, :, 1:2]; n = S[:, None] * c[None, :, 2:3] + up[:, None] * c[None, :, 3:4]; pw, ph = int(wide * 1000 * px), int(L[-1] * 1000 * px); r = A.room(pw, ph); u, v = np.meshgrid(np.linspace(0, wide, pw), np.linspace(0, L[-1], ph)); e = np.minimum(u, wide - u); s_ = stitch(e - .0042, v, .001, .003, .0014); rub = .9 * bump(e, .003) + .25 * noise2(u, v, .03, seed) + .2; h = -.0008 * bump(e - .0042, .0016) - .0003 * s_ + .0005 * bump(e - .009, .004); col = np.ones((ph, pw, 3)); hole = 0 * u
    for q in holes: hole = np.maximum(hole, bump(np.hypot(u - wide / 2, v - q), .0032))
    k = smooth((rub * wear - .35) / .7); col = col * (1 + (np.array(WEAR[layer]) - 1) * .8 * k[..., None]) * (1 - .3 * bump(e - .0055, .0022))[..., None] * (1 - .85 * hole)[..., None]; col = col * (1 - s_[..., None]) + np.array([1.7, 1.5, 1.15]) * s_[..., None]; A.put(r, col, h - .002 * hole, .001 / px, .08 * k)
    m = len(path); jj = np.repeat(np.linspace(0, 1, m), len(c)); su = np.clip((c[:, 0] + w) / wide, .01, .99); uv = A.uv(r, np.tile(su, m), jj); tl = np.stack([np.tile(c[:, 0] + c[:, 1], m), np.repeat(L, len(c))], -1); pf, nf = eng(p.reshape(-1, 3)), eng(n.reshape(-1, 3)); bo, wt = weight(jj, pf); R = [sorted(set(range(0, m, step * q)) | {m - 1}) for q in (1, 2, 4)]; C = [list(range(10)), [0, 2, 5, 7, 8, 9], [0, 2, 5, 7]]
    keep = [0, 1, 2, 3, 4, 5, 6, 7]; M.add(name, pf, nf, [facing(pf, nf, gridtris(R[l], C[l], len(c))) for l in range(3)], uv, tl + seed * .11, layer, rough, 0, .95, tint, 0, bo, wt); del keep
    return path, S, up, L
hard = lambda bone: (lambda j, p: rigid(len(p), bone))
pocket('pocketL', 'L', (.735 - .555) / 1.035 * 1.0, (.985 - .555) / 1.035, .12, .40, 0); pocket('pocketR', 'R', (.735 - .555) / 1.035, (.985 - .555) / 1.035, .12, .40, 1)
# Snaps down the storm flap, a belt, cuff straps.
for q in (.60, .68, .84, .92): P, N = at(PARTS['coatL'], np.array([q]), np.array([.045 if q < .8 else .03])); b, w = coatweight(0)(np.array([q]), np.array([.04]), eng(P)); knob('snap%d' % (q * 100), P[0] + N[0] * .001, N[0], .0072, .0036, b, w)
row = np.argmin(np.abs(zs - BELT)); lo = np.concatenate([halfs[0][row, 1:], halfs[1][row, ::-1][1:-1]]); ang = np.arctan2(lo[:, 0], -lo[:, 1]); rr = np.hypot(lo[:, 0], lo[:, 1]); o = np.argsort(ang); th = np.linspace(-np.pi, np.pi, 81); rad = np.interp(th, ang[o], rr[o], period=2 * np.pi); k_ = np.ones(9) / 9; rad = np.convolve(np.r_[rad[-9:-1], rad, rad[1:9]], k_, 'same')[8:-8] + .0055; ring = np.stack([rad * np.sin(th), -rad * np.cos(th), 0 * th + BELT - .004 * np.cos(th)], -1); ring[-1] = ring[0]
ribbon('belt', ring, np.stack([np.sin(th), -np.cos(th), 0 * th], -1), .042, .0036, hard('belt'), layer='glove', rough=.5, tint=(.8, .68, .6), holes=[.56, .585, .61], step=2, seed=41); f0 = ring[40]; buckle('buckle', f0 + V(0, -.006, 0), V(1, 0, 0), V(0, 0, 1), .056, .054, .0033, *[q[:1] for q in rigid(1, 'belt')])
for i, k in enumerate('LR'):
    g = PARTS['sleeve' + k]; u = np.linspace(.30, .72, 21); P, N = at(g, np.full(21, .945), u); r = LIMB['arm.' + k]; ribbon('cuffstrap' + k, P + N * .0022, N, .026, .0022, lambda j, p, g=g: g['w'](np.full(len(p), .945), j, p), layer='wax', tint=WAX, rough=.62, seed=43 + i, wear=1.3, step=2, ends=True); b, w = g['w'](np.array([.945]), np.array([.4]), None); q = 17; knob('cuffsnap' + k, P[q] + N[q] * .0044, N[q], .0062, .0032, b, w)

# ---- Rucksack ----
packw = lambda j, i, p: rigid(len(p), 'pack')
def sackdraw(d): U, W = d['U'], d['W']; q = d['wide']; seams(d, (np.abs(U - q * .315), W, 'seam'), (np.abs(U - q * .685), W, 'seam'), (np.abs(W - .055), U, 'seam')); d['rub'] += .5 * bump(W - .05, .02)
def calm(P, n, keep):
    S = P.copy()
    for _ in range(n): q = np.concatenate([S[:1], S, S[-1:]], 0); S = (q[1:-1] * 2 + q[2:] + q[:-2] + np.roll(S, 1, 1) + np.roll(S, -1, 1)) / 6
    return S + (P - S) * keep
sack = calm(sack, 26, .22); j_, i_ = np.meshgrid(np.linspace(0, 1, sack.shape[0]), np.linspace(0, 1, sack.shape[1], endpoint=False), indexing='ij'); N_ = gridnormal(sack, True); N_ = N_ * np.sign((N_ * (sack - sack.mean((0, 1)))).sum(-1).mean()); w_ = 6.283 * (3.3 * j_ + .5 * np.sin(6.283 * i_ + 1) + .25 * np.sin(12.57 * i_ + 2)); sack = sack + N_ * ((np.exp(2 * (np.cos(w_) - 1)) - .3) * .0055 * bump(j_ - .38, .4) * smooth(.4 + .8 * np.sin(12.57 * i_ + 3 * j_)))[..., None]
sk_ = np.roll(sack, 0, 1); PARTS['sack'] = garment('sack', sk_, (32, 56), 'canvas', packw, wrap=True, draw=sackdraw, rough=.95, tint=(.62, .62, .52), seed=51, px=1.25, wear=1.1)
PARTS['flap'] = garment('flap', flap, (24, 32), 'canvas', packw, draw=lambda d: seams(d, (d['long'] - d['W'], d['U'], 'hem'), (d['U'], d['W'], 'hem'), (d['wide'] - d['U'], d['W'], 'hem')), lips='tlr', rough=.95, seed=53, px=1.3, wear=1.25, tint=(.66, .655, .55), out=-1)
# Blanket: a roll with its end spiralling in.
R0, HL, mid = .069, .2, V(0, .212, 1.066); a = np.linspace(0, 2 * np.pi, 65)[None]; x = np.linspace(-1, 1, 41)[:, None]; soft_ = 1 - .16 * np.abs(x) ** 14; tie = 1 - .075 * (bump(np.abs(x) - .44, .13)); r_ = R0 * soft_ * tie * (1 + .012 * np.sin(3 * a + 6 * x) + .012 * np.cos(2 * a)); P = np.stack([x * HL + 0 * a, mid[1] + r_ * np.sin(a), mid[2] + r_ * .97 * np.cos(a)], -1); wool = garment('blanket', P[:, :-1], (24, 32), 'wool', packw, wrap=True, out=-1, rough=.97, seed=57, px=1.0, wear=.5, draw=lambda d: d.update(height=d['height'] + .0016 * bump(d['U'] - d['wide'] * .62, .004)))
v, u = np.meshgrid(np.linspace(0, 1, 160), np.linspace(-1, 1, 160)); rr = np.hypot(u, v * 2 - 1); an = np.arctan2(v * 2 - 1, u) / (2 * np.pi); turns = 3.6; ph = np.mod(rr * turns - an + .1, 1); line = bump(np.minimum(ph, 1 - ph), .17); rm = A.room(160, 160); A.put(rm, (1 - .72 * line) * (1 - .3 * smooth((rr - .9) / .1)), .012 * np.sqrt(np.clip(1 - (np.minimum(ph, 1 - ph) * 2 - 1) ** 2, 0, 1)), .00087)
for s in (1, -1):
    q = np.linspace(0, 1, 7)[:, None]; dome = HL * s * (1 + .03 * (1 - q ** 2)); p = np.stack([dome + 0 * a, mid[1] + R0 * .85 * q * np.sin(a), mid[2] + R0 * .85 * .97 * q * np.cos(a)], -1); n = np.stack([0 * p[..., 0] + s, .3 * q * np.sin(a), .3 * q * np.cos(a)], -1); b, w = rigid(1, 'pack'); pf = p.reshape(-1, 3); solidgrid('roll%d' % s, p, n, b, w, coarse=2, far=True, uv=A.uv(rm, .5 + .49 * (q * np.sin(a)).ravel(), .5 + .49 * (q * np.cos(a)).ravel()), tile=pf[:, 1:3], layer='wool', rough=.97)
# Straps of the pack: down the flap through a buckle, round the blanket.
for i, x in enumerate((.088, -.088)):
    j = np.linspace(.52, 1.0, 14); P, N = at(PARTS['flap'], j, np.full(14, .5 - x / .3)); q = np.linspace(0, 1, 9)[1:]; zb = P[-1, 2]; pts = [P + N * .003]
    ybag = lambda z: at(PARTS['sack'], np.interp(z, PARTS['sack']['P'][..., 2].mean(1)[8:70], np.arange(8, 70) / 83), np.full(np.shape(z), .5 - x / .62)); z = np.linspace(zb - .012, 1.165, 9); PS, NS = ybag(z); pts.append(np.stack([0 * z + x, PS[:, 1] + .005, z], -1)); path = np.concatenate(pts); path[:, 0] = x; path = soften(path[None], 1)[0] if 0 else path; k = np.arange(len(path)); path[1:-1] = (path[2:] + path[:-2] + 2 * path[1:-1]) / 4; up = unit(np.stack([0 * k, np.gradient(path[:, 2]) * -1, np.gradient(path[:, 1])], -1)); ribbon('tie%d' % i, path, up, .021, .003, hard('pack'), holes=[.10, .12, .165, .185], step=1, tint=(.50, .49, .48), seed=61 + i, px=1.5, ends=True)
    c = path[15] + up[15] * .0035; b, w = rigid(1, 'pack'); buckle('tieb%d' % i, c, V(1, 0, 0), unit(path[13] - path[17]), .031, .034, .0021, b, w); th = np.linspace(0, 2 * np.pi, 37); rb = R0 * .925 + .003; ribbon('roundb%d' % i, np.stack([0 * th + x, mid[1] + rb * np.sin(th), mid[2] + rb * .97 * np.cos(th)], -1), np.stack([0 * th, np.sin(th), np.cos(th)], -1), .022, .003, hard('pack'), step=1, tint=(.50, .49, .48), seed=65 + i, px=1.2)
# Shoulder straps: found by looking for the cloth from outside.
tree([(q.reshape(-1, 3), plain_tris(*q.shape[:2], 0)) for q in halfs]); LOW = TREE; tree([(q.reshape(-1, 3), plain_tris(*q.shape[:2], 0)) for q in halfs + [cape, ca]]); HIGH = TREE
def skin_(o, d): h = TREE.ray_cast(Vector(o + d * .6), Vector(-d), 1.); return np.array(h[0]) if h[0] is not None else None
for i, s in enumerate((1, -1)):
    TREE = HIGH; pts = []; F = np.linspace(28, 176, 22)
    for a_ in F: t = (a_ - 28) / 148; x = s * np.interp(t, [0, .3, .5, .8, 1], [.058, .088, .104, .112, .112]); r = np.radians(a_); q = skin_(V(x, 0, 1.385), V(0, np.cos(r), np.sin(r))); pts.append(q if q is not None else pts[-1])
    TREE = LOW
    for t in np.linspace(0, 1, 15)[1:]: az = np.radians(np.interp(t, [0, .45, 1], [40, 62, 128])); z = np.interp(t, [0, 1], [1.375, 1.185]); q = skin_(V(0, 0, z), V(s * np.sin(az), -np.cos(az), 0)); pts.append(q)
    pts = np.array(pts); pts[0] = V(s * .05, .152, 1.462); pts[-1] = V(s * .135, .150, 1.178)
    for _ in range(5): pts[1:-1] = (pts[2:] + pts[:-2] + 2 * pts[1:-1]) / 4
    ax = np.stack([pts[:, 0] * 0 + s * np.interp(pts[:, 2], [1.2, 1.38, 1.5], [.02, .06, .1]), 0 * pts[:, 0], np.clip(pts[:, 2], 1.1, 1.40)], -1); up = unit(pts - ax); T = unit(np.gradient(pts, axis=0)); up = unit(up - T * (up * T).sum(1)[:, None]); lie = (.0075 + .0075 * smooth((.62 - np.linspace(0, 1, len(pts))) / .12) * smooth((np.linspace(0, 1, len(pts)) - .30) / .1))[:, None]; fine = resample(np.concatenate([pts + up * lie, up], 1)[:, None], 60, 1)[:, 0]; pts, up = fine[:, :3], unit(fine[:, 3:])
    def sw(j, p): return trunk(p, np.broadcast_to(np.maximum(smooth((.10 - j) / .1), smooth((j - .90) / .1)), (len(p),)))
    ribbon('strap%d' % i, pts, up, .040, .0042, sw, holes=[.46, .485, .51, .60, .625], step=1, seed=71 + i, px=1.25, tint=(.56, .57, .58)); q = 36; b, w = sw(np.array([.6]), eng(pts[q:q + 1])); buckle('strapb%d' % i, pts[q] + up[q] * .0055, unit(np.cross(up[q], T[0] * 0 + pts[q + 1] - pts[q - 1])), unit(pts[q - 1] - pts[q + 1]), .054, .038, .0028, b, w)
th = np.linspace(0, np.pi, 15); ribbon('handle', np.stack([.036 * np.cos(th), .160 + 0 * th + .01 * np.sin(th), 1.470 + .034 * np.sin(th)], -1), np.stack([np.cos(th), 0 * th, np.sin(th)], -1), .020, .005, hard('pack'), tint=(.50, .49, .48), seed=75)
# The badge with our mark, never stretched, never mirrored.
P, N = at(PARTS['flap'], np.array([.66]), np.array([.5 + .058 / .3])); mark = picture(CLOTH + '/../look/mark.png'); mk = lin(mark) ; rm = A.room(160, 160); y, x = np.meshgrid(np.linspace(0, len(mk) - 1, 160).astype(int), np.linspace(0, mk.shape[1] - 1, 160).astype(int), indexing='ij'); A.put(rm, mk[y, x], None, .0004, np.zeros((160, 160)) - .2)
q = np.array([(1.0, -.002), (1, .0025), (.96, .0042), (.9, .005), (.6, .0058), (.3, .0061), (0, .0062)]); q[:, 0] *= .0265; p, n = lathe(q, 28); a = p.copy(); X = V(-1, 0, 0); p, n = place(p, n, P[0], N[0], X); b, w = rigid(1, 'pack'); solidgrid('badge', p, n, b, w, coarse=1, far=True, uv=A.uv(rm, .5 + a[..., 0].ravel() / .053 * .98, .5 - a[..., 1].ravel() / .053 * .98), tile=0 * a[..., :2].reshape(-1, 2), rough=.42)
print('pack', round(time.time() - T0), 's', flush=True)

# ---- Hat ----
K = 96; a = np.arange(K) / K * 2 * np.pi; rows = []; H = .117; Z0 = 1.738; rx, ry, yc = .0865, .106, .000
def crown(f, z, out_=0.):
    x = (rx * f + out_) * np.sin(a); y = -(ry * f + out_) * np.cos(a); zz = np.zeros(K) + z; top = smooth((z - .055) / .05); al = smooth((y + .085) / .05) * smooth((.075 - y) / .04); d = .032 * np.exp(-(x / .021) ** 2) * al * top; lift = .006 * np.exp(-((np.abs(x) - .036) / .016) ** 2) * top * al; pin = .017 * np.exp(-((y + .062) / .026) ** 2) * smooth((np.abs(x) - .01) / .03) * smooth((z - .035) / .05); x = x - np.sign(x) * pin; zz = zz - d + lift - .012 * smooth((-y - .03) / .06) * top; return np.stack([x, yc + y, Z0 + zz], -1)
for f, z in [(.02, H), (.2, H - .0005), (.38, H - .002), (.54, H - .005), (.66, H - .010), (.745, H - .018), (.80, H - .030), (.84, H - .045), (.875, .055), (.91, .04), (.945, .024), (.975, .01), (1.0, .0)]: rows.append(crown(f, z))
side = np.abs(np.sin(a)); front = np.cos(a)
def brim(t, under=0.):
    w = (.060 + .006 * side + .002 * np.sin(2 * a + .6)) * t; z = -.004 * t - .016 * t * t * (1 - side ** 2) * np.where(front > 0, 1.15, .75) + .017 * max(t, 0.) ** 2.4 * side ** 3 + .0022 * np.sin(3 * a + 1.1) * t - under; return np.stack([(rx + w) * np.sin(a), yc - (ry + w * 1.05) * np.cos(a), Z0 + z], -1)
for t in (.12, .35, .6, .85, .975): rows.append(brim(t))
rows += [brim(1.0, .0016), brim(.97, .0036), brim(.8, .0036), brim(.45, .0036), brim(.1, .0036), brim(-.12, .0)]; hat = np.array(rows); hat[..., 2] += hat[..., 1] * .10; hat = np.roll(resample(hat, 97, K, True), K // 2, 1)
head_ = lambda j, i, p: rigid(len(p), 'head'); tree([(hat.reshape(-1, 3), plain_tris(97, K, True)), (scarf.reshape(-1, 3), plain_tris(*scarf.shape[:2], True)), (cape.reshape(-1, 3), plain_tris(*cape.shape[:2]))]); PARTS['hat'] = garment('hat', hat, (64, 64), 'felt', head_, wrap=True, out=-1, rough=.95, seed=81, px=1.0, wear=.9, soft=.45, tint=(.47, .435, .40))
j = np.linspace(0, 1, 97); th = np.linspace(-np.pi, np.pi, 65); bd = []
for v in th: u = (v / (2 * np.pi) + .5) % 1.; P, N = at(PARTS['hat'], np.array([.468]), np.array([u * K / (K - 1)]) % 1.0); O_ = unit(P * V(1, 1, 0)); bd.append((P[0] + O_[0] * .0022, O_[0]))
bd = [np.array(q) for q in zip(*bd)]; bd[0][-1] = bd[0][0]; bd[1][-1] = bd[1][0]; bd[1][:, 2] *= .2; ribbon('band', bd[0], bd[1], .030, .0022, hard('head'), layer='glove', rough=.6, tint=(.62, .58, .62), step=2, seed=85)

# ---- What little there is of a face: seen between hat and scarf, its colours taken from our picture ----
C = lin(picture(REF + '/C-details.png')); a = np.linspace(-np.pi, np.pi, 145)[None]; z = np.linspace(1.615, 1.775, 65)[:, None]; k = np.interp(z, [1.6, 1.66, 1.72, 1.78], [.96, .985, 1, .97]); x = .0745 * k * np.sin(a); y = -.012 - .0965 * k * np.cos(a); f = np.cos(a) > 0
def lump(cx, cz, wx, wz): return np.exp(-((x - cx) / wx) ** 2 - ((z - cz) / wz) ** 2) * f
y = y - .015 * np.exp(-(x / .0095) ** 2) * np.interp(z, [1.62, 1.655, 1.69, 1.705, 1.725], [1.5, 1.35, .75, .5, 0]) * f - .006 * (lump(.03, 1.7085, .02, .006) + lump(-.03, 1.7085, .02, .006)) + .010 * (lump(.031, 1.689, .017, .011) + lump(-.031, 1.689, .017, .011)) - .0075 * (lump(.0315, 1.6885, .0125, .0075) + lump(-.0315, 1.6885, .0125, .0075)) - .003 * (lump(.042, 1.668, .018, .01) + lump(-.042, 1.668, .018, .01)); face = np.stack([x + 0 * z, y + 0 * z, z + 0 * a], -1); narrow = .5 + .5 * smooth((face[..., 2] - 1.612) / .035); face[..., 0] *= narrow; face[..., 1] = .01 + (face[..., 1] - .01) * narrow; top_ = 1 - .34 * smooth((face[..., 2] - 1.722) / .022); face[..., 0] *= top_; face[..., 1] = .01 + (face[..., 1] - .01) * top_; face[..., 1] += .028 * smooth((1.676 - face[..., 2]) / .014) * smooth(-face[..., 1] / .05)
# Hair over temples, ears and nape: thicker than the skin, in locks that hang from under the hat.
AN = np.abs(np.linspace(-np.pi, np.pi, 145))[None] + 0 * z; locks = np.sin(a * 23 + 1.3 * np.sin(a * 5)) * .5 + np.sin(a * 41 + 2) * .3; HAIR = smooth((AN - .80 - .10 * smooth((1.70 - z) / .04) - .035 * locks) / .10); ear_ = np.exp(-((AN - 1.62) / .24) ** 2 - ((z - 1.678) / .028) ** 2); out_ = unit(np.stack([np.sin(a) + 0 * z, -np.cos(a) + 0 * z, 0 * z + 0 * a], -1)); face = face + out_ * (HAIR * (.0045 + .0016 * locks) + .007 * ear_)[..., None]
def facedraw(d):
    X = resample(face, d['h'], d['w']); xx, zz, aa = X[..., 0], X[..., 2], np.linspace(-np.pi, np.pi, d['w'])[None]; u = np.clip(271 + xx * 1530, 176, 368); v = np.clip(205 - (zz - 1.6885) * 1530, 170, 224); i, j = u.astype(int), v.astype(int); fu, fv = (u - i)[..., None], (v - j)[..., None]; c = (C[j, i] * (1 - fu) + C[j, i + 1] * fu) * (1 - fv) + (C[j + 1, i] * (1 - fu) + C[j + 1, i + 1] * fu) * fv; hair = resample(np.repeat(HAIR[..., None], 1, 2), d['h'], d['w'])[..., 0]; st = .5 + .13 * np.sin(aa * 97 + 7 * noise2(d['U'], d['W'], .03, 3)) + .15 * np.sin(aa * 263 + 9 * noise2(d['U'], d['W'], .02, 4)) + .24 * noise2(d['U'], d['W'] * .06, .0014, 9) + .16 * noise2(d['U'], d['W'] * .1, .008, 12); hair = smooth(hair * 1.5 - .5 + .55 * (st - .5) * (hair > .02) * (hair < .98)); h = np.array([.0165, .0115, .0085]) * (.5 + .9 * np.clip(st, 0, 1.4)[..., None]); skin = np.array([.40, .235, .165]) * (1 + .06 * noise2(d['U'], d['W'], .006, 5))[..., None]; e = smooth((np.abs(aa) - .56) / .16)[..., None]; c = c * (1 - e) + skin * e; d['height'] = .00038 * st * hair; d['colour'] = np.clip(c * 1.05 * (1 - hair[..., None]) + h * hair[..., None], 0, 3.9); d['rough'] = -.25 * (c.max(-1) < .02) * (1 - hair)
PARTS['face'] = garment('face', face, (24, 48), 'plain', head_, out=1, draw=facedraw, rough=.72, px=1.5, clean_=True, sky=1., seed=91)
print('head', round(time.time() - T0), 's', flush=True)

# ---- Gloves and boots ----
g = DIG['glove']; p = np.array(g['pos']).reshape(-1, 3); n = np.array(g['nor']).reshape(-1, 3); t = np.array(g['idx']).reshape(-1, 3); bo = np.array(g['bone']).reshape(-1, 4); wt = np.array(g['weight']).reshape(-1, 4); wear_, shade_ = list(g['wear']), list(g['shade'])
# Three finger tips are cut off open in the source: each gets a round end.
edge = {}
for q in t.tolist():
    for c in range(3): e = tuple(sorted((q[c], q[(c + 1) % 3]))); edge[e] = edge.get(e, 0) + 1
left = [e for e, c in edge.items() if c == 1 and p[e[0], 2] > 0]
while left:
    ring = set(left.pop()); more = True
    while more: near = [e for e in left if e[0] in ring or e[1] in ring]; more = bool(near); left = [e for e in left if e not in near]; [ring.update(e) for e in near]
    ring = sorted(ring); mid = p[ring].mean(0); body = p[np.linalg.norm(p - mid, axis=1) < .016].mean(0); way = unit(mid - body); wide = np.linalg.norm(p[ring] - mid, axis=1).mean(); side = unit(np.cross(way, V(0, 1, 0))); up = np.cross(side, way); ang = np.arctan2((p[ring] - mid) @ up, (p[ring] - mid) @ side); ring = [ring[i] for i in np.argsort(ang)]; k, m_ = len(p), len(ring)
    half = mid + (p[ring] - mid) * .62 + way * wide * .42; p = np.concatenate([p, half, [mid + way * wide * .6]]); n = np.concatenate([n, unit(unit(p[ring] - mid) * .6 + way), [way]]); bo = np.concatenate([bo, bo[ring], bo[ring[:1]]]); wt = np.concatenate([wt, wt[ring], wt[ring[:1]]]); wear_ += [wear_[i] for i in ring] + [wear_[ring[0]]]; shade_ += [shade_[i] for i in ring] + [shade_[ring[0]]]
    nx = [(i + 1) % m_ for i in range(m_)]; t = np.concatenate([t, [[ring[i], ring[nx[i]], k + nx[i]] for i in range(m_)], [[ring[i], k + nx[i], k + i] for i in range(m_)], [[k + i, k + nx[i], k + m_] for i in range(m_)]]); print('finger tip closed', np.round(mid, 3), m_, round(wide, 4))
P, N, S, T = fewer(p, n, t, [5200, 1300, 340])
for s, k in SIDES:
    m = np.diag([-1., 1, 1]) if s > 0 else np.eye(3); q, r = P @ m, N @ m; first = B['hand' + k]; order = np.concatenate(T); lev = [len(x) for x in T]; q, r, uv, src, tt = split(q, r, order[:, ::-1] if s > 0 else order); c = np.cumsum([0] + lev); w = np.array(wear_)[S[src]]; sh = np.array(shade_)[S[src]]; tint = np.array([.80, .70, .64]) * (1 + .75 * (w * (.5 + .5 * np.random.default_rng(3).random(len(w))))[:, None]); M.add('glove' + k, q, r, [facing(q, r, tt[c[l]:c[l + 1]]) for l in range(3)], None, uv, 'glove', .52, 0, sh, tint, 0, first + bo[S[src]], wt[S[src]])
for s, k in SIDES:
    an = J['foot' + k]; to = J['toe' + k]; yaw = np.arctan2(to[0] - an[0], to[2] - an[2]); R = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    for name, cnt, layer, tint, rough in (('boot', [2600, 760, 200], 'glove', (.62, .50, .46), .55), ('sole', [2200, 420, 90], 'plain', (.045, .038, .033), .85)):
        g = DIG[name]; p = np.array(g['pos']).reshape(-1, 3); n = np.array(g['nor']).reshape(-1, 3); t = np.array(g['idx']).reshape(-1, 3); P, N, S, T = fewer(p, n, t, cnt); mir = np.diag([-1. if s < 0 else 1., 1, 1]); order = np.concatenate(T); lev = [len(x) for x in T]; P, N, uv, src, tt = split(P @ mir, N @ mir, order); c = np.cumsum([0] + lev); q = P @ R.T + V(an[0], 0, an[2]); r = N @ R.T; zf = P[:, 2]; sh = smooth((P[:, 1] - .10) / .075); toe = smooth((zf - .092) / .055) * (1 - sh); mud = np.clip(1.05 - P[:, 1] / .11, .12, 1) * (.8 if name == 'boot' else .9)
        M.add(name + k, q, r, [facing(q, r, tt[c[l]:c[l + 1]]) for l in range(3)], None, uv, layer, rough, 0, 1, tint, mud, *mix(len(q), ['foot' + k, 'toe' + k, 'shin' + k], [(1 - sh) * (1 - toe), toe, sh]))
    g = DIG['laces']; p = np.array(g['pos']).reshape(-1, 3) * [s, 1, 1]; n = np.array(g['nor']).reshape(-1, 3) * [s, 1, 1]; t = np.array(g['idx']).reshape(-1, 3); q, r = p @ R.T + V(an[0], 0, an[2]), n @ R.T; sh = smooth((p[:, 1] - .10) / .075); M.add('laces' + k, q, r, [facing(q, r, t), np.zeros((0, 3), int), np.zeros((0, 3), int)], None, p[:, :2], 'plain', .9, 0, 1, (.14, .095, .055), .25, *mix(len(q), ['foot' + k, 'shin' + k], [1 - sh, sh]))

pins = [[int(x) for x in trunk(np.concatenate([SK[0], eng(g_)]) if 0 else SK[0])[0].ravel()]]; top = eng(resample(soften(cape, 6), 101, CC)[[100, 82]]).reshape(-1, 3); pb, pw = trunk(top)
write(OUT + '/hunter.body', M, A, B, dict(joints={k: [round(float(x), 5) for x in v] for k, v in J.items()}, nets=NETS, digits=DIG['digits'], arm=ARM, leg=LEG, first=UP, held=dict(cape=dict(bone=pb.ravel().tolist(), weight=[round(float(x), 4) for x in pw.ravel()]))))
A.save(OUT, 'hunter'); print('picture used', round(A.used, 2), 'time', round(time.time() - T0), flush=True)
