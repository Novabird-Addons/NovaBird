// Test-Helper für setuppair.js: startet den Helper nur auf Loopback (eigener Datenordner, eigene Ports, ohne UDP-Suche, ohne
// Modell), schaltet den Kopplungsmodus ein und lässt die erste Anfrage nach 3 s zu. Schreibt {port, code, sas, label} in <statusdatei>.
// node pairhelper.mjs <helper.exe> <datenordner> <netport> <webport> <statusdatei> <sekunden>
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
const [exe, dir, netPort, webPort, statusFile, secs] = process.argv.slice(2);
const child = spawn(exe, ["--server-console", "--loopback"], {
  env: { ...process.env, NOVABIRD_HELPER_DIR: dir, NOVABIRD_NET_PORT: netPort, NOVABIRD_WEB_PORT: webPort, NOVABIRD_DISCOVERY_PORT: "-1", NOVABIRD_TEST_NOMODEL: "1" },
});
child.stderr.on("data", () => {});
const queue = [];
createInterface({ input: child.stdout }).on("line", l => { const w = queue.shift(); w && w(JSON.parse(l)); });
const next = () => new Promise(r => queue.push(r));
const cmd = async c => { const p = next(); child.stdin.write(c + "\n"); return p; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const start = await next();
const status = { port: start.port, code: start.code, sas: null, label: null, allowed: false };
const write = () => fs.writeFileSync(statusFile, JSON.stringify(status));
write();
await cmd("pair-start");
console.log("Kopplungsmodus an, Port", start.port);
const end = Date.now() + Number(secs) * 1000;
while (Date.now() < end && !status.allowed) {
  await sleep(500);
  const list = await cmd("pair-list");
  const r = (list.requests || []).find(x => x.sas);
  if (!r) continue;
  status.sas = r.sas;
  status.label = r.label;
  write();
  await sleep(3000); // erst Zahl zeigen lassen, dann zulassen (der Assistent muss danach noch „Zahl stimmt“ verlangen)
  await cmd(`pair-allow ${r.req}`);
  status.allowed = true;
  write();
  console.log("zugelassen", r.sas);
}
await sleep(Math.max(0, end - Date.now()));
child.stdin.end();
await new Promise(r => child.once("exit", r));
console.log("beendet");
