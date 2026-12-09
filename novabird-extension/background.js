/* NovaBird-Extension – startet die Experimente und gibt die Einstellungen weiter. */
"use strict";

// Standardwerte: options/defaults.js (gemeinsam mit der Einstellungsseite); hier zusätzlich die KI-Schalter
const DEFAULTS = { ...NBX_DEFAULTS, aiEnabled: false, aiFeatures: {} };

// KI-Knöpfe: alle nur mit eingeschalteter KI; der Knopf der Nachrichtenansicht, solange einer seiner Reiter an ist
function applyAiButtons(s) {
  const on = k => s.aiFeatures?.[k] !== false;
  applyNewsButton(s).catch(e => console.error("NovaBird-Extension: Was gibt's Neues?", e));
  return messenger.settingsRedesign.setAiButton(s.aiEnabled === true, {
    display: on("summary") || on("translate") || on("events"),
    overview: on("overview"),
    compose: on("compose"),
  });
}

// „Was gibt's Neues?“ auch unter „Neue Nachricht“ im Ordnerbereich (Experiment messageList); die Zahl = neue Mails im
// automatischen Überblick, den noch niemand angesehen hat (wie die Zahl am Knopf in der Leiste, ai/schedule.js)
async function applyNewsButton(s) {
  const { aiOverviewLast: last } = await messenger.storage.local.get({ aiOverviewLast: null });
  const count = last?.scheduled && !last.seen ? last.total || 0 : 0;
  await messenger.messageList.setNewsButton(s.aiEnabled === true && s.aiFeatures?.overview !== false, messenger.i18n.getMessage("aiOverview"), count);
}
let newsWindow = null; // offenes Überblicksfenster (nur eins)
messenger.messageList.onNewsButton.addListener(async pos => {
  if (newsWindow !== null && (await messenger.windows.get(newsWindow).catch(() => null))) {
    return messenger.windows.update(newsWindow, { focused: true });
  }
  const win = await messenger.windows.create({ url: messenger.runtime.getURL("ai/overview.html?win=1"), type: "popup", width: 640, height: 480, left: pos?.left, top: pos?.top });
  newsWindow = win.id;
});

const ACCT_PALETTE = ["#378ADD", "#1D9E75", "#D85A30", "#7F77DD", "#BA7517", "#D4537E", "#0F6E56", "#888780"];

// Kontofarben: gespeicherte Wahl, sonst Palette nach Reihenfolge der Konten (Optionsseite nutzt dieselbe Regel)
async function accountColors(s) {
  const out = {};
  try {
    const list = await messenger.accounts.list(false);
    list.forEach((a, i) => { out[a.id] = (s.listAcctColors || {})[a.id] || ACCT_PALETTE[i % ACCT_PALETTE.length]; });
  } catch (e) { /* ohne Kontofarben */ }
  return JSON.stringify(out);
}

async function applyList(s) {
  await messenger.messageList.setOptions(s.listStyle, s.listPreview !== false, s.listAvatars !== false,
    ["normal", "compact"].includes(s.listDensity) ? s.listDensity : "airy",
    ["bar", "ring", "dot"].includes(s.listAcct) ? s.listAcct : "none", await accountColors(s), s.listScroll !== false);
}

// Rubrik „Posteingänge“ unter „Gruppierte Ordner“ (Experiment messageList)
function applyInboxes(s) {
  return messenger.messageList.setInboxes(s.folderInboxes === true, messenger.i18n.getMessage("folderInboxes"),
    Array.isArray(s.folderInboxesHide) ? s.folderInboxesHide : []);
}

// Jeder Schritt einzeln abgesichert: ein Fehler im einen Teil darf den anderen nicht verhindern.
async function safe(label, fn) {
  try {
    await fn();
  } catch (e) {
    console.error(`NovaBird-Extension: ${label}`, e);
  }
}

// Regel-Assistent (Beta, Opt-in): Menüeintrag in der Nachrichtenliste und Fenster rules/wizard.html
const RULE_MENU = {
  de: "Regel aus dieser Mail erstellen …",
  en: "Create rule from this mail …",
  fr: "Créer une règle à partir de ce message …",
  es: "Crear regla a partir de este correo …",
};
const ruleMenuLabel = () => RULE_MENU[(messenger.i18n.getUILanguage() || "en").slice(0, 2).toLowerCase()] ?? RULE_MENU.en;

