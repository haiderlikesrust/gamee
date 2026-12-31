"""Tools for building the hunter and his rifle: grids of points, one picture for all, bones, and the file the game reads.
Work space: metres, x to his left, y back, z up. The file: x left, y up, z forward."""
import bpy, json, os, struct
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
V = lambda *p: np.array(p, float)
def unit(a): return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)
def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
def bump(d, w): t = np.clip(1 - (d / w) ** 2, 0, 1); return t * t
def table(t, x): t = np.array(t, float); return [np.interp(x, t[:, 0], t[:, i]) for i in range(1, t.shape[1])]
def eng(p): p = np.asarray(p, float); return np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
def noise2(U, W, s, seed=0, oct=3):
    """Soft noise over metres, s metres wide."""
    out = np.zeros(np.broadcast(U, W).shape); a = 1; tot = 0
    for o in range(oct):
        r = np.random.default_rng(seed * 31 + o); g = r.standard_normal((257, 257)); x = np.asarray(U) / s * 2 ** o + 100.37 * (o + 1); y = np.asarray(W) / s * 2 ** o + 53.7 * (o + 1); i, j = np.floor(x).astype(int), np.floor(y).astype(int); u, v = smooth(x - i), smooth(y - j); i %= 256; j %= 256
        out += a * ((g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v); tot += a * a; a *= .55
    return out / np.sqrt(tot) / .62
def catmull(n, m, wrap=False):
    """Weights that spread n values over m places."""
    x = np.arange(m) / m * n if wrap else np.linspace(0, n - 1, m); i = np.floor(x).astype(int); t = x - i; W = np.zeros((m, n)); w = [-.5 * t + t * t - .5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, .5 * t + 2 * t * t - 1.5 * t ** 3, -.5 * t * t + .5 * t ** 3]
    for k in range(4): q = i - 1 + k; q = q % n if wrap else np.clip(q, 0, n - 1); np.add.at(W, (np.arange(m), q), w[k])
    return W
def resample(P, m, n, wrap=False): A = catmull(P.shape[0], m) @ P.reshape(P.shape[0], -1); A = A.reshape(m, *P.shape[1:]); return np.einsum('ik,jk...->ji...', catmull(P.shape[1], n, wrap), A)
def grad(P, wrap=False):
    u = np.empty_like(P); v = np.empty_like(P); u[:, 1:-1] = P[:, 2:] - P[:, :-2]
    if wrap: u[:, 0] = P[:, 1] - P[:, -1]; u[:, -1] = P[:, 0] - P[:, -2]
    else: u[:, 0] = P[:, 1] - P[:, 0]; u[:, -1] = P[:, -1] - P[:, -2]
    v[1:-1] = P[2:] - P[:-2]; v[0] = P[1] - P[0]; v[-1] = P[-1] - P[-2]; return u, v
def gridnormal(P, wrap=False, out=1): u, v = grad(P, wrap); return unit(np.cross(u, v)) * out

# ---- Bones: a list of names with a place in the rest ----
class Bones:
    def __init__(s): s.names = []; s.rest = []
    def add(s, name, m=None): s.names.append(name); s.rest.append(np.eye(4) if m is None else m); return len(s.names) - 1
    def __getitem__(s, n): return s.names.index(n)
def frame(at, X=(1, 0, 0), Y=(0, 1, 0), Z=(0, 0, 1)): m = np.eye(4); m[:3, 0] = X; m[:3, 1] = Y; m[:3, 2] = Z; m[:3, 3] = at; return m
def turn(axis, a): x, y, z = axis; c, s = np.cos(a), np.sin(a); C = 1 - c; return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])
ROUND = .075
def limb(S, E, W, h, ss):
    """Frames along a bent limb, in the space of the file. The same as limb() in wild/hunter.ts. X the hinge, Y back along the limb."""
    u, v = E - S, W - E; Lu, Lv = np.linalg.norm(u), np.linalg.norm(v); u, v = u / Lu, v / Lv; bend = np.arctan2(np.dot(np.cross(u, v), h), np.dot(u, v)); w = ROUND; out = []
    for s in ss:
        k = (s - Lu + w) / (2 * w); q = float(smooth(k)); t = turn(h, bend * q) @ u; p = S + u * s if k <= 0 else E + v * (s - Lu) if k >= 1 else (E - u * w) * (1 - k) ** 2 + E * 2 * k * (1 - k) + (E + v * w) * k * k; out.append(frame(p, h, -t, np.cross(h, -t)))
    return out

