// RC4 Suche im echten Thunderbird: Weitergeleitetes, Zitat, Nummern, Empfänger, seltene Wörter, Rückfall, Hinweise, Anhänge (PDF/Word).
// Für tools/tbtest/run.py (chrome-Kontext) mit Extension und Search, Testmails tools/tbtest/recall.mbox (Anhänge = db/tests/fixtures/attach).
const done = arguments[arguments.length - 1];
const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
const out = { app: Services.appinfo.version, checks: {} };
const check = (name, ok, info) => (out.checks[name] = { ok: Boolean(ok), info });
setTimeout(() => done({ ...out, pass: false, error: "Zeitlimit", step: out.step }), 420_000);
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(3000);
  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const inbox = MailServices.accounts.localFoldersServer.rootFolder.getChildNamed("Inbox");
  const win = Services.wm.getMostRecentWindow("mail:3pane");
  const tabmail = win.document.getElementById("tabmail");
  tabmail.currentAbout3Pane.displayFolder(inbox);
  await sleep(1500);
  check("mails", inbox.getTotalMessages(false) === 7, inbox.getTotalMessages(false));
  const pol = WebExtensionPolicy.getByID("novabird-db@novabird");
  const optTab = tabmail.openTab("contentTab", { url: pol.getURL("options/options.html#indexTab") });
  let page = null;
  for (let i = 0; i < 60 && !page?.messenger; i++) {
    await sleep(500);
    page = optTab.browser?.contentWindow?.wrappedJSObject;
  }
  const C = (o) => Cu.cloneInto(o, page);
  const send = async (msg) => JSON.parse(JSON.stringify((await page.messenger.runtime.sendMessage(C(msg))) ?? null));
  const bg = await page.messenger.extension.getBackgroundPage();
  const local = async (msg) => JSON.parse(JSON.stringify((await bg.novabirdDbLocal(Cu.cloneInto(msg, bg))) ?? null));
  out.step = "index";
  let st = null;
  for (let i = 0; i < 240; i++) {
    st = await send({ type: "novabird-db:ping" });
    if (st?.usable && st.messages >= 7) break;
    // Erstlauf lief vor dem Einlesen des Postfachs: einmal nachholen lassen
    if (st?.initialDone && !st.indexing && st.messages < 7 && i % 20 === 5) await send({ type: "novabird-db:catchUp" });
    await sleep(1000);
  }
  check("index bereit", st?.usable, st);
  const s0 = await send({ type: "novabird-db:status" });
  check("Index-Datenversion/Anhang-Tabellen", s0?.attach != null, s0?.attach);
  // Anhänge: sofort lesen (setAttachText startet einen Durchgang ohne Leerlauf-Bedingung)
  out.step = "anhaenge";
  await send({ type: "novabird-db:setAttachText", on: true });
  let s = null;
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    s = await send({ type: "novabird-db:status" });
    if (s?.attach && s.attach.open === 0) break;
  }
  check("Anhänge gelesen", s?.attach?.read === 1 && s.attach.open === 0, s?.attach);
  const subjectOf = async (id) => (await page.messenger.messages.query(C({ headerMessageId: id }))).messages[0]?.subject || "";
  const find = async (text, extra = {}) => {
    const r = await local({ type: "search", text, sort: "best", limit: 50, ...extra });
    return { subjects: (await Promise.all((r?.rows || []).map((x) => subjectOf(x.header_msg_id)))).sort(), partial: r?.partial, suggest: r?.suggest?.text, error: r?.error };
  };
  const cases = [
    ["Weitergeleitet TB", "Stromlieferung", ["WG: Unterlagen"]],
    ["Weitergeleitet Outlook (und Word-Anhang)", "Hochbeete", ["Ihre Unterlagen", "WG: Angebot"]],
    ["Zitat", "Gasthaus Krone", ["Termin"]],
    ["Nummer zusammengezogen", "99123456", ["Rechnung Dezember"]],
    ["Telefon mit 0", "01701234567", ["Rechnung Dezember"]],
    ["Empfänger als Wort", "müller rechnung ofen", ["Heizung"]],
    ["seltenes Wort Wortmitte", "wartungsvertrag", ["Projekt"]],
    ["PDF-Anhang", "Kaminofen", ["Ihre Unterlagen"]],
    ["Word-Anhang (und Lärchenholz)", "Lärche", ["Ihre Unterlagen", "WG: Angebot"]],
    ["Nummer mit Jahr vorn (Word)", "2026-4711", ["Ihre Unterlagen"]],
  ];
  out.step = "suchen";
  for (const [name, q, want] of cases) {
    const r = await find(q);
    check(name, JSON.stringify(r.subjects) === JSON.stringify(want), r);
  }
  const p = await find("Rechnung Dezember Strom bezahlt");
  check("Rückfall ein Wort weniger", p.subjects.includes("Rechnung Dezember") && p.partial?.missing?.includes("bezahlt"), p);
  const typo = await find("Wartungsvetrag");
  check("Meinten Sie (seltenes Wort)", /wartungsvertrag/i.test(typo.suggest || ""), typo);
  const h = await local({ type: "hints", text: "Ofen", filters: { dateFrom: Date.now() - 3600_000 } });
  check("Hinweis Zeitfenster", h?.hints?.range === true, h);
  const f = await local({ type: "hints", text: "Schmidt Ofen", fields: ["from", "subject", "body"] });
  check("Hinweise ohne Treffer liefern keinen Fehler", f?.ok === true, f);
  // Suchleiste: Rückfall-Hinweis und Hinweis-Knöpfe
  out.step = "leiste";
  tabmail.switchToTab(tabmail.tabInfo[0]);
  await sleep(1000);
  const d3 = tabmail.tabInfo[0].chromeBrowser.contentDocument;
  const root = d3.querySelector("#novabird-search");
  const input = root?.querySelector("input");
  const type = async (text) => {
    input.focus();
    input.value = text;
    input.dispatchEvent(new d3.defaultView.Event("input", { bubbles: true }));
    await sleep(5000);
  };
  if (input) {
    await type("Rechnung Dezember Strom bezahlt");
    const note = root.querySelector(".nbs-note");
    check("Leiste: Rückfall-Hinweis nennt das fehlende Wort", !note.hidden && /bezahlt/.test(note.textContent), note.textContent);
    root.querySelector('[data-key="range:today"]').click();
    await sleep(500);
    await type("Ofen");
    const hints = [...root.querySelectorAll(".nbs-hints button.nbs-hint")].map((b) => b.textContent);
    check("Leiste: Hinweis „außerhalb des Zeitfensters“", hints.length === 1 && !root.querySelector(".nbs-hints").hidden, hints);
    root.querySelector(".nbs-hints button.nbs-hint")?.click();
    await sleep(5000);
    const allChip = root.querySelector('[data-key="range:all"]');
    check("Leiste: Klick auf den Hinweis stellt das Zeitfenster auf Alle", allChip?.getAttribute("aria-checked") === "true" || allChip?.classList.contains("nbs-on") || allChip?.getAttribute("aria-pressed") === "true", allChip?.outerHTML?.slice(0, 200));
    check("Leiste: danach keine Hinweise mehr", root.querySelector(".nbs-hints").hidden, root.querySelector(".nbs-hints").textContent);
  } else check("Leiste vorhanden", false, "keine Suchleiste");
  out.pass = Object.values(out.checks).every((c) => c.ok);
  done(out);
})().catch((e) => done({ ...out, pass: false, error: String(e), stack: e.stack }));
