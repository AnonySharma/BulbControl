#!/usr/bin/env python3
"""Glow for the terminal: control Philips WiZ bulbs on your Wi-Fi.

Run with no arguments for the interactive UI, or use a command:

  status [--json]              what the bulb is doing, with a colour swatch
  on | off | toggle
  brightness 1-100             below 10 % the colour is darkened instead
  colour <colour> [-l N]       red, "dark green", #00ff88, "0 20 0", "hsv 140 100 50"
  white [candle|warm|neutral|daylight|2200-6500] [-l N]
  scene [name|id] [-l N]       no name lists all 32 scenes
  fav                          list favourites
  fav <name|n>                 apply one
  fav save <name>              save what the bulb is showing now
  fav rename <name|n> <new>    fav move <name|n> <position>    fav delete <name|n>
  sleep <minutes>              fade to dark, then switch off (0 cancels)
  music [--style pulse|shift] [--sensitivity 0-1]
  bulbs                        known bulbs     bulbs scan | use <x> | rename <x> <name>
  info                         model, firmware, IP, MAC, Wi-Fi signal

Options: -b/--bulb <name|n|ip|mac> picks a bulb for one command.
Env: BULB_IP pins one bulb, BULB_BROADCAST sets the discovery address,
GLOW_MIC sets the ffmpeg microphone input (e.g. ":1" on macOS).
"""
import argparse
import json
import os
import select
import shutil
import sys
import termios
import threading
import time
import tty
import urllib.request

from pathlib import Path as _P
sys.path.insert(0, str(_P(__file__).resolve().parent.parent / "core"))
import wizcore as wz

# ------------------------------------------------------------------ colours
TRUE = sys.stdout.isatty() and os.environ.get("NO_COLOR") is None
RESET = "\x1b[0m" if TRUE else ""
BOLD = "\x1b[1m" if TRUE else ""
DIM = "\x1b[2m" if TRUE else ""
INV = "\x1b[7m" if TRUE else ""
OFF = ("#2c2c33", "#2c2c33")


def fg(h):
    if not TRUE:
        return ""
    r, g, b = wz.hex_to_rgb(h)
    return f"\x1b[38;2;{r};{g};{b}m"


def bg(h):
    if not TRUE:
        return ""
    r, g, b = wz.hex_to_rgb(h)
    return f"\x1b[48;2;{r};{g};{b}m"


def mix(a, b, t):
    ca, cb = wz.hex_to_rgb(a), wz.hex_to_rgb(b)
    return wz.rgb_to_hex(*(x + (y - x) * t for x, y in zip(ca, cb)))


def swatch(colors, w=4):
    if not TRUE:
        return "[" + " " * max(0, w - 2) + "]"
    a, b = colors
    return "".join(bg(mix(a, b, i / max(1, w - 1))) + " " for i in range(w)) + RESET


def bar(width, pos, colour_at, thumb=True):
    """A gradient track with a thumb at pos (0..1)."""
    pos = min(1.0, max(0.0, pos))
    if not TRUE:
        n = round(pos * width)
        return "[" + "#" * n + "-" * (width - n) + "]"
    at = round(pos * (width - 1))
    out = []
    for i in range(width):
        c = colour_at(i / max(1, width - 1))
        if thumb and i == at:
            r, g, b = wz.hex_to_rgb(c)
            mark = "#000000" if (r * 299 + g * 587 + b * 114) / 1000 > 140 else "#ffffff"
            out.append(bg(c) + fg(mark) + "●")
        else:
            out.append(bg(c) + " ")
    return "".join(out) + RESET


def level_bar(level, colour, width=24):
    t = (level - 1) / 99
    return bar(width, t, lambda x: mix("#1a1a1f", colour, 0.3 + 0.7 * x) if x <= t else "#26262c", thumb=False)


def hue_hex(t):
    return wz.rgb_to_hex(*wz.hsv_to_rgb(t * 359, 1, 1))


def signal_bars(n):
    return "▂▄▆█"[:n] + (DIM + "▂▄▆█"[n:] + RESET if TRUE else "·" * (4 - n))


# ----------------------------------------------------------------- commands
def die(msg):
    print(msg, file=sys.stderr)
    sys.exit(1)


def get_bulb(key):
    bulb = wz.Registry().current(key)
    if bulb is None:
        die(f"No bulb called '{key}'. See: bulb.py bulbs" if key else
            "No WiZ bulb found. Is it switched on and on the same Wi-Fi as this computer?")
    return bulb