async function openRuleWizard(info) {
  const query = info ? `?m=${encodeURIComponent(JSON.stringify(info))}` : "";
  await messenger.windows.create({ url: messenger.runtime.getURL(`rules/wizard.html${query}`), type: "popup", width: 780, height: 860 });
}

// Farben und Schrift des Hauptfensters (Reiter "Farben und Schrift"); Farben nur im Modus "Eigene Farben", Schrift immer
async function applyMain(s) {
  const custom = s.colorMode === "custom";
  const pct = v => Math.min(200, Math.max(50, Number(v) || 100));
  await messenger.settingsRedesign.setMainStyle({
    colors: custom ? s.mainColors : { light: {}, dark: {} },
    family: s.fontFamily || "",
    rowPct: pct(s.fontRow),
    padPct: pct(s.fontPad),
  });
}

async function applyFonts(s) {
  const f = v => Math.min(200, Math.max(50, Number(v) || 100)) / 100;
  await messenger.settingsRedesign.setFonts({ fe: f(s.fontSettings), fp: f(s.fontCompose), sub: f(s.fontSubject), lab: f(s.fontLabels), sample: f(s.fontSample) });
}

// NovaBird-Design: Sand, Cobalt oder Springlight (früher eigene Theme-Add-ons) oder "" = Theme aus dem Add-ons-Manager
const UI_THEMES = ["sand", "cobalt", "springlight"];
let themeShown = ""; // zuletzt gesetztes Design
async function applyTheme(s) {
  const key = UI_THEMES.includes(s.uiTheme) ? s.uiTheme : "";
  if (!key) {
    themeShown = "";
    await messenger.novaTheme.restore();
    return;
  }
  const data = await (await fetch(messenger.runtime.getURL(`themes/${key}/theme.json`))).json();
  await messenger.novaTheme.apply(data.theme, data.dark_theme, `themes/${key}/theme.css`);
  themeShown = key;
}

// Umstieg von den alten Theme-Add-ons (novabird-t-*): war eines aktiv, wird dasselbe Design gewählt; danach werden sie entfernt.
// Beim Entfernen des aktiven Themes setzt Thunderbird das Standard-Theme, daher danach das Design noch einmal setzen.
async function migrateThemes() {
  const legacy = await messenger.novaTheme.legacyThemes();
  if (!legacy.length) {
    return;
  }
  const active = legacy.find(x => x.active);
  const { uiTheme } = await messenger.storage.local.get({ uiTheme: null });
  if (active && uiTheme === null) {
    await messenger.storage.local.set({ uiTheme: active.id.replace(/^novabird-t-|@novabird$/g, "") });
  }
  const removed = await messenger.novaTheme.removeLegacyThemes();
  console.log("NovaBird-Extension: alte Themes entfernt", removed);
  setTimeout(() => safe("Design", async () => applyTheme(await messenger.storage.local.get(DEFAULTS))), 2000);
}

// Wechselt jemand im Add-ons-Manager das Theme, gilt trotzdem das hier gewählte Design (Hinweis auf der Einstellungsseite)
messenger.theme.onUpdated.addListener(() => {
  if (themeShown) {
    safe("Design", async () => applyTheme(await messenger.storage.local.get(DEFAULTS)));
  }
});

const applyScreen = s => messenger.screenScale.setConfig(s.screenEnabled === true, s.screenFhd, s.screenQhd, s.screenUhd, s.screenFitFolders !== false);

async function applySettings() {
  const s = await messenger.storage.local.get(DEFAULTS);
  const colors = s.colorMode === "custom" ? s.colors : null;
  await safe("Leistenlayout", () => messenger.novaCalendar.setPaneLayout(s.paneLayout === "default" ? "default" : "nova"));
  await safe("Tage voraus", () => messenger.novaCalendar.setAgendaDays(s.agendaDays));
  await safe("Uhrzeit im Termin", () => messenger.novaCalendar.setEventTime(s.eventTime !== false));
  await safe("Kalenderfarben", () => messenger.novaCalendar.setColors(colors));
  await safe("Anhänge-Bereich", () => messenger.novaCalendar.setAttachPane(s.attachPane !== false));
  await safe("Einstellungsfarben", () => messenger.settingsRedesign.setColors(colors));
  await safe("Nova-Contact Protokoll", () => messenger.novaContact.setLog(s.pilotLog));
  await safe("Nova-Contact", () => messenger.novaContact.setEnabled(s.pilotEnabled !== false));
  await safe("Vorschau Verzögerung", () => messenger.attachPreview.setDelay(s.previewDelay));
  await safe("Vorschau", () => messenger.attachPreview.setEnabled(s.previewEnabled !== false));
  await safe("Nachrichtenliste", () => applyList(s));
  await safe("Posteingänge", () => applyInboxes(s));
  await safe("Regel-Assistent", () => messenger.mailRules.setEnabled(s.rulesEnabled === true, ruleMenuLabel()));
  await safe("KI-Knopf", () => applyAiButtons(s));
  await safe("Schriftgrößen", () => applyFonts(s));
  await safe("Hauptfenster-Stil", () => applyMain(s));
  await safe("Screen Scaling", () => applyScreen(s));
  await safe("Design", () => applyTheme(s));
}

