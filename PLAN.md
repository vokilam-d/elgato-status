# Mic "On Air" light — plan

Goal: a 12 V LED strip at the desk that lights up when the Elgato Wave:3 mic is **live**
(not muted), driven by a Wemos D1 mini over USB, with nothing to start manually on the Mac after
a reboot.

**Status (2026-12-13):** steps 1–4 done on the bench Mac: the firmware and the auto-starting
agent work, and the board's LED follows the mic. Next: step 5, wiring the strip. See
[Next steps](#next-steps).

**Bench Mac vs target Mac.** Bring-up (steps 2–5) runs on a **different MacBook** (Intel, Touch
Bar, macOS 15), not the Mac the light will be used with. What carries over and what doesn't:

- **Carries over:** the board, its firmware, and its port name (`/dev/cu.usbserial-A5069RR4`
  comes from the FT232R's own serial number, so it's the same on any Mac).
- **Redo on the target Mac:** `git clone` → `npm install` → `./agent/install.sh`, then repeat the
  step 4 checks there (mute reading from launchd, sleep/wake, reboot, its own USB ports or hub).
- **Not needed on the target Mac:** arduino-cli, unless the firmware is re-flashed from there.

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
  - Bought: a **D4184 (XY-MOS)** module. See *Parts status*.
  - Avoid: **IRF520** modules, which barely turn on from the ESP8266's 3.3 V.
- **USB-C data cable** from the D1 mini to the Mac or monitor (some cheap cables are
  charge-only).
  - **Decided (2026-12-13): C → C data cable into the monitor's USB-C downstream port.** It's
    the most convenient at the desk, and this board was tested to work there.
  - In general, **USB-A → USB-C** is the safest choice, because many cheap USB-C D1 mini boards lack the CC resistors that a USB-C port needs before it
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

1. Check the barrel jack's + / − by its markings and a quick direct strip test (step 5 under
   *Next steps*) before wiring the module.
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
  coreaudio.js        # koffi bindings: find the mic by name, read its input mute flag
  config.json         # mic name match, serial port pattern, heartbeat interval
  mic-light           # launcher the LaunchAgent runs (so macOS shows "mic-light", not "node")
  install.sh          # writes + loads the LaunchAgent using the absolute path of `node`
  uninstall.sh
  com.vokilam.mic-light.plist.template
firmware/
  mic-light/
    mic-light.ino     # built and flashed with arduino-cli
