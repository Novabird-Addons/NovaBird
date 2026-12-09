"use strict";
// Kopplung mit dem NovaBird Helper – gemeinsam für den Reiter „Helper & Teilen“ (options/helper.js) und den
// Einrichtungs-Assistenten (setup/setup.js). Ohne Oberfläche: die Seiten zeigen Zahl, Knöpfe und Meldungen selbst.
// Ablauf (Protokoll: novabird-helper/Pairing.cs): Helper im Kopplungsmodus per UDP-Multicast suchen (Experiment), Schlüsseltausch
// ECDH P-256 mit Festlegung (erst die Prüfsumme des eigenen Schlüssels, dann der Schlüssel), Vergleichszahl zeigen, auf „Zulassen“
// am Helper und „Zahl stimmt“ hier warten, Kopplungscode entschlüsselt übernehmen. Erst danach wird etwas erlaubt oder gespeichert.
// Eingebettet im Hub fehlen der Seite die Experimente: dann über den Hintergrund (background.js „nb:experiment“).
const nbPairing = (() => {
  const b64 = u8 => btoa(String.fromCharCode(...u8));
  const ub64 = str => Uint8Array.from(atob(str), ch => ch.charCodeAt(0));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const exp = (name, ...args) =>
    messenger.settingsRedesign?.[name] ? messenger.settingsRedesign[name](...args) : messenger.runtime.sendMessage({ type: "nb:experiment", name, args });
  const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|localhost)$/;

  const urlOf = h => `http://${String(h.address).includes(":") ? `[${h.address}]` : h.address}:${h.port}`;

  // Helper im Kopplungsmodus: [{name, address, port, version, url}]. Nur Tests: storage.local „pairTestHelpers“ ersetzt die Suche im
  // Netz (der Test-Helper läuft ohne UDP-Suche auf dieser Maschine) – nur Adressen dieses PCs.
  async function discover(waitMs = 1500) {
    const { pairTestHelpers } = await messenger.storage.local.get({ pairTestHelpers: null });
    const found = Array.isArray(pairTestHelpers)
      ? pairTestHelpers.filter(h => LOOPBACK.test(String(h?.address)))
      : await exp("discoverHelpers", { waitMs }).catch(() => []);
    return (found || []).map(h => ({ ...h, url: urlOf(h) }));
  }

  // Koppeln. opts: {label, onSas(zahl), onAllowed(), confirmed() → bool, cancelled() → bool}.
  // Ergebnis: {code} oder {error: "off" | "old" | "denied" | "expired" | "cancel"}; Netz- und andere Fehler werfen.
  async function pair(url, opts = {}) {
    const subtle = crypto.subtle;
    const cancelled = () => Boolean(opts.cancelled?.());
    const post = async body => {
      const r = await fetch(url + "/nbhelper/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
    // Verfahren 2: erst nur die Prüfsumme des eigenen Schlüssels schicken (Festlegung), dann den Schlüssel selbst. So kann ein
    // Dritter in der Mitte seinen Schlüssel nicht so wählen, dass beide Seiten dieselbe Zahl zeigen.
    const commit = b64(new Uint8Array(await subtle.digest("SHA-256", pub)));
    const st = await post({ op: "start", v: 2, commit, label: String(opts.label || "") });
    if (st.status === 403) return { error: "off" };
    if (st.status === 400 && ["pub", "update", "op"].includes(st.json.error)) return { error: "old" }; // Helper vor 0.5.2
    if (st.status !== 200 || !st.json.req || !st.json.pub) throw new Error(st.json.error || String(st.status));
    if (cancelled()) return { error: "cancel" };
    const rv = await post({ op: "reveal", req: st.json.req, pub: b64(pub) });
    if (rv.status !== 200) throw new Error(rv.json.error || rv.json.state || String(rv.status));
    const peer = await subtle.importKey("raw", ub64(st.json.pub), { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = await subtle.deriveBits({ name: "ECDH", public: peer }, kp.privateKey, 256);
    const hk = await subtle.importKey("raw", shared, "HKDF", false, ["deriveBits", "deriveKey"]);
    const info = name => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: new TextEncoder().encode(`${name}|${st.json.pub}|${b64(pub)}`) });
    const sb = new Uint8Array(await subtle.deriveBits(info("nbh-pair-sas"), hk, 32));
    const sas = String((((sb[0] << 24) >>> 0) + (sb[1] << 16) + (sb[2] << 8) + sb[3]) % 1_000_000).padStart(6, "0");
    const key = await subtle.deriveKey(info("nbh-pair-key"), hk, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    opts.onSas?.(`${sas.slice(0, 3)} ${sas.slice(3)}`);
    // höchstens 5 Minuten warten (so lange läuft der Kopplungsmodus)
    for (let i = 0; i < 200; i++) {
      await sleep(1500);
      if (cancelled()) return { error: "cancel" };
      const p = await post({ op: "poll", req: st.json.req });
      const state = p.json.state;
      if (state === "pending" || state === "committed") continue;
      if (state === "denied") return { error: "denied" };
      if (state !== "ok") return { error: "expired" };
      const plain = await subtle.decrypt({ name: "AES-GCM", iv: ub64(p.json.n), additionalData: new TextEncoder().encode("nbh-pair|" + st.json.req) }, key, ub64(p.json.d));
      const got = JSON.parse(new TextDecoder().decode(plain));
      // erst nach „Zahl stimmt“ hier verbinden: sonst könnte sich ein falscher Helper im Netz selbst „zulassen“
      if (!opts.confirmed?.()) {
        opts.onAllowed?.();
        while (!opts.confirmed?.()) {
          if (cancelled()) return { error: "cancel" };
          await sleep(300);
        }
      }
      return { code: String(got.code || "") };
    }
    return { error: "expired" };
  }

  // Nach bestätigter Kopplung übernehmen: Zugriff auf genau diesen Helper erteilen (Extension und NovaBird-Search; den Dialog dafür
  // kann die eingebettete Seite nicht zeigen), Verbindung speichern, und was schon über einen Helper lief (KI, Suche) umstellen.
  async function adopt(url, code, label = "") {
    await exp("grantHelperOrigin", url).catch(() => {});
    const conn = { url, code, label };
    await messenger.storage.local.set({ helperConn: conn });
    const c = await messenger.storage.local.get({ aiType: "" });
    if (c.aiType === "nbhelper") await messenger.storage.local.set({ aiUrl: url, aiKey: code });
    const st = await messenger.runtime.sendMessage("novabird-db@novabird", { type: "helper:searchState" }).catch(() => null);
    if (st?.use) await messenger.runtime.sendMessage("novabird-db@novabird", { type: "helper:useForSearch", use: true, url, code, label }).catch(() => {});
    return conn;
  }

  return { discover, pair, adopt, exp, urlOf };
})();
