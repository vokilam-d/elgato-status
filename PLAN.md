# Mic "On Air" light — plan

Goal: a physical LED that lights up when the Elgato Wave:3 mic is **live** (not muted), driven
by a Wemos D1 mini, with nothing to start manually on the Mac after a reboot.

## What we already know (tested on this Mac, 2026-11-21)

- macOS itself exposes the Wave:3 hardware mute (tapping the top of the mic) as the standard
  CoreAudio input mute property (`kAudioDevicePropertyMute`, input scope, element 0).
- It tracks every tap with **Wave Link fully uninstalled** (app, helper service and virtual driver
  removed, audio service restarted). So no Elgato software is needed.
- The CoreAudio device ID changes across audio-service restarts and replugs (seen `134` → `53`), so
  the Mac side must look the device up again and not cache the ID.

## Architecture

```text
 ┌──────────────── Mac ────────────────┐            ┌──────── Wemos D1 mini ────────┐
 │ LaunchAgent (auto-starts at login)  │   Wi-Fi    │ firmware                       │
 │  └ node agent.js                    │  UDP JSON  │  - listens on UDP port         │
 │     - reads Wave:3 mute via         │ ─────────► │  - LIVE  → LED on (red)        │
 │       CoreAudio (koffi FFI)         │  on change │  - MUTED → LED off             │
 │     - sends state on change         │  + every 1s│  - no message for ~5s → off    │
 │       and as a 1s heartbeat         │            │    (Mac asleep / agent down)   │
 └─────────────────────────────────────┘            └────────────────────────────────┘
```

### Why these choices

- **Mac → light, pushed over UDP broadcast.** The Mac sends a tiny packet like
  `{"live":true,"seq":123}` to the LAN broadcast address. There's no IP to configure and no
  discovery step, and more than one light can listen. Packet loss is covered by the 1 s
  heartbeat, plus a burst of 3 packets on every change.
- **Heartbeat timeout → LED off.** When the Mac sleeps, shuts down, or the agent crashes, the
  light turns itself off within a few seconds instead of staying stuck on "live".
- **Node + [koffi](https://koffi.dev) on the Mac.** Node is already on the target Mac. koffi
  ships prebuilt binaries, so `npm install` needs no compiler and no Xcode Command Line Tools.
  Python isn't usable on a fresh Mac without the Command Line Tools.
- **LaunchAgent, not a login item or a terminal.** launchd starts it at login and restarts it if
  it crashes (`KeepAlive`). It runs in your user session, which is where the CoreAudio state lives.

### Alternative: USB serial instead of Wi-Fi

The D1 mini can be plugged into the Mac by USB, with the agent writing `1`/`0` to the serial port.
One cable gives power and data: no Wi-Fi setup, no network permissions. The light just has to sit
within cable reach of the Mac. Keep this as the fallback if the network route runs into the macOS permission issue below.

## "Live" definition (decided)

**Live = the mic is unmuted.** The mute flag alone decides it. Whether an app is using the mic
doesn't matter.

## Hardware

What's used: Wemos D1 mini (ESP8266), **powered permanently from a USB charger** (or a USB port on
the Mac). No battery or battery shield. Running a few days on a battery would still mean regular
charging, so it isn't worth it.

The battery shield's own red/green LED only shows charging state and can't be controlled, so the
mic light needs its own LED. Pick one:

| Option | Parts | Pros | Cons |
| --- | --- | --- | --- |
| **A. Single LED** | 5 mm red LED + 220 Ω resistor, on D5 (GPIO14) to GND | Cheapest; parts you may already have | Dim-ish; one colour; needs a bit of soldering/breadboard |
| **B. RGB LED shield (recommended to start)** | A separate Wemos "RGB LED shield" (WS2812B), stacks on the D1 mini's headers | No soldering; colours and brightness control; can show "no connection" as a faint pulse | One extra part to buy; check which pin it uses (versions differ, e.g. D2 or D4) |
| **C. "ON AIR" sign** | WS2812B stick/ring (8–12 LEDs) behind a printed or acrylic "ON AIR" panel, powered from the D1 mini's 5 V pin | Looks great, visible across a room | Enclosure work |

Notes:

- ESP8266 GPIO is 3.3 V and only good for about 12 mA per pin, fine for option A. WS2812B LEDs are
  powered from 5 V and only use a data pin.
- Power use doesn't matter on USB, so LED brightness and Wi-Fi sleep need no tuning.
- If the light sits next to the Mac, plugging it into the **Mac's** USB gives it power *and* a
  data link. Then the USB serial alternative below needs no Wi-Fi at all.

