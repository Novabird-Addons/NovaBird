// Suchindex von NovaBird-Search (bis 1.x eigenes Add-on NovaBird-DB, dessen ID das gemeinsame Add-on behält).
// Indexer, Suche, Wartung und Schnittstelle für die Suchleiste (direkt) und andere Add-ons (NovaBird-Conversation).
import { createExperimentAdapter } from "./src/db/adapter.js";
import { migrate, resetTermsTables, createAuthorIndex, createAttachIndex } from "./src/db/schema.js";
import * as repo from "./src/db/repository.js";
import { Indexer } from "./src/indexer/indexer.js";
import { AttachWorker, attachPass, attachStats } from "./attach/reader.js";
import { search, searchHints, filterIds, clearCompoundCache, refreshVocabWords, vocabWordsBuiltAt, fuseBest, bestThenDate, sortSemByAge } from "./src/search.js";
import { removeChip } from "./src/parser/chips.js";
import { TEXT_NORM_VERSION } from "./src/util/normalize.js";
import { CONV_DATA_VERSION } from "./src/db/schema.js";
import { findConversation } from "./src/query/conversation.js";
import { checkDue, brokenReason, quickCheckOk } from "./src/db/health.js";
import { L, setLogLanguage } from "./src/util/logtext.js";

const db = createExperimentAdapter(messenger.novabirdDb);
let caps = null;
let indexer = null;
let status = { phase: "starting" };
// Standard: alle Konten und Ordner. Einschränkung (nur für Tests) über storage.local: includeAccounts / includeFolders.
let includeAccounts = [];
let includeFolders = [];
// Zeiten (Millisekunden). Für Tests über storage.local `testTimings` überschreibbar.
// Werte der Tabelle meta (Versionen, Prüf- und Abgleichszeiten)
const metaGet = async (key) => (await db.select("SELECT value FROM meta WHERE key = ?", [key], ["value"]))[0]?.value;
const metaSet = (key, value) => db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)", [key, String(value)]);

const TIMING = {
  start: 10_000, // Indexaufbau erst nach dem Start von Betterbird (10 s)
  deepEarliest: 5 * 60_000, // Tiefenabgleich frühestens 5 Minuten nach dem Start ...
  deepForce: 30 * 60_000, // ... im Leerlauf, spätestens nach 30 Minuten (dann sanft, auch ohne Leerlauf)
  deepRetry: 60_000, // so oft wird auf Leerlauf geprüft
  idleNeeded: 60, // Sekunden ohne Eingabe, die als Leerlauf gelten
  check: 30_000, // Indexprüfung 30 s nach dem Start
};
const API_VERSION = 1; // Schnittstellenversion für andere Add-ons (ping)
let sessionStart = Date.now();
let brokenInfo = null; // { reason, detail } solange der Index unbrauchbar ist
const OVERLAY_MIN_MAILS = 500; // Fortschritts-Overlay erst ab dieser Größe des Laufs
let overlayAt = 0;
// Wer die Schnittstelle nutzen darf, und die erlaubten Befehle ("*" = alle). SEARCH_CALLER = die Suchleiste im selben Add-on
// (bis 1.x ein eigenes Add-on mit der ID novabird-search@novabird; die ID kommt hier nicht mehr von außen).
const SEARCH_CALLER = "(suchleiste)";
const ALLOWED_EXTERNAL = {
  [SEARCH_CALLER]: "*",
  "novabird-conversation@novabird": ["ping", "conversation"],
};
const CONVERSATION_PILOTS = ["novabird-conversation@novabird"]; // Ziele des Status-Push
let lastPushedUsable = null; // zuletzt an NovaBird-Conversation gemeldeter Wert von "usable"
let allowedAccountIds = null; // aus includeAccounts abgeleitet
let lastCatchUp = null; // { at, checked, added } der letzten Nachholung
let initialDone = false; // Erstlauf einmal vollständig durchgelaufen (erst dann darf der NovaBird-Search den Index nutzen)
let startedAt = 0;
let lastProgress = { done: 0, total: null, folder: null }; // zuletzt gemeldeter Stand (auch nach Anhalten)
let lastLogged = 0;
let debugLog = false; // ausführliches Indexprotokoll (Seiten, langsame Mails), Standard aus
let logSearches = true; // Suchprotokoll (nur lokal), Auswertung später für den Parser
const LOG_MAX = 2000;

// Zusammensetzungen: "query" = Wortlisten-Erweiterung bei der Suche (Standard), "index" = Zerlegung beim Indexieren (terms_de)
let compoundMode = "query";
let attachText = true; // Text aus Anhängen lesen (Einstellung „Anhänge durchsuchen“, Standard an)
// Sprachen des Parsers für Freitext („Rechnungen von Jonas letzte Woche“): Standard = Sprache der Oberfläche plus Englisch, einstellbar
const PARSER_LANGS = ["de", "en", "fr", "es"];
const uiLang = () => (messenger.i18n.getUILanguage() || "en").toLowerCase();
setLogLanguage(uiLang()); // Ereignisprotokoll: Deutsch bei deutscher Oberfläche, sonst Englisch
const defaultParserLangs = () => {
  const ui = PARSER_LANGS.find((l) => uiLang().startsWith(l)) ?? "en";
  return ui === "en" ? ["en"] : [ui, "en"]; // Hauptsprache (Wortstämme) = Oberfläche, Englisch immer dazu
};
let parserLangs = defaultParserLangs();
let termsVocab = null; // Set der Saatwörter (nur im Modus "index")
let seedPassRunning = false;

function sanitizeLangs(list) {
  const out = (Array.isArray(list) ? list : []).filter((l, i, a) => PARSER_LANGS.includes(l) && a.indexOf(l) === i);
  const ui = defaultParserLangs()[0];
  if (out.includes(ui)) out.sort((a, b) => (b === ui) - (a === ui)); // Hauptsprache (Wortstämme) = Sprache der Oberfläche
  return out.length ? out : null;
}

async function loadSettings() {
  const s = await messenger.storage.local.get({ includeFolders: null, includeAccounts, logSearches, debugLog, compoundMode: "query", parserLangs: null, attachText: true });
  attachText = s.attachText !== false;
  logSearches = s.logSearches;
  debugLog = Boolean(s.debugLog);
  parserLangs = sanitizeLangs(s.parserLangs) ?? defaultParserLangs();
  compoundMode = s.compoundMode === "index" ? "index" : "query";
  includeAccounts = s.includeAccounts;
  // Ordnerfilter nur, wenn kein Konto gewählt ist (Standard: Konto-Filter)
  includeFolders = s.includeFolders ?? [];
  allowedAccountIds = null;
  if (includeAccounts.length) {
    const accounts = await messenger.accounts.list(false);
    allowedAccountIds = new Set(
      accounts
        .filter((a) => includeAccounts.some((n) => a.name === n || a.identities?.some((i) => i.email === n)))
        .map((a) => a.id),
    );
  }
}

function isExcluded(folder) {
  if (!folder) return false;
  if (allowedAccountIds && !allowedAccountIds.has(folder.accountId)) return true;
  if (includeFolders.length && !includeFolders.includes(folder.name)) return true;
  return false;
}