PLAN.md
README.md             # setup steps for a fresh Mac + flashing the D1 mini
```

`index.html`, `script.js` and the Wave Link bridge in `server.js` get removed; they only work with
Wave Link installed.

### Serial protocol

- Plain text lines at 115200 baud.
- **Mac → light:** `L` (live) or `M` (muted). Sent on every change and repeated every 1 s as the
  heartbeat.
- **Mac → light, extra:** `?` asks for the greeting. `B<0–1023>` sets the "on" brightness until
  the next reset, for tuning without re-flashing (the board replies `B <n>`).
- **Light → Mac:** `MICLIGHT 1`, sent on boot and in reply to `?`. The agent uses it to confirm
  it opened the right port.
  - The boot greeting is usually lost. Opening the port resets the board, and it prints the
    greeting before the Mac side is at 115200 baud (seen on the bench). So after opening, the
    agent waits ~1.5 s for the boot, sends `?`, and expects `MICLIGHT 1` back.
  - The board also prints boot noise at a different baud rate, which the agent ignores.

### Mac agent (`agent/agent.js`)

- **Reading the mute flag:**
  - Use koffi to load `CoreAudio.framework` and call `AudioObjectGetPropertyData`.
  - Find the input device whose name starts with `Elgato Wave:3`. Look it up again when a read
    fails or the device list changes.
  - Poll the mute flag every ~150 ms. That's negligible CPU and avoids native callback threading.
  - If the mic is unplugged, send `M`.
- **Serial port:**
  - Find the D1 mini as `/dev/cu.usbserial-*` and confirm it with `?` → `MICLIGHT 1`.
    This board has an FTDI FT232R chip (macOS's built-in driver), so the port is
    `/dev/cu.usbserial-A5069RR4`, the same on every plug (the suffix is the chip's serial number).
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
- The plist runs `agent/mic-light`, a small unsigned launcher script that `exec`s node (path
  passed in `MIC_LIGHT_NODE`). macOS names the background item after the program launchd
  starts: with node directly, the notification and Login Items say "Software from Node.js
  Foundation". With the launcher they say **"mic-light"**.
  - Showing your own name as the developer would need a signing certificate (Apple Developer
    ID), which isn't worth it here.
- `install.sh` waits for the old copy to stop before loading the new one. Loading too early
  fails with `Bootstrap failed: 5`.
- Setup on the other Mac: `git clone` → `npm install` → `./agent/install.sh`. Nothing manual
  after reboots.
- If node is upgraded or moved (e.g. a new nvm version), re-run `install.sh`.

### Firmware (`firmware/`)

- Arduino framework for ESP8266 (`esp8266:esp8266` core), built and flashed with
  **arduino-cli** from the terminal. Board: `esp8266:esp8266:d1_mini`.
- Wi-Fi turned off (`WiFi.mode(WIFI_OFF)`), since it isn't needed.
- Read serial lines; `L` → strip on at the configured brightness (fade ~150 ms), `M` → off.
- No line for 5 s → off.
- Double blink on boot (2 × 250 ms, ~1 s), so you can tell it's alive without a permanent glow on
  the desk. It also happens each time the agent opens the port, since that resets the board.
- Re-flashing goes over the same USB cable.

## Risks to check first

1. ~~**Mute property from a LaunchAgent.**~~ Resolved (2026-12-13, bench Mac): the launchd-run
   agent reads the mute flag with no Microphone permission prompt.
2. ~~**Serial port from a LaunchAgent.**~~ Resolved (2026-12-13, bench Mac): the port opens
   from launchd, and the agent reconnects after Mac sleep/wake, monitor sleep and a replug.
3. ~~**The D1 mini's USB chip.**~~ Resolved (2026-12-13): it's an **FTDI FT232R**, supported
   by macOS out of the box. It shows up through the monitor's hub as
   `/dev/cu.usbserial-A5069RR4`.
4. **Open issue: FTDI driver CPU (found 2026-12-13).** While the port is open, Apple's FTDI
   driver (`com.apple.DriverKit-AppleUSBFTDI`) uses **~28% CPU** on the Intel bench Mac, and the
   fans spin up.
   - It's the same with the port merely held open and no traffic, so it's the FT232R's constant
     status packets, not the agent (which uses ~0%).
   - Closing the port between messages isn't an option, because opening it resets the board.
   - The agent on the bench Mac is stopped until this is settled.
   - **Ordered (2026-12-13): WeMos D1 mini v4, ESP8266, USB-C, CH340C** (Prom, 199 ₴), to
     replace the FTDI board. Until it arrives, bring-up continues on the FTDI board (start the
     agent only while testing: `./agent/install.sh`, then `./agent/uninstall.sh`).
     - When it arrives: flash it with the same `arduino-cli upload` (new `/dev/cu.usbserial-*`
       port; with Apple's CH340 driver the suffix may depend on the USB port, which is fine since
       the agent finds the board by pattern + `?` handshake).
     - Then measure the driver CPU with the port open, as above. Expected near 0, since the
       CH340 sends nothing while idle.
     - Re-check the USB-C → USB-C cable: the CC resistors may differ on this board.
   - **Next:** measure on the Apple Silicon target Mac (hold the port open for 15 s and read the
     driver's CPU in `top`).
     - Low: the FTDI board would do, but the CH340 board is ordered anyway.
     - High: switch to the **CH340 D1 mini** (CH340C/G). The firmware, agent and wiring stay the
       same; the port becomes another `/dev/cu.usbserial-*`.
     - CH9102 is the fallback: it shows up as `/dev/cu.usbmodem*` (needs a `portPattern`
       change) and has more Mac flashing reports.
     - FTDI's own driver (v1.5.0, 2022) is the last resort: reportedly broken on macOS 26+.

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

## Parts status (2026-12-13)

Everything is bought or owned. Nothing is left to order.

- Owned: Wemos D1 mini, 12 V 2835 and 3528 strips, barrel jacks, wires, cables.
- Bought on Rozetka (seller НаноХАБ):
  - [**D4184 load-control module, 0–36 V**](https://rozetka.com.ua/ua/aksessuari-dlya-nizkovoltnogo-i-shchitovogo-oborudovaniya-148737082/p538488509/)
    (board marked **XY-MOS**). Two D4184 MOSFETs in parallel, which is far more than 0.2 A needs.
    - Screw terminals **VIN+ / VIN−** (12 V in) and **OUT+ / OUT−** (to the strip).
    - Pins **TRIG/PWM** and **GND** (control from the D1 mini). An onboard LED shows when
      the output is on.
    - Switches the negative side: OUT+ is tied to VIN+, and OUT− is switched.
  - [**12 V 1 A power adapter**](https://rozetka.com.ua/ua/aksessuari-dlya-nizkovoltnogo-i-shchitovogo-oborudovaniya-148736901/p538487644/)
    with a barrel plug (likely 5.5 × 2.1 mm). 1 A is 5× what 20 cm of strip draws.

## Next steps

Do these in order. Steps 2–4 need only the D1 mini and a USB cable, so they can start before
any soldering. Don't connect 12 V until step 5.

### 1. Check the parts (5 min)

- ~~Check that the adapter's plug fits your barrel jack.~~ Done (2026-12-13): it fits.
- No multimeter needed. The D1 mini's ground goes straight to the module's **VIN−** screw
  terminal (step 5), so the shared ground doesn't depend on the module's internal GND link.

### 2. Check the D1 mini's USB chip (5 min)

**Done (2026-12-13).**

- **Result:** the board has an **FTDI FT232R** chip, needs no driver, and appears as
  `/dev/cu.usbserial-A5069RR4` when plugged into the U2720Q's USB-A port.
- **USB-C works too:** it also shows up when plugged straight into the MacBook's USB-C port, and
  into the U2720Q's USB-C downstream port.
  So this board has the CC resistors (see *Parts*), and a USB-C → USB-C data cable is fine
  with it.
- **Gotcha:** two of the three cables tried were charge-only. The board's LED lit, but the Mac
  saw nothing. To test a cable, plug an iPhone into the Mac with it: if the phone asks "Trust
  this computer?", the cable carries data.

The original steps, for reference:

1. Plug the D1 mini into the Mac with the **USB-A → USB-C data** cable (through a USB-C-to-A
   adapter on the Mac if needed, or into the monitor's USB-A port).
2. Run `ls /dev/cu.*`. A new `/dev/cu.usbserial-…` or `/dev/cu.wchusbserial-…` should appear.
3. Run `system_profiler SPUSBDataType | grep -iE -A2 'ch34|cp210|serial'` to see the chip.
4. If nothing appears: try another cable first (it's likely charge-only), then an A → C cable
   instead of C → C. Only then look for a CH340 / CP2102 driver.

### 3. Install the firmware toolchain and flash a test (15 min)

**Done on the bench Mac (2026-12-13):**

- arduino-cli 1.6.0 and the esp8266 core 3.1.2 are installed.
- `firmware/mic-light/mic-light.ino` compiles and flashes (ESP8266EX, 4 MB flash).
- The board answers `?` and `B<n>` over serial.
- **Confirmed by eye:** the onboard LED follows `L` / `M` and turns off ~5 s after the last
  line.
- The boot double blink was too quick to see at 80 ms, so it was slowed to 2 × 250 ms.

Use **arduino-cli**, so flashing runs from the terminal (Claude can drive it) without an IDE.

**Installing it:** Homebrew no longer supports Intel Macs. `brew install arduino-cli` tries to
build from source and fails, as it did on the bench Mac. On an Intel Mac, install Arduino's
official prebuilt binary instead:

```sh
V=1.6.0   # latest at https://github.com/arduino/arduino-cli/releases
curl -fsSLO https://github.com/arduino/arduino-cli/releases/download/v$V/arduino-cli_${V}_macOS_64bit.tar.gz
curl -fsSLO https://github.com/arduino/arduino-cli/releases/download/v$V/${V}-checksums.txt
grep macOS_64bit.tar.gz ${V}-checksums.txt | shasum -a 256 -c -
mkdir -p ~/.local/bin && tar xzf arduino-cli_${V}_macOS_64bit.tar.gz -C ~/.local/bin arduino-cli
```

On an Apple Silicon Mac, `brew install arduino-cli` works. Then:

```sh
arduino-cli config init
arduino-cli config add board_manager.additional_urls \
  https://arduino.esp8266.com/stable/package_esp8266com_index.json