# ---- One picture for everything ----
class Atlas:
    """Charts are painted first and laid out at the end, tall ones first. Until then a place is (chart * 10 + share across, share down)."""
    def __init__(s, size): s.n = size; s.size = []; s.job = {}; s.room(8, 8); s.put((0, 0, 8, 8), np.ones((8, 8)))
    def room(s, w, h): s.size.append((w, h)); return (len(s.size) - 1, 0, w, h)
    def put(s, r, colour, height=None, px=.001, rough=None): s.job[r[0]] = (colour, height, px, rough)
    def uv(s, r, a, b): a, b = np.clip(a, 0, 1), np.clip(b, 0, 1); return np.stack([r[0] * 10 + a + 1, b + 0. * a], -1)
    def layout(s, pad=4):
        n = s.n; s.at = {}; sky = [(0, 0, n)]
        for i in sorted(range(len(s.size)), key=lambda i: (-max(s.size[i][1], 0), -s.size[i][0])):
            w, h = s.size[i]; W, H = w + pad, h + pad; best = None
            for x, y, l in sky:
                if x + W > n: break
                top = max(b for a, b, c in sky if a < x + W and a + c > x)
                if top + H <= n and (best is None or top < best[1]): best = (x, top)
            if best is None: raise RuntimeError('the picture is full at %d x %d, all charts need %.2f' % (w, h, sum(a * b for a, b in s.size) / n ** 2))
            x, y = best; new = [(x, y + H, W)]
            for a, b, c in sky:
                if a < x: new.append((a, b, min(c, x - a)))
                if a + c > x + W: q = max(a, x + W); new.append((q, b, a + c - q))
            sky = sorted(new); s.at[i] = (x + pad // 2, y + pad // 2)
        s.used = sum(a * b for a, b in s.size) / n ** 2; s.c = np.ones((n, n, 3), 'f') * .5; s.h = np.zeros((n, n, 3), 'f') + .5
        for i, job in s.job.items(): s.paint(s.at[i] + tuple(s.size[i]), *job)
    def place(s, uv):
        i = np.floor(uv[:, 0] / 10).astype(int); a = uv[:, 0] - i * 10 - 1; P = np.array([s.at[k] for k in range(len(s.size))]); S = np.array(s.size); return (P[i] + .5 + np.stack([a, uv[:, 1]], 1) * (S[i] - 1)) / s.n
    def paint(s, r, colour, height, px, rough):
        """colour: factor on the cloth, 1 leaves it. height in metres, px: size of a dot. rough: added, -.5 to .5."""
        x, y, w, h = r; c = np.broadcast_to(colour if np.ndim(colour) == 3 else np.asarray(colour)[..., None], (h, w, 3)); p = 2; pad = lambda a: np.pad(a, ((p, p), (p, p), (0, 0)), 'edge'); sl = (slice(y - p, y + h + p), slice(x - p, x + w + p)); s.c[sl] = pad(np.sqrt(np.clip(c, 0, 4) / 4)); o = np.zeros((h, w, 3)) + .5
        if height is not None: gy, gx = np.gradient(np.broadcast_to(height, (h, w)).astype(float), px); o[..., 0] = np.clip(.5 - gx * .5, 0, 1); o[..., 1] = np.clip(.5 - gy * .5, 0, 1)
        if rough is not None: o[..., 2] = np.clip(.5 + rough, 0, 1)
        s.h[sl] = pad(o)
    def save(s, folder, name):
        for q, k in ((s.c, 'colour'), (s.h, 'relief')):
            i = bpy.data.images.new(k, s.n, s.n, alpha=False, float_buffer=False); i.colorspace_settings.name = 'Non-Color'; a = np.ones((s.n, s.n, 4), 'f'); a[..., :3] = q[::-1]; i.pixels.foreach_set(a.ravel()); i.filepath_raw = os.path.join(folder, name + '-' + k + '.png'); i.file_format = 'PNG'; i.save()

# ---- Everything in one mesh ----
LAYER = {n: i for i, n in enumerate(['wax', 'canvas', 'leather', 'glove', 'felt', 'knit', 'cord', 'wool', 'wood', 'plain'])}
SIZE = {'wax': .27, 'canvas': .27, 'leather': .16, 'glove': .1, 'felt': .16, 'knit': .19, 'cord': .16, 'wool': .3, 'wood': .5, 'plain': .2}
class Mesh:
    KEYS = ('p', 'n', 'uv', 'tile', 'look', 'tint', 'bone', 'weight', 'p2', 'n2', 'limb')
    def __init__(s): s.d = {k: [] for k in s.KEYS}; s.many = 0; s.tris = [[], [], []]; s.parts = []
    def add(s, name, p, n, tris, uv=None, tile=None, layer='plain', rough=.8, metal=0., shade=1., tint=(1, 1, 1), mud=0., bone=None, weight=None, p2=None, n2=None, limb=0):
        """tris: three lists for the three levels. p, n in the space of the file."""
        k = len(p); d = s.d; f = lambda v, w: np.broadcast_to(np.asarray(v, float).reshape(-1, w) if np.ndim(v) else np.full((1, w), float(v)), (k, w)).copy()
        d['p'].append(p); d['n'].append(unit(n)); d['uv'].append(np.array([[1.5, .5]] * k) if uv is None else uv); d['tile'].append(np.zeros((k, 2)) if tile is None else tile / SIZE[layer]); L = np.zeros((k, 4)); L[:, 0] = LAYER[layer]; L[:, 1] = f(rough, 1)[:, 0]; L[:, 2] = f(metal, 1)[:, 0]; L[:, 3] = f(mud, 1)[:, 0]; d['look'].append(L); t = np.ones((k, 4)); t[:, :3] = f(np.asarray(tint, float), 3); t[:, 3] = f(shade, 1)[:, 0]; d['tint'].append(t)
        d['bone'].append(bone.astype(int)); w = weight / np.maximum(weight.sum(1, keepdims=True), 1e-9); d['weight'].append(w); d['p2'].append(p if p2 is None else p2); d['n2'].append(unit(n) if n2 is None else unit(n2)); d['limb'].append(np.full((k, 1), limb))
        for l in range(3): s.tris[l].append(np.asarray(tris[l], int).reshape(-1, 3) + s.many)
        s.parts.append((name, k, *[len(np.asarray(t).reshape(-1, 3)) for t in tris])); s.many += k
    def out(s): return {k: np.concatenate(v) for k, v in s.d.items()}, [np.concatenate(t) for t in s.tris]
def picks(n, step, wrap=False, keep=()):
    """Which lines of a grid each level uses. keep: lines that must stay, such as edges."""
    r = []
    for l in range(3): k = set(range(0, n, step * 2 ** l)) | {q % n for q in keep}; r.append(sorted(k | (set() if wrap else {n - 1})))
    return r
def gridtris(rows, cols, n, wrap=False, flip=False, hole=None):
    """Triangles between chosen lines of a grid with n points a row."""
    r = np.array(rows); c = np.array(cols); a, b = r[:-1], r[1:]; i = c if wrap else c[:-1]; j = np.r_[c[1:], c[0]] if wrap else c[1:]; A = (a[:, None] * n + i[None]).ravel(); B = (a[:, None] * n + j[None]).ravel(); C = (b[:, None] * n + j[None]).ravel(); D = (b[:, None] * n + i[None]).ravel()
    if hole is not None: ok = ~np.broadcast_to(hole[None, :], (len(a), len(i))).ravel(); A, B, C, D = A[ok], B[ok], C[ok], D[ok]
    t = np.concatenate([np.stack([A, B, C], 1), np.stack([A, C, D], 1)]); return t[:, ::-1] if flip else t
def facing(p, n, t):
    """Turns triangles so that they look where the normals look."""
    a, b, c = p[t[:, 0]], p[t[:, 1]], p[t[:, 2]]; g = np.cross(b - a, c - a); bad = (g * (n[t[:, 0]] + n[t[:, 1]] + n[t[:, 2]])).sum(1) < 0; t = t.copy(); t[bad] = t[bad][:, ::-1]; return t
def fewer(p, n, t, counts):
    """The same shape with fewer triangles, once for each count. Returns points, normals, source point, triangles."""
    P, N, S, T = [], [], [], []; at = 0; kd = KDTree(len(p)); [kd.insert(Vector(q), i) for i, q in enumerate(p)]; kd.balance()
    for c in counts:
        me = bpy.data.meshes.new('x'); me.from_pydata([tuple(q) for q in p], [], [tuple(int(v) for v in q) for q in t]); o = bpy.data.objects.new('x', me); bpy.context.scene.collection.objects.link(o)
        if c < len(t): m = o.modifiers.new('d', 'DECIMATE'); m.ratio = c / len(t); m.use_collapse_triangulate = True
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); q = e.data; v = np.empty(len(q.vertices) * 3, 'f'); q.vertices.foreach_get('co', v); v = v.reshape(-1, 3).astype(float); q.calc_loop_triangles(); f = np.empty(len(q.loop_triangles) * 3, 'i'); q.loop_triangles.foreach_get('vertices', f); src = np.array([kd.find(Vector(x))[1] for x in v]); P.append(v); N.append(n[src]); S.append(src); T.append(f.reshape(-1, 3) + at); at += len(v); bpy.data.objects.remove(o)
    return np.concatenate(P), np.concatenate(N), np.concatenate(S), T
