// Einrichtungs-Assistent RC4: Schritt „Aussehen“ (Wahl wirkt sofort) und KI über „Eigener Server“ – gegen einen Schein-Ollama
// (tools/tbtest/fakeollama.py, Port in NBFAKE), nie gegen ein echtes Ollama. Für tools/tbtest/run.py mit der Extension.
const done = arguments[arguments.length - 1];
const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
const out = { app: Services.appinfo.version, checks: {} };
const check = (name, ok, info) => (out.checks[name] = { ok: Boolean(ok), info });
setTimeout(() => done({ ...out, pass: false, error: "Zeitlimit" }), 240_000);
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(3000);
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  const tabmail = win.document.getElementById("tabmail");
  const pol = WebExtensionPolicy.getByID("novabird-extension@novabird");
  const open = async (step) => {
    const tab = tabmail.openTab("contentTab", { url: pol.getURL(`setup/setup.html?step=${step}`) });
    let doc = null;
    for (let i = 0; i < 40; i++) {
      await sleep(400);
      doc = tab.browser?.contentDocument;
      if (doc?.querySelector("#view h2")) break;
    }
    return { tab, doc, win: tab.browser.contentWindow.wrappedJSObject };
  };
  const storage = async (w, keys) => JSON.parse(JSON.stringify(await w.messenger.storage.local.get(Cu.cloneInto(keys, w))));
  const picks = (doc) => [...doc.querySelectorAll(".pick")];
  const byText = (doc, re) => picks(doc).find((b) => re.test(b.textContent));
  // 1) Aussehen
  let p = await open("look");
  check("Aussehen: vier Stile, Designs, Skizzen", picks(p.doc).length >= 8 && p.doc.querySelectorAll(".pick svg").length >= 4, picks(p.doc).map((b) => b.querySelector("b")?.textContent).join(" | "));
  byText(p.doc, /^Sanft|^Soft/).click();
  await sleep(800);
  let st = await storage(p.win, { listStyle: "" });
  check("Aussehen: Stil „Sanft“ gespeichert", st.listStyle === "soft", st);
  check("Aussehen: Dichte-Karten erscheinen", picks(p.doc).some((b) => /Luftig|Airy/.test(b.textContent)), picks(p.doc).length);
  byText(p.doc, /^Cobalt/).click();
  await sleep(800);
  st = await storage(p.win, { uiTheme: "" });
  check("Aussehen: Design „Cobalt“ gespeichert", st.uiTheme === "cobalt", st);
  tabmail.closeTab(p.tab);
  // 2) KI über eigenen Server
  p = await open("ai");
  check("KI: vier Wege", p.doc.querySelectorAll(".picks.wide .pick").length === 4, p.doc.querySelector(".picks.wide")?.textContent);
  byText(p.doc, /^Eigener Server|^Own server/).click();
  await sleep(600);
  const form = p.doc.querySelector(".form");
  check("KI: Formular eigener Server", Boolean(form), p.doc.querySelector("#view")?.textContent?.slice(0, 200));
  const url = form.querySelectorAll("input")[0];
  url.value = `http://127.0.0.1:${Services.env.get("NBFAKE")}`;
  url.dispatchEvent(new p.doc.defaultView.Event("input", { bubbles: true }));
  const btns = () => [...p.doc.querySelectorAll("#view button")];
  btns().find((b) => /Modelle laden|Load models/.test(b.textContent)).click();
  await sleep(1500);
  const opts = [...p.doc.querySelectorAll("#ownModels option")].map((o) => o.value);
  check("KI: Modelle geladen", opts.includes("testmodell:1b") && opts.includes("zweites:7b"), opts);
  const model = p.doc.querySelector(".form input[list]");
  model.value = "zweites:7b";
  model.dispatchEvent(new p.doc.defaultView.Event("input", { bubbles: true }));
  btns().find((b) => /^Übernehmen$|^Use it$/.test(b.textContent)).click();
  await sleep(2000);
  st = await storage(p.win, { aiEnabled: false, aiType: "", aiUrl: "", aiModel: "" });
  check("KI: eingerichtet und eingeschaltet", st.aiEnabled === true && st.aiType === "ollama" && st.aiModel === "zweites:7b" && /127\.0\.0\.1/.test(st.aiUrl), st);
  check("KI: Bestätigung und Funktionen", /zweites:7b/.test(p.doc.querySelector(".note.ok")?.textContent || "") && p.doc.querySelectorAll(".checks input").length >= 8, p.doc.querySelector(".note.ok")?.textContent);
  // falsches Modell → Fehlermeldung, nichts überschrieben
  btns().find((b) => /Anderen Weg|another way/.test(b.textContent)).click();
  await sleep(500);
  const m2 = p.doc.querySelector(".form input[list]");
  m2.value = "gibtsnicht:1b";
  m2.dispatchEvent(new p.doc.defaultView.Event("input", { bubbles: true }));
  btns().find((b) => /^Übernehmen$|^Use it$/.test(b.textContent)).click();
  await sleep(1500);
  st = await storage(p.win, { aiModel: "" });
  check("KI: unbekanntes Modell wird abgelehnt", st.aiModel === "zweites:7b" && /gibt es dort nicht|does not exist/.test(p.doc.querySelector(".note.warn")?.textContent || ""), p.doc.querySelector(".note.warn")?.textContent);
  // Ohne KI
  byText(p.doc, /^Ohne KI|^Without AI/).click();
  await sleep(500);
  st = await storage(p.win, { setup: {} });
  check("KI: „Ohne KI“ gemerkt", st.setup?.answers?.ai === "no", st.setup?.answers);
  out.pass = Object.values(out.checks).every((c) => c.ok);
  done(out);
})().catch((e) => done({ ...out, pass: false, error: String(e), stack: e.stack }));
