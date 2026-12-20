#!/usr/bin/env python3
"""Phone-friendly web app for the WiZ bulb.

Run:   ./server.py            (default port 8765)
Open:  http://<this-mac-ip>:8765 on your phone (same Wi-Fi)

Features: power, brightness (below 10% darkens the colour), colour,
white temperatures, built-in WiZ scenes, sleep fade timer, favourites.
"""
import json
import os
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import bulb

HERE = Path(__file__).resolve().parent
FAVS_FILE = HERE / "favourites.json"
PORT = int(os.environ.get("PORT", "8765"))

# Built-in WiZ scene ids (sceneId for setPilot).
SCENES = {
    1: "Ocean", 2: "Romance", 3: "Sunset", 4: "Party", 5: "Fireplace", 6: "Cozy",
    7: "Forest", 8: "Pastel", 9: "Wake up", 10: "Bedtime", 11: "Warm white",
    12: "Daylight", 13: "Cool white", 14: "Night light", 15: "Focus", 16: "Relax",
    17: "True colours", 18: "TV time", 19: "Plant growth", 20: "Spring", 21: "Summer",
    22: "Fall", 23: "Deep dive", 24: "Jungle", 25: "Mojito", 26: "Club",
    27: "Christmas", 28: "Halloween", 29: "Candlelight", 30: "Golden white",
    31: "Pulse", 32: "Steampunk",
}

DEFAULT_FAVS = [{"name": "Dark green", "r": 0, "g": 20, "b": 0, "level": 10}]

bulb_ip = bulb.DEFAULT_IP
lock = threading.Lock()


def bulb_call(method, params=None):
    """Send to the bulb, rediscovering it once if it moved."""
    global bulb_ip
    reply = bulb.send(bulb_ip, method, params)
    if reply is None:
        found = bulb.discover()
        if not found:
            return None
        bulb_ip = next(iter(found))
        reply = bulb.send(bulb_ip, method, params)
    return reply


def clamp(v, lo, hi):
    return max(lo, min(hi, int(v)))


def colour_at_level(r, g, b, level):
    """Map a 1-100 level to (dimming, r, g, b). Below 10%, scale the colour."""
    if level >= 10:
        return level, r, g, b
    f = level / 10
    r, g, b = round(r * f), round(g * f), round(b * f)
    if r == g == b == 0:
        g = 1  # the bulb rejects all-zero RGB
    return 10, r, g, b


def build_params(body):
    """Validate JSON from the page into WiZ setPilot params."""
    p = {}
    if "state" in body:
        p["state"] = bool(body["state"])
    level = clamp(body.get("level", 100), 1, 100)
    if "sceneId" in body:
        sid = int(body["sceneId"])
        if sid not in SCENES:
            raise ValueError("unknown scene")
        p.update(state=True, sceneId=sid, dimming=max(10, level))
    elif "temp" in body:
        p.update(state=True, temp=clamp(body["temp"], 2200, 6500), dimming=max(10, level))
    elif all(k in body for k in ("r", "g", "b")):
        r, g, b = (clamp(body[k], 0, 255) for k in ("r", "g", "b"))
        d, r, g, b = colour_at_level(r, g, b, level)
        p.update(state=True, dimming=d, r=r, g=g, b=b)
    elif "level" in body:
        p["dimming"] = max(10, level)
    return p


# ---------------------------------------------------------------- sleep timer
class SleepTimer:
    """Fades the bulb to near-dark over N minutes, then switches it off."""

    STEP_SECONDS = 10

    def __init__(self):
        self.gen = 0
        self.ends_at = None

    def status(self):
        if self.ends_at is None:
            return {"active": False}
        return {"active": True, "remaining": max(0, round(self.ends_at - time.time()))}

    def cancel(self):
        with lock:
            self.gen += 1
            self.ends_at = None

    def start(self, minutes):
        start = bulb_call("getPilot")
        if start is None:
            return False
        with lock:
            self.gen += 1
            gen = self.gen
            self.ends_at = time.time() + minutes * 60
        threading.Thread(target=self._run, args=(gen, minutes, start.get("result", {})),
                         daemon=True).start()
        return True

    def _run(self, gen, minutes, s):
        steps = max(1, int(minutes * 60 / self.STEP_SECONDS))
        dim0 = s.get("dimming", 100)
        rgb = None
        if not s.get("sceneId") and not s.get("temp") and "r" in s:
            rgb = (s["r"], s["g"], s["b"])
        for i in range(1, steps + 1):
            time.sleep(self.STEP_SECONDS)
            if gen != self.gen or not s.get("state", True):
                return
            # Exponential fade feels even to the eye: level goes dim0 -> ~1.
            level = max(1, round(dim0 * (1 / dim0) ** (i / steps)))
            if rgb:
                d, r, g, b = colour_at_level(*rgb, level)
                params = {"dimming": d, "r": r, "g": g, "b": b}
            else:
                params = {"dimming": max(10, level)}
            with lock:
                if gen != self.gen:
                    return
                bulb_call("setPilot", params)
        with lock:
            if gen == self.gen:
                bulb_call("setPilot", {"state": False})
                self.ends_at = None


