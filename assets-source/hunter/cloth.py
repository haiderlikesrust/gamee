"""Every garment falls on the body once, and the folds that gravity made are kept.
blender --background -t 2 --python cloth.py -- <folder for the results> [coat sleeves trousers cape sack flap]"""
import bpy, sys, os, time
import numpy as np
from math import sin, cos, pi, tau, radians, exp
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from body import body, arm, leg, along, V, BENT_ARM
A = sys.argv[sys.argv.index('--') + 1:]; OUT = A[0]; WHAT = A[1:] or ['coat', 'sleeves', 'trousers', 'cape', 'sack', 'flap']
rng = np.random.default_rng(11)
def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
def interp(table, z):
    t = np.array(table, float); return [np.interp(z, t[:, 0], t[:, i]) for i in range(1, t.shape[1])]
def noise(n, m, s, seed=0):
    """Soft noise on a grid, about s waves across."""
    r = np.random.default_rng(seed); g = r.standard_normal((int(m * s / n) + 4, int(s) + 4)); y = np.linspace(0, g.shape[0] - 3.001, m) + 1; x = np.linspace(0, g.shape[1] - 3.001, n) + 1
    iy, ix = y.astype(int), x.astype(int); fy, fx = smooth(y - iy)[:, None], smooth(x - ix)[None]
    return (g[iy][:, ix] * (1 - fx) + g[iy][:, ix + 1] * fx) * (1 - fy) + (g[iy + 1][:, ix] * (1 - fx) + g[iy + 1][:, ix + 1] * fx) * fy

def clean():
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.threads_mode = 'FIXED'; bpy.context.scene.render.threads = 2
def obj(name, v, f):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in v], [], f); me.update(); o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o
def solid(name, v, f, thick=.003):
    o = obj(name, v, f); m = o.modifiers.new('c', 'COLLISION'); o.collision.thickness_outer = thick; o.collision.thickness_inner = .02; o.collision.cloth_friction = 12; o.collision.damping = .5; return o
def faces(m, n, wrap=False):
    w = n if wrap else n - 1; return [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(m - 1) for i in range(w)]
def fall(name, P, rest, pin, wrap=False, frames=90, weld=None, bend=1.2, stiff=30, self_=True, pressure=0, gap=.004, quality=9, mass=.35, shrink=0):
    """P, rest: (m, n, 3). pin: (m, n), 1 holds. weld: list of pairs of vertices that are one."""
    m, n = P.shape[:2]; f = faces(m, n, wrap); v = P.reshape(-1, 3); r = rest.reshape(-1, 3); w = pin.reshape(-1); to = np.arange(m * n)
    if weld is not None:
        for a, b in weld: to[b] = a
    keep = np.unique(to); index = np.zeros(m * n, int); index[keep] = np.arange(len(keep)); back = index[to]; ff = [tuple(back[i] for i in q) for q in f]
    o = obj(name, v[keep], ff); o.shape_key_add(name='Basis'); k = o.shape_key_add(name='rest'); k.data.foreach_set('co', r[keep].astype('f').ravel()); k.value = 0
    g = o.vertex_groups.new(name='pin')
    for i, x in enumerate(w[keep]):
        if x > 0: g.add([i], float(x), 'REPLACE')
    c = o.modifiers.new('cloth', 'CLOTH'); s = c.settings; s.quality = quality; s.mass = mass; s.tension_stiffness = s.compression_stiffness = stiff; s.shear_stiffness = stiff * .4; s.bending_stiffness = bend; s.tension_damping = s.compression_damping = 8; s.shear_damping = 8; s.bending_damping = 1.2; s.air_damping = 1.5
    s.vertex_group_mass = 'pin'; s.pin_stiffness = 1; s.rest_shape_key = k
    if shrink: s.shrink_min = shrink
    if pressure: s.use_pressure = True; s.uniform_pressure_force = pressure
    q = c.collision_settings; q.distance_min = gap; q.collision_quality = 4; q.use_self_collision = self_; q.self_distance_min = .0035; q.self_friction = 6
    c.point_cache.frame_start = 1; c.point_cache.frame_end = frames; sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = frames; t = time.time()
    for i in range(1, frames + 1): sc.frame_set(i)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); d = np.empty(len(keep) * 3, 'f'); e.data.vertices.foreach_get('co', d); d = d.reshape(-1, 3); print(name, len(keep), 'points', round(time.time() - t), 's', 'moved', round(float(np.abs(d - v[keep]).max()), 3), flush=True)
    return d[back].reshape(m, n, 3).astype(float)
