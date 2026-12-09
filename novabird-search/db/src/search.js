// Einstiegspunkt für die Suchleiste:
//   Freitext -> parseQuery -> resolvePeople -> buildSearchSql -> Ergebnis + Chips

import { parseQuery, isEmptyQuery } from "./parser/parseQuery.js";
import { toChips, removeChip } from "./parser/chips.js";
import { resolvePeople } from "./query/resolvePeople.js";
import { buildSearchSql } from "./query/buildSql.js";
import { rerank, splitBest, bestThenDate, ageOptions, BEST_MAX } from "./query/rank.js";
import { norm } from "./util/normalize.js";
import { suggestForQuery } from "./query/suggest.js";
import { expandCompounds } from "./query/compounds.js";

/**
 * @param db      Adapter (Experiment-API oder Test)
 * @param caps    Ergebnis von migrate()
 * @param input   Freitext aus der Suchleiste ODER bereits geparste Anfrage
 *                (z. B. nach removeChip)
 * @param options { now, myEmails, sort, limit, offset, lookupContacts, includeTrash, langs, dateOrder, filters, ageLevel }
 *                ageLevel: Abwertung älterer Mails bei Relevanz ("off" | "normal" | "strong", Standard normal; query/rank.js)
 *                langs: Sprachen des Parsers (Standard ["de"]); dateOrder: "dmy" | "mdy" für 3/4/2026
 *                partial: false = bei 0 Treffern keinen Rückfall „ein Wort weniger“ versuchen (Standard: an)
 *                filters: { unread, attachment, dateFrom, dateTo } aus der Oberfläche (Haken, Zeitfenster) – wirken in der
 *                Abfrage selbst, also vor der Höchstzahl (wie getippte Angaben „ungelesen“, „anh:ja“, „seit:“)
 * Ergebnis zusätzlich more: true, wenn es mehr Treffer als limit gibt (die Liste ist dann gekürzt).
 */
export async function search(db, caps, input, options = {}) {
  const parsed = typeof input === "string" ? parseQuery(input, { now: options.now, langs: options.langs, dateOrder: options.dateOrder }) : input;
  const resolved = await resolvePeople(db, parsed, { ...options, authorIndex: caps.authorIndex });
  // Chips vor dem Abwählen: ihre IDs bleiben über alle Abwahlen gleich (gleicher Text), abgewählte sind markiert
  const drop = new Set(Array.isArray(options.drop) ? options.drop.map(String) : []);
  const chips = toChips(resolved, options.langs?.[0]).map((c) => (drop.has(c.id) ? { ...c, dropped: true } : c));
  const query = applyDrop(resolved, [...drop]);
  // Relevanz: breiter holen, dann mit Bonus für neuere Mails neu ordnen und kürzen
  const relevance = options.sort === "relevance" && caps.ftsMode !== "fts4";
  const limit = options.limit ?? 200;
  // Filter der Oberfläche nur in die Abfrage, nicht in die Chips (die Leiste zeigt ihre Haken selbst)
  const base = withFilters(query, options.filters);
  // Modus „Beim Indexieren“ (terms_de): die Zerlegung steckt im Index, keine Erweiterung aus der Wortliste nötig
  const termsIndex = options.compoundMode === "index" && caps.termsFts;
  // Komposita im Text: Suchbegriffe um Wörter aus der Wortliste erweitern, die den Begriff enthalten (nur für die SQL-Abfrage;
  // Chips bleiben unverändert)
  // Mit eigener Wortliste auch Wörter, die nur in einer Mail stehen („vertrag“ → „Wartungsvertrag“): gerade seltene Wörter sucht
  // man gezielt. Die Prüfung „Vorsatz ist selbst ein Wort“ (compounds.js) hält Zufallstreffer draußen.
  const minDoc = caps.vocabWords ? 1 : 2;
  const expand = async (q) => {
    if (termsIndex) return q;
    try {
      return await expandCompounds(db, caps, q, { minDoc });
    } catch {
      return q; // Wortliste fehlt (alter Index): ohne Erweiterung, Filter bleiben
    }
  };
  const age = ageOptions(base, options.ageLevel);
  const run = (sqlQuery, want = limit) => runQuery(db, caps, sqlQuery, { ...options, termsIndex, relevance, limit: want, age });
  let res = await run(await expand(base));
  // Keine Treffer: Treffer, denen genau ein Suchwort fehlt („Rechnung Dezember Strom bezahlt“ → mit 3 von 4 Wörtern, ohne
  // „bezahlt“). Personen, Zeitraum und Filter bleiben dabei immer bestehen.
  let partial = null;
  // Keine Treffer mit allen Wörtern: Tippfehler-Vorschlag aus der Wortliste (nur FTS5) – auch wenn der Rückfall danach Treffer
  // ohne ein Wort findet („Rechnug Dezember Strom“: Vorschlag „Rechnung“ UND Treffer ohne „rechnug“)
  const strictEmpty = !res.rows.length;
  // options.partial === false: ohne Rückfall (z. B. Android beim Tippen – dort lässt sich eine laufende Suche nicht abbrechen)
  if (strictEmpty && options.partial !== false && typeof input === "string" && caps.ftsMode !== "fts4") {
    const r = await partialMatches(base, expand, run, limit);
    if (r) ({ res, partial } = { res: r.res, partial: r.partial });
  }
  let suggest = null;
  if (strictEmpty && typeof input === "string") {
    try {
      suggest = await suggestForQuery(db, caps, query, input);
    } catch {
      suggest = null; // Wortliste fehlt (alter Index) -> kein Vorschlag
    }
  }
  const { rows, bestIds, relevant, more } = res;
  return { query, chips, rows, bestIds, relevant, more, empty: isEmptyQuery(query), suggest, age, partial };
}

