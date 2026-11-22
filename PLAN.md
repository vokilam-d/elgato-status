# Mic "On Air" light — plan

Goal: a 12 V LED strip at the desk that lights up when the Elgato Wave:3 mic is **live**
(not muted), driven by a Wemos D1 mini over USB, with nothing to start manually on the Mac after
a reboot.

## What we already know (tested on this Mac, 2026-11-21)

- macOS itself exposes the Wave:3 hardware mute (tapping the top of the mic) as the standard
  CoreAudio input mute property (`kAudioDevicePropertyMute`, input scope, element 0).
- It tracks every tap with **Wave Link fully uninstalled** (app, helper service and virtual driver
  removed, audio service restarted). So no Elgato software is needed.
- The CoreAudio device ID changes across audio-service restarts and replugs (seen `134` → `53`), so
  the Mac side must look the device up again and not cache the ID.

## Decisions

- **Live = the mic is unmuted.** The mute flag alone decides it. Whether an app is using the mic
  doesn't matter.
- **Signal over USB serial**, not Wi-Fi. The light sits at the desk within cable reach, plugged
  into a USB port on the Mac or on the Dell U2725QE monitor's hub.
- **Light = 20 cm of an existing 12 V strip**, powered by a separate **12 V adapter** and switched
  by a MOSFET.