(async () => {
  await safe("Alte Themes übernehmen", migrateThemes);
  await safe("Einstellungen lesen", applySettings);
  await safe("Kalender starten", () => messenger.novaCalendar.start());
  await safe("Einstellungsseiten starten", async () => {
    // Die Stylesheets lädt das Add-on selbst; das Experiment kann moz-extension-Dateien nicht lesen.
    const css = {};
    for (const n of ["shell", "prefs", "account", "frame", "compose", "addons"]) {
      css[n] = await (await fetch(messenger.runtime.getURL(`css/${n}.css`))).text();
    }
    await messenger.settingsRedesign.start(css);
  });
  await safe("Hauptfenster-Stil", async () => applyMain(await messenger.storage.local.get(DEFAULTS))); // jetzt ist das Hauptfenster sicher da (Zeilenhöhe)
  console.log("NovaBird-Extension: gestartet");
  setTimeout(() => safe("Einrichtung", setupStart), 4000);
})();

// ---- Einrichtungs-Assistent (setup/setup.html, Reiter „Einrichtung“ in Einstellungen → NovaBird) -------------------------
// Geht einmal von selbst auf: nach einer Neuinstallation oder dem Umstieg von 1.x. onInstalled merkt sich nur, woher das Update
// kam; entschieden wird beim Start (setupStart), dann steht „setup“ im Speicher und der Assistent geht nicht wieder von selbst auf.
messenger.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
  if (reason === "install" || reason === "update") {
    messenger.storage.local.set({ setupInstalled: { reason, previousVersion: previousVersion || "" } }).catch(() => {});
  }
});

async function setupStart() {
  const { setup, setupInstalled } = await messenger.storage.local.get({ setup: null, setupInstalled: null });
  if (setup) {
    return;
  }
  // Umstieg: Vorversion 1.x oder schon gespeicherte Einstellungen (dann war die Extension vorher da)
  const stored = await messenger.storage.local.get(null);
  const major = parseInt(setupInstalled?.previousVersion || "", 10);
  const upgrade = (major > 0 && major < 2) || Object.keys(DEFAULTS).some(k => k in stored);
  await messenger.storage.local.set({ setup: { mode: upgrade ? "upgrade" : "new", from: setupInstalled?.previousVersion || "", at: Date.now(), wizard: true, steps: {} } });
  if (await messenger.settingsRedesign.setupAutoOpen()) {
    await messenger.settingsRedesign.openHub("setup");
  }
}

// KI-Zusammenfassung: Ollama lehnt Anfragen mit dem Absender „moz-extension://…“ ab (403, OLLAMA_ORIGINS). Bei Anfragen
// unserer eigenen Seiten an den eigenen Rechner wird der Origin-Kopf deshalb weggelassen; der Nutzer muss nichts einstellen.
const OWN_PAGES = messenger.runtime.getURL("");
messenger.webRequest.onBeforeSendHeaders.addListener(
  details => {
    if (!(details.originUrl || "").startsWith(OWN_PAGES)) {
      return {};
    }
    return { requestHeaders: details.requestHeaders.filter(h => h.name.toLowerCase() !== "origin") };
  },
  { urls: ["http://localhost/*", "http://127.0.0.1/*", "http://[::1]/*"] }, // [::1] nur mit erteilter Erlaubnis
  ["blocking", "requestHeaders"]
);