// Fortschritts-Overlay im Hauptfenster (nur Anzeige, siehe api/novabirdDbUi). Direkt aus dem Indexer gespeist, ohne Abfragen.
function updateOverlay(p) {
  const ui = messenger.novabirdDbUi;
  if (!ui) return;
  const big = (lastProgress.total ?? 0) > OVERLAY_MIN_MAILS;
  if (p.phase === "folder" && big) {
    const now = Date.now();
    if (now - overlayAt < 400) return; // höchstens ca. zweimal pro Sekunde zeichnen
    overlayAt = now;
    const { done, total, folder } = lastProgress;
    ui.showProgress({ done, total, percent: Math.min(100, Math.round((done / total) * 100)), folder: folder ?? undefined, paused: false }).catch(() => {});
  } else if (p.phase === "stopped" && big) {
    const { done, total, folder } = lastProgress;
    ui.showProgress({ done, total, percent: Math.min(100, Math.round((done / total) * 100)), folder: folder ?? undefined, paused: true }).catch(() => {});
  } else if (p.phase === "done" || p.phase === "error" || p.phase === "deleted") {
    ui.hideProgress().catch(() => {});
  }
}

// Ereignisprotokoll für die Einstellungsseite (nur im Speicher, letzte 400 Zeilen)
const events = [];
let eventSeq = 0;
function fmt(a) {
  return a instanceof Error ? `${a.message}${a.stack ? " @ " + String(a.stack).split("\n")[0] : ""}` : typeof a === "object" ? JSON.stringify(a) : String(a);
}
let saveTimer = null;
function pushEvent(level, args) {
  events.push({ n: ++eventSeq, t: Date.now(), level, msg: args.map(fmt).join(" ") });
  if (events.length > 400) events.shift();
  // dauerhaft sichern (gebündelt, alle 2 s), damit das Protokoll auch nach einem abgeschossenen Betterbird da ist
  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      messenger.storage.local.set({ eventLog: events.slice(-400) }).catch(() => {});
    }, 2000);
  }
}
async function restoreEvents() {
  try {
    const { eventLog } = await messenger.storage.local.get({ eventLog: [] });
    if (eventLog.length) {
      events.push(...eventLog);
      eventSeq = Math.max(...eventLog.map((e) => e.n));
      pushEvent("info", [L("── Neustart des NovaBird-DB (Zeilen davor: vorheriger Lauf) ──", "── NovaBird-DB restarted (lines above: previous run) ──")]);
    }
  } catch {
    /* ohne Speicher einfach leer starten */
  }
}
const dlog = {
  info: (...a) => (console.info(...a), pushEvent("info", a)),
  warn: (...a) => (console.warn(...a), pushEvent("warn", a)),
  error: (...a) => (console.error(...a), pushEvent("error", a)),
};

/** Saatliste für die Zerlegung (terms_de): Wörter aus der eigenen Wortliste, die in mindestens 3 Mails vorkommen. */
async function buildSeed() {
  await db.execute("DELETE FROM terms_seed");
  await db.execute(
    "INSERT OR IGNORE INTO terms_seed(term) SELECT term FROM messages_vocab WHERE doc >= 3 AND length(term) >= 3 AND term NOT GLOB '*[0-9]*'",
  );
  const rows = await db.select("SELECT term FROM terms_seed", [], ["term"]);
  termsVocab = new Set(rows.map((r) => r.term));
  dlog.info(L(`[novabird-db] Saatliste für die Zerlegung: ${termsVocab.size} Wörter`, `[novabird-db] Seed list for compound splitting: ${termsVocab.size} words`));
}

/** Einstellung „Zusammensetzungen“ mit dem Zustand des Index abgleichen (beim Start). */
async function syncCompoundMode() {
  if (!caps?.termsFts) {
    termsVocab = null;
    return;
  }
  const row = await db.select("SELECT value FROM meta WHERE key = 'terms_mode'", [], ["value"]);
  const stored = row[0]?.value ?? "query";
  if (compoundMode === "index") {
    const seed = await db.select("SELECT term FROM terms_seed", [], ["term"]);
    termsVocab = seed.length ? new Set(seed.map((r) => r.term)) : null;
  } else {
    termsVocab = null;
    if (stored === "index") {
      await resetTermsTables(db, caps);
      await db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('terms_mode', 'query')");
    }
  }
}

/** Nach einem vollständigen Lauf im Modus „Beim Indexieren“ ohne Saatliste: Saatliste aus dem frischen Index bauen und einmal neu einlesen. */
async function ensureSeedPass() {
  if (compoundMode !== "index" || !caps?.termsFts || seedPassRunning || (termsVocab?.size ?? 0) > 0) return false;
  if ((await repo.stats(db)).messages === 0) return false;
  seedPassRunning = true;
  try {
    await buildSeed();
    await db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('terms_mode', 'index')");
    if (termsVocab.size === 0) return false;
    dlog.info(L("[novabird-db] Zusammensetzungen: Index wird mit der Zerlegung einmal neu eingelesen", "[novabird-db] Compounds: index is read once more with splitting"));
    // auch Mails mit Text: die Zerlegung muss in alle vorhandenen Mails. Direkt (nicht runIndex): wir laufen hier schon
    // innerhalb eines Indexlaufs, runIndex würde auf sich selbst warten
    await runIndexOnce(true, { reread: true });
    return true;
  } finally {
    seedPassRunning = false;
  }
}

async function setCompoundMode(mode) {
  const next = mode === "index" ? "index" : "query";
  if (next === compoundMode) return { mode: compoundMode };
  if (next === "index" && !caps?.termsFts) return { error: "Nur mit FTS5 möglich" };
  await messenger.storage.local.set({ compoundMode: next });
  compoundMode = next;
  clearCompoundCache();
  if (next === "index") {
    termsVocab = null;
    if ((await repo.stats(db)).messages > 0) {
      await buildSeed();
      await db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('terms_mode', 'index')");
      if (termsVocab.size) runIndex(true, { reread: true }).catch((e) => dlog.error(L("[novabird-db] Neuaufbau", "[novabird-db] Rebuild"), e)); // alle Mails neu einlesen, jetzt mit Zerlegung
    }
  } else {
    await syncCompoundMode();
  }
  dlog.info(L(`[novabird-db] Zusammensetzungen: Modus „${next === "index" ? "beim Indexieren" : "bei der Suche"}“`, `[novabird-db] Compounds: mode "${next === "index" ? "when indexing" : "when searching"}"`));
  return { mode: compoundMode };
}

/** Index neu beginnen, die alte Datei bleibt als .alt bis zum vollständigen Neuaufbau erhalten. */
async function resetIndexAside(forceFts4) {
  const done = (await db.select("SELECT value FROM meta WHERE key = 'initial_done'", [], ["value"])).length > 0;
  await db.moveAside((await db.hasAside().catch(() => false)) && !done);
  await db.open({ fts5: !forceFts4 });
  caps = await migrate(db);
}

