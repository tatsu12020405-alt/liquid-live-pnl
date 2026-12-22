"""Make in-between frames for each pose by bending the original drawings (no new art):
run = hop, lean and alternating legs; punch = wind-up, strike, return; cheer = bounce and sway;
heart = sway with a beating heart; sleep = breathing with floating Zz. Output: one strip per pose + manifest."""
import cv2, numpy as np, json, math, os, sys
SRC = '/tmp/sp'; OUT = sys.argv[1]
H_IN = 200                                  # sprite height inside a frame (px)
PADX, PADT, PADB = .14, .12, .03            # room so the bending never clips
FRONT = {('red', 'run'): 1, ('red', 'punch'): 1, ('koala', 'run'): -1, ('koala', 'punch'): -1}
N = {'run': 12, 'punch': 14, 'cheer': 16, 'heart': 16, 'sleep': 24}
EYES = {  # (u, v) of each open eye, as a share of the drawing's width/height
    ('red', 'run'): [(.77, .47)], ('red', 'punch'): [(.42, .52), (.58, .53)],
    ('koala', 'run'): [(.155, .435), (.365, .435)], ('koala', 'punch'): [(.61, .51)]}
TAIL = {  # red panda tail: pivot (u, v) and the side it's on (-1 = left)
    'run': (.33, .45, -1), 'punch': (.22, .7, -1), 'cheer': (.3, .8, -1), 'heart': (.28, .75, -1)}

def clean(im):
    a = im[:, :, 3]
    n, lab, st, _ = cv2.connectedComponentsWithStats((a > 30).astype(np.uint8))
    big = st[1:, 4].max()
    for k in range(1, n):
        if st[k, 4] < .04 * big: im[lab == k, 3] = 0          # loose speed lines / dust bits
    im[im[:, :, 3] < 40, 3] = 0                                  # faint smudges left from the old background
    edge = (im[:, :, 3] > 0) & (im[:, :, 3] < 250)              # soft rim: make it outline-coloured, not whitish
    im[edge, :3] = np.minimum(im[edge, :3], 45)
    return im