def show_status(bulb, as_json=False):
    pilot = bulb.pilot()
    if pilot is None:
        die(f"{bulb.name} isn't answering ({bulb.ip}).")
    on, look, level = bulb.current(pilot)
    if as_json:
        print(json.dumps({"bulb": bulb.as_dict(), "on": on, "look": look, "level": level,
                          "pilot": pilot}, indent=2))
        return
    colors = wz.look_colors(look) if on else OFF
    state = f"{fg('#5ee07a')}● On{RESET}" if on else f"{DIM}○ Off{RESET}"
    print(f"  {swatch(colors)}  {BOLD}{bulb.name}{RESET}  {state}")
    print(f"  {swatch(colors)}  {wz.describe(look) or 'Unknown look'} · {level}%  {level_bar(level, colors[0], 20)}")


def say_set(bulb, look, level):
    print(f"  {swatch(wz.look_colors(look))}  {bulb.name}: {wz.describe(look)} · {level}%")


def apply(bulb, look, level=None):
    if level is None:
        cur = bulb.current()
        level = cur[2] if cur and cur[0] else 100
    if not bulb.apply(look, level):
        die("Bulb did not respond.")
    say_set(bulb, look, wz.clamp(level, 1, 100))


def cmd_level(bulb, level):
    if not bulb.set_level(level):
        die("Bulb did not respond.")
    show_status(bulb)


def list_scenes():
    cols = max(1, (shutil.get_terminal_size().columns - 2) // 22)
    for i, (sid, name, a, b) in enumerate(wz.SCENES):
        print(f"  {swatch((a, b), 3)} {sid:>2} {name:<14}", end="\n" if (i + 1) % cols == 0 else "")
    print()


def list_favs(favs):
    if not favs.items:
        print("  No favourites yet. Save one with: bulb.py fav save <name>")
    for i, f in enumerate(favs.items, 1):
        look = favs.look(f)
        print(f"  {i:>2}  {swatch(wz.look_colors(look))}  {f['name']:<18} {DIM}{wz.describe(look)} · {f['level']}%{RESET}")


def cmd_fav(bulb_key, args):
    favs = wz.Favourites()
    if not args or args[0] == "list":
        return list_favs(favs)
    act, rest = args[0], args[1:]
    if act in ("save", "add"):
        if not rest:
            die("Usage: bulb.py fav save <name>")
        cur = get_bulb(bulb_key).current()
        if not cur or not cur[1]:
            die("Couldn't read the bulb's current look.")
        favs.add(" ".join(rest), cur[1], cur[2])
        return list_favs(favs)
    if act == "rename" and len(rest) >= 2:
        favs.rename(favs.index(rest[0]), " ".join(rest[1:]))
        return list_favs(favs)
    if act == "move" and len(rest) == 2:
        favs.move(favs.index(rest[0]), int(rest[1]) - 1)
        return list_favs(favs)
    if act in ("delete", "remove", "rm") and rest:
        f = favs.delete(favs.index(" ".join(rest)))
        print(f"  Deleted {f['name']}.")
        return list_favs(favs)
    f = favs.items[favs.index(" ".join(args))]
    apply(get_bulb(bulb_key), favs.look(f), f["level"])


def cmd_bulbs(args):
    reg = wz.Registry()
    if args and args[0] in ("scan", "discover"):
        print("  Looking for bulbs…")
        _, new = reg.scan()
        print(f"  Found {len(reg.bulbs)} bulb(s), {new} new.")
    elif args and args[0] == "use" and len(args) >= 2:
        if not reg.select(" ".join(args[1:])):
            die("No such bulb.")
    elif args and args[0] == "rename" and len(args) >= 3:
        if not reg.rename(args[1], " ".join(args[2:])):
            die("No such bulb.")
    elif args:
        die("Usage: bulb.py bulbs [scan | use <x> | rename <x> <name>]")
    if not reg.bulbs:
        reg.scan()
    if not reg.bulbs:
        die("No bulbs found.")
    for i, b in enumerate(reg.bulbs, 1):
        mark = f"{fg('#5ee07a')}●{RESET}" if b["mac"] == reg.selected else " "
        print(f"  {mark} {i}  {b['name']:<18} {DIM}{b['ip']:<16} {b['mac']}{RESET}")


def cmd_info(bulb):
    i = bulb.info()
    if not i["reachable"]:
        die(f"{bulb.name} isn't answering ({bulb.ip}).")
    rows = [("Name", i["name"]), ("Model", i["model"]), ("Module", i["module"] or "?"),
            ("Firmware", i["firmware"] or "?"), ("IP address", i["ip"]), ("MAC", i["mac"]),
            ("Wi-Fi", f"{signal_bars(i['bars'])} {i['signal']} ({i['rssi']} dBm)")]
    for k, v in rows:
        print(f"  {DIM}{k:<11}{RESET} {v}")


def try_server(path, body):
    """Use the local Glow web server if it's running (so timers outlive the terminal)."""
    url = f"http://127.0.0.1:{os.environ.get('PORT', '8765')}{path}"
    try:
        req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=2) as r:
            return json.loads(r.read())
    except (OSError, ValueError):
        return None