async function init() {
  countCache = { n: 0, at: 0, busy: false }; // neuer/neu geöffneter Index: Mailzahl neu zählen
  await restoreEvents();
  await loadSettings();
  const { forceFts4 } = await messenger.storage.local.get({ forceFts4: false }); // nur für Tests/Rückfall
  await db.open({ fts5: !forceFts4 });
  caps = await migrate(db);
  // Index passt nicht zu dem, was jetzt verfügbar ist (z. B. alter FTS4-Index, FTS5 jetzt ladbar): einmal neu aufbauen
  const dbInfo = await db.info();
  const wanted = dbInfo.fts5Loaded ? "fts5" : "fts4";
  const have = String(caps.ftsMode).startsWith("fts5") ? "fts5" : "fts4";
  if (wanted !== have) {
    dlog.info(L(`[novabird-db] Index ${have} -> ${wanted}: wird neu aufgebaut`, `[novabird-db] Index ${have} -> ${wanted}: rebuilding`));
    await resetIndexAside(forceFts4);
  }
  // Textnormalisierung oder Konversationsdaten (Verweise, Textanfang, Betreff-Schlüssel) geändert: alte Einträge passen nicht
  // mehr, einmal neu aufbauen
  const normChanged = String(await metaGet("text_norm")) !== String(TEXT_NORM_VERSION);
  const convChanged = String(await metaGet("conv_data")) !== String(CONV_DATA_VERSION);
  if (normChanged || convChanged) {
    if ((await repo.stats(db)).messages > 0) {
      dlog.info(L(`[novabird-db] ${normChanged ? `Textnormalisierung -> v${TEXT_NORM_VERSION}` : `Konversationsdaten -> v${CONV_DATA_VERSION}`}: Index wird neu aufgebaut (alte Datei bleibt bis zum Ende erhalten)`,
        `[novabird-db] ${normChanged ? `Text normalisation -> v${TEXT_NORM_VERSION}` : `Conversation data -> v${CONV_DATA_VERSION}`}: rebuilding the index (the old file is kept until it is done)`));
      await resetIndexAside(forceFts4);
    }
    await db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('text_norm', ?)", [String(TEXT_NORM_VERSION)]);
    await db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('conv_data', ?)", [String(CONV_DATA_VERSION)]);
  }
  await syncCompoundMode();
  caps.vocabWords = caps.ftsMode !== "fts4" && (await vocabWordsBuiltAt(db).catch(() => 0)) > 0;
  myEmails = await loadMyEmails();
  initialDone = (await db.select("SELECT value FROM meta WHERE key = 'initial_done'", [], ["value"])).length > 0;
  // Aufräumen: eine alte Indexdatei von einem früheren Neuaufbau ist nur nötig, solange der neue Index unvollständig ist
  if (initialDone && (await db.hasAside().catch(() => false))) await db.deleteAside().catch(() => {});
  dlog.info(L("[novabird-db] bereit:", "[novabird-db] ready:"), caps.ftsMode, "·", (await repo.stats(db)).messages, L("Mails im Index", "mails in the index"));
  indexer?.detachListeners();
  indexer = new Indexer({
    db,
    caps,
    log: dlog,
    termsVocab: () => (compoundMode === "index" ? termsVocab : null),
    debug: debugLog,
    isExcluded,
    onProgress: (p) => {
      const phaseBefore = status.phase;
      status = { ...p, seconds: Math.round((Date.now() - startedAt) / 1000) };
      if (p.phase !== phaseBefore) pushStatus();
      if (p.phase === "folder") lastProgress = { done: p.done ?? 0, total: p.total ?? null, folder: p.folder ?? null };
      updateOverlay(p);
      if (p.phase === "folder" && p.indexed - lastLogged >= 100) {
        lastLogged = p.indexed;
        console.info("[novabird-db] Fortschritt", status);
      }
      if (p.phase === "done") console.info("[novabird-db] Erstlauf fertig", status);
    },
  });
  indexer.attachListeners();
}

// Texte und Bedienung des Overlays
async function initOverlayUi() {
  const ui = messenger.novabirdDbUi;
  if (!ui) return;
  const t = (k) => messenger.i18n.getMessage(k);
  await ui.setStrings({
    title: t("uiTitle"), pausedTitle: t("uiPausedTitle"), count: t("uiCount"),
    pause: t("uiPause"), resume: t("uiResume"), hide: t("uiHide"), hint: t("uiHint"),
  });
  ui.onControl.addListener((action) => (action === "resume" ? resumeIndexing() : stopIndexing()));
}
initOverlayUi().catch((e) => console.error("[novabird-db] Overlay", e));

async function start() {
  try {
    await init();
  } catch (e) {
    const reason = brokenReason(e);
    if (!reason) throw e;
    // Index unbrauchbar (beschädigt / von neuerer Version): Nutzer fragen, ob neu aufgebaut werden soll.
    // Nicht abwarten: `ready` (und damit ping) darf nicht auf die Antwort des Nutzers warten.
    handleBroken(reason, String(e?.message ?? e)).catch((err) => dlog.error(L("[novabird-db] Rückfrage Neuaufbau", "[novabird-db] Rebuild question"), err));
    return;
  }
  const { testTimings } = await messenger.storage.local.get({ testTimings: null });
  if (testTimings) Object.assign(TIMING, testTimings); // nur für Tests
  await beginSession();
  // Erstlauf selbständig starten (kurz warten, bis Betterbird fertig geladen hat)
  setTimeout(() => runIndex().catch((e) => console.error("[novabird-db] Erstlauf", e)), TIMING.start);
  setTimeout(() => integrityCheck().catch((e) => dlog.error(L("[novabird-db] Indexprüfung", "[novabird-db] Index check"), e)), TIMING.check);
  setTimeout(() => deepTick().catch((e) => dlog.error(L("[novabird-db] Tiefenabgleich", "[novabird-db] Deep comparison"), e)), TIMING.deepEarliest);
}

// ---- Gesundheit des Index ------------------------------------------------------------------------------
let checkReason = null; // Grund der geplanten Prüfung (unclean | starts | days) oder null

/** Beginn einer Sitzung: war das letzte Beenden sauber? Starts mitzählen; Marke auf „läuft“ setzen. */
async function beginSession() {
  const clean = await metaGet("clean_shutdown");
  const unclean = clean === "0"; // fehlt die Marke (erster Start), gilt es als sauber
  const starts = Number((await metaGet("starts_since_check")) ?? 0) + 1;
  const lastCheck = Number((await metaGet("last_check")) ?? 0);
  if (!lastCheck) await metaSet("last_check", Date.now()); // Ausgangspunkt für die 14-Tage-Regel
  await metaSet("starts_since_check", starts);
  await metaSet("clean_shutdown", "0");
  checkReason = checkDue({ unclean, starts, lastCheck, now: Date.now() });
  if (checkReason) dlog.info(L(`[novabird-db] Indexprüfung geplant (${checkReason})`, `[novabird-db] Index check scheduled (${checkReason})`));
}

/** PRAGMA quick_check; bei Fehler Rückfrage zum Neuaufbau. */
async function integrityCheck() {
  if (!checkReason || !db || brokenInfo) return;
  if (status.phase === "folder") return; // während des Aufbaus ist der Index neu; nächster Start
  const reason = checkReason;
  checkReason = null;
  let ok = false;
  let detail = "";
  try {
    const rows = await db.select("PRAGMA quick_check(1)", [], ["r"]);
    ok = quickCheckOk(rows);
    detail = String(rows?.[0]?.r ?? "");
  } catch (e) {
    detail = String(e?.message ?? e);
  }
  dlog.info(L(`[novabird-db] Indexprüfung (${reason}): ${ok ? "in Ordnung" : "FEHLER: " + detail}`, `[novabird-db] Index check (${reason}): ${ok ? "OK" : "ERROR: " + detail}`));
  if (ok) {
    await metaSet("last_check", Date.now());
    await metaSet("starts_since_check", 0);
    return;
  }
  await handleBroken("corrupt", detail);
}

