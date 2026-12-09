// Nummern in mehreren Schreibweisen auffindbar machen (wie „catenate_numbers“ bei Elasticsearch/Lucene): Ziffergruppen mit
// Leerzeichen, Bindestrich, Punkt oder Schrägstrich dazwischen werden zusätzlich zusammengezogen in den Index geschrieben.
//   „99-123-456“        → 99123456
//   „+49 170 1234567“   → 491701234567 und 01701234567 (Ländervorwahl durch 0 ersetzt)
//   „DE89 3704 0044 …“  → de89370400440532013000 (IBAN)
// Die Teile selbst stehen ohnehin im Text (unicode61 trennt an Satzzeichen). Kalenderdaten werden nicht zusammengezogen.

const GROUPS = /(?<![\p{L}\p{N}])(\+?)(\d{1,6}(?:[ \t./\-–]\d{1,8}){1,7})(?![\p{L}\p{N}])/gu;
const IBAN = /(?<![\p{L}\p{N}])([A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?)(?![\p{L}\p{N}])/g;
const DATE = /^(\d{1,2}[./-]\d{1,2}[./-](\d{2}|\d{4})|\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./]\d{1,2}\.?)$/;
export const MIN_DIGITS = 5;
export const MAX_NUMBER_TOKENS = 2000;

/** Zusammengezogene Nummern eines Texts, durch Leerzeichen getrennt (ohne Doppelte). */
export function numberTokens(text) {
  const s = String(text ?? "");
  if (!/\d/.test(s)) return "";
  const out = new Set();
  for (const m of s.matchAll(GROUPS)) {
    const raw = m[2];
    if (DATE.test(raw.trim())) continue;
    const parts = raw.split(/[ \t./\-–]/).filter(Boolean);
    const joined = parts.join("");
    if (parts.length < 2 || joined.length < MIN_DIGITS) continue;
    out.add(joined);
    // internationale Rufnummer: auch mit 0 statt Ländervorwahl („+49 170 …“ → „0170…“)
    if (m[1] === "+" && parts.length > 2) out.add("0" + parts.slice(1).join(""));
    if (out.size >= MAX_NUMBER_TOKENS) break;
  }
  for (const m of s.matchAll(IBAN)) {
    const joined = m[1].replace(/ /g, "").toLowerCase();
    if (/\d{6,}/.test(joined)) out.add(joined);
    if (out.size >= MAX_NUMBER_TOKENS) break;
  }
  // „+491701234567“ ohne Trenner: auch die Form mit 0 (nur deutsche Vorwahl sicher erkennbar)
  for (const m of s.matchAll(/(?<![\p{L}\p{N}])\+49(\d{6,13})(?![\p{L}\p{N}])/gu)) out.add("0" + m[1]);
  return [...out].join(" ");
}

/** Nummer einer Anfrage zusammengezogen („99-123-456“, „99 123 456“) oder null. */
export function joinedNumber(text) {
  const parts = String(text ?? "").split(/[ \t./\-–]+/).filter(Boolean);
  if (parts.length < 2 || !parts.every((p) => /^\d+$/.test(p))) return null;
  const joined = parts.join("");
  return joined.length >= MIN_DIGITS ? joined : null;
}