def even(P, k):
    """Takes the finest ripples of the solver out."""
    for _ in range(k): Q = P.copy(); Q[1:-1] += .25 * (P[2:] + P[:-2] - 2 * P[1:-1]); P = Q; Q = P.copy(); Q[:, 1:-1] += .25 * (P[:, 2:] + P[:, :-2] - 2 * P[:, 1:-1]); P = Q
    return P
def save(name, **k): np.savez_compressed(os.path.join(OUT, name + '.npz'), **k)
def load(name): return dict(np.load(os.path.join(OUT, name + '.npz')))

# ---- Coat: two halves, one seam down the back, open below the belt ------------------------------------------------
BELT = 1.122
FREE = [(.555, .262, .19, -.012), (.72, .248, .182, -.012), (.92, .23, .172, -.012), (1.05, .214, .163, -.012), (1.2, .204, .158, -.01), (1.3, .204, .156, -.008), (1.4, .206, .15, -.006), (1.47, .2, .132, -.004), (1.52, .164, .108, 0), (1.555, .122, .092, .002), (1.59, .092, .084, .0)]
WORN = [(.555, .262, .19, -.012), (.72, .246, .18, -.012), (.92, .222, .166, -.012), (1.04, .19, .146, -.012), (1.095, .163, .127, -.013), (1.15, .162, .126, -.013), (1.2, .184, .144, -.012), (1.3, .202, .152, -.009), (1.4, .206, .148, -.006), (1.47, .2, .13, -.004), (1.52, .164, .106, 0), (1.555, .122, .09, .002), (1.59, .092, .082, .0)]
def edge(s, z): return (.05 if s > 0 else -.20) * smooth((1.06 - z) / .4) + .62 * smooth((z - 1.40) / .17) - (.09 if s < 0 else -.02)
N, M = 92, 136
def coat():
    zs = np.linspace(.555, 1.59, M); halves = []; rests = []; pins = []
    for h, s in enumerate((1, -1)):
        u = np.linspace(0, 1, N)[None]; a0 = edge(s, zs)[:, None]; a = a0 + (pi - a0) * u; off = .006 if s > 0 else 0.
        def shape(T):
            w, d, y = (q[:, None] for q in interp(T, zs)); near = np.exp(-(a / .5) ** 2) * off; return np.stack([s * (w + near) * np.sin(a), y - (d + near) * np.cos(a), np.repeat(zs[:, None], N, 1)], -1)
        P = shape(WORN); R = shape(FREE); R[..., 2] = 1.122 + (R[..., 2] - 1.122) * np.where(R[..., 2] > 1.122, 1.045, 1.0)
        # Small random waves tell the cloth where to give way.
        wave = noise(N, M, 13, 3 + h) * .6 + noise(N, M, 26, 8 + h) * .4; out = np.stack([np.sin(a) * s, -np.cos(a), 0 * a], -1); P += out * (wave * .007 * (1 - smooth((zs[:, None] - 1.4) / .08)))[..., None]
        z = zs[:, None] + 0 * a; belt = np.exp(-((z - BELT) / .02) ** 6); P += out * (belt * (.005 + .0045 * np.sin(a * 23 + 2 * np.sin(a * 5 + h) + h)))[..., None]
        pin = np.maximum((belt > .5) * 1., smooth((z - 1.455) / .05)); pin = np.maximum(pin, .25 * (z < BELT) * (z > BELT - .035))
        halves.append(P); rests.append(R); pins.append(pin)
    P = np.concatenate(halves, 1); R = np.concatenate(rests, 1); pin = np.concatenate(pins, 1)
    weld = [(j * 2 * N + N - 1, j * 2 * N + 2 * N - 1) for j in range(M) if zs[j] > .86]
    # The halves are one mesh without faces between them.
    global faces; keep = faces; faces = lambda m, n, wrap=False: [q for q in keep(m, n, wrap) if q[0] % n != N - 1]
    clean(); [solid('b%d' % i, v, f) for i, (v, f) in enumerate(body(arms=False, puff=.002))]
    D = fall('coat', P, R, pin, frames=130, weld=weld, bend=.9, stiff=26); faces = keep
    save('coat', L=D[:, :N], R=D[:, N:], z=zs)