/** Index unbrauchbar: Fehlerzustand melden und den Nutzer fragen (OK = neu aufbauen, Abbrechen = später manuell). */
async function handleBroken(reason, detail) {
  brokenInfo = { reason, detail };
  status = { phase: "error", error: `Index unbrauchbar (${reason}): ${detail}` };
  pushStatus(); // NovaBird-Conversation melden: nicht nutzbar (usable false)
  dlog.error(L(`[novabird-db] Index unbrauchbar (${reason}): ${detail}`, `[novabird-db] Index unusable (${reason}): ${detail}`));
  try {
    indexer?.stop(); // nichts mehr in eine beschädigte Datei schreiben
    indexer?.detachListeners();
  } catch {
    /* Indexer nicht vorhanden */
  }
  const ui = messenger.novabirdDbUi;
  if (!ui?.showDialog) return;
  const t = (k, subs) => messenger.i18n.getMessage(k, subs);
  const why = t(reason === "newer" ? "rebuildWhyNewer" : "rebuildWhyCorrupt");
  const answer = await ui.showDialog(t("rebuildTitle"), t("rebuildText", [why]), [
    { id: "cancel", label: t("rebuildNo") },
    { id: "ok", label: t("rebuildYes") },
  ]);
  if (answer === "ok") {
    await rebuildSafely();
  } else {
    await ui.showDialog(t("rebuildDeclinedTitle"), t("rebuildDeclinedText"), [{ id: "ok", label: t("rebuildDeclinedOk") }]);
  }
}

/** Neuaufbau über eine Nebendatei: alte Datei zur Seite, neu aufbauen, erst danach die alte löschen (siehe runIndex). */
async function rebuildSafely() {
  try {
    indexer?.stop();
    await indexer?.queue;
  } catch {
    /* Indexer nicht vorhanden */
  }
  // Gibt es schon eine .alt (alter guter Index) und ist die aktuelle Datei unvollständig oder kaputt: .alt behalten, aktuelle löschen.
  // Sonst die aktuelle Datei als .alt zur Seite legen (bleibt bis zum vollständigen Neuaufbau erhalten).
  const keepOld = (await db.hasAside().catch(() => false)) && (!initialDone || Boolean(brokenInfo));
  await db.moveAside(keepOld);
  initialDone = false;
  brokenInfo = null;
  status = { phase: "starting" };
  await init();
  await beginSession();
  await metaSet("last_check", Date.now());
  runIndex().catch((e) => console.error("[novabird-db] Neuaufbau", e));
}

// ---- Tiefenabgleich im Leerlauf ------------------------------------------------------------------------
async function deepDue() {
  return Date.now() - Number((await metaGet("last_deep")) ?? 0) > 7 * 86_400_000;
}

/** Wöchentlicher Tiefenabgleich: frühestens 5 Min nach dem Start, im Leerlauf, spätestens nach 30 Min (dann sanft). */
async function deepTick() {
  if (!indexer || !initialDone || brokenInfo) return;
  if (!(await deepDue())) return;
  if (status.phase === "folder" || status.phase === "stopped") {
    setTimeout(() => deepTick().catch(() => {}), 5 * 60_000); // Aufbau läuft: später erneut
    return;
  }
  const since = Date.now() - sessionStart;
  let idle = null;
  try {
    idle = await db.idleSeconds();
  } catch {
    /* ohne Leerlauferkennung: nur die Frist */
  }
  if (since < TIMING.deepForce && !(typeof idle === "number" && idle >= TIMING.idleNeeded)) {
    setTimeout(() => deepTick().catch(() => {}), TIMING.deepRetry);
    return;
  }
  dlog.info(L(`[novabird-db] Tiefenabgleich startet (Leerlauf ${idle ?? "?"} s, ${Math.round(since / 60000)} Min nach dem Start)`, `[novabird-db] Deep comparison starts (idle ${idle ?? "?"} s, ${Math.round(since / 60000)} min after start)`));
  const pause = indexer.pauseMs;
  indexer.pauseMs = Math.max(pause, 150); // sanft: längere Pausen zwischen den Paketen
  try {
    const deep = await indexer.reconcile({ deep: true });
    // nur einen vollständigen Abgleich als erledigt merken (angehalten oder Index kaputt: bald erneut, nicht erst in 7 Tagen)
    if (!indexer.stopped && !brokenInfo) await metaSet("last_deep", Date.now());
    lastCatchUp = { ...(lastCatchUp ?? { at: Date.now() }), deep };
    if (deep?.added) console.info("[novabird-db] Tiefenabgleich:", deep);
  } finally {
    indexer.pauseMs = pause;
  }
}

/** Mails nachholen, die die Ereignisse verpasst haben (nur nach fertigem Erstlauf, nicht während eines Laufs oder im angehaltenen Zustand). */
async function catchUpNow() {
  if (brokenInfo) return null; // Index als beschädigt erkannt: nicht hineinschreiben (wie runIndex, deepTick, refreshVocab)
  if (!indexer || !initialDone || status.phase === "folder" || status.phase === "stopped") {
    dlog.info(L(`[novabird-db] Nachholen übersprungen (${!indexer ? "nicht bereit" : !initialDone ? "Erstlauf noch nicht fertig" : "Indizierung läuft oder ist angehalten"})`,
      `[novabird-db] Catch-up skipped (${!indexer ? "not ready" : !initialDone ? "first run not finished" : "indexing running or paused"})`));
    return null;
  }
  dlog.info(L("[novabird-db] Nachholen und Abgleich starten", "[novabird-db] Starting catch-up and comparison"));
  const r = await indexer.catchUp();
  const rec = await indexer.reconcile(); // rückwirkend einsortierte Mails: Ordner mit abweichender Mailzahl neu durchgehen
  const bodies = await indexer.fillBodies(); // Mailtexte, die Betterbird inzwischen lokal hat (statt Ordner neu durchzublättern)
  // Der wöchentliche Tiefenabgleich läuft getrennt im Leerlauf (deepTick)
  lastCatchUp = { at: Date.now(), ...r, reconcile: rec, bodies };
  if (r.added || rec.added || rec.rescanned) console.info("[novabird-db] Nachgeholt:", lastCatchUp);
  if (r.added || rec.added || rec.rescanned || bodies.filled) refreshVocab("Nachholen").catch(() => {});
  return lastCatchUp;
}

// ---- Eigene Wortliste für die Zusammensetzungen (vocab_words) ------------------------------------------
// Ersetzt bei der Suche die fts5vocab-Sicht, die für jeden neuen Suchbegriff den ganzen Volltextindex durchgehen muss
// (in großen echten Postfächern weit über eine Sekunde). Aufgefrischt nur, wenn sich der Index geändert hat: nach Indexläufen,
// nach dem Nachholen und alle 10 Min im Leerlauf (≥ 60 s). Bis zum ersten Bauen sucht die DB wie bisher in der Sicht.
let vocabBusy = false;
async function indexMark() {
  const [r] = await db.select("SELECT max(id) AS m, count(*) AS c FROM messages", [], ["m", "c"]);
  return `${r?.m ?? 0}/${r?.c ?? 0}`;
}
async function refreshVocab(reason, { needIdle = false } = {}) {
  if (!caps || caps.ftsMode === "fts4" || !indexer || brokenInfo || !initialDone || vocabBusy) return false;
  if (status.phase === "folder" || status.phase === "stopped") return false;
  vocabBusy = true;
  try {
    const mark = await indexMark();
    if (caps.vocabWords && mark === String((await metaGet("vocab_words_mark")) ?? "")) return false; // nichts geändert
    if (needIdle) {
      let idle = null;
      try {
        idle = await db.idleSeconds();
      } catch {
        /* ohne Leerlauferkennung: nicht im Hintergrund auffrischen */
      }
      if (!(typeof idle === "number" && idle >= 60)) return false;
    }
    const t0 = performance.now();
    await indexer.enqueue(() => refreshVocabWords(db)); // seriell mit dem Schreiben des Indexers
    await metaSet("vocab_words_mark", mark);
    caps.vocabWords = true;
    dlog.info(L(`[novabird-db] Wortliste aufgefrischt (${reason}) in ${Math.round(performance.now() - t0)} ms`, `[novabird-db] Word list refreshed (${reason}) in ${Math.round(performance.now() - t0)} ms`));
    return true;
  } catch (e) {
    dlog.error(L("[novabird-db] Wortliste", "[novabird-db] Word list"), e);
    return false;
  } finally {
    vocabBusy = false;
  }
}
setInterval(() => refreshVocab("Leerlauf", { needIdle: true }).catch(() => {}), 10 * 60_000);