/** Höchstzahl der Suchwörter für den Rückfall „ein Wort weniger“ (je Wort eine Abfrage). */
export const PARTIAL_MAX_WORDS = 8;

/**
 * Rückfall bei 0 Treffern: je Suchwort (ODER-Gruppe bzw. Phrase) die Suche ohne dieses Wort. Nur, wenn es mindestens zwei
 * Suchwörter gibt. Ergebnis: { res, partial: { missing: [Wort, …] } } mit den Treffern aller Varianten (Wörter, ohne die es
 * Treffer gibt, nach Trefferzahl) oder null.
 */
async function partialMatches(base, expand, run, limit) {
  const items = [
    ...base.terms.map((g, i) => ({ kind: "terms", i, label: labelOf(base, g) })),
    ...base.phrases.map((p, i) => ({ kind: "phrases", i, label: p })),
  ];
  if (items.length < 2 || items.length > PARTIAL_MAX_WORDS) return null;
  const variants = [];
  for (const it of items) {
    const q = { ...base, [it.kind]: base[it.kind].filter((_, j) => j !== it.i) };
    const r = await run(await expand(q), limit);
    if (r.rows.length) variants.push({ label: it.label, r });
  }
  if (!variants.length) return null;
  variants.sort((a, b) => b.r.rows.length - a.r.rows.length);
  // zusammenführen: nach Datum (neueste zuerst), jede Mail einmal; beste Treffer aus allen Varianten nach Bewertung
  const seen = new Map();
  for (const v of variants) for (const row of v.r.rows) if (!seen.has(row.header_msg_id)) seen.set(row.header_msg_id, row);
  const rows = [...seen.values()].sort((a, b) => b.date - a.date || b.id - a.id).slice(0, limit);
  const relevant = variants.flatMap((v) => v.r.relevant).sort((a, b) => (a.score ?? 0) - (b.score ?? 0));
  const keep = new Set(rows.map((r) => r.header_msg_id));
  const bestIds = [...new Set(variants.flatMap((v) => v.r.bestIds))].filter((id) => keep.has(id)).slice(0, BEST_MAX);
  // „Beste zuerst“: die besten oben, wie bei der normalen Suche
  const ordered = bestIds.length ? [...bestIds.map((id) => seen.get(id)), ...rows.filter((r) => !bestIds.includes(r.header_msg_id))] : rows;
  return {
    res: { rows: ordered, bestIds, relevant: relevant.slice(0, 100), more: variants.some((v) => v.r.more) },
    partial: { missing: variants.map((v) => v.label) },
  };
}

/** Anzeigewort einer ODER-Gruppe: das getippte Wort, zu dem einer ihrer Stämme passt (sonst der erste Stamm). */
function labelOf(q, group) {
  const words = q.words ?? [];
  const hit = words.find((w) => group.some((s) => norm(w).startsWith(norm(s))));
  return hit ?? group[0];
}

