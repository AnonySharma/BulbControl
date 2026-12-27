<div align="center">

# Glow

**Control your Philips WiZ bulbs from your phone, straight over your own Wi-Fi.**

No account. No cloud. No analytics. Open the app and the light answers.

![Android](https://img.shields.io/badge/Android-app-3ddc84?style=flat-square)
![Expo](https://img.shields.io/badge/Expo-SDK%2058-4630eb?style=flat-square)
![Kotlin](https://img.shields.io/badge/Kotlin-native%20UDP-7f52ff?style=flat-square)
![Privacy](https://img.shields.io/badge/data%20leaves%20your%20network-never-f59e42?style=flat-square)

<img src="docs/hero.png" alt="Glow on a phone: scenes, the colour wheel and white temperature" width="100%">

</div>

## Why Glow

- **It talks to the bulb directly.** Commands go over UDP on your Wi-Fi. There is no server in between, so it keeps working when the internet does not.
- **Everything is one thumb away.** A fixed screen with a big brightness column, your favourites and a five-tab dock. Nothing to scroll through to turn a light down.
- **It goes darker than the official app.** WiZ bulbs stop dimming at 10 percent. Below that, Glow darkens the colour itself, so you get a deep green or a barely-there candle at 1 percent.
- **It is private by construction.** The app has no account system and no analytics. See the table below.

## A look around

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/colour.png" alt="Colour wheel"></td>
    <td width="33%"><img src="docs/screenshots/white.png" alt="White temperature"></td>
    <td width="33%"><img src="docs/screenshots/scenes.png" alt="Scenes"></td>
  </tr>
  <tr>
    <td align="center"><b>Colour</b><br>A wheel, or Hue, Saturation and Depth sliders</td>
    <td align="center"><b>White</b><br>2200 K to 6500 K, with four presets</td>
    <td align="center"><b>Scenes</b><br>All 32 built-in WiZ scenes</td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/music.png" alt="Music mode"></td>
    <td width="33%"><img src="docs/screenshots/sleep.png" alt="Sleep timer"></td>
    <td width="33%"><img src="docs/screenshots/about.png" alt="About Glow"></td>
  </tr>
  <tr>
    <td align="center"><b>Music</b><br>The light follows the beat</td>
    <td align="center"><b>Sleep</b><br>Fades out gently, then switches off</td>
    <td align="center"><b>About</b><br>Version, author and source</td>
  </tr>
</table>

## What it does

**Light**
- Colour wheel, plus Hue, Saturation and Depth sliders and a row of quick presets.
- Whites from warm candle to cool daylight.
- All 32 WiZ scenes, each with its own icon and gradient.
- Brightness from 1 to 100 percent on one big draggable column.

**Keep and share**
- Favourites: save whatever the bulb is showing, then apply, rename, reorder or delete it.
- A home-screen widget with a power button and your first three favourites.

**Around the house**
- Several bulbs: Glow finds every WiZ bulb on the Wi-Fi, you name them and switch between them. If a bulb gets a new IP address, Glow finds it again by its MAC.
- Details: model, firmware, IP, MAC and Wi-Fi signal.
- Music mode: pulses to the beat or shifts colour with it, with adjustable sensitivity.
- Sleep timer: fades out over 15 to 90 minutes, even if the app is in the background.

> **New bulb?** Connect it to Wi-Fi once with the official WiZ app (WiZ encrypts that step, so no other app can do it). Then in the WiZ app turn on **Settings, Security, Allow local communication**. After that, Glow finds the bulb on its own. The app walks you through this too.

## Privacy

| | |
|---|---|
| Account or sign-in | None |
| Cloud | None. Commands go to the bulb over your local network |
| Internet use | One request to GitHub when the app opens, to see if a newer version exists. If you tap Update, the new APK is downloaded from this repository's Releases and checked against its checksum. Nothing about you or your bulbs is sent |
| Install permission | Used only to open Android's installer for that update. You confirm every install |
| Analytics and crash reporting | None |
| Microphone | Only while Music mode is on. Sound is measured as a loudness number and never recorded or sent anywhere |
| Stored on the phone | Your bulb list, names and favourites, in the app's own storage |

## Install

1. Download the APK from the [Releases page](https://github.com/AnonySharma/BulbControl/releases).
2. Open it on your Android phone. Android will ask you to allow installs from your browser or file manager the first time.
3. Make sure the phone is on the same Wi-Fi as the bulb, open Glow and tap **Find bulbs** if it does not appear straight away.

The APK is universal: it runs on ARM and x86 devices, phones, tablets and emulators alike, which is why it is about 90 MB. It is signed with a debug key, which is fine for sideloading but means it is not a Play Store build.

## Build it yourself

```sh
cd app
npm install

# Debug build on a connected phone (USB or wireless adb)
npx expo run:android

# Standalone release APK
cd android && ./gradlew assembleRelease
# app/android/app/build/outputs/apk/release/app-release.apk
```

You need Node 20 or newer, JDK 17 and the Android SDK. Type-check with `npx tsc --noEmit` from `app/`.

## How it is built

| Part | What it is |
|---|---|
| `app/App.tsx` | The single screen: top bar, brightness column, favourites and the dock |
| `app/src/wiz.ts` | The WiZ protocol (`getPilot`, `setPilot`) and the colour maths, including how Depth darkens below 10 percent |
| `app/src/useMusicMode.ts` | Loudness metering, auto-gain and beat detection, sending about ten updates a second |
| `app/src/storage.ts` | Bulbs (kept by MAC) and favourites |
| `app/modules/wiz-udp` | A local Kotlin module: UDP requests, network discovery, the sleep fade on a native thread, the microphone meter and the home-screen widget |
| `docs/web-and-cli.md` | The companion web UI and command-line tool, for a computer on the same Wi-Fi |

Expo SDK 58, React Native 0.88 and TypeScript, Android only. The UDP module is written in-house because the popular React Native UDP library does not support the new architecture.

## Also on a computer

Glow started as a Python script. A browser UI and a command-line tool with a full-screen terminal mode still live in [`cli/`](cli), [`web/`](web) and [`core/`](core) and share the same features. See [docs/web-and-cli.md](docs/web-and-cli.md) for setup, the HTTP API and the data files.

## Made by

Built by [AnonySharma](https://github.com/AnonySharma). Glow is not affiliated with Signify or WiZ; it only speaks the local protocol your own bulb already offers.

Found a bug or want a feature? [Open an issue](https://github.com/AnonySharma/BulbControl/issues).