def cmd_sleep(bulb_key, minutes):
    minutes = wz.clamp(minutes, 1, 180)
    if not bulb_key and try_server("/api/timer", {"minutes": minutes}) is not None:
        print(f"  Sleep timer set for {minutes} min on the Glow server, so it keeps running"
              " after you close this terminal.\n  Cancel with: bulb.py sleep 0")
        return
    bulb = get_bulb(bulb_key)
    fade = wz.SleepFade()
    if not fade.start(bulb, minutes):
        die("Bulb did not respond.")
    print(f"  Fading {bulb.name} over {minutes} min. Ctrl-C to stop.")
    try:
        while fade.status()["active"]:
            left = fade.status().get("remaining", 0)
            done = 1 - left / (minutes * 60)
            sys.stdout.write(f"\r  ☾ {bar(30, done, lambda t: mix('#ffb35c', '#1a1a1f', t), False)}"
                             f"  {left // 60:02d}:{left % 60:02d} left ")
            sys.stdout.flush()
            time.sleep(1)
        print("\n  Good night.")
    except KeyboardInterrupt:
        fade.cancel()
        print("\n  Sleep timer cancelled.")


def cmd_music(bulb, style, sensitivity):
    m = wz.Music()
    if not m.start(bulb, style, sensitivity):
        die(m.error)
    col = "#ff4081" if style == "shift" else wz.look_colors(m.base)[0]
    print(f"  Music mode on {bulb.name} ({style}). Ctrl-C to stop.")
    try:
        while m.active:
            lv = m.level
            sys.stdout.write(f"\r  ♪ {bar(30, lv, lambda t: col if t <= lv else '#26262c', False)}  beats {m.beats:<5}")
            sys.stdout.flush()
            time.sleep(0.05)
        print()
        die(m.error or "Music mode stopped.")
    except KeyboardInterrupt:
        m.stop()
        print("\n  Music mode off.")


# ----------------------------------------------------------- interactive UI
TABS = ["Colour", "White", "Scenes", "Favourites", "Music", "Sleep"]
SLEEP_CHOICES = [15, 30, 45, 60, 90]
KEYS = {"\x1b[A": "up", "\x1b[B": "down", "\x1b[C": "right", "\x1b[D": "left", "\x1bOA": "up",
        "\x1bOB": "down", "\x1bOC": "right", "\x1bOD": "left", "\x1b[Z": "btab", "\t": "tab",
        "\r": "enter", "\n": "enter", "\x7f": "backspace", "\x08": "backspace", "\x03": "ctrl-c"}
SEQS = sorted(KEYS, key=len, reverse=True)


def read_keys(fd, timeout):
    r, _, _ = select.select([fd], [], [], timeout)
    if not r:
        return []
    data = os.read(fd, 64).decode(errors="ignore")
    keys, i = [], 0
    while i < len(data):
        seq = next((s for s in SEQS if data.startswith(s, i)), None)
        if seq:
            keys.append(KEYS[seq])
            i += len(seq)
        elif data[i] == "\x1b":
            if i + 1 >= len(data) or data[i + 1] not in "[O":
                keys.append("esc")
                i += 1
            else:  # unknown escape sequence: skip it
                j = i + 2
                while j < len(data) and not (data[j].isalpha() or data[j] == "~"):
                    j += 1
                i = j + 1
        else:
            keys.append(data[i])
            i += 1
    return keys