// Absender-Index (schema.js createAuthorIndex) für einen schon bestehenden Index: nicht beim Start (in sehr großen Postfächern
// auf langsamen Platten Minuten, Suchen warteten so lange), sondern einmalig im Leerlauf, seriell mit dem Schreiben des
// Indexers. Bis dahin sucht von:Name wie bisher über die Tabelle.
let authorIndexBusy = false;
let authorIndexFailed = false; // einmal gescheitert (Platte voll, nur lesbar …): in dieser Sitzung nicht alle 10 Min erneut
async function buildAuthorIndex() {
  if (!caps || caps.authorIndex || !indexer || brokenInfo || !initialDone || authorIndexBusy || authorIndexFailed) return false;
  if (status.phase === "folder" || status.phase === "stopped") return false;
  let idle = null;
  try {
    idle = await db.idleSeconds();
  } catch {
    /* ohne Leerlauferkennung: nicht im Hintergrund anlegen */
  }
  if (!(typeof idle === "number" && idle >= 60)) return false;
  authorIndexBusy = true;
  try {
    const t0 = performance.now();
    const ok = await indexer.enqueue(() => createAuthorIndex(db));
    if (ok) caps.authorIndex = true;
    else authorIndexFailed = true;
    dlog.info(L(`[novabird-db] Absender-Index ${ok ? "angelegt" : "nicht angelegt"} in ${Math.round(performance.now() - t0)} ms`, `[novabird-db] Sender index ${ok ? "created" : "not created"} in ${Math.round(performance.now() - t0)} ms`));
    return ok;
  } finally {
    authorIndexBusy = false;
  }
}
setInterval(() => buildAuthorIndex().catch(() => {}), 10 * 60_000);

// Anhang-Durchgang (attach/reader.js): Text aus Anhängen lokal gespeicherter Mails, neueste zuerst, nur im Leerlauf (≥ 60 s ohne
// Eingabe), seriell mit dem Schreiben des Indexers. Solange es offene Mails gibt, alle 30 s ein Paket, sonst alle 5 Minuten nachsehen.
let attachBusy = false;
let attachWorker = null;
let attachTimer = null;
let attachIndexReady = false; // Teilindex für offene Anhänge in dieser Sitzung angelegt
let attachFailedAt = 0; // letzter Worker-Fehler (dann eine Stunde Pause)
async function attachTick(force = false) {
  clearTimeout(attachTimer);
  let left = false;
  try {
    if (!caps?.attachFts || !attachText || !indexer || brokenInfo || !initialDone || attachBusy) return;
    if (status.phase === "folder" || status.phase === "stopped") return;
    if (!force) {
      let idle = null;
      try {
        idle = await db.idleSeconds();
      } catch {
        /* ohne Leerlauferkennung: nicht im Hintergrund */
      }
      if (!(typeof idle === "number" && idle >= TIMING.idleNeeded)) {
        left = true;
        return;
      }
    }
    attachBusy = true;
    if (!attachIndexReady) {
      await indexer.enqueue(() => createAttachIndex(db)); // Teilindex erst jetzt (nicht beim Start)
      attachIndexReady = true;
    }
    attachWorker ??= new AttachWorker(messenger.runtime.getURL("db/attach/worker.js"));
    const api = {
      resolveMessages: (items) => messenger.novabirdDb.resolveMessages(items),
      listAttachments: (id) => messenger.messages.listAttachments(id),
      getAttachmentFile: (id, part) => messenger.messages.getAttachmentFile(id, part),
    };
    const r = await attachPass(db, api, attachWorker, (stmts) => indexer.enqueue(() => db.batch(stmts)), {
      log: dlog,
      shouldStop: () => !attachText || status.phase === "folder" || status.phase === "stopped" || Boolean(brokenInfo),
    });
    left = r.left;
    if (r.failed) {
      // Worker geht gerade nicht (pdf.js nicht ladbar …): Mails bleiben offen, neuer Versuch erst in einer Stunde
      attachFailedAt = Date.now();
      dlog.warn(L("[novabird-db] Anhänge: Lesen ging nicht, neuer Versuch in einer Stunde", "[novabird-db] Attachments: reading failed, next try in an hour"));
    }
    if (r.read && debugLog) dlog.info(L(`[novabird-db] Anhänge: ${r.done} Mails, ${r.read} Anhänge gelesen`, `[novabird-db] Attachments: ${r.done} mails, ${r.read} attachments read`));
  } catch (e) {
    dlog.error(L("[novabird-db] Anhänge", "[novabird-db] Attachments"), e);
  } finally {
    attachBusy = false;
    const failedRecently = Date.now() - attachFailedAt < 60 * 60_000;
    attachTimer = setTimeout(() => attachTick().catch(() => {}), failedRecently ? 60 * 60_000 : left ? 30_000 : 5 * 60_000);
  }
}
attachTimer = setTimeout(() => attachTick().catch(() => {}), 3 * 60_000);

// Ein Lauf zur Zeit: ein zweiter Aufruf (Doppelklick auf „Fortsetzen“, Saat-Durchgang während des Laufs) wartet auf den
// laufenden statt jeden Ordner parallel ein zweites Mal durchzugehen
let runningIndex = null;
async function runIndex(force = false, opts = {}) {
  while (runningIndex) await runningIndex.catch(() => {});
  runningIndex = runIndexOnce(force, opts);
  try {
    return await runningIndex;
  } finally {
    runningIndex = null;
  }
}
async function runIndexOnce(force, { reread = false } = {}) {
  if (brokenInfo || !indexer) return; // unbrauchbarer Index: erst nach dem Neuaufbau
  startedAt = Date.now();
  lastLogged = 0;
  await indexer.fullRun({ force, reread });
  if (status.phase === "done" && !initialDone) {
    await db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('initial_done', '1')");
    await db.execute("INSERT OR REPLACE INTO meta(key, value) VALUES ('last_deep', ?)", [String(Date.now())]); // frisch gelesen: Tiefenabgleich erst in einer Woche
    initialDone = true;
  }
  // Neuaufbau vollständig: die zur Seite gelegte alte Indexdatei jetzt löschen
  if (status.phase === "done" && initialDone && (await db.hasAside().catch(() => false))) {
    await db.deleteAside().catch((e) => dlog.error(L("[novabird-db] alte Indexdatei", "[novabird-db] old index file"), e));
    dlog.info(L("[novabird-db] alte Indexdatei gelöscht (Neuaufbau vollständig)", "[novabird-db] old index file deleted (rebuild complete)"));
  }
  pushStatus();
  clearCompoundCache();
  if (status.phase === "done") refreshVocab("Indexlauf").catch(() => {});
  if (status.phase === "done" && (await ensureSeedPass().catch((e) => (dlog.error(L("[novabird-db] Saatliste", "[novabird-db] Seed list"), e), false)))) return { ...(await repo.stats(db)), status };
  // Nachholen/Abgleich erst eine Minute nach dem Lauf, damit Betterbird beim Start nicht zusätzlich belastet wird
  if (status.phase === "done") setTimeout(() => catchUpNow().catch((e) => dlog.error(L("[novabird-db] Nachholen", "[novabird-db] Catch-up"), e)), 60_000);
  return { ...(await repo.stats(db)), status };
}

