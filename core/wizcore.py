"""Shared core for the Glow CLI (bulb.py) and web app (server.py).

Talks to Philips WiZ bulbs over the local network (JSON over UDP 38899) and
keeps the same ideas as the Android app: looks (colour / white / scene),
a 1-100 brightness level where anything below 10 % darkens the colour,
favourites, several bulbs, a sleep fade and a microphone music mode.

Data files live in the repo root (override with GLOW_HOME):
  favourites.json   saved favourites
  bulbs.json        known bulbs, their names and which one is selected
  state.json        the last look sent to each bulb (so 5 % stays 5 %)
"""
import json
import math
import os
import platform
import shutil
import socket
import struct
import subprocess
import threading
import time
from pathlib import Path

PORT = 38899
HOME = Path(os.environ.get("GLOW_HOME") or Path(__file__).resolve().parent.parent)

# --------------------------------------------------------------------- data
SCENES = [
    (1, "Ocean", "#0a4fd8", "#19c3d6"), (2, "Romance", "#d6246e", "#7b1fa2"),
    (3, "Sunset", "#ff6a3d", "#c2185b"), (4, "Party", "#ff2fbf", "#3d5afe"),
    (5, "Fireplace", "#ff7b00", "#b71c1c"), (6, "Cozy", "#ffb35c", "#d9822b"),
    (7, "Forest", "#1b8a3a", "#0f4d2a"), (8, "Pastel", "#f6a6ff", "#9ad0ff"),
    (9, "Wake up", "#ffd27a", "#ff9e57"), (10, "Bedtime", "#ff9a5a", "#6a2c1a"),
    (11, "Warm white", "#ffc887", "#ffad5c"), (12, "Daylight", "#fff6e6", "#dfe9ff"),
    (13, "Cool white", "#eef3ff", "#bcd2ff"), (14, "Night light", "#ff8a3d", "#3a1a08"),
    (15, "Focus", "#f4f8ff", "#a9c4ff"), (16, "Relax", "#ffb46b", "#e07a3f"),
    (17, "True colours", "#fff1dc", "#ffd7a6"), (18, "TV time", "#5c6bc0", "#1a237e"),
    (19, "Plant growth", "#d500f9", "#ff1744"), (20, "Spring", "#9be15d", "#00e3ae"),
    (21, "Summer", "#ffd200", "#ff7a00"), (22, "Fall", "#e65100", "#8d3b00"),
    (23, "Deep dive", "#00897b", "#0d47a1"), (24, "Jungle", "#2e7d32", "#00bfa5"),
    (25, "Mojito", "#76ff03", "#00c853"), (26, "Club", "#d500f9", "#2979ff"),
    (27, "Christmas", "#d50000", "#1b5e20"), (28, "Halloween", "#ff6d00", "#4a148c"),
    (29, "Candlelight", "#ff9e40", "#bf360c"), (30, "Golden white", "#ffd180", "#ffab40"),
    (31, "Pulse", "#ff4081", "#7c4dff"), (32, "Steampunk", "#bf8040", "#5d4037"),
]
SCENE_BY_ID = {s[0]: s for s in SCENES}

WHITES = [
    (2200, "Candle", "#ffb35c"), (2700, "Warm", "#ffc887"),
    (4000, "Neutral", "#ffe8cc"), (6500, "Daylight", "#eef3ff"),
]

PRESETS = ["#001400", "#003c00", "#00ff40", "#00e5ff", "#2962ff", "#8000ff",
           "#ff00aa", "#ff1744", "#ff6a00", "#ffd000", "#ffffff"]

NAMED_COLOURS = {
    "red": "#ff1744", "orange": "#ff6a00", "amber": "#ffb000", "yellow": "#ffd000",
    "lime": "#a0ff00", "green": "#00ff40", "dark green": "#003c00", "deep green": "#001400",
    "teal": "#00bfa5", "cyan": "#00e5ff", "sky": "#40a0ff", "blue": "#2962ff",
    "indigo": "#3d00ff", "violet": "#8000ff", "purple": "#a000ff", "magenta": "#ff00aa",
    "pink": "#ff4f9a", "white": "#ffffff",
}