- No battery and no displays. Wi-Fi is kept only as a [future option](#future-option-wi-fi).

## Architecture

```text
 ┌──────────────── Mac ────────────────┐            ┌──────── Wemos D1 mini ────────┐
 │ LaunchAgent (auto-starts at login)  │    USB     │ firmware                       │
 │  └ node agent.js                    │   serial   │  - reads lines from serial     │
 │     - reads Wave:3 mute via         │ ─────────► │  - "L" → strip on (fade in)    │
 │       CoreAudio (koffi FFI)         │  "L" / "M" │  - "M" → strip off             │
 │     - writes state on change        │  on change │  - nothing for ~5 s → off      │
 │       and as a 1 s heartbeat        │  + every 1s│    (Mac asleep / agent down)   │
 └─────────────────────────────────────┘            └──────────────┬─────────────────┘
                                                        D5 (PWM) ──► MOSFET ──► 12 V strip
```

### Why these choices

- **USB serial.** One cable from the Mac (or monitor) to the D1 mini carries the data and powers
  the D1 mini.
  - No Wi-Fi setup on the board, no network permissions on the Mac, and it works on any network.
  - The macOS Local Network privacy risk of the Wi-Fi design disappears.
  - Recent macOS versions include a driver for the CH340 USB chip used on most D1 minis.
- **Heartbeat timeout → off.** When the Mac sleeps, shuts down, or the agent crashes, the
  messages stop and the light turns itself off within a few seconds, instead of staying stuck on
  "live".
- **Node + [koffi](https://koffi.dev) on the Mac.** Node is already on the target Mac. koffi
  ships prebuilt binaries, so `npm install` needs no compiler and no Xcode Command Line Tools.
  Python isn't usable on a fresh Mac without the Command Line Tools.
- **LaunchAgent, not a login item or a terminal.** launchd starts it at login and restarts it if
  it crashes (`KeepAlive`). It runs in your user session, which is where the CoreAudio state lives.
- **12 V adapter instead of boosting from USB.** Since there are two cables anyway, a 12 V adapter
  is simpler than an MT3608 boost module. There's no output voltage to set, nothing runs warm, and
  there are no USB-C charger quirks.

## Hardware

### Parts

- **Wemos D1 mini** (ESP8266), **USB-C version**, owned.
- **20 cm of 12 V single-colour strip, 120 LEDs/m** (owned). At that density it cuts every
  3 LEDs (~2.5 cm), so 20 cm is exactly 8 segments / 24 LEDs.
  - Preferred: the **2835, 12 W/m** strip, ~2.4 W / 0.2 A for 20 cm (brighter; dimmed in
    firmware as needed).
  - Alternative: the **3528, 9.6 W/m** strip, ~1.9 W / 0.16 A (softer).
- **12 V DC adapter, at least 0.5 A** (1 A is common and fine), with a barrel plug, usually
  5.5 × 2.1 mm. Buy a certified one, not a bare open-frame board. An adapter that came with an LED
  strip will do.
- **Female barrel jack with screw terminals**, so the adapter's cable doesn't need cutting.
- **Logic-level MOSFET** on the strip's negative side, driven by D5 with PWM so brightness is set
  in firmware.
  - Use: an **AO3400** or **D4184** module, or a bare **IRLZ44N** + 10 kΩ gate pull-down.
  - Avoid: **IRF520** modules, which barely turn on from the ESP8266's 3.3 V.
- **USB-C data cable** from the D1 mini to the Mac or monitor (some cheap cables are
  charge-only).
  - **USB-A → USB-C** into one of the monitor's USB-A ports is the safest choice.
  - Many cheap USB-C D1 mini boards lack the CC resistors that a USB-C port needs before it
    supplies power. With a **C → C** cable from the Mac or monitor, such a board gets no power
    and doesn't show up. If that happens, switch to an A → C cable (or a USB-C-to-A adapter on
    the Mac side).

### Wiring

```text
Mac or monitor USB ──► D1 mini USB-C          (data + D1 mini power, ~80 mA)

12 V adapter ─► barrel jack  + ───────────► strip +
                             − ──┬────────► MOSFET S
                                 └────────► D1 mini GND   (shared ground, required)
strip − ──────────────────────────────────► MOSFET D
D1 mini D5 ───────────────────────────────► MOSFET G      (+ 10 kΩ G→GND if using a bare MOSFET)
```

The 12 V side never connects to the D1 mini except through the shared ground.

### Assembly notes

1. Check the barrel jack's + / − with a multimeter, or by its markings, before connecting the
   strip.
2. Cut the strip only at the marked copper pads.
3. **Bring-up order:** test everything on the D1 mini's onboard LED (D4 / GPIO2, active-low) first,
   then wire the MOSFET, strip and 12 V adapter.

### Plugging into the Dell U2725QE instead of the Mac

This works, and puts the cable at the desk. Notes:

- The monitor's USB ports only reach the Mac when the Mac is connected to the monitor over
  **USB-C / Thunderbolt** (or a separate USB upstream cable), not HDMI/DisplayPort alone.
- The monitor's USB-C Prioritization setting doesn't matter, because the D1 mini only needs
  USB full speed.
- When the monitor sleeps, powers off or switches input, the hub may disconnect. The strip then
  times out to off, and the agent reconnects when the port comes back. Reconnecting resets the
  D1 mini, which takes ~1 s.
- Using the monitor's KVM to switch to another computer moves the D1 mini too. The strip stays
  off until you switch back.

## Software

### Repo layout (replaces the current Wave Link web page)

```text
agent/
  agent.js            # CoreAudio read loop + serial writer
  config.json         # mic name match, serial port pattern, heartbeat interval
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
Wave Link installed.

### Serial protocol

- Plain text lines at 115200 baud.
- **Mac → light:** `L` (live) or `M` (muted). Sent on every change and repeated every 1 s as the
  heartbeat.
- **Light → Mac:** `MICLIGHT 1` on boot. The agent uses it to confirm it opened the right port.
  The board also prints boot noise at a different baud rate, which the agent ignores.

### Mac agent (`agent/agent.js`)

- **Reading the mute flag:**
  - Use koffi to load `CoreAudio.framework` and call `AudioObjectGetPropertyData`.
  - Find the input device whose name starts with `Elgato Wave:3`. Look it up again when a read
    fails or the device list changes.
  - Poll the mute flag every ~150 ms. That's negligible CPU and avoids native callback threading.
  - If the mic is unplugged, send `M`.
- **Serial port:**
  - Find the D1 mini as `/dev/cu.usbserial-*` (macOS's built-in CH340 driver) or
    `/dev/cu.wchusbserial-*` (vendor driver), and confirm it by the `MICLIGHT` greeting.
  - Use the `serialport` npm package, which ships prebuilt binaries, so no compiler is needed.
  - Keep the port open. Opening it resets the D1 mini through the DTR line, so it should only be
    opened once per connection.
  - If the port disappears (unplug, monitor sleep, KVM switch), retry every few seconds and
    resume when it's back.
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
- Wi-Fi turned off (`WiFi.mode(WIFI_OFF)`), since it isn't needed.
- Read serial lines; `L` → strip on at the configured brightness (fade ~150 ms), `M` → off.
- No line for 5 s → off.
- Short double blink on boot, so you can tell it's alive without a permanent glow on the desk.
- Re-flashing goes over the same USB cable.

## Risks to check first

1. **Mute property from a LaunchAgent.** The test reads worked from Terminal. Check that a
   launchd-run node can read the mute flag without a Microphone permission prompt. Reading a
   device property shouldn't need it, but verify.
2. **Serial port from a LaunchAgent.** Serial ports have no macOS privacy prompt, but confirm
   the port can be opened and survives Mac sleep/wake and monitor sleep.
3. **The D1 mini's USB chip.** Most use a CH340, which recent macOS supports out of the box.
   Some clones use a CP2102 or another chip, which may need the vendor's driver. Check which one
   shows up under `/dev/cu.*` when it's plugged in.

## Milestones

1. **Spike (Mac only):** `agent.js` logs live/muted changes using koffi, running via the
   LaunchAgent. This validates risk 1.
2. **Firmware on the bench:** D1 mini on USB, onboard LED follows the Mac over serial. Test
   sleep/wake, a Mac reboot (auto-start), unplugging the mic, unplugging the D1 mini, and the
   monitor hub sleeping. This validates risks 2 and 3.
3. **Strip:** wire the 12 V adapter, MOSFET and 20 cm strip, tune brightness, then mount it at the
   desk.
4. **Cleanup:** remove the Wave Link web page and bridge, write the README for setting up the
   other Mac.

## Shopping list

Already owned: Wemos D1 mini, 12 V 2835 and 3528 strips.

- 12 V DC adapter, ≥ 0.5 A, barrel plug (skip if a strip adapter is available).
- Female barrel jack with screw terminals, matching the plug (usually 5.5 × 2.1 mm).
- Logic-level MOSFET: AO3400 or D4184 module, or a bare IRLZ44N + 10 kΩ resistor.
- A few wires (and solder, or a mini breadboard for bench testing).
- USB-A → USB-C **data** cable (see the CC-resistor note under Parts for why not C → C).

## Future option: Wi-Fi

If the light ever needs to sit away from the Mac, the D1 mini can receive the same state over
Wi-Fi instead: UDP broadcast from the agent, Wi-Fi credentials entered on a setup hotspot
(WiFiManager), OTA updates, and power from any USB charger. The main risk is macOS's Local
Network privacy (macOS 15+), which may silently block a launchd-run node from sending to the LAN.
Test that first before going this way.
