// Tiny static server for sim/, this computer only. Usage: node scripts/serve.mjs [port]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".glb": "model/gltf-binary" };

export function serve(port = 0) {
  const server = http.createServer((req, res) => {
    let file;
    try { file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname)); } catch { res.writeHead(400).end(); return; }
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (file.endsWith(path.sep)) file += "index.html";
    const stream = fs.createReadStream(file);
    stream.once("open", () => { res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" }); stream.pipe(res); });
    stream.once("error", () => { if (!res.headersSent) res.writeHead(404); res.end(); });
  });
  return new Promise((ok, fail) => server.once("error", fail).listen(port, "127.0.0.1", () => ok(server)));
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const s = await serve(Number(process.argv[2] ?? process.env.PORT ?? 5180));
  console.log(`Simulator: http://localhost:${s.address().port}`);
}