// Eigene Seiten im Hub (Einstellungen, Helper, Einrichtung): dort fehlt das Experiment settingsRedesign, also öffnet der Hintergrund
// den gewünschten Reiter. Nur Nachrichten von Seiten dieses Add-ons; nur bekannte Schlüssel (siehe HUB_PAGES im Experiment).
// Ebenso die Experiment-Aufrufe der Helper-Seite (nur diese, nur von eigenen Seiten): Helper suchen, Zugriff erteilen, Team-Kalender
const EXP_RELAY = {
  settingsRedesign: ["discoverHelpers", "grantSearchOrigin", "grantHelperOrigin", "requestOrigin"],
  novaCalendar: ["helperCalendars", "addHelperCalendars"],
};
messenger.runtime.onMessage.addListener((message, sender) => {
  const ns = message?.ns || "settingsRedesign";
  if (message?.type !== "nb:experiment" || sender?.id !== messenger.runtime.id || !EXP_RELAY[ns]?.includes(message.name)) {
    return undefined;
  }
  return messenger[ns][message.name](...(Array.isArray(message.args) ? message.args : []));
});
const HUB_OPEN_KEYS = ["setup", "list", "attach", "conversation", "colors", "semantic", "stdsearch", "index", "ai", "helper", "stats", "updates", "screen", "rules", "pilot", "extension", "db", "general", "aiview"];
messenger.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "nb:openHub" || sender?.id !== messenger.runtime.id || !HUB_OPEN_KEYS.includes(message.key)) {
    return undefined;
  }
  return messenger.settingsRedesign.openHub(message.key).then(() => ({ ok: true }));
});

// Andere NovaBird-Add-ons: ihre Einstellungen in Einstellungen → NovaBird (volle Breite) statt in der Add-on-Verwaltung öffnen
const HUB_KEYS = { "novabird-db@novabird": "db", "novabird-conversation@novabird": "conversation", "novabird-send@novabird": "send", "phishing-addon@novabird": "phishing" };
messenger.runtime.onMessageExternal.addListener((message, sender) => {
  if (message?.type !== "openSettings" || !HUB_KEYS[sender?.id]) {
    return undefined;
  }
  if (message.probe) {
    return Promise.resolve({ ok: true }); // nur fragen, ob es die NovaBird-Seite gibt
  }
  // key: einen anderen Reiter öffnen (Suche → „Reiter NovaBird Helper öffnen“); nur diese. „setup“ mit step: den
  // Einrichtungs-Assistenten an diesem Schritt (Suche → Bedeutungssuche → „Einrichten“)
  if (message.key === "setup") {
    const step = ["search", "helper", "ai", "look"].includes(message.step) ? message.step : null;
    return messenger.storage.local.set(step ? { setupGoto: { step, at: Date.now() } } : {})
      .then(() => messenger.settingsRedesign.openHub("setup")).then(() => ({ ok: true }));
  }
  const key = ["helper", "ai"].includes(message.key) ? message.key : HUB_KEYS[sender.id];
  return messenger.settingsRedesign.openHub(key).then(() => ({ ok: true }));
});

// NovaBird-Search: Verbindung zum NovaBird Helper (Reiter „NovaBird Helper“) für die Auswahl „Wo rechnen?“ – nur für Search
// (Listener nicht async: sonst beantwortet ein Promise mit undefined auch fremde Nachrichten und überholt die richtige Antwort)
messenger.runtime.onMessageExternal.addListener((message, sender) => {
  if (sender?.id !== "novabird-db@novabird" || message?.type !== "helper:conn") {
    return undefined;
  }
  return messenger.storage.local.get({ helperConn: null }).then(({ helperConn }) =>
    helperConn?.url ? { url: helperConn.url, code: helperConn.code, label: helperConn.label || "" } : null);
});

// NovaBird-Search, eingebettet im Hub ohne permissions.request („Wo rechnen?“ → eigener Server): Zugriff mit Rückfrage, nur für Search
messenger.runtime.onMessageExternal.addListener((message, sender) => {
  if (sender?.id !== "novabird-db@novabird" || message?.type !== "nb:requestOrigin") {
    return undefined;
  }
  return messenger.settingsRedesign.requestOrigin(String(message.url || ""), ["novabird-db@novabird"], Array.isArray(message.permissions) ? message.permissions : []);
});

