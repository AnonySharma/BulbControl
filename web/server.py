#!/usr/bin/env python3
"""Glow web app: control WiZ bulbs from any browser on your Wi-Fi.

Run:   ./server.py             (port 8765, or set PORT)
Open:  http://<this-computer's-ip>:8765 on your phone

Everything the Android app does: colour wheel, whites, 32 scenes, brightness
down to 1 %, favourites (save / rename / reorder / delete), several bulbs,
bulb details, a sleep fade and music mode (listens through this computer's
microphone via ffmpeg). Shares favourites and bulbs with bulb.py.
"""
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from pathlib import Path as _P
sys.path.insert(0, str(_P(__file__).resolve().parent.parent / "core"))
import wizcore as wz

HERE = Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", "8765"))

lock = threading.Lock()   # one bulb conversation at a time
fade = wz.SleepFade()
music = wz.Music()


def current_bulb():
    return wz.Registry().current()


def bulb_dict(b):
    return b.as_dict() if b else None


def stop_automations():
    """A manual change wins over the sleep fade and music mode."""
    fade.cancel()
    if music.active:
        music.stop(restore=False)


def state():
    b = current_bulb()
    reg = wz.Registry()
    out = {"bulb": bulb_dict(b), "bulbs": reg.bulbs, "selected": reg.selected,
           "favs": wz.Favourites().items, "timer": fade.status(), "music": music.status(),
           "reachable": False, "on": False, "look": None, "level": 100}
    if b:
        with lock:
            cur = b.current()
        if cur:
            on, look, level = cur
            out.update(reachable=True, on=on, look=look, level=level, bulb=bulb_dict(b))
    return out


def meta():
    return {
        "scenes": [{"id": i, "name": n, "colors": [a, c]} for i, n, a, c in wz.SCENES],
        "whites": [{"temp": k, "name": n, "color": c} for k, n, c in wz.WHITES],
        "presets": wz.PRESETS,
    }


def legacy_look(body):
    """Old clients sent r/g/b | temp | sceneId at the top level."""
    try:
        return wz.clean_look(body)
    except ValueError:
        return None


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
        length = min(int(self.headers.get("Content-Length", 0)), 8192)
        data = json.loads(self.rfile.read(length) or b"{}")
        if not isinstance(data, dict):
            raise ValueError("expected a JSON object")
        return data

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            return self._send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
        if path == "/icon.svg":
            return self._send(200, ICON, "image/svg+xml")
        if path == "/manifest.json":
            return self._send(200, MANIFEST, "application/manifest+json")
        if path == "/api/state":
            return self._send(200, state())
        if path == "/api/meta":
            return self._send(200, meta())
        if path == "/api/music":
            return self._send(200, music.status())
        if path == "/api/timer":
            return self._send(200, fade.status())
        if path == "/api/info":
            b = current_bulb()
            if not b:
                return self._send(404, {"error": "no bulb"})
            with lock:
                return self._send(200, b.info())
        if path == "/api/status":  # kept for old scripts
            b = current_bulb()
            pilot = b.pilot() if b else None
            if pilot is None:
                return self._send(504, {"error": "bulb not reachable"})
            return self._send(200, dict(pilot, timer=fade.status()))
        self._send(404, {"error": "not found"})

    def do_POST(self):
        try:
            return self.route(self.path.split("?")[0], self._body())
        except (ValueError, TypeError, KeyError, IndexError) as e:
            return self._send(400, {"error": str(e) or "bad request"})

    def route(self, path, body):
        if path == "/api/bulbs/scan":
            reg = wz.Registry()
            _, new = reg.scan()
            return self._send(200, {"bulbs": reg.bulbs, "selected": reg.selected, "new": new})
        if path in ("/api/bulbs/select", "/api/bulbs/rename"):
            reg = wz.Registry()
            stop_automations()
            ok = reg.select(body["mac"]) if path.endswith("select") else reg.rename(body["mac"], body["name"])
            if not ok:
                return self._send(404, {"error": "no such bulb"})
            return self._send(200, {"bulbs": reg.bulbs, "selected": reg.selected})

        if path == "/api/favs":
            favs = wz.Favourites()
            favs.add(body.get("name", ""), wz.clean_look(body.get("look") or body), body.get("level", 100))
            return self._send(200, favs.items)
        if path.startswith("/api/favs/"):
            favs = wz.Favourites()
            i = int(body.get("index", -1))
            if not 0 <= i < len(favs.items):
                raise IndexError("no such favourite")
            act = path.rsplit("/", 1)[1]
            if act == "rename":
                favs.rename(i, body.get("name", ""))
            elif act == "move":
                favs.move(i, int(body["to"]))
            elif act == "delete":
                favs.delete(i)
            elif act != "apply":
                return self._send(404, {"error": "not found"})
            if act == "apply":
                f = favs.items[i]
                path, body = "/api/set", {"look": wz.clean_look(f), "level": f["level"]}
            else:
                return self._send(200, favs.items)

        b = current_bulb()
        if b is None:
            return self._send(504, {"error": "no bulb found"})

        if path == "/api/set":
            stop_automations()
            look = wz.clean_look(body["look"]) if body.get("look") else legacy_look(body)
            with lock:
                if look:
                    ok = b.apply(look, body.get("level", 100))
                elif "state" in body:
                    ok = b.set({"state": bool(body["state"])})
                elif "level" in body:
                    ok = b.set_level(body["level"])
                else:
                    raise ValueError("nothing to set")
            return self._send(200 if ok else 504, {"ok": ok})

        if path == "/api/timer":
            if body.get("cancel"):
                fade.cancel()
            else:
                if music.active:
                    music.stop(restore=False)
                with lock:
                    if not fade.start(b, wz.clamp(body.get("minutes", 30), 1, 180)):
                        return self._send(504, {"error": "bulb not reachable"})
            return self._send(200, fade.status())

        if path == "/api/music":
            if body.get("stop"):
                music.stop()
            elif body.get("start"):
                fade.cancel()
                music.start(b, body.get("style", music.style), body.get("sensitivity", music.sensitivity))
            else:
                if body.get("style") in ("pulse", "shift"):
                    music.style = body["style"]
                if "sensitivity" in body:
                    music.sensitivity = min(1.0, max(0.0, float(body["sensitivity"])))
            return self._send(200, music.status())

        self._send(404, {"error": "not found"})

    def log_message(self, *args):
        pass


ICON = b"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
<defs><radialGradient id="g" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#b8ffcf"/>
<stop offset=".45" stop-color="#2bd66b"/><stop offset="1" stop-color="#063d1c"/></radialGradient></defs>
<rect width="96" height="96" rx="22" fill="#101014"/><circle cx="48" cy="44" r="24" fill="url(#g)"/>
<rect x="38" y="70" width="20" height="5" rx="2.5" fill="#55555f"/><rect x="41" y="78" width="14" height="4" rx="2" fill="#3c3c44"/>
</svg>"""

MANIFEST = json.dumps({
    "name": "Glow", "short_name": "Glow", "start_url": "/", "display": "standalone",
    "background_color": "#0d0d10", "theme_color": "#0d0d10",
    "icons": [{"src": "/icon.svg", "sizes": "any", "type": "image/svg+xml"}],
}).encode()


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    known = wz.Registry().bulbs
    ip = wz.lan_ip(known[0]["ip"] if known else None)
    print(f"Glow running: open http://{ip}:{PORT} on your phone", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        music.stop(restore=False)
        sys.exit(0)
