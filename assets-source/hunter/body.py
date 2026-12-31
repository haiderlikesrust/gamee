"""The man under the clothes: joints and a plain body that cloth can fall on. Metres, +X his left, +Y back, +Z up."""
import numpy as np
from math import sin, cos, pi, tau, radians
V = lambda *p: np.array(p, float)

BENT_ARM, BENT_LEG = 100, 95
def arm(s, bend=25):
    a = radians(25); d = V(s * sin(a), 0, -cos(a)); sh = V(s * .184, 0, 1.48); el = sh + d * .294
    f = d * cos(radians(bend)) + V(0, -sin(radians(bend)), 0); return sh, el, el + f * .262, f
def leg(s, bent=False):
    h, k, a = V(s * .101, 0, .966), V(s * .123, -.021, .523), V(s * .14, .009, .094)
    if bent: T, S = np.linalg.norm(k - h), np.linalg.norm(a - k); t = V(s * .05, -1, -.12); t /= np.linalg.norm(t); k = h + t * T; b = radians(BENT_LEG); n = V(0, -.12, 1) - t * np.dot(V(0, -.12, 1), t); n /= np.linalg.norm(n); a = k + (t * cos(b) - n * sin(b)) * S
    return h, k, a
JOINTS = {'hips': (None, V(0, 0, .965)), 'spine_1': ('hips', V(0, 0, 1.089)), 'spine_2': ('spine_1', V(0, 0, 1.2)), 'chest': ('spine_2', V(0, 0, 1.315)), 'neck': ('chest', V(0, 0, 1.536)), 'head': ('neck', V(0, 0, 1.621)), 'pack': ('chest', V(0, .16, 1.30))}
for s, k in ((1, '.L'), (-1, '.R')):
    sh, el, wr, f = arm(s)
    JOINTS['shoulder' + k] = ('chest', V(s * .074, 0, 1.501)); JOINTS['upper_arm' + k] = ('shoulder' + k, sh); JOINTS['fore_arm' + k] = ('upper_arm' + k, el); JOINTS['twist' + k] = ('fore_arm' + k, (el + wr) / 2); JOINTS['hand' + k] = ('fore_arm' + k, wr)
    JOINTS['thigh' + k] = ('hips', V(s * .101, 0, .966)); JOINTS['shin' + k] = ('thigh' + k, V(s * .123, -.021, .523)); JOINTS['foot' + k] = ('shin' + k, V(s * .14, .009, .094)); JOINTS['toe' + k] = ('foot' + k, V(s * .159, -.114, .037))

def ring(c, ax, bx, r, n):
    a = np.arange(n) / n * tau; return c + np.outer(np.sin(a), ax) * r[0] - np.outer(np.cos(a), bx) * r[1]
def tube(rings):
    """Closed tube of quads out of rings of equal length."""
    n = len(rings[0]); v = np.vstack(rings + [rings[0].mean(0)[None], rings[-1].mean(0)[None]]); f = []
    for j in range(len(rings) - 1):
        for i in range(n): k = (i + 1) % n; f.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
    e = len(rings) * n
    for i in range(n): k = (i + 1) % n; f.append((e, k, i)); f.append((e + 1, e - n + i, e - n + k))
    return v, f
X, Y, Z = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)
def along(pts, radii, n=24, up=Y):
    out = []; pts = [np.asarray(p, float) for p in pts]
    for i, p in enumerate(pts):
        t = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]; t /= np.linalg.norm(t); a = np.cross(up, t); a /= np.linalg.norm(a); b = np.cross(t, a); r = radii[i]; r = r if isinstance(r, tuple) else (r, r); out.append(ring(p, a, b, r, n))
    return tube(out)
def body(legs=True, arms=True, puff=0., bend=25):
    """List of (verts, faces). puff: everything that much thicker."""
    p = puff; L = []
    T = [(.80, .09, .10, .0), (.86, .145, .112, .004), (.93, .160, .122, .006), (1.0, .152, .115, .0), (1.09, .138, .103, -.006), (1.13, .137, .102, -.007), (1.2, .143, .106, -.007), (1.29, .156, .113, -.004), (1.38, .166, .112, .0), (1.44, .172, .103, .003), (1.485, .165, .085, .005), (1.515, .125, .068, .006), (1.545, .072, .06, .004), (1.6, .056, .058, -.006), (1.66, .056, .06, -.012)]
    L.append(tube([ring(V(0, y, z), X, Y, (w + p, d + p), 40) for z, w, d, y in T]))
    for s in (1, -1):
        sh, el, wr, f = arm(s, bend)
        if arms:
            pts = [sh + V(-s * .03, 0, .0)] + [sh + (el - sh) * t for t in (.12, .35, .65, .9)] + [el] + [el + (wr - el) * t for t in (.12, .4, .75, 1)] + [wr + f * .06]
            L.append(along(pts, [r + p for r in (.055, .06, .052, .046, .042, .042, .042, .041, .034, .029, .032)]))
        if legs == 'bent':
            h, k, a = leg(s, True); pts = [h + (k - h) * t for t in (-.12, .1, .3, .5, .7, .85, .95)] + [k] + [k + (a - k) * t for t in (.05, .15, .35, .55, .8, 1.)]; L.append(along(pts, [r + p for r in (.085, .09, .088, .08, .07, .062, .06, .06, .058, .054, .057, .056, .05, .05)], up=X))
        elif legs:
            R = [(.0, .05), (.09, .046), (.17, .051), (.205, .053), (.24, .050), (.30, .054), (.38, .056), (.46, .052), (.52, .058), (.58, .060), (.68, .070), (.78, .080), (.88, .086), (.95, .08)]
            pts = []
            for z, r in R:
                if z < .523: t = (z - .094) / (.523 - .094); x, y = s * (.14 + (.123 - .14) * t), .009 + (-.021 - .009) * t
                else: t = (z - .523) / (.966 - .523); x, y = s * (.123 + (.098 - .123) * t), -.021 * (1 - t)
                pts.append(V(x, y + (.018 if .28 < z < .45 else 0), z))
            L.append(along(pts, [(r + p, r * (1.12 if z > .6 else 1.) + p) for z, r in R]))
    return L