// NovaBird-Conversation: Knopf „Zusammenfassen (KI)“ nur anbieten, wenn die KI eingerichtet ist; die Zusammenfassung öffnet hier
const CONVERSATION_ID = "novabird-conversation@novabird";
messenger.runtime.onMessageExternal.addListener((message, sender) => {
  if (sender?.id !== CONVERSATION_ID) {
    return undefined;
  }
  return conversationMessage(message);
});
async function conversationMessage(message) {
  if (message?.type === "aiAvailable") {
    const c = await messenger.storage.local.get({ aiEnabled: false, aiType: "", aiUrl: "", aiModel: "", aiFeatures: {} });
    return { available: Boolean(c.aiEnabled && c.aiUrl && (c.aiModel || c.aiType === "nbhelper") && c.aiFeatures?.summary !== false) };
  }
  if (message?.type === "summarize" && Array.isArray(message.ids) && message.ids.length <= 120 && message.ids.every(Number.isInteger)) {
    await messenger.windows.create({
      url: messenger.runtime.getURL(`ai/popup.html?ids=${message.ids.join(",")}`),
      type: "popup",
      width: 640,
      height: 640,
    });
    return true;
  }
  return undefined;
}

// Diagnose für die Optionsseite. Nur eigene Nachrichten beantworten: ein async-Listener lieferte sonst für jede Nachricht
// (z. B. Fristen an ai/prep.js) zuerst undefined und überholte die richtige Antwort.
const OPTION_MESSAGES = ["openRules", "themeColors", "screenInfo", "status"];
messenger.runtime.onMessage.addListener(message => (OPTION_MESSAGES.includes(message?.type) ? optionMessage(message) : undefined));
async function optionMessage(message) {
  if (message?.type === "openRules") {
    await safe("Regel-Assistent öffnen", () => openRuleWizard(null));
    return true;
  }
  if (message?.type === "themeColors") {
    try {
      return await messenger.settingsRedesign.getThemeColors();
    } catch (e) {
      console.error("NovaBird-Extension: Theme-Farben", e);
      return null;
    }
  }
  if (message?.type === "screenInfo") {
    try {
      return await messenger.screenScale.getInfo();
    } catch (e) {
      return null;
    }
  }
  if (message?.type === "status") {
    try {
      return await messenger.novaCalendar.getStatus();
    } catch (e) {
      return `Fehler: ${e}`;
    }
  }
  return undefined;
}

messenger.storage.onChanged.addListener(async changes => {
  if (changes.resetTick) {
    safe("Teiler zurücksetzen", () => messenger.novaCalendar.resetAttachHeight());
  }
  const keys = Object.keys(changes).filter(k => k !== "resetTick" && !k.startsWith("selfTest") && !k.startsWith("setup"));
  if (!keys.length) {
    return;
  }
  const s = await messenger.storage.local.get(DEFAULTS);
  const colors = s.colorMode === "custom" ? s.colors : null;
  if (keys.includes("paneLayout")) {
    safe("Leistenlayout", () => messenger.novaCalendar.setPaneLayout(s.paneLayout === "default" ? "default" : "nova"));
  }
  if (keys.includes("agendaDays")) {
    safe("Tage voraus", () => messenger.novaCalendar.setAgendaDays(s.agendaDays));
  }
  if (keys.includes("eventTime")) {
    safe("Uhrzeit im Termin", () => messenger.novaCalendar.setEventTime(s.eventTime !== false));
  }
  if (keys.includes("attachPane")) {
    safe("Anhänge-Bereich", () => messenger.novaCalendar.setAttachPane(s.attachPane !== false));
  }
  if (keys.includes("pilotLog")) {
    safe("Nova-Contact Protokoll", () => messenger.novaContact.setLog(s.pilotLog));
  }
  if (keys.includes("pilotEnabled")) {
    safe("Nova-Contact", () => messenger.novaContact.setEnabled(s.pilotEnabled !== false));
  }
  if (keys.includes("previewDelay")) {
    safe("Vorschau Verzögerung", () => messenger.attachPreview.setDelay(s.previewDelay));
  }
  if (keys.includes("previewEnabled")) {
    safe("Vorschau", () => messenger.attachPreview.setEnabled(s.previewEnabled !== false));
  }
  if (keys.includes("aiOverviewLast")) {
    safe("Was gibt's Neues?", () => applyNewsButton(s));
  }
  if (keys.includes("aiEnabled") || keys.includes("aiFeatures")) {
    safe("KI-Knopf", () => applyAiButtons(s));
  }
  if (keys.includes("rulesEnabled")) {
    safe("Regel-Assistent", () => messenger.mailRules.setEnabled(s.rulesEnabled === true, ruleMenuLabel()));
  }
  if (keys.some(k => k.startsWith("list"))) {
    safe("Nachrichtenliste", () => applyList(s));
  }
  if (keys.some(k => k.startsWith("folderInboxes"))) {
    safe("Posteingänge", () => applyInboxes(s));
  }
  if (keys.some(k => ["colorMode", "mainColors", "fontFamily", "fontRow", "fontPad"].includes(k))) {
    safe("Hauptfenster-Stil", () => applyMain(s));
  }
  if (keys.some(k => ["fontSettings", "fontCompose", "fontSubject", "fontLabels", "fontSample"].includes(k))) {
    safe("Schriftgrößen", () => applyFonts(s));
  }
  if (keys.includes("uiTheme")) {
    safe("Design", () => applyTheme(s));
  }
  if (keys.some(k => k.startsWith("screen"))) {
    safe("Screen Scaling", () => applyScreen(s));
  }
  if (keys.includes("colorMode") || keys.includes("colors")) {
    safe("Kalenderfarben", () => messenger.novaCalendar.setColors(colors));
    safe("Einstellungsfarben", () => messenger.settingsRedesign.setColors(colors));
  }
});