# ---- Sleeves ----------------------------------------------------------------------------------------------------------
def tubes(pts, radii, m):
    """Points on a line through pts, m of them, evenly spaced, with radii."""
    pts = np.array(pts); d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; t = np.linspace(0, d[-1], m); c = np.stack([np.interp(t, d, pts[:, i]) for i in range(3)], 1)
    for _ in range(6): c[1:-1] += .25 * (c[2:] + c[:-2] - 2 * c[1:-1])
    r = np.array(radii, float); return c, np.stack([np.interp(t / d[-1], r[:, 0], r[:, i]) for i in (1, 2)], 1), t
def sleeves(bend=25, tag=''):
    n, m = 56, 88
    for s, k in ((1, 'L'), (-1, 'R')):
        sh, el, wr, f = arm(s, bend); c, r, t = tubes([sh + V(-s * .035, 0, .02), sh + V(s * .03, 0, -.05), el, wr - f * .012], [(0, .055, .062), (.1, .072, .082), (.3, .073, .081), (.5, .066, .073), (.7, .061, .066), (.88, .056, .06), (1, .051, .055)], m)
        tn = np.gradient(c, axis=0); tn /= np.linalg.norm(tn, axis=1)[:, None]; ax = np.repeat(np.cross(V(0, 1, 0), el - sh)[None], m, 0); ax /= np.linalg.norm(ax, axis=1)[:, None]; bx = np.cross(tn, ax); a = np.arange(n) / n * tau; q = a[None]
        P = c[:, None] + ax[:, None] * (np.sin(q)[..., None] * r[:, :1, None]) - bx[:, None] * (np.cos(q)[..., None] * r[:, 1:, None])
        # The pattern is a straight tube, longer than the arm.
        long = t * 1.13; R = np.stack([np.sin(q) * r[:, :1] * 1.03, -np.cos(q) * r[:, 1:] * 1.03, -long[:, None] + 0 * q], -1)
        w = noise(n, m, 7, 21 + s); w = w * np.sin(q / 2) ** 2 + np.roll(w, n // 2, 1) * np.cos(q / 2) ** 2; out = P - c[:, None]; out /= np.linalg.norm(out, axis=-1, keepdims=True); v = t[:, None] / t[-1]; P += out * (w * .006 * smooth(v / .12) * smooth((.93 - v) / .05))[..., None]
        pin = np.repeat(np.maximum(v < .06, v > .9) * 1., n, 1); clean(); [solid('b%d' % i, V_, f_) for i, (V_, f_) in enumerate(body(legs=False, bend=bend))]
        D = fall('sleeve' + k + tag, P, R, pin, wrap=True, frames=90, bend=.7, stiff=24); save('sleeve' + k + tag, P=D)
def sleevesbent(): sleeves(BENT_ARM, 'bent')
# ---- Trousers ---------------------------------------------------------------------------------------------------------
def trousers():
    n, m = 60, 120
    for s, k in ((1, 'L'), (-1, 'R')):
        pts = [V(s * .094, .003, .985), V(s * .100, .0, .84), V(s * .111, -.012, .64), V(s * .122, -.02, .53), V(s * .131, .004, .40), V(s * .139, .008, .25), V(s * .141, .009, .165)]; rad = [(0, .088, .108), (.18, .1, .116), (.42, .09, .1), (.56, .08, .088), (.72, .076, .084), (.88, .072, .078), (.95, .069, .074), (1, .064, .069)]
        c, r, t = tubes(pts, rad, m); a = np.arange(n) / n * tau; q = a[None]; P = np.stack([c[:, :1] + s * r[:, :1] * np.sin(q), c[:, 1:2] - r[:, 1:] * np.cos(q), c[:, 2:] + 0 * q], -1)
        R = np.stack([s * r[:, :1] * np.sin(q) * 1.03, -r[:, 1:] * np.cos(q) * 1.03, -t[:, None] * 1.14 + 0 * q], -1)
        w = noise(n, m, 6, 41 + s); w = w * np.sin(q / 2) ** 2 + np.roll(w, n // 2, 1) * np.cos(q / 2) ** 2; out = np.stack([s * np.sin(q) + 0 * t[:, None], -np.cos(q) + 0 * t[:, None], 0 * q + 0 * t[:, None]], -1); v = t[:, None] / t[-1]; P += out * (w * .006 * smooth((v - .15) / .15) * smooth((.97 - v) / .04))[..., None]
        pin = np.repeat(np.maximum(v < .1, v > .985) * 1., n, 1); clean(); [solid('b%d' % i, V_, f_) for i, (V_, f_) in enumerate(body(arms=False))]
        # Boot shafts keep the cuffs out.
        solid('shaft', *along([V(s * .14, .0, .0), V(s * .14, .009, .15), V(s * .14, .009, .215)], [.05, .053, .054]))
        D = fall('leg' + k, P, R, pin, wrap=True, frames=110, bend=.8, stiff=22); save('leg' + k, P=D)
def trousersbent():
    n, m = 60, 120
    for s, k in ((1, 'L'), (-1, 'R')):
        h, kn, a_ = leg(s, True); dn = a_ - kn; dn /= np.linalg.norm(dn); th = (kn - h) / np.linalg.norm(kn - h)
        rad = [(0, .088, .108), (.18, .1, .116), (.42, .09, .1), (.56, .08, .088), (.72, .076, .084), (.88, .072, .078), (.95, .069, .074), (1, .064, .069)]; c, r, t = tubes([h, h + (kn - h) * .5, kn + th * .012 - dn * .0, kn + dn * .18, a_ - dn * .071], rad, m)
        tn = np.gradient(c, axis=0); tn /= np.linalg.norm(tn, axis=1)[:, None]; ax = np.repeat(V(s, 0, 0)[None], m, 0); ax -= tn * (ax * tn).sum(1)[:, None]; ax /= np.linalg.norm(ax, axis=1)[:, None]; front = np.cross(ax, tn) * s; front *= np.sign((front[0] * V(0, 0, 1)).sum())
        a = np.arange(n) / n * tau; q = a[None]; P = c[:, None] + ax[:, None] * (np.sin(q)[..., None] * r[:, :1, None]) + front[:, None] * (np.cos(q)[..., None] * r[:, 1:, None]); R = np.stack([s * r[:, :1] * np.sin(q) * 1.03, -r[:, 1:] * np.cos(q) * 1.03, -t[:, None] * 1.14 + 0 * q], -1)
        w = noise(n, m, 6, 61 + s); w = w * np.sin(q / 2) ** 2 + np.roll(w, n // 2, 1) * np.cos(q / 2) ** 2; out = P - c[:, None]; out /= np.linalg.norm(out, axis=-1, keepdims=True); v = t[:, None] / t[-1]; P += out * (w * .006 * smooth((v - .15) / .15) * smooth((.97 - v) / .04))[..., None]
        pin = np.repeat(np.maximum(v < .1, v > .985) * 1., n, 1); clean(); [solid('b%d' % i, V_, f_) for i, (V_, f_) in enumerate(body(arms=False, legs='bent'))]
        D = fall('leg' + k + 'bent', P, R, pin, wrap=True, frames=90, bend=.8, stiff=22); save('leg' + k + 'bent', P=D)
# ---- Scarf: a wide knitted tube pushed together round the neck and pulled up over the nose ----------------------------
def scarf():
    n, m = 96, 64; a = np.arange(n) / n * tau; q = a[None]; v = np.linspace(0, 1, m)
    T = [(0, .128, .118, 1.552, .004), (.3, .112, .108, 1.572, -.002), (.55, .098, .104, 1.6, -.01), (.8, .087, .106, 1.64, -.014), (1, .083, .106, 1.678, -.016)]; w, d, z, y = (x[:, None] for x in interp(T, v))
    P = np.stack([w * np.sin(q), y - d * np.cos(q), z - .012 * v[:, None] * (1 - np.cos(q)) * .5 + .012 * (1 - v[:, None]) * (1 - np.cos(q))], -1); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P[:, 0], axis=0), axis=1))]; R = np.stack([.118 * np.sin(q) + 0 * w, -.122 * np.cos(q) + 0 * w, L[:, None] * 2.0 + 0 * q], -1)
    out = np.stack([np.sin(q) + 0 * w, -np.cos(q) + 0 * w, 0 * q + 0 * w], -1); wav = noise(n, m, 7, 91); wav = wav * np.sin(q / 2) ** 2 + np.roll(wav, n // 2, 1) * np.cos(q / 2) ** 2; P += out * (.007 * wav + .009 * np.sin(v[:, None] * 26 + 1.3 * np.sin(q + 1)) * (1 - v[:, None]) ** .5)[..., None] * smooth(v * 6)[:, None, None] * smooth((1 - v) * 5)[:, None, None]
    pin = np.repeat(np.maximum(v < .04, v > .9)[:, None] * 1., n, 1); clean()
    solid('neck', *along([V(0, .002, 1.48), V(0, 0, 1.53), V(0, -.004, 1.58), V(0, -.008, 1.62), V(0, -.012, 1.66), V(0, -.012, 1.72)], [(.12, .1), (.088, .086), (.066, .07), (.07, .082), (.073, .094), (.076, .096)], 40))
    D = fall('scarf', P, R, pin, wrap=True, frames=80, bend=2.2, stiff=18, gap=.005, quality=7); save('scarf', P=D)
def under(names, scale=1.):
    """Garments that already lie, as something to fall on."""
    for q in names:
        d = load(q)
        for key in [x for x in ('P', 'L', 'R') if x in d]:
            P = d[key][::2]; m, n = P.shape[:2]; P = P[:, ::2] if n % 2 == 0 else P; n = P.shape[1]; solid(q + key, P.reshape(-1, 3), faces(len(P), n, key == 'P'), .003)
# ---- Cape over the shoulders ---------------------------------------------------------------------------------------
def cape():
    n, m = 200, 46; T = [(0, .264, .182, 1.385, -.0), (.12, .262, .178, 1.415, -.0), (.3, .25, .168, 1.455, .0), (.5, .22, .152, 1.495, 0), (.68, .18, .13, 1.527, 0), (.85, .13, .108, 1.555, .002), (1, .092, .086, 1.585, .002)]
    v = np.linspace(0, 1, m); w, d, z, y = interp(T, v); a0 = .66 - .1 * v; u = np.linspace(-1, 1, n)[None]; a = pi + u * (pi - a0)[:, None]; sq = lambda x, p: np.sign(x) * np.abs(x) ** p
    P = np.stack([w[:, None] * sq(np.sin(a), .84), y[:, None] - d[:, None] * sq(np.cos(a), .84), z[:, None] + .03 * np.sin(a) ** 6 * (1 - v[:, None]) ** 1.3 + .012], -1)
    # Wider than the shoulders: its edge hangs in waves.
    R = P.copy(); R[..., :2] *= (1 + .10 * (1 - v[:, None]) ** 1.0)[..., None]; out = np.stack([np.sin(a), -np.cos(a), 0 * a], -1); P += out * (.005 * noise(n, m, 17, 5) * (1 - v[:, None]))[..., None]; pin = np.repeat((v[:, None] > .82) * 1., n, 1)
    clean(); [solid('b%d' % i, V_, f_) for i, (V_, f_) in enumerate(body(legs=False))]; under(['coat', 'sleeveL', 'sleeveR'])
    D = fall('cape', P, R, pin, frames=100, bend=1.1, stiff=26); save('cape', P=D)
# ---- Rucksack: a sack over what is packed in it ------------------------------------------------------------------------
def sack():
    n, m = 120, 84; sq = lambda x, p: np.sign(x) * np.abs(x) ** p; a = np.arange(n) / n * tau; q = a[None]
    T = [(0, .02, .01, 1.150, .205), (.06, .10, .045, 1.146, .205), (.12, .142, .066, 1.152, .205), (.18, .156, .076, 1.17, .206), (.35, .160, .082, 1.235, .207), (.55, .154, .078, 1.32, .2), (.75, .138, .064, 1.405, .19), (.86, .122, .05, 1.445, .183), (.94, .09, .032, 1.466, .18), (1, .03, .012, 1.47, .18)]
    v = np.linspace(0, 1, m); w, d, z, y = (x[:, None] for x in interp(T, v)); P = np.stack([w * sq(np.sin(q), .62), y - d * sq(np.cos(q), .62), z + 0 * q], -1); c = np.array([0, .2, 1.3]); R = c + (P - c) * np.array([1.06, 1.07, 1.10])
    P += .006 * noise(n, m, 9, 77)[..., None] * np.stack([np.sin(q), -np.cos(q), 0 * q], -1) * smooth(v * 8)[:, None, None] * smooth((1 - v) * 8)[:, None, None]
    clean(); S = lambda t: interp(T, t)
    def lump(k, lift, wob, seed):
        r = np.random.default_rng(seed); vv = np.linspace(.03, .93, 16); L = []
        for t in vv: w_, d_, z_, y_ = S(t); b = np.arange(40) / 40 * tau; bump = 1 + wob * (np.sin(3 * b + 5 * t + seed) + .6 * np.sin(5 * b - 9 * t)); L.append(np.stack([w_ * k * sq(np.sin(b), .7) * bump, y_ - d_ * k * sq(np.cos(b), .7) * bump, z_ + 0 * b + lift], -1))
        from body import tube; return tube(L)
    solid('things', *lump(.93, -.004, .022, 2))
    pin = np.repeat(np.maximum(v < .1, v > .97)[:, None] * 1., n, 1); front = np.cos(q) > .55; pin = np.maximum(pin, front * 1. * (v[:, None] > .1))
    D = fall('sack', P, R, pin, wrap=True, frames=90, bend=.9, stiff=24); save('sack', P=D)
def flap():
    n, m = 96, 72; u = np.linspace(-1, 1, n)[None]; v = np.linspace(0, 1, m); z, y, w = (x[:, None] for x in interp([(0, 1.478, .128, .098), (.16, 1.487, .165, .108), (.3, 1.474, .205, .120), (.42, 1.44, .240, .13), (.62, 1.38, .275, .136), (.85, 1.315, .298, .134), (1, 1.27, .304, .128)], v))
    P = np.stack([-w * u, y - .03 * np.abs(u) ** 3.2 * smooth((v[:, None] - .2) / .3), z - .02 * np.abs(u) ** 3 * (1 - smooth((v[:, None] - .3) / .3)) + .02 * np.abs(u) ** 5 * smooth((v[:, None] - .7) / .3)], -1); R = P * np.array([1.05, 1.03, 1.03]); P[..., 1] += .003 * noise(n, m, 8, 15)
    clean(); under(['sack']); pin = np.repeat((v[:, None] < .13) * 1., n, 1)
    # The two straps hold it down.
    for x in (-.088, .088): pin = np.maximum(pin, (np.abs(P[..., 0] - x) < .008) * (v[:, None] > .9) * .6)
    D = fall('flap', P, R, pin, frames=90, bend=1.4, stiff=30); save('flap', P=D)
for w in WHAT: globals()[w]()
