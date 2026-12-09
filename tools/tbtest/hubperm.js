// Eingebettete Seiten in Einstellungen → NovaBird haben kein permissions.request: Zugriff auf eine selbst eingetragene Adresse
// läuft dann über den Hintergrund mit Rückfrage (Experiment requestOrigin). Prüft: Assistent → KI → „Eigener Server“ mit einer
// Adresse im Netz (Dialog ablehnen → nichts erteilt, Meldung; zulassen → erteilt) und den Weg für NovaBird-Search (Adresse und
// webRequest nur für Search). Adressen 192.0.2.x (TEST-NET, nie erreichbar).
// Ein Dialog beendet ein Marionette-Skript (WebDriver: Ergebnis null) – darum viermal hintereinander aufrufen, jeder Aufruf macht
// den nächsten Abschnitt (Zustand im Objekt NBHP am Hauptfenster):
// run.py --ignore-prompts --js hubperm.js --js hubperm.js --js hubperm.js --js hubperm.js … (Extension und Search)
const done = arguments[arguments.length - 1];
const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
// Zustand am Hauptfenster: jedes Marionette-Skript bekommt eine frische Umgebung
const S = (Services.wm.getMostRecentWindow("mail:3pane").NBHP ||= { phase: 0, out: { app: Services.appinfo.version, checks: {} }, answer: null, dialogs: 0, dialogText: "" });
S.phase++;
const out = S.out;
const check = (name, ok, info) => (out.checks[name] = { ok: Boolean(ok), info });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const origins = async (id) => (await ExtensionPermissions.get(id)).origins;
const perms = async (id) => (await ExtensionPermissions.get(id)).permissions;
setTimeout(() => done({ ...out, pass: false, error: "Zeitlimit in Abschnitt " + S.phase }), 90_000);