class UI:
    def __init__(self, bulb):
        self.bulb = bulb
        self.reg = wz.Registry()
        self.favs = wz.Favourites()
        self.fade = wz.SleepFade()
        self.music = wz.Music()
        self.info = None
        self.on, self.look, self.level, self.reachable = False, None, 100, True
        self.tab, self.row = 0, 0
        self.hsv = [140.0, 1.0, 1.0]
        self.kelvin = 2700
        self.preset = self.white = self.scene = self.fav = 0
        self.sleep_choice = 1
        self.details = False
        self.prompt = None   # (label, text, on_done)  or  ("?", question, on_yes)
        self.msg, self.msg_at = "", 0.0
        self.touched = 0.0
        self.pending = None
        self.cv = threading.Condition()
        self.running = True
        self.dirty = True
        cur = bulb.current()
        if cur:
            self.adopt(cur)
        else:
            self.reachable = False
        threading.Thread(target=self.worker, daemon=True).start()

    # -- background: send the latest change; otherwise poll the bulb
    def worker(self):
        last_poll = time.time()
        while self.running:
            with self.cv:
                if self.pending is None:
                    self.cv.wait(timeout=0.5)
                job, self.pending = self.pending, None
            if job:
                ok = job()
                self.reachable = bool(ok)
                if not ok:
                    self.flash("The bulb didn't answer.")
                self.dirty = True
                continue
            busy = self.music.active or time.time() - self.touched < 3
            if not busy and time.time() - last_poll > 4:
                last_poll = time.time()
                cur = self.bulb.current()
                self.reachable = cur is not None
                if cur and time.time() - self.touched >= 3:
                    self.adopt(cur)
                self.dirty = True

    def adopt(self, cur):
        self.on, look, self.level = cur
        if look:
            self.set_local_look(look)

    def queue(self, job):
        self.touched = time.time()
        with self.cv:
            self.pending = job
            self.cv.notify()
        self.dirty = True

    def flash(self, text):
        self.msg, self.msg_at, self.dirty = text, time.time(), True

    def set_local_look(self, look):
        self.look = look
        if look["kind"] == "rgb":
            h, s, v = wz.rgb_to_hsv(look["r"], look["g"], look["b"])
            if s > 0.01 and v > 0.01:
                self.hsv[0] = h
            self.hsv[1], self.hsv[2] = s, v
        elif look["kind"] == "temp":
            self.kelvin = look["temp"]
        elif look["kind"] == "scene":
            self.scene = next(i for i, s in enumerate(wz.SCENES) if s[0] == look["sceneId"])

    def send_look(self, look, level=None):
        if self.music.active:
            self.music.stop(restore=False)
        self.fade.cancel()
        self.set_local_look(look)
        self.on = True
        if level is not None:
            self.level = wz.clamp(level, 1, 100)
        lv = self.level
        self.queue(lambda: self.bulb.apply(look, lv))

    def change_level(self, up):
        step = 1 if (self.level < 10 or (self.level == 10 and not up)) else 5
        self.level = wz.clamp(self.level + (step if up else -step), 1, 100)
        if self.look:
            self.send_look(self.look)
        else:
            lv = self.level
            self.queue(lambda: self.bulb.set({"state": True, "dimming": max(10, lv)}))

    def toggle(self):
        self.on = not self.on
        on = self.on
        self.fade.cancel()
        self.music.stop(restore=False)
        self.queue(lambda: self.bulb.set({"state": on}))

    def switch_bulb(self, b):
        self.music.stop(restore=False)
        self.fade.cancel()
        self.reg.select(b["mac"])
        self.bulb = wz.Bulb(b["ip"], b["mac"], b["name"], self.reg)
        self.touched = 0
        def refresh():
            cur = self.bulb.current()
            if cur:
                self.adopt(cur)
            return cur is not None
        self.queue(refresh)
        self.touched = 0
        self.flash(f"Now controlling {b['name']}.")

    def ask(self, label, done, initial=""):
        self.prompt = (label, initial, done)

    # -- input
    def handle(self, k):
        if self.prompt:
            return self.handle_prompt(k)
        if k in ("q", "ctrl-c"):
            self.running = False
            return
        if k in ("tab", "btab") or (k.isdigit() and 1 <= int(k) <= len(TABS)):
            self.details = False
            self.tab = int(k) - 1 if k.isdigit() else (self.tab + (1 if k == "tab" else -1)) % len(TABS)
            self.row = 0
            return
        if k == " ":
            return self.toggle()
        if k in ("+", "="):
            return self.change_level(True)
        if k in ("-", "_"):
            return self.change_level(False)
        if k == "i":
            self.details = not self.details
            self.row = 0
            if self.details:
                threading.Thread(target=self.load_info, daemon=True).start()
            return
        if self.details:
            return self.key_details(k)
        getattr(self, "key_" + TABS[self.tab].lower())(k)

    def handle_prompt(self, k):
        label, text, done = self.prompt
        if label == "?":
            self.prompt = None
            if k in ("y", "Y"):
                done()
        elif k in ("esc", "ctrl-c"):
            self.prompt = None
        elif k == "enter":
            self.prompt = None
            if text.strip():
                done(text.strip())
        elif k == "backspace":
            self.prompt = (label, text[:-1], done)
        elif len(k) == 1 and k.isprintable() and len(text) < 30:
            self.prompt = (label, text + k, done)

    def rows(self, n, k):
        if k == "up":
            self.row = (self.row - 1) % n
        elif k == "down":
            self.row = (self.row + 1) % n

    @staticmethod
    def delta(k):
        return 1 if k == "right" else -1 if k == "left" else 0

    def key_colour(self, k):
        self.rows(4, k)
        d = self.delta(k)
        if self.row == 3 and (d or k == "enter"):
            self.preset = (self.preset + d) % len(wz.PRESETS)
            return self.send_look(wz.rgb_look(*wz.hex_to_rgb(wz.PRESETS[self.preset])))
        if not d:
            return
        if self.row == 0:
            self.hsv[0] = (self.hsv[0] + d * 6) % 360
        else:
            self.hsv[self.row] = min(1.0, max(0.0, self.hsv[self.row] + d * 0.05))
        self.send_look(wz.rgb_look(*wz.hsv_to_rgb(*self.hsv)))

    def key_white(self, k):
        self.rows(2, k)
        d = self.delta(k)
        if self.row == 0 and d:
            self.kelvin = wz.clamp(self.kelvin + d * 100, 2200, 6500)
            self.send_look(wz.temp_look(self.kelvin))
        elif self.row == 1 and (d or k == "enter"):
            self.white = (self.white + d) % len(wz.WHITES)
            self.send_look(wz.temp_look(wz.WHITES[self.white][0]))

    def scene_cols(self):
        return max(1, min(4, (shutil.get_terminal_size().columns - 4) // 20))

    def key_scenes(self, k):
        cols = self.scene_cols()
        moves = {"left": -1, "right": 1, "up": -cols, "down": cols}
        if k in moves:
            self.scene = (self.scene + moves[k]) % len(wz.SCENES)
        elif k == "enter":
            self.send_look(wz.scene_look(wz.SCENES[self.scene][0]))

    def key_favourites(self, k):
        if k == "a":
            if not self.look:
                return self.flash("Pick a look first.")
            look, level = dict(self.look), self.level
            return self.ask("Name", lambda name: (self.favs.add(name, look, level), self.flash(f"Saved {name}.")),
                            wz.describe(look))
        n = len(self.favs.items)
        if not n:
            return
        self.fav = min(self.fav, n - 1)
        i = self.fav
        if k == "up":
            self.fav = (i - 1) % n
        elif k == "down":
            self.fav = (i + 1) % n
        elif k == "enter":
            f = self.favs.items[i]
            self.send_look(self.favs.look(f), f["level"])
        elif k in ("[", "<", ",") and i > 0:
            self.favs.move(i, i - 1)
            self.fav -= 1
        elif k in ("]", ">", ".") and i < n - 1:
            self.favs.move(i, i + 1)
            self.fav += 1
        elif k == "r":
            self.ask("New name", lambda name: self.favs.rename(i, name), self.favs.items[i]["name"])
        elif k in ("d", "x"):
            name = self.favs.items[i]["name"]
            self.prompt = ("?", f"Delete {name}? (y/n)", lambda: (self.favs.delete(i), self.flash(f"Deleted {name}.")))

    def key_music(self, k):
        self.rows(2, k)
        d = self.delta(k)
        m = self.music
        if self.row == 0 and d:
            m.style = "shift" if m.style == "pulse" else "pulse"
        elif self.row == 1 and d:
            m.sensitivity = round(min(1.0, max(0.0, m.sensitivity + d * 0.1)), 2)
        elif k in ("enter", "m"):
            if m.active:
                m.stop()
                self.touched = 0
            else:
                self.fade.cancel()
                self.flash("Starting the microphone…")
                if not m.start(self.bulb, m.style, m.sensitivity):
                    self.flash(m.error)
                else:
                    self.flash("")

    def key_sleep(self, k):
        d = self.delta(k)
        if d:
            self.sleep_choice = (self.sleep_choice + d) % len(SLEEP_CHOICES)
        elif k == "enter":
            self.music.stop(restore=False)
            mins = SLEEP_CHOICES[self.sleep_choice]

            def step(level):
                self.level, self.dirty, self.touched = level, True, time.time()
            self.queue(lambda: self.fade.start(self.bulb, mins, on_step=step))
        elif k in ("c", "x"):
            self.fade.cancel()
            self.flash("Sleep timer cancelled.")

    def load_info(self):
        self.info = self.bulb.info()
        self.dirty = True

    def key_details(self, k):
        bulbs = self.reg.bulbs
        if bulbs:
            self.rows(len(bulbs), k)
        if k == "enter" and bulbs:
            self.switch_bulb(bulbs[self.row])
            self.info = None
            threading.Thread(target=self.load_info, daemon=True).start()
        elif k == "r" and bulbs:
            b = bulbs[self.row]

            def done(name):
                self.reg.rename(b["mac"], name)
                if b["mac"] == self.bulb.mac:
                    self.bulb.name = name
            self.ask("Bulb name", done, b["name"])
        elif k == "s":
            self.flash("Scanning…")

            def scan():
                _, new = self.reg.scan()
                self.flash(f"Found {len(self.reg.bulbs)} bulb(s), {new} new.")
            threading.Thread(target=scan, daemon=True).start()

    # -- drawing
    def colours(self):
        return wz.look_colors(self.look) if self.on and self.look else OFF

    def draw(self, width):
        c = self.colours()
        if not self.reachable:
            state = f"{fg('#ff6b6b')}● Not reachable{RESET}"
        elif self.on:
            state = f"{fg('#5ee07a')}● On{RESET}  {wz.describe(self.look)}"
        else:
            state = f"{DIM}○ Off{RESET}"
        L = ["",
             f"  {swatch(c, 6)}  {BOLD}{self.bulb.name}{RESET}   {state}",
             f"  {swatch(c, 6)}  {level_bar(self.level, c[0], 28)} {BOLD}{self.level:>3}%{RESET}",
             ""]
        tabs = []
        for i, t in enumerate(TABS + ["Details"]):
            key = "i" if t == "Details" else str(i + 1)
            on = (self.details if t == "Details" else i == self.tab and not self.details)
            tabs.append(f"{INV}{BOLD} {key} {t} {RESET}" if on else f"{DIM} {key} {t} {RESET}")
        L.append("  " + "".join(tabs))
        L.append(f"  {DIM}{'─' * min(width - 4, 86)}{RESET}")
        body, keys = self.draw_details() if self.details else getattr(self, "draw_" + TABS[self.tab].lower())(width)
        L += body + [""]
        if self.prompt:
            label, text, _ = self.prompt
            L.append(f"  {BOLD}{text}{RESET}" if label == "?" else
                     f"  {label}: {BOLD}{text}{RESET}▏  {DIM}enter save · esc cancel{RESET}")
        elif self.msg and time.time() - self.msg_at < 4:
            L.append(f"  {fg('#ffd27a')}{self.msg}{RESET}")
        else:
            L.append("")
        L.append(f"  {DIM}{keys}{RESET}")
        L.append(f"  {DIM}space power · +/- brightness · tab or 1-6 switch · i details · q quit{RESET}")
        return L

    def sel(self, i):
        return f"{BOLD}›{RESET}" if i == self.row else " "

    def draw_colour(self, width):
        w = max(20, min(40, width - 26))
        h, s, v = self.hsv
        presets = []
        for i, p in enumerate(wz.PRESETS):
            if i == self.preset and self.row == 3:
                presets.append(f"{bg(p)}{fg('#ffffff' if i < 2 else '#000000')}◆◆{RESET}")
            else:
                presets.append(swatch((p, p), 2))
        rows = [
            f"{self.sel(0)} Hue         {bar(w, h / 360, hue_hex)} {round(h):>3}°",
            f"{self.sel(1)} Saturation  {bar(w, s, lambda t: wz.rgb_to_hex(*wz.hsv_to_rgb(h, t, max(v, 0.6))))} {round(s * 100):>3}%",
            f"{self.sel(2)} Depth       {bar(w, v, lambda t: wz.rgb_to_hex(*wz.hsv_to_rgb(h, s, t)))} {round(v * 100):>3}%",
            "",
            f"{self.sel(3)} Presets     " + " ".join(presets),
        ]
        return ["  " + r for r in rows], "↑↓ pick a row · ←→ adjust (applies live)"

    def draw_white(self, width):
        w = max(20, min(40, width - 26))
        rows = [f"{self.sel(0)} Temperature {bar(w, (self.kelvin - 2200) / 4300, lambda t: wz.kelvin_color(2200 + t * 4300))} {self.kelvin} K",
                ""]
        tiles = []
        for i, (k, n, col) in enumerate(wz.WHITES):
            cur = self.look and self.look["kind"] == "temp" and self.look["temp"] == k
            label = f" {n} " if not (self.row == 1 and i == self.white) else f"{INV}{BOLD} {n} {RESET}"
            tiles.append(f"{swatch((col, col), 2)}{label}" + (f"{fg('#5ee07a')}✓{RESET}" if cur else " "))
        rows.append(f"{self.sel(1)} Presets     " + " ".join(tiles))
        return ["  " + r for r in rows], "↑↓ pick a row · ←→ adjust or choose"

    def draw_scenes(self, width):
        cols, out, line = self.scene_cols(), [], []
        for i, (sid, name, a, b) in enumerate(wz.SCENES):
            cur = self.look and self.look["kind"] == "scene" and self.look["sceneId"] == sid
            label = f"{INV}{BOLD}{name:<13}{RESET}" if i == self.scene else f"{name:<13}"
            line.append(f"{swatch((a, b), 3)} {label}" + (f"{fg('#5ee07a')}✓{RESET}" if cur else " "))
            if len(line) == cols:
                out.append("   " + "  ".join(line))
                line = []
        if line:
            out.append("   " + "  ".join(line))
        return out, "arrows move · enter apply"

    def draw_favourites(self, width):
        items = self.favs.items
        if not items:
            return ["   No favourites yet. Press a to save what the bulb shows now."], "a save current"
        out = []
        for i, f in enumerate(items):
            look = self.favs.look(f)
            name = f"{INV}{BOLD}{f['name']:<20}{RESET}" if i == self.fav else f"{f['name']:<20}"
            out.append(f"   {i + 1:>2}  {swatch(wz.look_colors(look), 4)}  {name} {DIM}{wz.describe(look)} · {f['level']}%{RESET}")
        return out, "↑↓ pick · enter apply · a save current · r rename · [ ] move · d delete"

    def draw_music(self, width):
        m = self.music
        w = max(20, min(40, width - 26))
        col = "#ff4081" if m.style == "shift" else (wz.look_colors(m.base)[0] if m.active else self.colours()[0])
        style = " ".join((f"{INV}{BOLD} {s.title()} {RESET}" if m.style == s else f" {s.title()} ")
                         for s in ("pulse", "shift"))
        hint = "breathes your colour" if m.style == "pulse" else "walks through colours, jumps on beats"
        lv = m.level
        rows = [
            f"{self.sel(0)} Style        {style}   {DIM}{hint}{RESET}",
            f"{self.sel(1)} Sensitivity  {bar(w, m.sensitivity, lambda t: mix('#3a3a42', '#ffffff', t))} {round(m.sensitivity * 100):>3}%",
            "",
            (f"  {fg('#5ee07a')}● Listening{RESET}  {bar(w, lv, lambda t: col if t <= lv else '#26262c', False)}  beats {m.beats}"
             if m.active else f"  {DIM}○ Off · press enter to listen through this computer's microphone{RESET}"),
        ]
        return ["  " + r for r in rows], "↑↓ pick · ←→ adjust · enter start/stop"

    def draw_sleep(self, width):
        st = self.fade.status()
        chips = " ".join((f"{INV}{BOLD} {m} min {RESET}" if i == self.sleep_choice else f" {m} min ")
                         for i, m in enumerate(SLEEP_CHOICES))
        rows = [f"   Fade out over  {chips}", ""]
        if st["active"]:
            left, total = st["remaining"], st["minutes"] * 60
            rows.append(f"   {fg('#ffb35c')}☾{RESET} {bar(30, 1 - left / total, lambda t: mix('#ffb35c', '#1a1a1f', t), False)}"
                        f"  {left // 60:02d}:{left % 60:02d} left")
        else:
            rows.append(f"   {DIM}Dims gently to dark, then switches off.{RESET}")
        return rows, "←→ choose · enter start · c cancel"

    def draw_details(self):
        i, out = self.info, []
        if i:
            for k, v in [("Model", i["model"]), ("Firmware", i["firmware"] or "?"), ("IP address", i["ip"]),
                         ("MAC", i["mac"]), ("Wi-Fi", f"{signal_bars(i['bars'])} {i['signal']}")]:
                out.append(f"   {DIM}{k:<11}{RESET} {v}")
        else:
            out.append(f"   {DIM}Loading…{RESET}")
        out += ["", f"   {BOLD}Bulbs{RESET}"]
        for n, b in enumerate(self.reg.bulbs):
            cur = f"{fg('#5ee07a')}●{RESET}" if b["mac"] == self.bulb.mac else " "
            name = f"{INV}{BOLD}{b['name']:<18}{RESET}" if n == self.row else f"{b['name']:<18}"
            out.append(f"   {cur} {name} {DIM}{b['ip']}{RESET}")
        return out, "↑↓ pick a bulb · enter control it · r rename · s scan for new bulbs"

    # -- main loop
    def run(self):
        fd = sys.stdin.fileno()
        old = termios.tcgetattr(fd)
        out = sys.stdout
        out.write("\x1b[?1049h\x1b[?25l")
        try:
            tty.setcbreak(fd)
            mode = termios.tcgetattr(fd)
            mode[3] &= ~termios.ISIG  # read Ctrl-C as a key so we can clean up
            termios.tcsetattr(fd, termios.TCSANOW, mode)
            last = 0.0
            while self.running:
                for k in read_keys(fd, 0.05):
                    self.handle(k)
                    self.dirty = True
                animate = self.music.active or self.fade.status()["active"]
                now = time.time()
                if self.dirty or (animate and now - last > 0.08) or now - last > 1:
                    cols, rows = shutil.get_terminal_size()
                    lines = self.draw(cols)[: rows - 1]
                    out.write("\x1b[H" + "\x1b[K\n".join(lines) + "\x1b[K\x1b[J")
                    out.flush()
                    self.dirty, last = False, now
        finally:
            self.running = False
            self.music.stop(restore=False)
            termios.tcsetattr(fd, termios.TCSADRAIN, old)
            out.write("\x1b[?25h\x1b[?1049l")
            out.flush()


# --------------------------------------------------------------------- main
def main(argv):
    p = argparse.ArgumentParser(prog="bulb.py", add_help=False)
    p.add_argument("-b", "--bulb")
    p.add_argument("-h", "--help", action="store_true")
    p.add_argument("cmd", nargs="?")
    p.add_argument("args", nargs=argparse.REMAINDER)
    a = p.parse_args(argv)
    cmd, args = (a.cmd or "").lower(), list(a.args)

    def opt(flags, default=None, cast=str):
        for f in flags:
            if f in args:
                i = args.index(f)
                if i + 1 < len(args):
                    v = args[i + 1]
                    del args[i:i + 2]
                    return cast(v)
        return default

    if a.help or cmd == "help":
        print(__doc__)
        return
    if not cmd or cmd == "ui":
        if not (sys.stdin.isatty() and sys.stdout.isatty()):
            print(__doc__)
            return
        print("  Connecting…")
        UI(get_bulb(a.bulb)).run()
        return
    if cmd == "scenes" or (cmd == "scene" and not args):
        return list_scenes()
    if cmd in ("fav", "favs", "favourites", "favorites"):
        return cmd_fav(a.bulb, args)
    if cmd in ("bulbs", "discover"):
        return cmd_bulbs(["scan"] if cmd == "discover" else args)
    if cmd == "sleep":
        if not args or not args[0].isdigit():
            die("Usage: bulb.py sleep <minutes>   (0 cancels the server's timer)")
        if int(args[0]) == 0:
            r = try_server("/api/timer", {"cancel": True})
            print("  Sleep timer cancelled." if r is not None else "  No Glow server is running.")
            return
        return cmd_sleep(a.bulb, int(args[0]))

    level = opt(["-l", "--level"], None, lambda v: int(v.rstrip("%")))
    style = opt(["--style"], "pulse")
    sens = opt(["--sensitivity"], 0.6, float)
    bulb = get_bulb(a.bulb)
    if cmd == "status":
        return show_status(bulb, "--json" in args)
    if cmd == "info":
        return cmd_info(bulb)
    if cmd in ("on", "off"):
        if not bulb.set({"state": cmd == "on"}):
            die("Bulb did not respond.")
        return show_status(bulb)
    if cmd == "toggle":
        cur = bulb.current()
        if cur is None or not bulb.set({"state": not cur[0]}):
            die("Bulb did not respond.")
        return show_status(bulb)
    if cmd in ("brightness", "level", "dim") and len(args) == 1:
        return cmd_level(bulb, int(args[0].rstrip("%")))
    if cmd in ("colour", "color", "rgb") and args:
        return apply(bulb, wz.parse_look(args), level)
    if cmd in ("white", "temp"):
        return apply(bulb, wz.parse_look(args) if args else wz.temp_look(2700), level)
    if cmd == "scene":
        sc = wz.find_scene(" ".join(args))
        if not sc:
            die(f"No scene '{' '.join(args)}'. See: bulb.py scenes")
        return apply(bulb, wz.scene_look(sc[0]), level)
    if cmd == "music":
        return cmd_music(bulb, style if style in ("pulse", "shift") else "pulse", sens)
    print(__doc__)
    sys.exit(2)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except ValueError as e:
        die(str(e))
    except KeyboardInterrupt:
        sys.exit(130)
