#!/usr/bin/env python3
"""Generate Glow app icons with only the stdlib (signed-distance-field rendering).

Design: a stylised light bulb with green -> cyan -> violet gradient glass, a glowing
sound-wave filament (music mode), a silver screw base and a soft halo.

Usage: python3 tools/make_icons.py <assets-dir>
"""
import math
import struct
import sys
import zlib
from pathlib import Path

GREEN, CYAN, VIOLET = (0, 230, 118), (0, 210, 255), (140, 90, 255)


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else hi if v > hi else v


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def smin(a, b, k):
    h = clamp(0.5 + 0.5 * (b - a) / k)
    return b + (a - b) * h - k * h * (1 - h)


def sd_box(px, py, cx, cy, hw, hh, r):
    qx, qy = abs(px - cx) - hw + r, abs(py - cy) - hh + r
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r


def sd_trap(px, py, y0, y1, w0, w1):
    """Vertical trapezoid centred on x=0 from y0 (half-width w0) to y1 (half-width w1)."""
    ax = abs(px)
    if py < y0:
        return math.hypot(max(ax - w0, 0), y0 - py)
    if py > y1:
        return math.hypot(max(ax - w1, 0), py - y1)
    slope = (w1 - w0) / (y1 - y0)
    side = (ax - (w0 + slope * (py - y0))) / math.sqrt(1 + slope * slope)
    return side if side > 0 else max(side, y0 - py, py - y1)


GLOBE_C, GLOBE_R = -0.17, 0.45


def sd_glass(x, y):
    return smin(math.hypot(x, y - GLOBE_C) - GLOBE_R, sd_trap(x, y, 0.05, 0.43, 0.30, 0.19), 0.12)


def sd_base(x, y):
    body = sd_box(x, y, 0, 0.545, 0.195, 0.1, 0.05)
    tip = sd_trap(x, y, 0.64, 0.74, 0.13, 0.06)
    return min(body, tip - 0.01)


def glass_colour(x, y):
    t = clamp((x - y) * 0.75 + 0.5)  # bottom-left green -> top-right violet
    return mix(GREEN, CYAN, t / 0.5) if t < 0.5 else mix(CYAN, VIOLET, (t - 0.5) / 0.5)


WAVE_HALF, WAVE_AMP, WAVE_K = 0.27, 0.11, math.pi * 2 / 0.19


def wave_y(x):
    env = 1 - (x / WAVE_HALF) ** 2
    return GLOBE_C + WAVE_AMP * env * math.sin(x * WAVE_K)


def wave_dist(x, y):
    """Distance to the sound-wave filament (sampled locally, so steep slopes stay thin)."""
    if abs(x) > WAVE_HALF + 0.12 or abs(y - GLOBE_C) > WAVE_AMP + 0.12:
        return 9.0
    best = 9.0
    for i in range(-10, 11):
        xs = clamp(x + i * 0.008, -WAVE_HALF, WAVE_HALF)
        d = math.hypot(x - xs, y - wave_y(xs))
        if d < best:
            best = d
    return best


def over(dst, src):
    """Straight-alpha 'over' compositing. Colours are (r, g, b, a) with a in 0..1."""
    sa, da = src[3], dst[3]
    oa = sa + da * (1 - sa)
    if oa <= 0:
        return (0, 0, 0, 0)
    c = tuple((src[i] * sa + dst[i] * da * (1 - sa)) / oa for i in range(3))
    return c + (oa,)


def shade(u, v, px, background):
    """Colour at normalised coords (u, v) in [-1, 1]; px = size of one pixel."""
    if background:
        r = math.hypot(u, v + 0.1)
        col = mix((36, 26, 66), (7, 7, 12), clamp(r / 1.15)) + (1.0,)
    else:
        col = (0, 0, 0, 0)

    dg = sd_glass(u, v)
    gc = glass_colour(u, v)

    # Halo
    if dg > 0:
        col = over(col, gc + (0.62 * math.exp(-dg * 5.5),))

    # Base (silver with ridges)
    db = sd_base(u, v)
    a = clamp(0.5 - db / px)
    if a > 0:
        ridge = 0.5 + 0.5 * math.cos((v - 0.47) * math.pi * 2 / 0.068)
        metal = 150 + 70 * ridge + 35 * clamp(1 - abs(u + 0.06) / 0.2)
        if v > 0.645:
            metal = 95 + 40 * clamp(1 - abs(u) / 0.1)
        col = over(col, (metal, metal, metal + 12, a))

    # Glass
    a = clamp(0.5 - dg / px)
    if a > 0:
        inner = clamp(-dg / 0.25)
        c = mix(gc, (255, 255, 255), 0.0)
        c = tuple(ch * (0.72 + 0.28 * (1 - inner)) for ch in c)  # brighter rim
        hx, hy = (u + 0.2) / 0.16, (v + 0.42) / 0.09
        hl = clamp(1 - math.hypot(hx, hy)) ** 1.5
        c = mix(c, (255, 255, 255), hl * 0.75)
        col = over(col, c + (a,))

        # Filament: glowing white wave
        dw = wave_dist(u, v)
        glow = math.exp(-dw * 28) * 0.7
        core = clamp(0.5 - (dw - 0.022) / px)
        col = over(col, (255, 255, 255, clamp(max(glow, core)) * a))

    return col


def render(path, size, scale, background, mono=False):
    rows = bytearray()
    px = 2 / size / scale
    for y in range(size):
        rows.append(0)
        v = ((y + 0.5) / size * 2 - 1) / scale + 0.02
        for x in range(size):
            u = ((x + 0.5) / size * 2 - 1) / scale
            if mono:
                d = min(sd_glass(u, v), sd_base(u, v))
                rows.extend((255, 255, 255, int(255 * clamp(0.5 - d / px))))
                continue
            r, g, b, a = shade(u, v, px, background)
            rows.extend((int(clamp(r, 0, 255)), int(clamp(g, 0, 255)), int(clamp(b, 0, 255)), int(255 * a)))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")
    Path(path).write_bytes(data)


def main(out):
    out = Path(out)
    render(out / "icon.png", 1024, 1.0, True)
    render(out / "android-icon-foreground.png", 1024, 0.8, False)  # adaptive-icon safe zone
    render(out / "android-icon-monochrome.png", 1024, 0.8, False, mono=True)
    render(out / "splash-icon.png", 1024, 0.8, False)
    render(out / "favicon.png", 64, 1.0, True)
    # Adaptive background: same deep gradient as the full icon, without the bulb.
    size = 1024
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            u, v = (x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1
            c = mix((36, 26, 66), (7, 7, 12), clamp(math.hypot(u, v + 0.1) / 1.15))
            rows.extend((int(c[0]), int(c[1]), int(c[2]), 255))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")
    (out / "android-icon-background.png").write_bytes(data)


if __name__ == "__main__":
    main(sys.argv[1])
