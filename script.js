// Browsers can't set the Origin header Wave Link requires, so we connect to
// the local bridge (server.js), which forwards to Wave Link (ws://127.0.0.1:1884).
const WS_URL = `ws://${location.host}/ws`;
const RECONNECT_MS = 3000;

const logEl = document.getElementById("log");
const statusEl = document.getElementById("status");
const micEl = document.getElementById("mic");
document.getElementById("clear").onclick = () => (logEl.textContent = "");

function setStatus(text, cls) {
  statusEl.textContent = text;
  statusEl.className = cls || "";
}

function render(text, { system = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "msg" + (system ? " sys" : "");

  const time = document.createElement("time");
  time.textContent = new Date().toLocaleTimeString();

  const pre = document.createElement("pre");
  let out = text;
  try { out = JSON.stringify(JSON.parse(text), null, 2); } catch {}
  pre.textContent = out;

  wrap.append(time, pre);
  logEl.prepend(wrap); // newest first
}

// Big MUTED / LIVE indicator. muted: true | false | null (unknown)
function setMic(muted) {
  micEl.className = muted === null ? "" : muted ? "muted" : "live";
  micEl.textContent = muted === null ? "—" : muted ? "MUTED" : "LIVE";
}

function connect() {
  setStatus("connecting…");
  const ws = new WebSocket(WS_URL);
  let nextId = 1;
  const inputDeviceRequests = new Set(); // ids of pending getInputDevices calls

  const call = (method) => {
    const id = nextId++;
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, method }));
    return id;
  };
  // Mic mute state: result.inputDevices[].inputs[].isMuted
  const requestInputDevices = () => inputDeviceRequests.add(call("getInputDevices"));

  ws.onopen = () => {
    setStatus("connected", "open");
    render(`Connected to ${WS_URL}`, { system: true });
    call("getApplicationInfo");
    requestInputDevices();
  };
  ws.onmessage = (e) => {
    if (typeof e.data !== "string") return render("[binary message]");
    let data = e.data;
    try {
      const msg = JSON.parse(data);
      if (inputDeviceRequests.delete(msg.id) && msg.result?.inputDevices) {
        // Keep only the Elgato Wave:3 mic
        const waveDevices = msg.result.inputDevices.filter((d) => d.id?.startsWith("Wave:3"));
        msg.result.inputDevices = waveDevices;
        data = JSON.stringify(msg);
        const mic = waveDevices[0]?.inputs?.find((i) => typeof i.isMuted === "boolean");
        setMic(mic ? mic.isMuted : null);
      } else if (msg.method === "inputDeviceChanged" && msg.params?.id?.startsWith("Wave:3")) {
        // Pushed on mute toggle:
        // {"method":"inputDeviceChanged","params":{"id":"Wave:3 …","inputs":[{"id":"mic1","isMuted":true}]}}
        const mic = msg.params.inputs?.find((i) => typeof i.isMuted === "boolean");
        if (mic) setMic(mic.isMuted);
      }
    } catch {}
    render(data);
  };
  ws.onerror = () => render("WebSocket error", { system: true });
  ws.onclose = () => {
    setMic(null);
    setStatus("disconnected", "closed");
    render(`Disconnected, retrying in ${RECONNECT_MS / 1000}s`, { system: true });
    setTimeout(connect, RECONNECT_MS);
  };
}

connect();
