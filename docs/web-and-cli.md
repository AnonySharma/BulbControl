# Glow: web UI, CLI and HTTP API reference

The Android app is the main way to use Glow ([README](../README.md)). This guide covers the two computer-side tools that share its design: a web UI and a command-line / terminal UI. Both need only Python 3.9+ and no packages.

## Web UI

`web/server.py` serves `web/index.html` and a small JSON API. You need only Python 3; there are no dependencies to install.

```sh
cd web
python3 server.py            # → open http://<this-computer's-LAN-IP>:8765 on your phone
PORT=9000 python3 server.py  # use a different port
```

When the server starts, it prints the address to open. On a phone, use the browser's **Add to Home screen** to install it as an app; it has its own icon and opens full screen. The page has a phone layout and a two-column desktop layout.

**Keyboard shortcuts (desktop):** <kbd>Space</kbd> toggles power, <kbd>+</kbd> / <kbd>−</kbd> change brightness, <kbd>1</kbd>–<kbd>5</kbd> switch tabs, and <kbd>Esc</kbd> closes sheets. You can also drag the brightness column, scroll over it, or use the arrow keys.

On the web, **music mode and the sleep timer run on the computer**, not in the browser. They keep going after you close the tab. Music mode listens to that computer's microphone (see [Music mode](#music-mode-cli-and-web)).

### Start automatically on macOS

```sh
cd web
./install_autostart.sh     # LaunchAgent: starts at login, restarts if it crashes
./uninstall_autostart.sh
```

Logs go to `~/Library/Logs/BulbControl.log`. macOS stops background agents from reading `~/Desktop`, `~/Documents` and `~/Downloads`, so keep the folder somewhere else (for example `~/BulbControl`) if you use autostart; otherwise the log shows "Operation not permitted". To restart the server after editing the code, run `launchctl kickstart -k gui/$(id -u)/com.bulbcontrol.server`.

### HTTP API

You can use it from scripts, Shortcuts, Home Assistant `rest_command` and similar tools. Requests and responses are JSON.

| Method | Path | Body / notes |
|---|---|---|
| GET | `/api/state` | Bulb, list of bulbs, favourites, timer, music, `on`, `look`, `level` |
| GET | `/api/meta` | Scenes (with colours), white presets, colour presets |
| GET | `/api/info` | Model, firmware, IP, MAC, Wi-Fi signal |
| GET | `/api/timer` · `/api/music` | Status of the sleep timer and music mode |
| POST | `/api/set` | `{"look": {...}, "level": 40}` · `{"state": false}` · `{"level": 25}` |
| POST | `/api/timer` | `{"minutes": 30}` · `{"cancel": true}` |
| POST | `/api/music` | `{"start": true, "style": "pulse", "sensitivity": 0.6}` · `{"stop": true}` |
| POST | `/api/favs` | `{"name": "Reading", "look": {...}, "level": 60}` (add a favourite) |
| POST | `/api/favs/apply` · `rename` · `move` · `delete` | `{"index": 0}` plus `"name"` (rename) or `"to"` (move) |
| POST | `/api/bulbs/scan` · `select` · `rename` | Find bulbs, then `{"mac": "..."}` (plus `"name"` for rename) |

A **look** is one of these:

```json
{"kind": "rgb",   "r": 0, "g": 20, "b": 0}
{"kind": "temp",  "temp": 2700}
{"kind": "scene", "sceneId": 1}
```

Example:

```sh
curl -X POST localhost:8765/api/set -d '{"look":{"kind":"scene","sceneId":5},"level":50}'
```


## CLI and terminal UI

```sh
cd cli                       # run the commands below from here
./bulb.py                    # full-screen interactive UI (needs a real terminal)
./bulb.py status             # what the bulb is doing, with a colour swatch
```

### Commands

| Command | Example |
|---|---|
| `status [--json]` | `./bulb.py status --json \| jq .level` |
| `on` · `off` · `toggle` | `./bulb.py toggle` |
| `brightness <1-100>` | `./bulb.py brightness 5` (below 10 % the colour is darkened) |
| `colour <colour> [-l N]` | `./bulb.py colour "dark green" -l 10` |
| `white [preset\|kelvin] [-l N]` | `./bulb.py white candle` · `./bulb.py white 4000 -l 70` |
| `scene [name\|id] [-l N]` | `./bulb.py scene fireplace` · `./bulb.py scene` lists all 32 |
| `fav [name\|n]` | `./bulb.py fav` lists favourites · `./bulb.py fav candle` applies one |
| `fav save <name>` | Saves what the bulb is showing now |
| `fav rename <x> <new>` · `fav move <x> <pos>` · `fav delete <x>` | `./bulb.py fav move ocean 1` |
| `sleep <minutes>` | `./bulb.py sleep 30` · `./bulb.py sleep 0` cancels |
| `music [--style pulse\|shift] [--sensitivity 0-1]` | <kbd>Ctrl-C</kbd> stops it and restores the previous look |
| `bulbs` · `bulbs scan` · `bulbs use <x>` · `bulbs rename <x> <name>` | `./bulb.py bulbs rename 1 Bedroom` |
| `info` | Model, firmware, IP, MAC, Wi-Fi signal bars |