let myEmails = [];

async function loadMyEmails() {
  const out = new Set();
  try {
    for (const a of await messenger.accounts.list(false)) {
      for (const i of a.identities ?? []) if (i.email) out.add(i.email.toLowerCase());
    }
  } catch {
    /* ohne Identitäten: "von mir" findet dann nichts */
  }
  return [...out];
}

/** Adressbuch-Suche für die Namensauflösung (MV2: properties, MV3: vCard). */
async function lookupContacts(name) {
  try {
    const nodes = await messenger.contacts.quickSearch(name);
    return nodes
      .map((n) => {
        if (n.properties) return { name: n.properties.DisplayName ?? "", email: n.properties.PrimaryEmail ?? "" };
        const v = n.vCard ?? "";
        return {
          name: /^FN[^:]*:(.*)$/im.exec(v)?.[1]?.trim() ?? "",
          email: /^EMAIL[^:]*:(.*)$/im.exec(v)?.[1]?.trim() ?? "",
        };
      })
      .filter((c) => c.email);
  } catch {
    return [];
  }
}

async function stopIndexing() {
  indexer?.stop();
  await indexer?.queue;
  return { ok: true };
}

function resumeIndexing() {
  if (status.phase === "folder") return { ok: true }; // läuft schon
  runIndex().catch((e) => console.error("[novabird-db] Fortsetzen", e));
  return { ok: true };
}

const searchOptions = {
  get myEmails() {
    return myEmails;
  },
  get compoundMode() {
    return compoundMode;
  },
  get langs() {
    return parserLangs;
  },
  get dateOrder() {
    return /^en-us/.test(uiLang()) ? "mdy" : "dmy";
  },
  lookupContacts,
};

async function doSearch(msg, input) {
  const t0 = performance.now();
  const res = await search(db, caps, input, { ...searchOptions, sort: msg.sort ?? "date", limit: msg.limit ?? 200 });
  return { ...res, ms: Math.round(performance.now() - t0) };
}

async function logQuery(text) {
  if (!logSearches || !text) return;
  const { searchLog = [] } = await messenger.storage.local.get({ searchLog: [] });
  if (searchLog.at(-1)?.q === text) return;
  searchLog.push({ t: Date.now(), q: text });
  await messenger.storage.local.set({ searchLog: searchLog.slice(-LOG_MAX) });
}

async function fullStatus() {
  const info = await db.info();
  return {
    ...(await repo.stats(db)),
    headersOnly: await repo.countHeadersOnly(db),
    sizeBytes: info.sizeBytes,
    sqliteVersion: info.sqliteVersion,
    ftsMode: caps?.ftsMode,
    fts5Loaded: info.fts5Loaded,
    compoundMode,
    parserLangs,
    termsFts: Boolean(caps?.termsFts),
    termsVocab: termsVocab?.size ?? 0,
    vocabWords: Boolean(caps?.vocabWords),
    attachText,
    attach: caps?.attachFts ? await attachStats(db).catch(() => null) : null,
    logSearches,
    debugLog,
    lastCatchUp,
    failedFolders: [...(indexer?.failedFolders.values() ?? [])].map((f) => f.name),
    paused: status.phase === "stopped",
    status,
  };
}

/** Für andere Add-ons: Kann der Index jetzt Suchen beantworten? (nicht während des Aufbaus, nicht leer) */
// Meldet dem NovaBird-Conversation jede Änderung von "usable" (Aufbau beginnt/endet, Fehler), damit er nicht regelmäßig fragen muss.
// Fehler (Add-on nicht installiert) werden ignoriert.
async function pushStatus() {
  try {
    const s = await externalStatus();
    if (s.usable === lastPushedUsable) return;
    lastPushedUsable = s.usable;
    for (const target of CONVERSATION_PILOTS) {
      messenger.runtime.sendMessage(target, { type: "status", usable: s.usable, version: s.version, api: s.api, broken: s.broken }).catch(() => {});
    }
  } catch {
    /* ignorieren */
  }
}

// Mailzahl für den Status anderer Add-ons: zwischengespeichert. NovaBird-Conversation fragt bei jeder Konversation mit einer
// Zeitgrenze von 300 ms – ein COUNT(*) über einen Index mit Millionen Mails (dazu MIN/MAX) riss sie und ließ Conversation den
// Index bis zu 10 min meiden. Nach dem ersten Mal wird die Zahl höchstens jede Minute im Hintergrund aufgefrischt.
let countCache = { n: 0, at: 0, busy: false };
async function cachedMessageCount() {
  const refresh = async () => {
    countCache.busy = true;
    try {
      const [r] = await db.select("SELECT COUNT(*) AS n FROM messages", [], ["n"]);
      countCache = { n: r?.n ?? 0, at: Date.now(), busy: false };
    } finally {
      countCache.busy = false;
    }
  };
  if (!countCache.at) await refresh();
  else if (Date.now() - countCache.at > 60_000 && !countCache.busy) refresh().catch(() => {});
  return countCache.n;
}

async function externalStatus() {
  let messages = 0;
  try {
    messages = await cachedMessageCount();
    // leerer Zwischenstand (z. B. gleich nach dem Löschen/Neuaufbau): billig nachsehen, ob es schon Mails gibt
    if (!messages && (await db.select("SELECT 1 AS x FROM messages LIMIT 1", [], ["x"])).length) {
      countCache.at = 0;
      messages = await cachedMessageCount();
    }
  } catch {
    /* Datenbank nicht lesbar: ping darf nie werfen */
  }
  const indexing = status.phase === "folder";
  return {
    ok: true,
    version: messenger.runtime.getManifest().version,
    api: API_VERSION, // Schnittstellenversion; fehlt bei NovaBird-DB < 1.0.2 (dann gilt die Programmversion)
    features: ["search", "fields", "folderId", "includeTrash", "sort", "suggest", "limit1000000", "conversation"],
    ready: Boolean(caps) && status.phase !== "error",
    indexing,
    messages,
    initialDone,
    // nutzbar erst, wenn der Erstlauf einmal komplett fertig war (sonst bleibt der NovaBird-Search bei Gloda)
    usable: Boolean(caps) && status.phase !== "error" && messages > 0 && !indexing && initialDone,
    ftsMode: caps?.ftsMode,
    broken: brokenInfo ? brokenInfo.reason : null, // corrupt | newer, solange der Index unbrauchbar ist
  };
}

const ready = start().then(() => pushStatus()).catch((e) => {
  console.error("[novabird-db] Start fehlgeschlagen", e);
  status = { phase: "error", error: String(e?.message ?? e) };
  pushStatus();
});