def boxmap(p, n):
    """Places on the cloth for things without a pattern: from the side they look at most."""
    a = np.abs(n); k = a.argmax(1); uv = np.empty((len(p), 2)); uv[k == 0] = p[k == 0][:, [2, 1]]; uv[k == 1] = p[k == 1][:, [0, 2]]; uv[k == 2] = p[k == 2][:, [0, 1]]; return uv
def split(p, n, t):
    """Cuts the mesh where boxmap changes its side, so that no cloth is torn across a triangle."""
    P, N, U, S = [], [], [], []; known = {}; T = np.empty_like(t); a = np.abs(n[t].sum(1)).argmax(1); ax = {0: [2, 1], 1: [0, 2], 2: [0, 1]}
    for i, q in enumerate(t):
        for c in range(3):
            k = (int(q[c]), int(a[i]));
            if k not in known: known[k] = len(P); P.append(p[q[c]]); N.append(n[q[c]]); U.append(p[q[c]][ax[a[i]]]); S.append(q[c])
            T[i, c] = known[k]
    return np.array(P), np.array(N), np.array(U), np.array(S), T
def whole(w):
    """Weights as bytes that add up to exactly 255: one step missing moves a point at the shoulder by six millimetres."""
    w = w / np.maximum(1e-9, w.sum(1, keepdims=True)) * 255; b = np.floor(w).astype(int); order = np.argsort(b - w, axis=1); miss = 255 - b.sum(1); rank = np.argsort(order, axis=1); return (b + (rank < miss[:, None])).astype('u1')