arduino-cli core update-index
arduino-cli core install esp8266:esp8266
arduino-cli board list          # should list the D1 mini's /dev/cu.* port
```

Build and flash `firmware/mic-light/mic-light.ino`:

```sh
arduino-cli compile --fqbn esp8266:esp8266:d1_mini firmware/mic-light
arduino-cli upload  --fqbn esp8266:esp8266:d1_mini -p /dev/cu.usbserial-A5069RR4 firmware/mic-light
arduino-cli monitor -p /dev/cu.usbserial-A5069RR4 -c baudrate=115200
```

In the monitor, type `?` → `MICLIGHT 1`; `L` → the onboard LED turns on; `M` → off; stop
typing → off after 5 s. Close the monitor before flashing again (only one program can hold the
port).

`MIRROR_BOARD_LED` in the sketch makes the onboard LED follow the strip, which helps on the
bench. Set it to `false` once the strip is wired if the blue glow shows.

### 4. Mac agent (milestones 1 and 2)

`agent/` is written (see *Mac agent* and *Auto-start* above). Progress on the bench Mac
(2026-12-13):

1. ✅ `node agent/agent.js` by hand: it finds the `Elgato Wave:3`, connects to the board in
   ~2 s (`?` handshake), and the onboard LED follows mic taps.
2. ✅ `./agent/install.sh`: it runs under launchd, reads the mute flag and holds the port
   (`tail -f ~/Library/Logs/mic-light.log`). After a `kill -9`, launchd restarted it and it
   reconnected within ~3 s.
   - `npm install` warns that serialport's install script wasn't run. That's fine: the
     prebuilt binary loads without it.
3. ✅ Mac sleep/wake, reboot, mic unplug, D1 mini unplug/replug and monitor sleep all pass:
   the LED ends up correct each time, or off within ~5 s.
   - **Mic replug:** it comes back with a new CoreAudio ID (seen 137 → 170 → 130), and the
     agent finds it within 3 s.
   - **Board unplug and monitor sleep:** each logs `light disconnected`, then
     `light connected` once the port is back.
   - **Reboot:** the agent starts at login, not at boot. From its start, it takes ~3 s to find
     the mic and ~2.5 s more to connect to the board (the board resets on port open). Fine
     as is. If it ever feels slow, lower `deviceLookupMs` in `config.json`.
   - No Microphone permission prompt. The only prompt is macOS's one-time "Background Items
     Added: mic-light" notification at install.

Milestones 1 and 2 are done. Risks 1 and 2 are cleared: the mute flag can be read from launchd,
and the serial port survives sleep and monitor sleep.

### 5. Wire the strip (milestone 3, 30 min)

Unplug the 12 V adapter and the D1 mini's USB while wiring.

```text
12 V adapter ─► barrel jack  + ──► module VIN+
                             − ──► module VIN−  ◄── D1 mini G   (both wires in one screw)