DEFAULT_FAVS = [
    {"name": "Dark green", "r": 0, "g": 20, "b": 0, "level": 10},
    {"name": "Candle", "temp": 2200, "level": 40},
    {"name": "Ocean", "sceneId": 1, "level": 80},
]


# ------------------------------------------------------------------- colour
def clamp(v, lo, hi):
    return max(lo, min(hi, int(round(float(v)))))


def hex_to_rgb(h):
    h = h.strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    if len(h) != 6:
        raise ValueError(f"not a hex colour: #{h}")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def rgb_to_hex(r, g, b):
    return "#%02x%02x%02x" % (clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255))


def hsv_to_rgb(h, s, v):
    def f(n):
        k = (n + h / 60) % 6
        return v - v * s * max(0, min(k, 4 - k, 1))
    return round(f(5) * 255), round(f(3) * 255), round(f(1) * 255)


def rgb_to_hsv(r, g, b):
    R, G, B = r / 255, g / 255, b / 255
    mx = max(R, G, B)
    d = mx - min(R, G, B)
    h = 0.0
    if d > 0:
        if mx == R:
            h = 60 * (((G - B) / d) % 6)
        elif mx == G:
            h = 60 * ((B - R) / d + 2)
        else:
            h = 60 * ((R - G) / d + 4)
    return (h + 360) % 360, (0 if mx == 0 else d / mx), mx


def kelvin_color(k):
    """Approximate on-screen colour of a white temperature."""
    stops = [(2200, (255, 169, 77)), (2700, (255, 200, 135)), (4000, (255, 232, 204)),
             (5000, (255, 244, 234)), (6500, (223, 233, 255))]
    for (k0, c0), (k1, c1) in zip(stops, stops[1:]):
        if k <= k1:
            t = max(0.0, (k - k0) / (k1 - k0))
            return rgb_to_hex(*(a + (b - a) * t for a, b in zip(c0, c1)))
    return "#dfe9ff"


def colour_name(r, g, b):
    """Human name for an RGB colour, e.g. "Deep green", "Bright magenta"."""
    h, s, v = rgb_to_hsv(r, g, b)
    if s < 0.12:
        return "White" if v > 0.85 else "Black" if v < 0.2 else "Grey"
    hues = [(12, "Red"), (35, "Orange"), (52, "Amber"), (68, "Yellow"), (95, "Lime"),
            (150, "Green"), (172, "Teal"), (195, "Cyan"), (222, "Sky blue"), (252, "Blue"),
            (280, "Violet"), (310, "Purple"), (338, "Magenta"), (352, "Pink"), (361, "Red")]
    base = next(n for lim, n in hues if h < lim)
    tone = ("Deep " if v < 0.25 else "Dark " if v < 0.55 else "Soft " if s < 0.45
            else "Bright " if v > 0.9 and s > 0.85 else "")
    return tone + base.lower() if tone else base


# --------------------------------------------------------------------- looks
# A look is {"kind": "rgb", r, g, b} | {"kind": "temp", temp} | {"kind": "scene", sceneId}.
def rgb_look(r, g, b):
    return {"kind": "rgb", "r": clamp(r, 0, 255), "g": clamp(g, 0, 255), "b": clamp(b, 0, 255)}


def temp_look(k):
    return {"kind": "temp", "temp": clamp(k, 2200, 6500)}


def scene_look(sid):
    sid = int(sid)
    if sid not in SCENE_BY_ID:
        raise ValueError(f"unknown scene {sid}")
    return {"kind": "scene", "sceneId": sid}


def clean_look(d):
    """Validate a look from JSON / a favourite (accepts both shapes)."""
    kind = d.get("kind")
    if kind == "scene" or (kind is None and "sceneId" in d):
        return scene_look(d["sceneId"])
    if kind == "temp" or (kind is None and "temp" in d):
        return temp_look(d["temp"])
    if all(k in d for k in ("r", "g", "b")):
        return rgb_look(d["r"], d["g"], d["b"])
    raise ValueError("expected r/g/b, temp or sceneId")