Colours can be written in many ways: `red`, `"dark green"`, `#00ff88`, `"0 20 0"` (RGB), `"hsv 140 100 50"`, `2700k`, `warm`, or a scene name.

`-b / --bulb <name|number|ip|mac>` sends a single command to a specific bulb, for example `./bulb.py -b bedroom off`.

If the web server is running on this computer, `sleep` hands the timer to the server, so it keeps going after you close the terminal. With `--bulb`, or when no server is running, it runs in the foreground with a progress bar.

### Interactive UI keys

| Key | Action |
|---|---|
| <kbd>Tab</kbd> / <kbd>Shift-Tab</kbd>, <kbd>1</kbd>–<kbd>6</kbd> | Switch tab: Colour, White, Scenes, Favourites, Music, Sleep |
| <kbd>↑</kbd> <kbd>↓</kbd> | Choose a row or slider |
| <kbd>←</kbd> <kbd>→</kbd> | Adjust a slider or move through a grid |
| <kbd>Enter</kbd> | Apply, or start / stop |
| <kbd>Space</kbd> | Power |
| <kbd>+</kbd> / <kbd>−</kbd> | Brightness |
| <kbd>i</kbd> | Details: bulb info and list (<kbd>Enter</kbd> switch, <kbd>r</kbd> rename, <kbd>s</kbd> scan) |
| Favourites tab | <kbd>a</kbd> save current, <kbd>r</kbd> rename, <kbd>[</kbd> <kbd>]</kbd> reorder, <kbd>d</kbd> delete |
| Sleep tab | <kbd>c</kbd> cancel the timer |
| <kbd>q</kbd> | Quit |

The UI uses true-colour swatches and gradient sliders. Colour output is turned off when you pipe the output or set `NO_COLOR`.

### Music mode (CLI and web)

The computer version needs **ffmpeg** to capture audio from the microphone:

```sh
brew install ffmpeg          # macOS
sudo apt install ffmpeg      # Debian / Ubuntu / Raspberry Pi OS
```

On macOS, the first run triggers a microphone permission prompt for your terminal, or for Python if the web server is running it. If the light doesn't react, check **System Settings → Privacy & Security → Microphone**.

By default Glow uses the system's default input. Use `GLOW_MIC` to pick another input; on macOS, `ffmpeg -f avfoundation -list_devices true -i ""` lists them:

```sh
GLOW_MIC=":1" ./bulb.py music
```

To react to the music playing *on the computer* rather than in the room, install a loopback device such as [BlackHole](https://github.com/ExistentialAudio/BlackHole), send the audio output to it, and point `GLOW_MIC` at it.

### Environment variables

| Variable | Purpose |
|---|---|
| `BULB_IP` | Always use this bulb and skip discovery |
| `BULB_BROADCAST` | Discovery broadcast address (default: `255.255.255.255` plus the LAN's `.255`) |
| `GLOW_MIC` | ffmpeg input for music mode |
| `GLOW_HOME` | Where the data files are kept (default: the script's folder) |
| `PORT` | Web server port (default `8765`) |
| `NO_COLOR` | Turn off colours in the CLI |


## Data files

These files are created next to the scripts. They are git-ignored and shared by the CLI and the web server:

| File | Contents |
|---|---|
| `bulbs.json` | Known bulbs (name, MAC, last IP) and which one is selected |
| `favourites.json` | Your favourites, in order |
| `state.json` | The last look sent to each bulb, so a darkened colour isn't reported as "10 %" |

The Android app keeps its own copies on the phone.


## How it works

WiZ bulbs speak JSON over **UDP port 38899**:

```json
{"method": "getPilot", "params": {}}
{"method": "setPilot", "params": {"r": 0, "g": 20, "b": 0, "dimming": 10}}
{"method": "setPilot", "params": {"temp": 2700, "dimming": 60}}
{"method": "setPilot", "params": {"sceneId": 5, "dimming": 50}}
{"method": "getSystemConfig", "params": {}}
```

- The bulb accepts `dimming` values from 10 to 100. To go darker, Glow keeps `dimming` at 10 and scales the RGB values down. An all-zero RGB is rejected, so the darkest value is `g: 1`.
- Discovery sends a `getPilot` broadcast and collects the replies. Bulbs are remembered by MAC, so a change of IP is handled automatically.
- `wizcore.py` holds everything shared by the CLI and the server: the protocol, the colour maths, the scene list, favourites, the sleep fade and the music engine. The app's equivalent is `app/src/wiz.ts`.

### Troubleshooting

- **"No bulb found"**: make sure the phone or computer is on the same Wi-Fi as the bulb (not a guest network), and that *Allow local communication* is on in the WiZ app.
- **A VPN is active**: some VPNs take over the default route. If discovery fails, set `BULB_IP`, or set `BULB_BROADCAST` to your LAN's broadcast address (for example `192.168.1.255`).
- **Web UI won't open on the phone**: allow incoming connections for Python in the macOS firewall, and use the computer's LAN IP, not `localhost`.

## Project layout

```
app/                    Android app (Expo / React Native) + widget module
cli/bulb.py             CLI and terminal UI
web/server.py, index.html   Web UI + JSON API
core/wizcore.py        Shared WiZ protocol, colours, favourites, timer, music
web/install_autostart.sh  macOS LaunchAgent for the web server
tools/make_icons.py     Generates the app icons
```