// Selbsttest der Betterbird-Interna (shared/selftest-bg.js); Ergebnis zeigt die Optionsseite
nbStartSelfTest([() => messenger.messageList.selfTest(), () => messenger.novaContact.selfTest(), () => messenger.mailRules.selfTest(), () => messenger.mailStats.selfTest()]);

messenger.mailRules.onCreateFromMessage.addListener(info => safe("Regel-Assistent öffnen", () => openRuleWizard(info)));

// ---- Online-Updates (Reiter „Online-Updates“, standardmäßig aus) --------------------------------------------------------
// Beim Start höchstens einmal in 20 Stunden: Kanal-Datei lesen; „nur anzeigen“ meldet die Updates, „automatisch“ installiert sie.
const UPD_TEXT = {
  de: { title: "NovaBird-Updates", avail: "Updates verfügbar: $1. Klicken zum Anzeigen.", auto: "Wird aktualisiert: $1. Danach Thunderbird neu starten." },
  en: { title: "NovaBird updates", avail: "Updates available: $1. Click to show.", auto: "Updating: $1. Restart Thunderbird afterwards." },
  fr: { title: "Mises à jour NovaBird", avail: "Mises à jour disponibles : $1. Cliquer pour afficher.", auto: "Mise à jour : $1. Redémarrez Thunderbird ensuite." },
  es: { title: "Actualizaciones de NovaBird", avail: "Actualizaciones disponibles: $1. Haga clic para verlas.", auto: "Actualizando: $1. Reinicie Thunderbird después." },
};
const updText = () => UPD_TEXT[(messenger.i18n.getUILanguage() || "en").slice(0, 2).toLowerCase()] ?? UPD_TEXT.en;
const UPD_NOTE = "novabird-updates";

async function updatesOnStart() {
  const s = await messenger.storage.local.get(nbUpdates.DEFAULTS);
  if (!s.updatesEnabled || !s.updatesOnStart || Date.now() - (s.updatesLastCheck || 0) < 20 * 3600e3) {
    return;
  }
  await messenger.storage.local.set({ updatesLastCheck: Date.now() });
  const res = await nbUpdates.check(s.updatesChannel, s.updatesManaged);
  const todo = nbUpdates.pending(res.rows);
  if (!todo.length) {
    return;
  }
  const names = todo.map(r => `${r.name} ${r.available}`).join(", ");
  const tx = updText();
  const auto = s.updatesMode === "auto";
  await messenger.notifications.create(UPD_NOTE, { type: "basic", iconUrl: "icons/icon-96.png", title: tx.title, message: (auto ? tx.auto : tx.avail).replace("$1", names) });
  if (auto) {
    await nbUpdates.apply(todo);
  }
}

messenger.notifications.onClicked.addListener(id => {
  if (id === UPD_NOTE) {
    messenger.settingsRedesign.openHub("extension").catch(() => messenger.runtime.openOptionsPage()).catch(() => {});
  }
});
setTimeout(() => updatesOnStart().catch(e => console.warn("NovaBird-Extension: Online-Updates", e)), 20000);