def write(path, mesh, atlas, bones, extra, box=2.4):
    d, tris = mesh.out(); atlas.layout(); d['uv'] = atlas.place(d['uv']); k = len(d['p']); q = lambda a, s=32767: np.clip(np.round(a * s), -32767, 32767).astype('<i2'); lo = d['p']; assert np.abs(lo).max() < box
    pack = [('p', q(d['p'] / box), 3), ('n', q(d['n']), 3), ('uv', np.clip(np.round(d['uv'] * 65535), 0, 65535).astype('<u2'), 2), ('tile', np.clip(np.round(d['tile'] * 1024), -32767, 32767).astype('<i2'), 2), ('look', np.clip(np.round(d['look'] * [1, 255, 255, 255]), 0, 255).astype('u1'), 4), ('tint', np.clip(np.round(np.c_[np.sqrt(d['tint'][:, :3] / 4) * 255, d['tint'][:, 3] * 255]), 0, 255).astype('u1'), 4), ('bone', d['bone'].astype('<u2'), 4), ('weight', whole(d['weight']), 4), ('dp', q((d['p2'] - d['p']) / .5), 3), ('dn', q((d['n2'] - d['n']) / 2), 3), ('limb', d['limb'].astype('u1'), 1)]
    head = dict(points=k, box=box, arrays=[], index=[], bones=[dict(name=n, rest=[round(float(v), 5) for v in m.T.ravel()]) for n, m in zip(bones.names, bones.rest)], **extra); body = b''
    def put(a, w):
        """Differences from point to point, low bytes and high bytes apart: that packs well."""
        nonlocal body; size = a.dtype.itemsize; u = a.reshape(-1, w).T.astype(a.dtype.str.replace('i', 'u')); d = np.diff(u, axis=1, prepend=np.zeros((w, 1), u.dtype)).astype(u.dtype); b = d.ravel().view('u1').reshape(-1, size).T; at = len(body); body += b.tobytes(); return at
    for n, a, w in pack: head['arrays'].append([n, a.dtype.str[1:], w, put(a.reshape(k, w), w)])
    for t in tris: head['index'].append([put(np.asarray(t).astype('<u2'), 1), len(t) * 3])
    assert k < 65536; h = json.dumps(head).encode(); import gzip; z = gzip.compress(b'PLHU' + struct.pack('<I', len(h)) + h + body, 9, mtime=0); open(path, 'wb').write(z); print(os.path.basename(path), k, 'points', [len(t) for t in tris], 'triangles', round(len(z) / 1024), 'KB of', round((len(h) + len(body)) / 1024))
    for p in mesh.parts: print('  ', *p)