/**
 * Eine Abfrage samt „Beste zuerst“ bzw. Relevanz-Sortierung (Kern von search, auch für die Rückfälle).
 * Ergebnis: { rows, bestIds, relevant, more }.
 */
async function runQuery(db, caps, sqlQuery, options) {
  const { limit, relevance, termsIndex, age } = options;
  // einen Treffer mehr holen als erlaubt: so ist ohne teures Zählen bekannt, ob die Liste gekürzt ist
  const mainOpts = { ...options, sort: relevance ? "relevance" : "date", termsIndex, dedupe: false }; // Kopien: selectUnique
  const skip = Math.max(0, Math.floor(Number(options.offset) || 0)); // Seiten: erst nach dem Entfernen der Kopien überspringen
  const copies = options.dedupe === false; // alle Kopien zeigen (Aufrufer will sie ausdrücklich)
  const got = await selectUnique(db, (n, offset) => buildSearchSql(sqlQuery, caps, { ...mainOpts, limit: n, offset }), skip + (relevance ? Math.max(limit * 3, 600) : limit + 1), copies);
  let rows = got.rows.slice(skip);
  const more = rows.length > limit || got.cut;
  rows = relevance ? rerank(rows, options.now ? +options.now : Date.now(), age).slice(0, limit) : rows.slice(0, limit);
  // „Beste zuerst“: die Liste nach Datum wie sonst, dazu eine kleine Relevanz-Abfrage über alle Treffer; deren starke
  // Treffer stehen oben. relevant (die besten 100 nach Relevanz) brauchen die Aufrufer, um Bedeutungstreffer einzumischen.
  let bestIds = [];
  let relevant = [];
  // Ohne Suchwort (nur von:/an:/Zeitraum …) gibt es keine Bewertung und damit keine „besten“: die zweite Abfrage entfällt
  // (sie wiederholte sonst nur die Liste nach Datum – bei „von:name“ im großen Postfach doppelte Zeit).
  const relBuild = (n, offset) => buildSearchSql(sqlQuery, caps, { ...options, sort: "relevance", termsIndex, dedupe: false, limit: n, offset });
  if (options.sort === "best" && caps.ftsMode !== "fts4" && rows.length && relBuild(1, 0).ranked) {
    const now = options.now ? +options.now : Date.now();
    relevant = rerank((await selectUnique(db, relBuild, 300, copies)).rows, now, age).slice(0, 100);
    ({ rows, bestIds } = bestThenDate(splitBest(relevant, { now, age }), rows));
  }
  return { rows, bestIds, relevant, more };
}

/**
 * „Warum nicht (mehr) gefunden?“ – nach der Suche, für die Hinweise unter der Leiste: gäbe es Treffer, wenn …
 *   trash:   … Papierkorb und Spam mit durchsucht würden
 *   range:   … das Zeitfenster der Leiste (Heute, 3/7/30 Tage) auf „Alle“ stünde
 *   folder:  … alle Ordner statt nur des aktuellen durchsucht würden
 *   fields:  … alle Felder (Von, An, Betreff, Text) durchsucht würden
 * headersOnly: Mails im durchsuchten Bereich, deren Text nicht im Index ist (IMAP ohne Offline-Kopie), höchstens 10.000.
 * Jede Probe fragt nur, ob es eine Mail gibt (LIMIT 1), die Treffer der Suche selbst zählen nicht mit (andere Bedingung).
 */