timer = SleepTimer()


# ----------------------------------------------------------------- favourites
def load_favs():
    try:
        return json.loads(FAVS_FILE.read_text())
    except (OSError, ValueError):
        return list(DEFAULT_FAVS)


def save_favs(favs):
    FAVS_FILE.write_text(json.dumps(favs, indent=2))


def clean_fav(body):
    name = str(body.get("name", "")).strip()[:30]
    if not name:
        raise ValueError("name required")
    fav = {"name": name, "level": clamp(body.get("level", 100), 1, 100)}
    if "sceneId" in body:
        if int(body["sceneId"]) not in SCENES:
            raise ValueError("unknown scene")
        fav["sceneId"] = int(body["sceneId"])
    elif "temp" in body:
        fav["temp"] = clamp(body["temp"], 2200, 6500)
    elif all(k in body for k in ("r", "g", "b")):
        fav.update({k: clamp(body[k], 0, 255) for k in ("r", "g", "b")})
    else:
        raise ValueError("nothing to save")
    return fav


# --------------------------------------------------------------------- server
class Handler(BaseHTTPRequestHandler):
    def _send(self, code, data, ctype="application/json"):
        payload = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def _body(self):
        length = min(int(self.headers.get("Content-Length", 0)), 4096)
        data = json.loads(self.rfile.read(length) or b"{}")
        if not isinstance(data, dict):
            raise ValueError("expected object")
        return data

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            self._send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
        elif self.path == "/api/status":
            reply = bulb_call("getPilot")
            if reply is None:
                self._send(504, {"error": "bulb not reachable"})
            else:
                self._send(200, dict(reply.get("result", {}), timer=timer.status()))
        elif self.path == "/api/scenes":
            self._send(200, [{"id": k, "name": v} for k, v in SCENES.items()])
        elif self.path == "/api/favs":
            self._send(200, load_favs())
        elif self.path == "/api/timer":
            self._send(200, timer.status())
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):
        try:
            body = self._body()
            if self.path == "/api/set":
                params = build_params(body)
                if not params:
                    return self._send(400, {"error": "nothing to set"})
                timer.cancel()  # a manual change stops any sleep fade
                with lock:
                    reply = bulb_call("setPilot", params)
                if reply is None:
                    return self._send(504, {"error": "bulb not reachable"})
                return self._send(200, {"ok": "error" not in reply, "sent": params})

            if self.path == "/api/timer":
                if body.get("cancel"):
                    timer.cancel()
                elif not timer.start(clamp(body.get("minutes", 30), 1, 180)):
                    return self._send(504, {"error": "bulb not reachable"})
                return self._send(200, timer.status())

            if self.path == "/api/favs":
                favs = load_favs()
                favs.append(clean_fav(body))
                save_favs(favs)
                return self._send(200, favs)

            if self.path == "/api/favs/delete":
                favs = load_favs()
                i = int(body.get("index", -1))
                if 0 <= i < len(favs):
                    favs.pop(i)
                    save_favs(favs)
                return self._send(200, favs)
        except (ValueError, TypeError, KeyError) as e:
            return self._send(400, {"error": str(e) or "bad request"})
        self._send(404, {"error": "not found"})

    def log_message(self, *args):
        pass


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # no packet is sent; picks the LAN interface
        return s.getsockname()[0]
    except OSError:
        return "localhost"
    finally:
        s.close()


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Bulb app running — open http://{lan_ip()}:{PORT} on your phone", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