def blink(im, pts):
    out = im.copy(); h, w = im.shape[:2]; g = im[:, :, :3].min(axis=2)
    for (eu, ev) in pts:
        cx, cy, r = int(eu * w), int(ev * h), int(.07 * w)
        roi = np.zeros((h, w), np.uint8); cv2.circle(roi, (cx, cy), r, 1, -1)
        dark = ((g < 60) & (roi > 0)).astype(np.uint8)
        n, lab, st, cen = cv2.connectedComponentsWithStats(dark)
        if n < 2: continue
        k = 1 + int(np.argmin([np.hypot(*(cen[i] - (cx, cy))) for i in range(1, n)]))
        x, y, ww, hh, _ = st[k]
        m = np.zeros((h, w), np.uint8); pts_ = np.column_stack(np.where(lab == k)[::-1]).astype(np.int32)
        cv2.fillConvexPoly(m, cv2.convexHull(pts_), 255); m = cv2.dilate(m, np.ones((3, 3), np.uint8))   # just the eye, not the nose
        ring = np.zeros((h, w), np.uint8); cv2.circle(ring, (x + ww // 2, y + hh // 2), int(max(ww, hh) * .9) + 4, 1, -1)
        px_ = out[:, :, :3][(ring > 0) & (m == 0) & (g > 170)]          # fur right around the eye
        fur = np.median(px_, axis=0) if len(px_) else np.array([245, 245, 245])
        out[m > 0, :3] = fur.astype(np.uint8)
        t = max(2, int(h * .018))
        cv2.ellipse(out, (x + ww // 2, y + int(hh * .55)), (int(ww * .62), max(2, int(hh * .22))), 0, 0, 180, (35, 28, 28, 255), t, cv2.LINE_AA)
    return out

FPS = {'run': 24, 'punch': 30, 'cheer': 20, 'heart': 18, 'sleep': 12}

def ss(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def frames(who, pose):
    im = clean(cv2.imread(f'{SRC}/{who}_{pose}.png', cv2.IMREAD_UNCHANGED))
    s = H_IN / im.shape[0]; im = cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    bases = [im] + ([blink(im, EYES[(who, pose)])] if (who, pose) in EYES else [])
    h, w = im.shape[:2]; px, pt, pb = int(w * PADX), int(h * PADT), int(h * PADB)
    bases = [cv2.copyMakeBorder(b, pt, pb, px, px, cv2.BORDER_CONSTANT, value=(0, 0, 0, 0)) for b in bases]; base = bases[0]
    FH, FW = base.shape[:2]
    Y, X = np.mgrid[0:FH, 0:FW].astype(np.float32)
    u = (X - px) / w; v = (Y - pt) / h                         # 0..1 over the drawing; v=1 is the feet
    f = FRONT.get((who, pose), 1); fu = u if f > 0 else 1 - u  # fu=1 is the side it faces
    cx, by = px + w / 2, pt + h                                # bottom centre: feet stay planted
    out = []
    n = N[pose]
    for k in range(n):
        th = 2 * math.pi * k / n; dx = np.zeros_like(X); dy = np.zeros_like(Y)
        if pose == 'run':
            lean = math.sin(th) * .035 * w
            dx += f * lean * (1 - v)                                        # body rocks forward/back
            legs = ss(v, .62, 1.0)
            dx += .07 * w * math.sin(th) * np.where(u < .5, 1, -1) * legs   # legs scissor
            dy += -.05 * h * np.maximum(0, math.sin(th * 2)) * (1 - legs)   # hop (feet stay down)
            dy += .025 * h * math.cos(th * 2) * (1 - v) ** 2                # ears flop
            sq = 1 + .045 * math.cos(th * 2)                                 # squash on landing
            dy += (Y - by) * (1 - 1 / sq)
        elif pose == 'punch':
            # wind-up -> strike -> hold -> back, as one 14-frame swing
            a = [-.3, -.7, -1, -1, -.6, .6, 1.25, 1.15, 1, .8, .55, .3, .1, -.1][k]
            reach = ss(fu, .35, 1.0)
            dx += f * a * .09 * w * reach                                    # the punching side stretches out
            dx += f * a * .035 * w * (1 - v)                                 # whole body leans in
            dy += -a * .02 * h * reach * (1 - v)
            sq = 1 - .03 * a
            dy += (Y - by) * (1 - 1 / sq)
        elif pose == 'cheer':
            b = abs(math.sin(th))                                            # two bounces per loop
            sq = 1 + .06 * b
            dy += (Y - by) * (1 - 1 / sq)
            ang = math.radians(3.5 * math.sin(th / 1))
            rx, ry = X - cx, Y - by
            dx += rx - (rx * math.cos(ang) - ry * math.sin(ang)); dy += ry - (rx * math.sin(ang) + ry * math.cos(ang))
            dy += -.03 * h * b * ss(v, .3, .55) * (1 - ss(v, .7, .9))       # paws go up
        elif pose == 'heart':
            ang = math.radians(4 * math.sin(th))
            rx, ry = X - cx, Y - by
            dx += rx - (rx * math.cos(ang) - ry * math.sin(ang)); dy += ry - (rx * math.sin(ang) + ry * math.cos(ang))
            beat = max(0, math.sin(th * 2)) ** 2                             # heartbeat twice a loop
            hx, hy = px + w * .5, pt + h * .64
            r = np.sqrt((X - hx) ** 2 + (Y - hy) ** 2); m = np.clip(1 - r / (.28 * w), 0, 1)
            dx += (X - hx) * (1 - 1 / (1 + .12 * beat)) * m; dy += (Y - hy) * (1 - 1 / (1 + .12 * beat)) * m
        elif pose == 'sleep':
            br = math.sin(th)
            dy += (Y - by) * (1 - 1 / (1 + .04 * br))                        # breathing
            dx += (X - cx) * (1 - 1 / (1 - .012 * br))
            z = ss(u, .55, .7) * (1 - ss(v, .25, .45))                       # the Zz float
            dy += .05 * h * math.sin(th) * z; dx += -.02 * w * math.cos(th) * z
        if who == 'red' and pose in TAIL:
            tu, tv, side = TAIL[pose]; pxv, pyv = px + tu * w, pt + tv * h
            m = ss((pxv - X) * -side / w * -1, 0, .25) if side < 0 else ss((X - pxv) / w, 0, .25)
            ang = math.radians(9 * math.sin(th * (2 if pose != 'run' else 1) + .6)) * m
            rx, ry = X - pxv, Y - pyv
            dx += rx - (rx * np.cos(ang) - ry * np.sin(ang)); dy += ry - (rx * np.sin(ang) + ry * np.cos(ang))
        if who == 'koala' and pose in ('cheer', 'heart', 'run'):
            ear = (1 - ss(v, .15, .4)) * np.maximum(ss(u, .65, .95), 1 - ss(u, .05, .35))
            dy += -.02 * h * math.sin(th * 2 + 1) * ear
            dx += .015 * w * math.sin(th * 2 + 1) * ear * np.where(u > .5, 1, -1)
        frs = [cv2.remap(b, X - dx, Y - dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0)) for b in bases]
        out.append(frs); continue
        fr = cv2.remap(base, X - dx, Y - dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        out.append(fr)
    return out, FW, FH, h

os.makedirs(OUT, exist_ok=True); man = {}
for who in ['red', 'koala']:
    for pose in ['cheer', 'heart', 'run', 'punch', 'sleep']:
        fr, FW, FH, h = frames(who, pose)
        strip = np.vstack([np.hstack([f[r] for f in fr]) for r in range(len(fr[0]))])   # row 0 = eyes open, row 1 = blink
        cv2.imwrite(f'{OUT}/{who}_{pose}.webp', strip, [cv2.IMWRITE_WEBP_QUALITY, 76])
        man[f'{who}_{pose}'] = {'n': len(fr), 'fw': FW, 'fh': FH, 'fps': FPS[pose], 'h': h, 'padb': round(PADB * h), 'rows': len(fr[0])}
json.dump(man, open(f'{OUT}/frames.json', 'w'))
print(sum(v['n'] for v in man.values()), 'frames')
