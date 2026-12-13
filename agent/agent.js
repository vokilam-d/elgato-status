// Mic light agent: reads the Wave:3 hardware mute from CoreAudio and sends "L" (live) or "M"
// (muted) to the D1 mini over USB serial, on every change and as a heartbeat. See PLAN.md.

const path = require('path');
const { SerialPort } = require('serialport');
const coreaudio = require('./coreaudio');
const config = require(path.join(__dirname, 'config.json'));

const GREETING = 'MICLIGHT 1';
const BOOT_WAIT_MS = 1500; // opening the port resets the board; wait for it to boot
const HELLO_TRIES = 4;
const HELLO_INTERVAL_MS = 700;

const log = (...args) => console.log(new Date().toISOString(), ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Mic --------------------------------------------------------------------------------

let device = null; // { id, name }
let lastLookupAt = 0;
let live = false;
let micStatus = 'unknown'; // for logging: 'live' | 'muted' | 'missing'

function pollMic() {
  const now = Date.now();
  if (!device && now - lastLookupAt >= config.deviceLookupMs) {
    lastLookupAt = now;
    device = coreaudio.findInputDevice(config.micNamePrefix);
    if (device) log(`mic found: "${device.name}" (CoreAudio id ${device.id})`);
  }

  let muted = null;
  if (device) {
    muted = coreaudio.readInputMute(device.id);
    if (muted === null) {
      log(`mic read failed (id ${device.id}); looking it up again`);
      device = null;
      lastLookupAt = 0;
    }
  }

  const status = muted === null ? 'missing' : muted ? 'muted' : 'live';
  if (status !== micStatus) {
    log(`mic ${status}`);
    micStatus = status;
  }
  const nowLive = status === 'live';
  if (nowLive !== live) {
    live = nowLive;
    sendState();
  }
}

// ---- Serial -----------------------------------------------------------------------------

let port = null; // open, confirmed SerialPort
let connecting = false;

function sendState() {
  if (!port) return;
  port.write(live ? 'L\n' : 'M\n', (err) => err && log(`serial write failed: ${err.message}`));
}

async function candidatePorts() {
  const re = new RegExp(config.portPattern);
  const ports = await SerialPort.list();
  // macOS lists /dev/tty.*; use the /dev/cu.* twin, which opens without waiting for carrier.
  return ports.map((p) => p.path.replace('/dev/tty.', '/dev/cu.')).filter((p) => re.test(p));
}

function open(pathName) {
  return new Promise((resolve, reject) => {
    const p = new SerialPort({ path: pathName, baudRate: config.baudRate, autoOpen: false });
    p.open((err) => (err ? reject(err) : resolve(p)));
  });
}

async function handshake(p) {
  let text = '';
  const onData = (chunk) => {
    text = (text + chunk.toString('latin1')).slice(-256);
  };
  p.on('data', onData);
  try {
    await sleep(BOOT_WAIT_MS);
    for (let i = 0; i < HELLO_TRIES; i++) {
      if (text.includes(GREETING)) return true;
      p.write('?\n');
      await sleep(HELLO_INTERVAL_MS);
    }
    return text.includes(GREETING);
  } finally {
    p.off('data', onData);
  }
}

async function connect() {
  if (port || connecting) return;
  connecting = true;
  try {
    for (const pathName of await candidatePorts()) {
      let p;
      try {
        p = await open(pathName);
      } catch (err) {
        log(`can't open ${pathName}: ${err.message}`);
        continue;
      }
      if (await handshake(p)) {
        log(`light connected on ${pathName}`);
        p.on('close', () => {
          log('light disconnected');
          port = null;
        });
        p.on('error', (err) => log(`serial error: ${err.message}`));
        port = p;
        sendState();
        return;
      }
      log(`no ${GREETING} reply on ${pathName}; skipping it`);
      p.close(() => {});
    }
  } catch (err) {
    log(`port scan failed: ${err.message}`);
  } finally {
    connecting = false;
  }
}

// ---- Main -------------------------------------------------------------------------------

log(`mic-light agent starting (node ${process.version}, pid ${process.pid})`);
setInterval(pollMic, config.pollMs);
setInterval(sendState, config.heartbeatMs);
setInterval(connect, config.portRetryMs);
pollMic();
connect();

// On stop (launchctl bootout, Ctrl-C): turn the light off now instead of waiting for the timeout.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    log(`${sig}: stopping`);
    if (!port) process.exit(0);
    port.write('M\n', () => port.drain(() => port.close(() => process.exit(0))));
    setTimeout(() => process.exit(0), 500);
  });
}