export async function searchHints(db, caps, input, options = {}) {
  const parsed = typeof input === "string" ? parseQuery(input, { now: options.now, langs: options.langs, dateOrder: options.dateOrder }) : input;
  const query = applyDrop(await resolvePeople(db, parsed, { ...options, authorIndex: caps.authorIndex }), options.drop);
  const out = { trash: false, range: false, folder: false, fields: false, headersOnly: 0 };
  if (isEmptyQuery(query)) return out;
  let base = withFilters(query, options.filters);
  try {
    if (!(options.compoundMode === "index" && caps.termsFts)) base = await expandCompounds(db, caps, base, { minDoc: caps.vocabWords ? 1 : 2 });
  } catch {
    // ohne Erweiterung
  }
  const termsIndex = options.compoundMode === "index" && caps.termsFts;
  const probe = async (q, opts) => {
    const { sql, params, columns } = buildSearchSql(q, caps, { ...options, termsIndex, ...opts, sort: "date", dedupe: false, limit: 1, offset: 0 });
    return (await db.select(sql, params, columns)).length > 0;
  };
  const folderId = options.folderId || null;
  if (!options.includeTrash && !folderId && !query.folder) {
    out.trash = (await probe({ ...base, folder: { type: "trash" } }, { includeTrash: true })) || (await probe({ ...base, folder: { type: "junk" } }, { includeTrash: true }));
  }
  const f = options.filters ?? {};
  if (f.dateFrom != null || f.dateTo != null) {
    out.range = await probe(withFilters(await expandSafe(db, caps, query, termsIndex), { ...f, dateFrom: undefined, dateTo: undefined }), { folderId });
  }
  if (folderId) out.folder = await probe(base, { folderId: null });
  const chosen = Array.isArray(options.fields) ? new Set(options.fields) : null;
  if (chosen && chosen.size && chosen.size < 4) out.fields = await probe(base, { folderId, fields: null });
  // Mails ohne Text im Index (Teilindex idx_messages_headers_only); gezählt bis 10.000
  const rows = await db.select(
    `SELECT count(*) AS n FROM (SELECT 1 FROM messages WHERE body_hash = 'headers-only'${folderId ? " AND folder_id = ?" : ""} LIMIT 10000)`,
    folderId ? [String(folderId)] : [],
    ["n"],
  );
  out.headersOnly = Number(rows[0]?.n) || 0;
  return out;
}

async function expandSafe(db, caps, q, termsIndex) {
  if (termsIndex) return q;
  try {
    return await expandCompounds(db, caps, q, { minDoc: caps.vocabWords ? 1 : 2 });
  } catch {
    return q;
  }
}

// Kopien derselben Nachricht (gleiche Message-ID in mehreren Ordnern): bevorzugt Posteingang > Archiv > Gesendet > Rest >
// Papierkorb/Spam – dieselbe Wahl wie vorher ROW_NUMBER() in SQL.
const FOLDER_RANK = { inbox: 0, archives: 1, sent: 2, trash: 9, junk: 9 };
const folderRank = (type) => FOLDER_RANK[type] ?? 3;

/**
 * Treffer ohne Kopien: die Abfrage (build(n, offset), ohne dedupe) liefert sortiert, hier bleibt je Message-ID die erste
 * Stelle, belegt mit der bevorzugten Kopie. Vorher nummerierte SQL (ROW_NUMBER) alle Treffer, bevor LIMIT griff – im großen
 * Postfach Sekunden („von:jeff“ 1,2 Mio. Mails: 9,4 s → 0,4 s). Viele Kopien (z. B. Gmail „Alle Nachrichten“): weitere
 * Seiten, höchstens 5. cut: abgebrochen, obwohl es weitere Treffer gibt (dann gilt die Liste als gekürzt). copies: Kopien
 * behalten (eine Abfrage, wie dedupe: false).
 */
export async function selectUnique(db, build, want, copies = false) {
  if (copies) {
    const { sql, params, columns } = build(want, 0);
    return { rows: await db.select(sql, params, columns), cut: false };
  }
  const page = Math.max(want * 2, 200);
  const out = [];
  const at = new Map();
  let offset = 0;
  let full = false;
  for (let round = 0; round < 5; round++) {
    const { sql, params, columns } = build(page, offset);
    const rows = await db.select(sql, params, columns);
    for (const r of rows) {
      const i = at.get(r.header_msg_id);
      if (i === undefined) {
        at.set(r.header_msg_id, out.length);
        out.push(r);
      } else if (folderRank(r.folder_type) < folderRank(out[i].folder_type)) {
        out[i] = r;
      }
    }
    offset += rows.length;
    full = rows.length === page;
    if (!full || out.length >= want) break;
  }
  return { rows: out.slice(0, want), cut: full && out.length < want };
}

/**
 * Filter der Oberfläche in die Anfrage übernehmen (strenger gewinnt): unread/attachment nur „ja“ (true), Zeitraum in ms
 * (dateFrom inklusiv, dateTo exklusiv). Unbekanntes oder Ungültiges wird ignoriert.
 */