strip +  (12V pad) ──────────────► module OUT+
strip −  (GND pad) ──────────────► module OUT−
D1 mini D5 ──────────────────────► module TRIG/PWM
                                   module GND pin: leave empty
```

No multimeter is needed for any of this.

1. Cut the strip to 8 segments (24 LEDs) at the copper pads, and solder two wires to the
   `+12V` and `GND` (or `−`) pads at one end. Mark the + wire (red, or a knot).
2. **Barrel jack polarity, without a multimeter:**
   - Read the + / − markings on the jack, and the polarity symbol on the adapter's label
     (almost always centre-positive).
   - Then check with the strip: connect the strip's wires straight to the jack (no module), and
     plug in the adapter for a second. If the strip lights, the jack's + / − are the way round
     you have them; mark them. If it stays dark, swap the wires and try again. A reversed strip
     just stays dark and isn't harmed.
3. **First power-up:** wire the strip through the module as in the diagram, with the D1 mini
   not wired yet, and connect the 12 V adapter. The strip must stay off. If it lights, unplug
   and recheck the wiring.
4. **Manual on test:** put the D1 mini's G wire into the VIN− screw, plug the D1 mini into USB, and briefly touch
   a wire from the D1 mini's **3V3** pin to TRIG/PWM. The strip and the module's LED turn on.
   If they stay on briefly after you let go, the input is just floating. That stops once D5
   drives it.
5. Wire D5 → TRIG/PWM. Tap the mic and watch the strip follow.
6. Tune brightness in the firmware (PWM value), and check the module and strip stay cool after
   10 minutes on.

### 6. Mount and clean up (milestone 4)

- Mount the strip at the desk; keep the module and D1 mini in a small box or heat-shrink so
  nothing shorts.
- Remove the Wave Link page and bridge; write the README for setting up the other Mac.

## Future option: Wi-Fi

If the light ever needs to sit away from the Mac, the D1 mini can receive the same state over
Wi-Fi instead: UDP broadcast from the agent, Wi-Fi credentials entered on a setup hotspot
(WiFiManager), OTA updates, and power from any USB charger. The main risk is macOS's Local
Network privacy (macOS 15+), which may silently block a launchd-run node from sending to the LAN.
Test that first before going this way.