// Für die semantische Suche (semantic/main.js im selben Add-on): Lesezugriff auf den Index, Leerlauf und Status
globalThis.novabirdDbInternal = {
  db,
  ready,
  idleSeconds: () => db.idleSeconds(),
  usable: async () => (await externalStatus()).usable,
  // Bedeutungs-Treffer mit denselben Bedingungen wie die Wortsuche filtern (von:, Zeitraum, Anhang …); null = keine
  filterIds: (text, ids, { includeTrash = false, folderId = null, drop = [] } = {}) =>
    filterIds(db, caps, String(text ?? ""), ids, { ...searchOptions, includeTrash, folderId, drop }),
  // „Beste zuerst“ mit Bedeutungstreffern (Suchleiste, background.js): gleiche Regeln wie im Kern
  fuseBest,
  bestThenDate,
  sortSemByAge,
};

messenger.runtime.onMessage.addListener((msg) => {
  const run = async () => {
    await ready;
    switch (msg?.type) {
      case "novabird-db:debug":
        return { info: await db.info(), caps, status, stats: await repo.stats(db), includeFolders, includeAccounts };
      case "novabird-db:folders": {
        const acc = await messenger.accounts.list(true);
        return acc.map((a) => ({ name: a.name, type: a.type, folders: (a.rootFolder ? a.rootFolder.subFolders : a.folders)?.map((f) => ({ name: f.name, id: f.id, path: f.path, type: f.type })) }));
      }
      case "novabird-db:fullRun":
        return runIndex(Boolean(msg.force));
      case "novabird-db:setFolders":
        includeFolders = msg.folders ?? [];
        if (msg.accounts) await messenger.storage.local.set({ includeAccounts: msg.accounts });
        await messenger.storage.local.set({ includeFolders });
        await loadSettings();
        return { includeFolders, includeAccounts };
      case "novabird-db:search":
        return doSearch(msg, msg.query ?? msg.text);
      case "novabird-db:removeChip":
        return doSearch(msg, removeChip(msg.query, msg.chipId));
      case "novabird-db:open": {
        const row = msg.row;
        const list = await messenger.messages.query({ headerMessageId: row.header_msg_id });
        const hit = list.messages.find((m) => (m.folder?.id ?? "") === row.folder_id) ?? list.messages[0];
        if (!hit) return { error: "Mail nicht gefunden" };
        await messenger.messageDisplay.open({ messageId: hit.id, location: "tab" });
        return { ok: true };
      }
      case "novabird-db:conversation": // nur Test/Debug (dieselbe Abfrage wie der externe Befehl "conversation")
        return await findConversation(db, msg);
      case "novabird-db:status":
        return fullStatus();
      case "novabird-db:headersOnlyFolders": {
        // Einstellungsseite, Reiter „Index“: wo liegen die Mails ohne Volltext? (Kontoname statt account1 …)
        const names = new Map((await messenger.accounts.list(false)).map((a) => [a.id, a.name]));
        const rows = await repo.headersOnlyByFolder(db);
        return rows.map((r) => ({ ...r, account: names.get(r.accountId) ?? r.accountId }));
      }
      case "novabird-db:showFolder": {
        // Ordner im aktuellen Mail-Tab öffnen (MV2: Konto + Pfad aus der Ordner-ID „account1:/INBOX“ bzw. folder.id)
        const id = String(msg.folderId ?? "");
        const i = id.indexOf(":/");
        if (i < 0) return { ok: false };
        const [tab] = await messenger.mailTabs.query({ active: true, currentWindow: true }).catch(() => []);
        const target = tab ?? (await messenger.mailTabs.query({}))[0];
        if (!target) return { ok: false };
        // Ordner-ID „account1://INBOX“ = Konto + „:/“ + Pfad „/INBOX“ (slice(i + 1) ergab „//INBOX“: Ordner nicht gefunden)
        await messenger.mailTabs.update(target.id, { displayedFolder: { accountId: id.slice(0, i), path: id.slice(i + 2) } });
        await messenger.tabs.update(target.id, { active: true });
        return { ok: true };
      }
      case "novabird-db:ping": // Einstellungsseite, Reiter „Suche“: derselbe Status wie für die Suchleiste
        return externalStatus();
      case "novabird-db:setCompoundMode":
        return setCompoundMode(msg.mode);
      case "novabird-db:setAttachText": {
        attachText = msg.on !== false;
        await messenger.storage.local.set({ attachText });
        if (attachText) setTimeout(() => attachTick(true).catch(() => {}), 1000);
        return { ok: true, attachText };
      }
      case "novabird-db:getEvents":
        return events.filter((e) => e.n > (Number(msg.since) || 0));
      case "novabird-db:clearEvents":
        events.length = 0;
        await messenger.storage.local.remove("eventLog");
        return { ok: true };
      case "novabird-db:catchUp":
        return (await catchUpNow()) ?? { skipped: true };
      case "novabird-db:debugForget": {
        // nur für Tests: die N neuesten (oder mit oldest:true die ältesten) Einträge aus dem Index entfernen, um „verpasste Mails“ nachzustellen
        const rows = await db.select(`SELECT header_msg_id, folder_id FROM messages ORDER BY date ${msg.oldest ? "ASC" : "DESC"} LIMIT ?`, [Number(msg.count) || 1], ["h", "f"]);
        await repo.deleteMessages(db, caps, rows.map((r) => ({ headerMessageId: r.h, folderId: r.f })));
        return { removed: rows.length };
      }
      case "novabird-db:stop":
        return stopIndexing();
      case "novabird-db:resume":
        return resumeIndexing();
      // --- Wartung ---
      case "novabird-db:reindex":
        await rebuildSafely(); // alte Datei zur Seite, neu aufbauen, danach alte löschen
        return { ok: true };
      case "novabird-db:delete":
        indexer?.stop();
        await indexer?.queue;
        await db.deleteIndex();
        await db.deleteAside().catch(() => {});
        brokenInfo = null;
        status = { phase: "deleted" };
        await init();
        return { ok: true };
      case "novabird-db:maintain": {
        const before = (await db.info()).sizeBytes;
        await repo.cleanupOrphans(db, caps);
        await db.execute("VACUUM");
        return { sizeBefore: before, sizeAfter: (await db.info()).sizeBytes };
      }
      // --- Suchprotokoll ---
      case "novabird-db:logQuery":
        return logQuery(String(msg.text ?? "").trim());
      case "novabird-db:getLog":
        return (await messenger.storage.local.get({ searchLog: [] })).searchLog;
      case "novabird-db:clearLog":
        await messenger.storage.local.set({ searchLog: [] });
        return { ok: true };
      case "novabird-db:setParserLangs": {
        const next = sanitizeLangs(msg.langs) ?? defaultParserLangs();
        parserLangs = next;
        await messenger.storage.local.set({ parserLangs: next });
        return { parserLangs };
      }
      case "novabird-db:setLogging":
        logSearches = Boolean(msg.on);
        await messenger.storage.local.set({ logSearches });
        return { logSearches };
      case "novabird-db:setDebug":
        debugLog = Boolean(msg.on);
        if (indexer) indexer.debug = debugLog;
        await messenger.storage.local.set({ debugLog });
        return { debugLog };
      default:
        return undefined;
    }
  };
  if (!msg?.type?.startsWith("novabird-db:")) return undefined;
  return run().catch((e) => ({ error: String(e?.message ?? e) }));
});