## Software

### Repo layout (replaces the current Wave Link web page)

```text
agent/
  agent.js            # CoreAudio read loop + UDP sender
  config.json         # device name match, "live" mode, UDP port, heartbeat interval
  install.sh          # writes + loads the LaunchAgent using the absolute path of `node`
  uninstall.sh
  com.vokilam.mic-light.plist.template
firmware/
  platformio.ini      # or an Arduino IDE sketch
  src/main.cpp
PLAN.md
README.md             # setup steps for a fresh Mac + flashing the D1 mini
```

`index.html`, `script.js` and the Wave Link bridge in `server.js` get removed; they only work with
Wave Link installed. Optional: keep a tiny debug status page served by the agent.

### Mac agent (`agent/agent.js`)

- Use koffi to load `CoreAudio.framework` and call `AudioObjectGetPropertyData`.
- Find the input device whose name starts with `Elgato Wave:3` (later this could match by device
  UID). Look it up again when a read fails or the device list changes.
- Poll the mute flag every ~150 ms. That's negligible CPU and avoids native callback threading.
  It could switch to `AudioObjectAddPropertyListener` later if wanted.
- Send `{"live":bool,"seq":n}` by UDP broadcast on change (3× burst) and every 1 s.
- If the mic is unplugged, send nothing, or `{"live":false}`, so the light turns off.
- Log to `~/Library/Logs/mic-light.log`.

### Auto-start (`agent/install.sh`)

- Resolve `node`'s absolute path at install time. launchd doesn't read your shell profile, so a
  node installed via nvm (as on this Mac) isn't on its `PATH`.
- Write `~/Library/LaunchAgents/com.vokilam.mic-light.plist` with `RunAtLoad` + `KeepAlive`, then
  `launchctl bootstrap gui/$(id -u) …`.
- Setup on the other Mac: `git clone` → `npm install` → `./agent/install.sh`. Nothing manual
  after reboots.
- If node is upgraded or moved (e.g. a new nvm version), re-run `install.sh`.

### Firmware (`firmware/`)

- Arduino framework for ESP8266 via PlatformIO, or the Arduino IDE.
- **WiFiManager**: on first boot, or if the saved Wi-Fi fails, the board opens a `MicLight-Setup`
  hotspot with a page to enter the Wi-Fi credentials. Nothing hard-coded.
- Listen on the UDP port; parse `live`; drive the LED.
- States: LIVE → red on · MUTED → off · no heartbeat for 5 s → off (option B/C: a faint slow
  pulse while waiting for the Mac, so you can tell it's powered but not receiving).
- ArduinoOTA so it can be re-flashed over Wi-Fi once it's in an enclosure.

## Risks to check first

1. **macOS Local Network privacy (macOS 15+).** Processes that talk to devices on the LAN may need
   "Local Network" permission. A node started by launchd might not get a prompt and could be
   silently blocked. **First spike:** run a minimal UDP broadcast from a LaunchAgent and confirm
   a receiver sees it. If it's blocked and can't be granted, use the USB serial fallback.
2. **Mute property without mic permission.** The test reads worked from Terminal. Check that a
   launchd-run node can read the mute flag without a Microphone permission prompt. Reading a
   device property shouldn't need it, but verify.
3. **Wi-Fi with client isolation** (guest or office networks) blocks broadcast. On such networks,
   point the agent at the light's IP (unicast config option) or use USB serial.

## Milestones

1. **Spike (Mac only):** `agent.js` prints live/muted changes using koffi. Run it via the
   LaunchAgent, broadcast UDP, and catch the packets with a local listener (`nc -ul`). This
   validates risks 1 and 2.
2. **Firmware on the bench:** D1 mini + LED on USB power, WiFiManager setup, LED follows the Mac.
   Test sleep/wake, a Mac reboot (auto-start), and unplugging the mic.
3. **Enclosure:** put it in its final spot on USB power.
4. **Cleanup:** remove the Wave Link web page and bridge, write the README for setting up the
   other Mac.

## Shopping list (depends on option)

- Option A: 5 mm red LEDs, 220 Ω resistors, mini breadboard or protoboard + jumper wires.
- Option B: Wemos D1 mini RGB LED shield (WS2812B) + stacking headers if not included.
- Option C: WS2812B stick/ring (8–12 LEDs), a 330 Ω resistor on the data line, and an enclosure /
  "ON AIR" panel.
- Any USB charger + a micro-USB **data** cable (needed for flashing; some cheap cables are
  charge-only).