export function withFilters(query, filters) {
  if (!filters || typeof filters !== "object") return query;
  const q = { ...query };
  if (filters.unread === true) q.unread = true;
  if (filters.attachment === true) q.hasAttachment = true;
  const from = Number(filters.dateFrom);
  const to = Number(filters.dateTo);
  if (filters.dateFrom != null && Number.isFinite(from)) q.dateFrom = q.dateFrom == null ? from : Math.max(q.dateFrom, from);
  if (filters.dateTo != null && Number.isFinite(to)) q.dateTo = q.dateTo == null ? to : Math.min(q.dateTo, to);
  return q;
}

/**
 * Bedeutungssuche: ihre Kandidaten (Message-IDs) auf dieselben Bedingungen wie die Wortsuche beschränken – von:/an:/
 * beteiligt, Zeitraum, Anhang(-typ), Status, Schlagwort, Ordner –, ohne die Suchwörter selbst und ohne Wort-Ausschlüsse.
 * Ergebnis: Set der erlaubten IDs oder null, wenn die Anfrage außer Suchwörtern keine Bedingung hat.
 */
export async function filterIds(db, caps, input, ids, options = {}) {
  const parsed = typeof input === "string" ? parseQuery(input, { now: options.now, langs: options.langs, dateOrder: options.dateOrder }) : input;
  // Wörter (auch „nicht X“ als Ausschluss) bleiben der Bedeutung überlassen: „Server nicht erreichbar“ ist ein Satz, kein Filter
  const query = { ...applyDrop(await resolvePeople(db, parsed, { ...options, authorIndex: caps.authorIndex }), options.drop), terms: [], phrases: [], subjectTerms: [], exclude: [] };
  if (isEmptyQuery(query)) return null;
  const allowed = new Set();
  for (let i = 0; i < ids.length; i += 500) {
    const { sql, params, columns } = buildSearchSql(query, caps, { ...options, sort: "date", limit: -1, offset: 0, dedupe: false, onlyIds: ids.slice(i, i + 500) });
    for (const r of await db.select(sql, params, columns)) allowed.add(r.header_msg_id);
  }
  return allowed;
}

/**
 * In der Suchleiste abgewählte Chips (IDs aus toChips derselben Anfrage) aus der Anfrage nehmen. Eine natürlich geschriebene
 * Person („von ABC“) wird dabei wieder Suchbegriff – gemeint war das Wort, nicht der Absender. Unbekannte IDs: ignoriert.
 */
export function applyDrop(query, drop) {
  if (!Array.isArray(drop) || !drop.length) return query;
  // von hinten nach vorn: sonst verschöben sich die Indizes der Listen
  const ids = [...new Set(drop.map(String))].sort((a, b) => (Number(b.split(":")[1]) || 0) - (Number(a.split(":")[1]) || 0));
  let q = query;
  for (const id of ids) {
    const [kind, arg] = id.split(":");
    const person = ["from", "to", "involves"].includes(kind) ? q[kind]?.[Number(arg)] : null;
    if (["from", "to", "involves", "tag", "subject", "phrase", "term", "exclude"].includes(kind) && !(Number(arg) >= 0)) continue; // splice(NaN) träfe das erste
    try {
      q = removeChip(q, id);
    } catch {
      continue;
    }
    if (person?.loose) {
      const { word, terms, extra } = person.loose;
      if (!q.words.includes(word)) q.words.push(word);
      for (const g of [terms, extra].filter(Boolean)) {
        if (!q.terms.some((h) => h.length === g.length && g.every((t) => h.includes(t)))) q.terms.push(g);
      }
    }
  }
  return q;
}

export { parseQuery } from "./parser/parseQuery.js";
export { toChips, removeChip } from "./parser/chips.js";
export { buildSearchSql } from "./query/buildSql.js";
export { rerank, recencyWeight, ageWeight, ageOptions, sortSemByAge, AGE_LEVELS, splitBest, fuseBest, bestThenDate, BEST_MAX } from "./query/rank.js";
export { suggestForQuery, editDistance, similarWords } from "./query/suggest.js";
export { compoundsOf, expandCompounds, clearCompoundCache, refreshVocabWords, vocabWordsBuiltAt, VOCAB_TABLE, VOCAB_VIEW } from "./query/compounds.js";
export { resolvePeople } from "./query/resolvePeople.js";
export { migrate, createAuthorIndex, hasAuthorIndex } from "./db/schema.js";
export * as repository from "./db/repository.js";
export { createExperimentAdapter } from "./db/adapter.js";
