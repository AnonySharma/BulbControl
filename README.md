# Glow — control WiZ bulbs from your phone

Glow is an Android app (React Native / Expo) that controls Philips **WiZ** Wi-Fi bulbs directly over your local network. You don't need a cloud account.

- Colour wheel and Hue / Saturation / Depth sliders, warm-to-cool whites and all 32 WiZ scenes
- A big brightness slider, plus favourites you can rename and reorder
- Music mode: the light reacts to sound from the phone's mic
- Sleep timer that fades the light out gently
- Home-screen widget with a power button and your first three favourites
- Bulb details: IP, MAC, Wi-Fi signal, firmware

The bulb has to be connected to Wi-Fi once with the official WiZ app (WiZ encrypts that setup step). After that, Glow finds it on the network by itself.

## Build

```sh
cd app
npm install
cd android && ./gradlew assembleRelease
# APK: app/android/app/build/outputs/apk/release/app-release.apk
```

## Also included

- `bulb.py`: a command-line controller (`./bulb.py on`, `./bulb.py color 0 40 0`, `./bulb.py discover`)
- `server.py` + `index.html`: a small web UI served from a computer on the same network

The WiZ protocol is JSON over UDP port 38899 (`getPilot`, `setPilot`, `getSystemConfig`).
