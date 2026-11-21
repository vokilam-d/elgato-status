// Serves index.html/script.js and bridges /ws to Wave Link 3.
// Wave Link rejects WebSocket handshakes unless Origin is "streamdeck://",
// and browsers can't set Origin, so this proxy sets it.
const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const HTTP_PORT = 3000;
const WAVELINK_URL = process.env.WAVELINK_URL || "ws://127.0.0.1:1884";

const files = { "/": "index.html", "/index.html": "index.html", "/script.js": "script.js" };
const types = { ".html": "text/html", ".js": "text/javascript" };

const server = http.createServer((req, res) => {
  const name = files[req.url.split("?")[0]];
  if (!name) { res.writeHead(404).end("not found"); return; }
  res.writeHead(200, { "Content-Type": types[path.extname(name)] });
  fs.createReadStream(path.join(__dirname, name)).pipe(res);
});

const wss = new WebSocket.Server({ server, path: "/ws" });
wss.on("connection", (client) => {
  const upstream = new WebSocket(WAVELINK_URL, { origin: "streamdeck://" });
  const pending = [];

  upstream.on("open", () => pending.splice(0).forEach((m) => upstream.send(m)));
  upstream.on("message", (data, isBinary) => client.send(data, { binary: isBinary }));
  upstream.on("close", () => client.close());
  upstream.on("error", (e) => {
    console.error("upstream error:", e.message);
    client.close(1011, e.message.slice(0, 100));
  });

  client.on("message", (data, isBinary) => {
    if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary: isBinary });
    else pending.push(data);
  });
  client.on("close", () => upstream.close());
});

server.listen(HTTP_PORT, "127.0.0.1", () =>
  console.log(`Open http://localhost:${HTTP_PORT}  (bridging to ${WAVELINK_URL})`)
);