def look_params(look, level):
    """setPilot params for a look at a 1-100 level. Below 10 %, scale the colour."""
    lv = clamp(level, 1, 100)
    if look["kind"] == "scene":
        return {"state": True, "sceneId": look["sceneId"], "dimming": max(10, lv)}
    if look["kind"] == "temp":
        return {"state": True, "temp": look["temp"], "dimming": max(10, lv)}
    r, g, b = look["r"], look["g"], look["b"]
    if lv >= 10:
        return {"state": True, "r": r, "g": g, "b": b, "dimming": lv}
    f = lv / 10
    r, g, b = round(r * f), round(g * f), round(b * f)
    if r == g == b == 0:
        g = 1  # the bulb rejects all-zero RGB
    return {"state": True, "r": r, "g": g, "b": b, "dimming": 10}


def look_from_pilot(p):
    if p.get("sceneId"):
        return {"kind": "scene", "sceneId": p["sceneId"]} if p["sceneId"] in SCENE_BY_ID else None
    if p.get("temp"):
        return temp_look(p["temp"])
    if all(k in p for k in ("r", "g", "b")):
        return rgb_look(p["r"], p["g"], p["b"])
    return None


def describe(look):
    if not look:
        return ""
    if look["kind"] == "scene":
        return SCENE_BY_ID[look["sceneId"]][1]
    if look["kind"] == "temp":
        name = next((n for k, n, _ in WHITES if k == look["temp"]), f"{look['temp']} K")
        return f"{name} white"
    return colour_name(look["r"], look["g"], look["b"])


def look_colors(look):
    """Two display colours (a gradient) for a look."""
    if not look:
        return "#444444", "#222222"
    if look["kind"] == "scene":
        return SCENE_BY_ID[look["sceneId"]][2:4]
    c = kelvin_color(look["temp"]) if look["kind"] == "temp" else rgb_to_hex(look["r"], look["g"], look["b"])
    return c, c


def parse_look(words):
    """Parse CLI words into a look: names, #hex, "R G B", "hsv H S V", "2700k", scene names."""
    text = " ".join(words).strip().lower()
    if not text:
        raise ValueError("what colour?")
    parts = text.replace(",", " ").split()
    if parts[0] == "hsv" and len(parts) == 4:
        h, s, v = (float(x) for x in parts[1:])
        s, v = (s / 100 if s > 1 else s), (v / 100 if v > 1 else v)
        return rgb_look(*hsv_to_rgb(h % 360, s, v))
    if len(parts) == 3 and all(p.isdigit() for p in parts):
        return rgb_look(*map(int, parts))
    if text.startswith("#") or (len(text) in (3, 6) and all(c in "0123456789abcdef" for c in text)):
        return rgb_look(*hex_to_rgb(text))
    if text in NAMED_COLOURS:
        return rgb_look(*hex_to_rgb(NAMED_COLOURS[text]))
    if text.endswith("k") and text[:-1].isdigit():
        return temp_look(int(text[:-1]))
    for k, n, _ in WHITES:
        if text in (n.lower(), n.lower() + " white"):
            return temp_look(k)
    sc = find_scene(text)
    if sc:
        return scene_look(sc[0])
    raise ValueError(f"don't know the colour '{text}' (try a name, #hex, 'R G B' or 'hsv H S V')")


def find_scene(text):
    text = str(text).strip().lower()
    if text.isdigit():
        return SCENE_BY_ID.get(int(text))
    exact = [s for s in SCENES if s[1].lower() == text]
    if exact:
        return exact[0]
    starts = [s for s in SCENES if s[1].lower().startswith(text)]
    return starts[0] if len(starts) == 1 else None


def describe_model(module):
    if not module:
        return "WiZ bulb"
    m = module.upper()
    kind = ("Full-colour + tunable white" if "RGB" in m else "Tunable white" if "TW" in m
            else "Dimmable white" if "DW" in m else "Smart plug" if "SOCKET" in m else "WiZ device")
    shape = ("bulb" if any(x in m for x in ("_SHRGB", "_SHTW", "_SHDW"))
             else "light strip" if "_LS" in m else "")
    return f"{kind} {shape}".strip()


