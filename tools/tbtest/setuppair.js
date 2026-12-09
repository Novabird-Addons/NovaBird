// Einrichtungs-Assistent: Bedeutungssuche → „NovaBird Helper“ → Anleitung → Koppeln, ganz im Assistenten – gegen einen Test-Helper
// auf Loopback (tools/tbtest/pairhelper.mjs; Port und Statusdatei in NBPAIRPORT/NBPAIRFILE), nie gegen einen echten Helper.
// Für tools/tbtest/run.py mit Extension und NovaBird-Search. NBEMBED=1: im Hub (Einstellungen → NovaBird → Start) statt als
// eigener Reiter – dort fehlen der Seite Experiment und permissions, alles läuft über den Hintergrund.
const done = arguments[arguments.length - 1];
const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
const out = { app: Services.appinfo.version, checks: {} };
const check = (name, ok, info) => (out.checks[name] = { ok: Boolean(ok), info });
setTimeout(() => done({ ...out, pass: false, error: "Zeitlimit" }), 200_000);
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(3000);
  const port = Number(Services.env.get("NBPAIRPORT"));
  const statusFile = PathUtils.normalize(Services.appinfo.OS === "WINNT" ? Services.env.get("NBPAIRFILE").replaceAll("/", "\\") : Services.env.get("NBPAIRFILE"));
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  const tabmail = win.document.getElementById("tabmail");
  const pol = WebExtensionPolicy.getByID("novabird-extension@novabird");
  const embed = Services.env.get("NBEMBED") === "1";
  out.embedded = embed;
  let hubBrowser = null;
  // Schritt öffnen: eigener Reiter (setup.html?step=…) oder im Hub über setupGoto; ready(doc) sagt, wann er gezeichnet ist
  const openStep = async (step, ready) => {
    let br = null;
    let tab = null;
    if (embed) {
      if (!hubBrowser) {
        win.openPreferencesTab("paneNovaBird");
        let hub = null;
        for (let i = 0; i < 40 && !hub; i++) {
          await sleep(500);
          hub = tabmail.tabInfo.find((t) => t.browser?.contentDocument?.getElementById("nbxHub"))?.browser.contentDocument.getElementById("nbxHub");
        }
        [...hub.querySelectorAll(".nbx-hub-tabs button")].find((b) => /^Start/.test(b.textContent.trim())).click();
        for (let i = 0; i < 40 && !hubBrowser; i++) {
          await sleep(400);
          hubBrowser = [...hub.querySelectorAll(".nbx-hub-box:not([hidden]) browser")].find((b) => b.contentWindow?.wrappedJSObject?.messenger && b.contentDocument?.querySelector("#view"));
        }
        await sleep(2500);
      }
      br = hubBrowser;
      const hw = br.contentWindow.wrappedJSObject;
      await hw.messenger.storage.local.set(Cu.cloneInto({ setupGoto: { step, at: Date.now() } }, hw));
    } else {
      tab = tabmail.openTab("contentTab", { url: pol.getURL(`setup/setup.html?step=${step}`) });
    }
    let d = null;
    for (let i = 0; i < 40; i++) {
      await sleep(400);
      d = (br || tab.browser)?.contentDocument;
      if (d && ready(d)) break;
    }
    return { doc: d, w: (br || tab.browser).contentWindow.wrappedJSObject, close: () => tab && tabmail.closeTab(tab) };
  };
  const first = await openStep("search", (d) => d.querySelector("#view .picks"));
  const doc = first.doc;
  const w = first.w;
  check("Eingebettet wie verlangt", !embed || typeof w.messenger.settingsRedesign === "undefined", typeof w.messenger.settingsRedesign);
  const storage = async (keys) => JSON.parse(JSON.stringify(await w.messenger.storage.local.get(Cu.cloneInto(keys, w))));
  await w.messenger.storage.local.set(Cu.cloneInto({ pairTestHelpers: [{ name: "Test-Helper", address: "127.0.0.1", port, version: "0.5.7" }] }, w));
  const view = () => doc.querySelector("#view");
  const buttons = () => [...view().querySelectorAll("button")];
  const button = (re) => buttons().find((b) => re.test(b.textContent));
  const waitFor = async (fn, ms = 15000) => {
    for (let t = 0; t < ms; t += 250) {
      const v = fn();
      if (v) return v;
      await sleep(250);
    }
    return null;
  };

  // 1) Wo rechnen: drei Wege, Helper empfohlen
  const picks = [...view().querySelectorAll(".picks.wide .pick")];
  check("Suche: drei Wege", picks.length === 3, picks.map((p) => p.textContent).join(" | "));
  check("Suche: Helper empfohlen", /empfohlen|recommended/.test(picks[0]?.textContent || ""), picks[0]?.textContent);
  picks[0].click();
  const ask = await waitFor(() => button(/Noch nicht|Not yet/));
  check("Helper: Frage „läuft er schon?“", Boolean(ask) && /Läuft der NovaBird Helper|Is the NovaBird Helper/.test(view().textContent), view().textContent.slice(0, 300));
  let st = await storage({ setup: null });
  check("Wahl gemerkt (Helper)", st.setup?.answers?.semanticPath === "helper", st.setup?.answers);
  // 2) Anleitung
  ask.click();
  await sleep(300);
  check("Anleitung: drei Schritte und Download", view().querySelectorAll("ol.how li").length === 3 && Boolean(button(/herunterladen|Download/)), view().querySelector("ol.how")?.textContent);
  button(/weiter zum Koppeln|continue to pairing/).click();
  await sleep(300);
  // 3) Suchen und koppeln
  button(/Helper im Netz suchen|Search the network/).click();
  const pairBtn = await waitFor(() => view().querySelector("ul.found button"));
  check("Gefunden: Test-Helper", Boolean(pairBtn) && /Test-Helper/.test(view().querySelector("ul.found")?.textContent || ""), view().querySelector("ul.found")?.textContent);
  pairBtn.click();
  const sasEl = await waitFor(() => (/^\d{3} \d{3}$/.test(doc.querySelector(".sas")?.textContent || "") ? doc.querySelector(".sas") : null));
  let helper = null;
  for (let i = 0; i < 40 && !helper?.sas; i++) {
    await sleep(250);
    helper = await IOUtils.readJSON(statusFile).catch(() => null);
  }
  check("Zahl gleich wie am Helper", sasEl && helper?.sas && sasEl.textContent.replace(" ", "") === helper.sas, { tb: sasEl?.textContent, helper: helper?.sas });
  st = await storage({ helperConn: null });
  check("Vor „Zahl stimmt“ nichts gespeichert", !st.helperConn, st.helperConn);
  // Helper lässt nach 3 s zu: dann verlangt der Assistent noch die Bestätigung
  const confirmNow = await waitFor(() => /Am Helper zugelassen|Allowed on the helper/.test(view().textContent), 20000);
  st = await storage({ helperConn: null });
  check("Zugelassen, aber ohne „Zahl stimmt“ nicht übernommen", confirmNow && !st.helperConn, st.helperConn);
  button(/Zahl stimmt|Number matches/).click();
  let saved = null;
  for (let i = 0; i < 60 && !saved?.helperConn; i++) {
    await sleep(250);
    saved = await storage({ helperConn: null });
  }
  helper = await IOUtils.readJSON(statusFile).catch(() => null);
  check("Gekoppelt: Adresse und Code der Gruppe", saved?.helperConn?.url === `http://127.0.0.1:${port}` && saved.helperConn.code === helper?.code, { saved: saved?.helperConn?.url, codeOk: saved?.helperConn?.code === helper?.code });
  // 4) danach gleich für die Suche: NovaBird-Search ist auf den Helper gestellt (der Test-Helper hat kein Modell – die Probe
  // schlägt fehl; dann bietet der Assistent „auf diesem PC“ an)
  await waitFor(() => !/Prüfe den Helper|Checking the helper/.test(view().textContent) && /Helper/.test(view().textContent), 30000);
  await sleep(1000);
  const search = JSON.parse(JSON.stringify(await w.messenger.runtime.sendMessage("novabird-db@novabird", Cu.cloneInto({ type: "setup:state" }, w))));
  check("Suche auf den Helper gestellt", search?.enabled === true && search?.netHelper === true, { enabled: search?.enabled, netHelper: search?.netHelper, phase: search?.phase });
  const txt = view().textContent;
  check("Ergebnis sichtbar (rechnet im Helper oder Fehler mit Ausweg)", /rechnet im NovaBird Helper|computes in the NovaBird Helper/.test(txt) || /Stattdessen auf diesem PC|Compute on this PC instead/.test(txt), txt.slice(0, 400));
  const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
  const perm = {};
  for (const id of ["novabird-extension@novabird", "novabird-db@novabird"]) perm[id] = (await ExtensionPermissions.get(id)).origins;
  check("Zugriff auf den Helper für beide Add-ons", Object.values(perm).every((o) => o.includes("http://127.0.0.1/*")), perm);
  // 5) Schritt „Helper“: verbunden, „Genutzt für“
  first.close();
  const s2 = await openStep("helper", (d) => /Verbunden mit|Connected to/.test(d.querySelector("#view")?.textContent || ""));
  const d2 = s2.doc;
  check("Helper-Schritt: verbunden", /Verbunden mit|Connected to/.test(d2?.querySelector("#view")?.textContent || ""), d2?.querySelector("#view")?.textContent?.slice(0, 300));
  check("Helper-Schritt: keine Kopplung mehr angeboten", !d2.querySelector(".sas") && !/Läuft der NovaBird Helper/.test(d2.querySelector("#view").textContent), "");
  // 6) Schritt „KI“: Helper vorgewählt; ohne Sprachmodell der Hinweis darauf
  s2.close();
  const s3 = await openStep("ai", (d) => d.querySelector("#view .picks"));
  const d3 = s3.doc;
  await sleep(1500);
  const v3 = d3.querySelector("#view").textContent;
  check("KI-Schritt: kein Kopplungsfeld, Helper verbunden", !/Läuft der NovaBird Helper|Is the NovaBird Helper/.test(v3), v3.slice(0, 400));
  s3.close();
  out.pass = Object.values(out.checks).every((c) => c.ok);
  done(out);
})().catch((e) => done({ ...out, pass: false, error: String(e), stack: e.stack }));