// Schnittstelle für andere Add-ons. Nur Absender aus ALLOWED_EXTERNAL (je Absender erlaubte Befehle); lesend außer stop/resume
// (Indexlauf anhalten/fortsetzen, ändert keine Daten). Die Absender-ID gibt ein Add-on selbst an: ein fremdes Add-on mit
// derselben ID ginge nur, wenn das echte nicht installiert ist (bewusst hingenommen, ein solches Add-on könnte ohnehin mehr).
//   {type:"ping"}                                   -> Status (siehe externalStatus)
//   {type:"progress"}                               -> {indexing, paused, done, total, percent, folder}
//   {type:"stop"} / {type:"resume"}                 -> Indexlauf anhalten bzw. fortsetzen
//   {type:"search", text, limit?, includeTrash?, sort?, fields?, folderId?} -> {rows:[{header_msg_id, folder_id, date}], chips, suggest}; sort: "date" (Standard) | "relevance";
//     suggest = null | { text: korrigierte Anfrage („Meinten Sie …?“, nur bei 0 Treffern und FTS5), words:[{term, options}] }
messenger.runtime.onMessageExternal.addListener((msg, sender) => handleExternal(msg, sender?.id));

// Ab NovaBird-Search 2.0 ist die Suchleiste Teil dieses Add-ons: sie ruft dieselbe Schnittstelle direkt auf (background.js der Suche).
globalThis.novabirdDbLocal = (msg) => handleExternal(msg, SEARCH_CALLER) ?? Promise.resolve({ ok: false, error: "nicht erlaubt" });

function handleExternal(msg, senderId) {
  const allowed = ALLOWED_EXTERNAL[senderId];
  if (!allowed) return undefined;
  if (allowed !== "*" && !allowed.includes(msg?.type)) return Promise.resolve({ ok: false, error: "nicht erlaubt" });
  const run = async () => {
    await ready;
    switch (msg?.type) {
      case "ping":
        return externalStatus();
      case "progress": {
        // Leichtgewichtig (keine Datenbankabfrage): Fortschritt des laufenden Indexlaufs
        const indexing = status.phase === "folder";
        const paused = status.phase === "stopped";
        const { done, total, folder } = lastProgress;
        return {
          ok: true,
          indexing,
          paused,
          done: indexing || paused ? done : 0,
          total: indexing || paused ? total : null,
          percent: (indexing || paused) && total ? Math.min(100, Math.round((done / total) * 100)) : null,
          folder: indexing || paused ? folder : null,
        };
      }
      case "stop":
        return stopIndexing();
      case "resume":
        return resumeIndexing();
      case "search": {
        const res = await search(db, caps, String(msg.text ?? ""), {
          ...searchOptions,
          sort: ["relevance", "best"].includes(msg.sort) ? msg.sort : "date",
          ageLevel: ["off", "normal", "strong"].includes(msg.ageLevel) ? msg.ageLevel : "normal",
          limit: Math.min(Number(msg.limit) || 1000, 1000000),
          includeTrash: Boolean(msg.includeTrash),
          folderId: msg.folderId ? String(msg.folderId) : null, // optional: nur dieser Ordner („Aktueller Ordner“)
          fields: Array.isArray(msg.fields) ? msg.fields : null, // optional: ["from","to","subject","body"] (Teilmenge)
          drop: Array.isArray(msg.drop) ? msg.drop.slice(0, 50).map(String) : [], // in der Leiste abgewählte Chips (IDs aus chips)
          // optional: Haken/Zeitfenster der Suchleiste – gefiltert wird in der Abfrage, also vor der Höchstzahl
          filters: msg.filters && typeof msg.filters === "object" ? {
            unread: msg.filters.unread === true,
            attachment: msg.filters.attachment === true,
            dateFrom: Number.isFinite(Number(msg.filters.dateFrom)) && msg.filters.dateFrom != null ? Number(msg.filters.dateFrom) : undefined,
            dateTo: Number.isFinite(Number(msg.filters.dateTo)) && msg.filters.dateTo != null ? Number(msg.filters.dateTo) : undefined,
          } : undefined,
        });
        return {
          ok: true,
          more: Boolean(res.more), // es gibt mehr Treffer als limit (Liste gekürzt)
          chips: res.chips,
          empty: res.empty,
          suggest: res.suggest ? { text: res.suggest.text, words: res.suggest.words } : null,
          rows: res.rows.map((r) => ({ header_msg_id: r.header_msg_id, folder_id: r.folder_id, date: r.date })),
          // „Beste zuerst“ (sort: best): IDs der besten (oben in rows) und die besten 100 nach Relevanz mit bm25-Wert,
          // damit die Suchleiste Bedeutungstreffer nach denselben Regeln einmischen kann
          bestIds: res.bestIds ?? [],
          relevant: (res.relevant ?? []).map((r) => ({ header_msg_id: r.header_msg_id, folder_id: r.folder_id, date: r.date, score: r.score })),
          age: res.age, // { level, neutral }: dieselbe Abwertung älterer Mails für die Bedeutungstreffer
          partial: res.partial ? { missing: res.partial.missing } : null, // 0 Treffer mit allen Wörtern: Treffer ohne je ein Wort
        };
      }
      case "hints": {
        // „Warum nicht mehr?“: gäbe es Treffer im Papierkorb/Spam, außerhalb des Zeitfensters, in anderen Ordnern, in allen Feldern
        const f = msg.filters && typeof msg.filters === "object" ? msg.filters : {};
        const hints = await searchHints(db, caps, String(msg.text ?? ""), {
          ...searchOptions,
          includeTrash: Boolean(msg.includeTrash),
          folderId: msg.folderId ? String(msg.folderId) : null,
          fields: Array.isArray(msg.fields) ? msg.fields : null,
          drop: Array.isArray(msg.drop) ? msg.drop.slice(0, 50).map(String) : [],
          filters: {
            unread: f.unread === true,
            attachment: f.attachment === true,
            dateFrom: Number.isFinite(Number(f.dateFrom)) && f.dateFrom != null ? Number(f.dateFrom) : undefined,
            dateTo: Number.isFinite(Number(f.dateTo)) && f.dateTo != null ? Number(f.dateTo) : undefined,
          },
        });
        return { ok: true, hints };
      }
      case "conversation": {
        // Konversation einer Nachricht aus dem Index (für den NovaBird-Conversation); nur bei nutzbarem Index
        if (!(await externalStatus()).usable) return { ok: false, error: "Index nicht bereit", usable: false };
        return await findConversation(db, {
          headerMessageId: msg.headerMessageId,
          folderId: msg.folderId ? String(msg.folderId) : undefined,
          fallback: msg.fallback ?? msg.subjectFallback,
          fallbackDays: msg.fallbackDays,
          fallbackPeople: msg.fallbackPeople,
          mine: Array.isArray(msg.mine) ? msg.mine.slice(0, 50) : [],
          limit: msg.limit,
        });
      }
      default:
        return { ok: false, error: "unbekannter Befehl" };
    }
  };
  return run().catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
}

// Täglich nachholen (zusätzlich zum Nachholen nach jedem Erstlauf/Neustart)
messenger.alarms.create("novabird-db-catchup", { delayInMinutes: 60, periodInMinutes: 360 });
messenger.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "novabird-db-catchup") {
    catchUpNow().catch((e) => console.error("[novabird-db] Nachholen", e));
    deepTick().catch((e) => console.error("[novabird-db] Tiefenabgleich", e)); // nur wenn fällig (7 Tage)
  }
});