def signal_quality(rssi):
    if rssi is None:
        return "Unknown", 0
    if rssi >= -55:
        return "Excellent", 4
    if rssi >= -67:
        return "Good", 3
    if rssi >= -75:
        return "Fair", 2
    return "Weak", 1


# ------------------------------------------------------------------ network
def _sock(timeout=1.0):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    s.settimeout(timeout)
    return s


def broadcast_addrs():
    """BULB_BROADCAST if set, else the global broadcast plus a /24 guess for the LAN."""
    if os.environ.get("BULB_BROADCAST"):
        return [os.environ["BULB_BROADCAST"]]
    addrs = ["255.255.255.255"]
    ip = lan_ip()
    if ip != "localhost":
        addrs.append(ip.rsplit(".", 1)[0] + ".255")
    return addrs


def lan_ip(toward=None):
    """This computer's address on the network that reaches `toward` (a bulb's IP)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect((toward or "10.255.255.255", 1))  # no packet is sent; just picks an interface
        return s.getsockname()[0]
    except OSError:
        return "localhost"
    finally:
        s.close()


def send(ip, method, params=None, retries=3, timeout=0.8):
    """Request/response. Returns the parsed reply or None."""
    if not ip:
        return None
    s = _sock(timeout)
    msg = json.dumps({"method": method, "params": params or {}}).encode()
    try:
        for _ in range(retries):
            try:
                s.sendto(msg, (ip, PORT))
                data, _ = s.recvfrom(4096)
                return json.loads(data)
            except (OSError, ValueError):
                time.sleep(0.2)
        return None
    finally:
        s.close()


_push_sock = None


def push(ip, params):
    """Fire-and-forget setPilot, for high-rate updates (music mode)."""
    global _push_sock
    if _push_sock is None:
        _push_sock = _sock()
    try:
        _push_sock.sendto(json.dumps({"method": "setPilot", "params": params}).encode(), (ip, PORT))
    except OSError:
        pass


def discover(wait=2.5):
    """Broadcast getPilot; returns {mac: {"ip", "mac", "pilot"}}."""
    s = _sock(0.3)
    msg = json.dumps({"method": "getPilot", "params": {}}).encode()
    for _ in range(3):
        for addr in broadcast_addrs():
            try:
                s.sendto(msg, (addr, PORT))
            except OSError:
                pass
        time.sleep(0.15)
    found, end = {}, time.time() + wait
    while time.time() < end:
        try:
            data, (ip, _) = s.recvfrom(4096)
            res = json.loads(data).get("result", {})
            if res.get("mac"):
                found[res["mac"]] = {"ip": ip, "mac": res["mac"], "pilot": res}
        except (OSError, ValueError, AttributeError):
            pass
    s.close()
    return found


# --------------------------------------------------------------- json files
def _load(name, default):
    try:
        return json.loads((HOME / name).read_text())
    except (OSError, ValueError):
        return default


def _save(name, data):
    path = HOME / name
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2))
    tmp.replace(path)


# -------------------------------------------------------------------- bulbs
class Bulb:
    """One bulb. Calls rediscover it by MAC if its IP stopped answering."""

    def __init__(self, ip, mac="", name="Bulb", registry=None):
        self.ip, self.mac, self.name, self.registry = ip, mac, name, registry

    def as_dict(self):
        return {"ip": self.ip, "mac": self.mac, "name": self.name}

    def call(self, method, params=None):
        reply = send(self.ip, method, params)
        if reply is None:
            found = discover(1.5)
            hit = found.get(self.mac) if self.mac else next(iter(found.values()), None)
            if not hit:
                return None
            self.ip, self.mac = hit["ip"], hit["mac"]
            if self.registry:
                self.registry.update_ip(self.mac, self.ip)
            reply = send(self.ip, method, params)
        return reply

    def pilot(self):
        r = self.call("getPilot")
        return r.get("result") if r and "result" in r else None

    def set(self, params):
        r = self.call("setPilot", params)
        return bool(r) and "error" not in r

    def info(self):
        pilot = self.pilot()
        cfg = (send(self.ip, "getSystemConfig") or {}).get("result", {})
        rssi = (pilot or {}).get("rssi")
        label, bars = signal_quality(rssi)
        return {
            "name": self.name, "ip": self.ip, "mac": self.mac or cfg.get("mac", ""),
            "reachable": pilot is not None, "model": describe_model(cfg.get("moduleName")),
            "module": cfg.get("moduleName"), "firmware": cfg.get("fwVersion"),
            "rssi": rssi, "signal": label, "bars": bars,
        }

    # -- looks
    def current(self, pilot=None):
        """(on, look, level) using the remembered look when the bulb still matches it."""
        pilot = pilot if pilot is not None else self.pilot()
        if pilot is None:
            return None
        memo = _load("state.json", {}).get(self.mac or self.ip)
        if memo and all(pilot.get(k) == v for k, v in memo["params"].items() if k != "state"):
            return pilot.get("state", False), memo["look"], memo["level"]
        return pilot.get("state", False), look_from_pilot(pilot), pilot.get("dimming", 100)

    def apply(self, look, level):
        params = look_params(look, level)
        ok = self.set(params)
        if ok:
            remember(self, look, level, params)
        return ok

    def set_level(self, level):
        cur = self.current()
        if cur is None:
            return False
        _, look, _ = cur
        if look is None:
            return self.set({"state": True, "dimming": clamp(level, 10, 100)})
        return self.apply(look, level)


_memo_lock = threading.Lock()


def remember(bulb, look, level, params):
    with _memo_lock:
        state = _load("state.json", {})
        state[bulb.mac or bulb.ip] = {"look": look, "level": clamp(level, 1, 100), "params": params}
        _save("state.json", state)


class Registry:
    """Known bulbs (bulbs.json). BULB_IP in the environment pins a single bulb."""

    def __init__(self):
        data = _load("bulbs.json", {})
        self.bulbs = data.get("bulbs", [])
        self.selected = data.get("selected")

    def save(self):
        _save("bulbs.json", {"bulbs": self.bulbs, "selected": self.selected})

    def scan(self, wait=2.5):
        """Discover bulbs, add new ones, refresh IPs. Returns (all, number_new)."""
        found = discover(wait)
        known = {b["mac"]: b for b in self.bulbs}
        new = 0
        for mac, hit in found.items():
            if mac in known:
                known[mac]["ip"] = hit["ip"]
            else:
                new += 1
                self.bulbs.append({"name": f"Bulb {len(self.bulbs) + 1}", "mac": mac, "ip": hit["ip"]})
        if self.bulbs and self.selected not in {b["mac"] for b in self.bulbs}:
            self.selected = self.bulbs[0]["mac"]
        if found:
            self.save()
        return self.bulbs, new

    def find(self, key):
        key = str(key).strip().lower()
        for i, b in enumerate(self.bulbs, 1):
            if key in (str(i), b["mac"].lower(), b["ip"], b["name"].lower()):
                return b
        hits = [b for b in self.bulbs if b["name"].lower().startswith(key)]
        return hits[0] if len(hits) == 1 else None

    def select(self, key):
        b = self.find(key)
        if b:
            self.selected = b["mac"]
            self.save()
        return b

    def rename(self, key, name):
        b = self.find(key)
        name = str(name).strip()[:30]
        if b and name:
            b["name"] = name
            self.save()
        return b

    def update_ip(self, mac, ip):
        fresh = Registry()  # another process may have changed the file
        for b in fresh.bulbs:
            if b["mac"] == mac and b["ip"] != ip:
                b["ip"] = ip
                fresh.save()

    def current(self, key=None):
        """The bulb to talk to: key / BULB_IP / the selected one / scan."""
        if not key and os.environ.get("BULB_IP"):
            return Bulb(os.environ["BULB_IP"], name="Bulb")
        if not self.bulbs:
            self.scan()
        b = self.find(key) if key else next((b for b in self.bulbs if b["mac"] == self.selected), None)
        if b is None and not key and self.bulbs:
            b = self.bulbs[0]
        return Bulb(b["ip"], b["mac"], b["name"], self) if b else None


# --------------------------------------------------------------- favourites
class Favourites:
    """favourites.json: [{name, level, r,g,b | temp | sceneId}]."""

    def __init__(self):
        self.items = _load("favourites.json", None)
        if not isinstance(self.items, list):
            self.items = [dict(f) for f in DEFAULT_FAVS]

    def save(self):
        _save("favourites.json", self.items)

    @staticmethod
    def look(fav):
        return clean_look(fav)

    def add(self, name, look, level):
        name = str(name).strip()[:30]
        if not name:
            raise ValueError("name required")
        fav = {"name": name, "level": clamp(level, 1, 100)}
        fav.update({k: v for k, v in look.items() if k != "kind"})
        self.items.append(fav)
        self.save()
        return fav

    def index(self, key):
        key = str(key).strip()
        if key.isdigit() and 1 <= int(key) <= len(self.items):
            return int(key) - 1
        low = key.lower()
        for i, f in enumerate(self.items):
            if f["name"].lower() == low:
                return i
        hits = [i for i, f in enumerate(self.items) if f["name"].lower().startswith(low)]
        if len(hits) == 1:
            return hits[0]
        raise ValueError(f"no favourite '{key}'")

    def rename(self, i, name):
        name = str(name).strip()[:30]
        if not name:
            raise ValueError("name required")
        self.items[i]["name"] = name
        self.save()

    def move(self, i, to):
        to = max(0, min(len(self.items) - 1, to))
        self.items.insert(to, self.items.pop(i))
        self.save()

    def delete(self, i):
        fav = self.items.pop(i)
        self.save()
        return fav


# -------------------------------------------------------------- sleep fade
class SleepFade:
    """Fades the bulb to near-dark over N minutes, then switches it off."""

    STEP_SECONDS = 10

    def __init__(self):
        self.gen = 0
        self.ends_at = None
        self.minutes = 0
        self.lock = threading.Lock()

    def status(self):
        if self.ends_at is None:
            return {"active": False}
        return {"active": True, "minutes": self.minutes,
                "remaining": max(0, round(self.ends_at - time.time()))}

    def cancel(self):
        with self.lock:
            self.gen += 1
            self.ends_at = None

    def start(self, bulb, minutes, on_step=None):
        cur = bulb.current()
        if cur is None:
            return False
        on, look, level = cur
        with self.lock:
            self.gen += 1
            gen = self.gen
            self.minutes = minutes
            self.ends_at = time.time() + minutes * 60
        threading.Thread(target=self._run, args=(gen, bulb, minutes, look, level, on_step),
                         daemon=True).start()
        return True

    def _run(self, gen, bulb, minutes, look, level0, on_step):
        steps = max(1, int(minutes * 60 / self.STEP_SECONDS))
        for i in range(1, steps + 1):
            time.sleep(self.STEP_SECONDS)
            if gen != self.gen:
                return
            # Exponential fade feels even to the eye: level goes level0 -> 1.
            level = max(1, round(level0 * (1 / level0) ** (i / steps)))
            if look:
                bulb.apply(look, level)
            else:
                bulb.set({"dimming": max(10, level)})
            if on_step:
                on_step(level)
        with self.lock:
            if gen == self.gen:
                bulb.set({"state": False})
                self.ends_at = None


# -------------------------------------------------------------- music mode
def mic_command():
    """ffmpeg command that prints 16 kHz mono s16le from the default microphone."""
    ff = shutil.which("ffmpeg")
    if not ff:
        return None
    dev = os.environ.get("GLOW_MIC")
    if platform.system() == "Darwin":
        src = ["-f", "avfoundation", "-i", dev or ":default"]
    elif platform.system() == "Windows":
        src = ["-f", "dshow", "-i", dev or "audio=default"]
    else:
        src = ["-f", "pulse", "-i", dev or "default"]
    return [ff, "-hide_banner", "-loglevel", "error", "-nostdin", *src,
            "-ac", "1", "-ar", "16000", "-f", "s16le", "-"]


class Music:
    """Turns microphone loudness into brightness (and colour), like the app.

    style "pulse" breathes the current colour; "shift" also walks the hue and
    jumps on beats. Auto-gain adapts to the room in a few seconds.
    """

    TICK = 0.08      # 80 ms of audio per step
    SEND = 0.10      # at most ~10 bulb updates a second

    def __init__(self):
        self.proc = None
        self.active = False
        self.error = None
        self.level = 0.0
        self.beats = 0
        self.style = "pulse"
        self.sensitivity = 0.6
        self.bulb = None
        self._restore = None

    def status(self):
        return {"active": self.active, "level": round(self.level, 3), "beats": self.beats,
                "style": self.style, "sensitivity": self.sensitivity, "error": self.error}

    def start(self, bulb, style="pulse", sensitivity=0.6):
        self.stop()
        cmd = mic_command()
        if not cmd:
            self.error = "Music mode needs ffmpeg (brew install ffmpeg)."
            return False
        cur = bulb.current()
        if cur is None:
            self.error = "Bulb not reachable."
            return False
        on, look, level = cur
        self._restore = (look, level) if on and look else None
        self.base = look if look and look["kind"] == "rgb" else rgb_look(0, 255, 120)
        self.max_level = max(10, level)
        self.bulb, self.style, self.sensitivity = bulb, style, float(sensitivity)
        self.error = None
        try:
            self.proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        except OSError as e:
            self.error = f"Could not start the microphone: {e}"
            return False
        self.active = True
        threading.Thread(target=self._run, args=(self.proc,), daemon=True).start()
        return True

    def stop(self, restore=True):
        was = self.active
        self.active = False
        if self.proc:
            self.proc.kill()
            self.proc = None
        self.level = 0.0
        if was and restore and self._restore and self.bulb:
            time.sleep(0.15)
            self.bulb.apply(*self._restore)

    def _run(self, proc):
        chunk = int(16000 * self.TICK) * 2
        st = {"floor": None, "ceil": None, "env": 0.0, "avg": 0.0, "last_beat": 0.0,
              "hue": time.time() * 37 % 360, "last_send": 0.0, "last_key": None}
        while self.active and proc is self.proc:
            data = proc.stdout.read(chunk)
            if not data or len(data) < chunk:
                if self.active and proc is self.proc:
                    err = proc.stderr.read().decode(errors="replace").strip().splitlines()
                    self.error = ("Microphone stopped: " + err[-1]) if err else \
                        "Microphone stopped (check the terminal has microphone permission)."
                    self.active = False
                return
            samples = struct.unpack(f"<{len(data) // 2}h", data)
            rms = math.sqrt(sum(x * x for x in samples) / len(samples)) / 32768
            self._step(st, 20 * math.log10(max(rms, 1e-4)))

    def _step(self, s, db):
        now = time.time()
        sens = self.sensitivity
        db = max(-80.0, db)
        if s["floor"] is None:
            s["floor"], s["ceil"] = db - 3, db + 15
        s["floor"] = s["floor"] * 0.7 + db * 0.3 if db < s["floor"] else s["floor"] + 0.25
        s["ceil"] = db if db > s["ceil"] else s["ceil"] - 0.16
        s["ceil"] = max(s["ceil"], s["floor"] + 10)
        rng = max(6.0, (s["ceil"] - s["floor"]) * (1.2 - sens))
        n = max(0.0, min(1.0, (db - s["floor"]) / rng)) ** (1.4 - sens * 0.8)
        s["env"] = n if n > s["env"] else s["env"] * 0.82 + n * 0.18
        s["avg"] = s["avg"] * 0.95 + n * 0.05
        beat = n - s["avg"] > 0.32 - sens * 0.2 and now - s["last_beat"] > 0.18
        if beat:
            s["last_beat"] = now
            self.beats += 1
        self.level = s["env"]
        if now - s["last_send"] < self.SEND:
            return
        s["last_send"] = now
        lv = max(1, round(1 + s["env"] * (self.max_level - 1)))
        if self.style == "shift":
            s["hue"] = (s["hue"] + 1.5 + (45 if beat else 0)) % 360
            params = look_params(rgb_look(*hsv_to_rgb(s["hue"], 1, 1)), lv)
        else:
            params = look_params(self.base, lv)
        key = json.dumps(params, sort_keys=True)
        if key != s["last_key"]:
            s["last_key"] = key
            push(self.bulb.ip, params)