(async () => {
  if (S.phase === 1) {
    S.onDialog = (subject) => {
      setTimeout(() => {
        const d = subject.document?.querySelector("dialog");
        if (!d) return;
        S.dialogs++;
        S.dialogText = subject.document.getElementById("infoBody")?.textContent || "";
        if (S.answer) d.acceptDialog();
        else d.cancelDialog();
      }, 300);
    };
    Services.obs.addObserver(S.onDialog, "common-dialog-loaded");
    await sleep(3000);
    const win = Services.wm.getMostRecentWindow("mail:3pane");
    S.tabmail = win.document.getElementById("tabmail");
    win.openPreferencesTab("paneNovaBird");
    for (let i = 0; i < 40 && !S.hub; i++) {
      await sleep(500);
      S.hub = S.tabmail.tabInfo.find((t) => t.browser?.contentDocument?.getElementById("nbxHub"))?.browser.contentDocument.getElementById("nbxHub");
    }
    S.openGroup = async (re, ready) => {
      [...S.hub.querySelectorAll(".nbx-hub-tabs button")].find((b) => re.test(b.textContent.trim())).click();
      for (let i = 0; i < 40; i++) {
        await sleep(400);
        const br = [...S.hub.querySelectorAll(".nbx-hub-box:not([hidden]) browser")].find((b) => b.contentWindow?.wrappedJSObject?.messenger && ready(b));
        if (br) return br;
      }
      return null;
    };
    // 1) Assistent (Start) → KI → Eigener Server
    const br = await S.openGroup(/^Start/, (b) => b.contentDocument?.querySelector("#view"));
    const w = br.contentWindow.wrappedJSObject;
    const doc = (S.doc = br.contentDocument);
    check("Eingebettet: kein permissions.request", typeof w.messenger.permissions?.request !== "function", typeof w.messenger.permissions);
    await w.messenger.storage.local.set(Cu.cloneInto({ setupGoto: { step: "ai", at: Date.now() } }, w));
    for (let i = 0; i < 20 && !doc.querySelector("#view .picks.wide"); i++) await sleep(300);
    await sleep(2500); // spät antwortende Teile (Suche, Ollama) zeichnen die Seite einmal neu
    [...doc.querySelectorAll("#view .pick")].find((b) => /^Eigener Server|^Own server/.test(b.textContent)).click();
    for (let i = 0; i < 20 && !doc.querySelector(".form input"); i++) await sleep(250);
    check("KI-Schritt: Formular eigener Server", Boolean(doc.querySelector(".form input")), doc.querySelector("#view")?.textContent?.slice(0, 300));
    S.try = (v) => {
      const url = S.doc.querySelector(".form input");
      url.value = v;
      url.dispatchEvent(new S.doc.defaultView.Event("input", { bubbles: true }));
      [...S.doc.querySelectorAll("#view button")].find((b) => /Modelle laden|Load models/.test(b.textContent)).click();
    };
    S.answer = false;
    S.try("http://192.0.2.10:11434");
    await sleep(5000); // kommt der Dialog, endet das Skript hier (null) – der Beobachter lehnt ab
    done(null);
    return;
  }
  if (S.phase === 2) {
    await sleep(2000);
    check("Ablehnen: Dialog kam", S.dialogs === 1 && /192\.0\.2\.10/.test(S.dialogText), { dialogs: S.dialogs, text: S.dialogText });
    check("Ablehnen: nichts erteilt, Meldung", !(await origins("novabird-extension@novabird")).includes("http://192.0.2.10/*") && /nicht erlaubt|did not allow/.test(S.doc.querySelector("#view .note.warn")?.textContent || ""), S.doc.querySelector("#view .note.warn")?.textContent);
    S.answer = true;
    S.try("http://192.0.2.11:11434");
    await sleep(5000);
    done(null);
    return;
  }
  if (S.phase === 3) {
    await sleep(2000);
    const ext = await origins("novabird-extension@novabird");
    check("Zulassen: Extension darf die Adresse", S.dialogs === 2 && ext.includes("http://192.0.2.11/*"), { dialogs: S.dialogs, ext });
    check("Zulassen: Search bekommt sie nicht mit", !(await origins("novabird-db@novabird")).includes("http://192.0.2.11/*"), "");
    // 2) NovaBird-Search (eingebettet) über die Extension: Adresse und webRequest nur für Search, nichts Fremdes
    const sbr = await S.openGroup(/^Suche|^Search/, () => true);
    S.sw = sbr.contentWindow.wrappedJSObject;
    S.ask = (url, p) => S.sw.messenger.runtime.sendMessage("novabird-extension@novabird", Cu.cloneInto({ type: "nb:requestOrigin", url, permissions: p }, S.sw));
    S.ask("http://192.0.2.12/*", ["webRequest", "webRequestBlocking", "tabs"]).then((r) => (S.r1 = r), (e) => (S.r1 = "Fehler: " + e.message));
    await sleep(5000);
    done(null);
    return;
  }
  if (S.phase > 4) {
    done(S.final || { ...out, pass: false, error: "Abschnitt 4 kam nicht zum Ende" });
    return;
  }
  await sleep(1500);
  const db = { origins: await origins("novabird-db@novabird"), perms: await perms("novabird-db@novabird") };
  check("Search: Rückfrage, Adresse und webRequest erteilt", S.r1 === true && S.dialogs === 3 && db.origins.includes("http://192.0.2.12/*") && db.perms.includes("webRequest") && db.perms.includes("webRequestBlocking"), { r: S.r1, dialogs: S.dialogs, db });
  check("Search: keine Berechtigung außerhalb der optionalen", !db.perms.includes("tabs"), db.perms);
  check("Search: Extension bekommt die Adresse nicht", !(await origins("novabird-extension@novabird")).includes("http://192.0.2.12/*"), "");
  // schon erteilt: keine zweite Rückfrage
  const r2 = await S.ask("http://192.0.2.12/*", ["webRequest", "webRequestBlocking"]);
  await sleep(300);
  check("Schon erteilt: ohne Dialog", r2 === true && S.dialogs === 3, { r2, dialogs: S.dialogs });
  Services.obs.removeObserver(S.onDialog, "common-dialog-loaded");
  out.pass = Object.values(out.checks).every((c) => c.ok);
  S.final = out;
  done(out);
})().catch((e) => done({ ...out, pass: false, error: String(e), stack: e.stack }));
