// Text aus Anhängen für den Suchindex (attach_fts). Läuft im Worker (attach/worker.js), in Tests direkt unter Node.
// Anhänge sind fremde Daten: jede Stufe hat eine Größengrenze, Fehler liefern einfach keinen Text. Kein Netz, keine Ausführung.
//   PDF                       pdf.js (db/lib, „legacy“), nur Textebene – eingescannte Seiten (Bilder) haben keinen Text
//   Word/Excel/PowerPoint     docx/xlsx/pptx (Office Open XML) und odt/ods/odp (OpenDocument): ZIP mit XML, eigener Leser
//   Text                      txt, csv, tsv, md, log, ics, vcf, xml, json, html, rtf

export const MAX_FILE_BYTES = 25 * 1024 * 1024; // größere Anhänge werden nicht gelesen
export const MAX_ENTRY_BYTES = 40 * 1024 * 1024; // je entpackter ZIP-Eintrag (Schutz vor „ZIP-Bomben“)
export const MAX_ZIP_TOTAL = 80 * 1024 * 1024; // alle entpackten Einträge eines Anhangs zusammen
export const MAX_TEXT_CHARS = 200_000; // je Anhang
export const MAX_PDF_PAGES = 300;

const EXT = {
  pdf: "pdf",
  docx: "docx", docm: "docx", dotx: "docx", dotm: "docx",
  xlsx: "xlsx", xlsm: "xlsx", xltx: "xlsx",
  pptx: "pptx", pptm: "pptx", ppsx: "pptx",
  odt: "odf", ott: "odf", ods: "odf", ots: "odf", odp: "odf", otp: "odf",
  txt: "text", csv: "text", tsv: "text", md: "text", log: "text", ics: "text", vcf: "text", xml: "text", json: "text",
  html: "html", htm: "html",
  rtf: "rtf",
};
const TYPES = [
  [/^application\/pdf$/i, "pdf"],
  [/wordprocessingml/i, "docx"],
  [/spreadsheetml/i, "xlsx"],
  [/presentationml/i, "pptx"],
  [/opendocument\.(text|spreadsheet|presentation)/i, "odf"],
  [/^text\/html$/i, "html"],
  [/^(application|text)\/rtf$/i, "rtf"],
  [/^text\/(plain|csv|calendar|vcard|x-vcard|markdown|tab-separated-values|xml)$/i, "text"],
];

/** Art eines Anhangs nach Dateiendung (zuerst) oder Inhaltstyp; null = wird nicht gelesen. */
export function kindOf(name, contentType) {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(String(name ?? ""))?.[1]?.toLowerCase();
  if (ext && EXT[ext]) return EXT[ext];
  for (const [re, k] of TYPES) if (re.test(String(contentType ?? ""))) return k;
  return null;
}

/** Text eines Anhangs (Uint8Array/ArrayBuffer). options.pdfjs: geladenes pdf.js-Modul (nur für PDF nötig). */
export async function extractText(data, name, contentType, options = {}) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) return "";
  const kind = kindOf(name, contentType);
  let text = "";
  switch (kind) {
    case "pdf":
      text = await pdfText(bytes, options.pdfjs);
      break;
    case "docx":
      text = await zipXmlText(bytes, (n) => /^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(n));
      break;
    case "xlsx":
      text = await xlsxText(bytes);
      break;
    case "pptx":
      text = await zipXmlText(bytes, (n) => /^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/.test(n));
      break;
    case "odf":
      text = await zipXmlText(bytes, (n) => n === "content.xml");
      break;
    case "html":
      text = htmlText(decodeText(bytes));
      break;
    case "rtf":
      text = rtfText(decodeText(bytes, "windows-1252"));
      break;
    case "text":
      text = decodeText(bytes);
      break;
    default:
      return "";
  }
  return tidy(text).slice(0, MAX_TEXT_CHARS);
}

function tidy(s) {
  return String(s ?? "")
    .replace(/\u0000/g, "")
    .replace(/[ \t ]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** UTF-8 (mit BOM-Erkennung), bei ungültigen Bytes Windows-1252. */
export function decodeText(bytes, fallback = "windows-1252") {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(fallback).decode(bytes);
  }
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

/** XML (Office/OpenDocument) zu Text: Absatz- und Zeilenenden werden Zeilenumbrüche, Tabellenzellen Leerzeichen. */
export function xmlText(xml) {
  return decodeEntities(
    String(xml)
      .replace(/<(w:tab|text:tab|text:s)\b[^>]*\/?>/g, " ")
      .replace(/<\/(w:p|a:p|text:p|text:h|w:tr|table:table-row|row)>|<(w:br|a:br|text:line-break)\b[^>]*\/?>/g, "\n")
      .replace(/<\/(w:tc|table:table-cell|c)>/g, " ")
      .replace(/<[^>]+>/g, ""),
  );
}

function htmlText(html) {
  return decodeEntities(
    String(html)
      .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

/** RTF grob zu Text: Steuerwörter und Gruppen mit \* entfernen, \'hh und \uN umsetzen. */
export function rtfText(rtf) {
  let s = String(rtf);
  if (!s.startsWith("{\\rtf")) return "";
  // Gruppen mit Zusatzdaten (Schriften, Farben, Bilder, Stile) entfernen – einfach geschachtelt genügt für Text
  for (let i = 0; i < 4; i++) s = s.replace(/\{\\(\*|fonttbl|colortbl|stylesheet|info|pict|object|themedata|datastore)[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "");
  s = s
    .replace(/\\'([0-9a-f]{2})/gi, (m, h) => new TextDecoder("windows-1252").decode(new Uint8Array([parseInt(h, 16)])))
    .replace(/\\u(-?\d+)\??/g, (m, n) => String.fromCharCode((Number(n) + 65536) % 65536))
    .replace(/\\(par|line|row)\b ?/g, "\n")
    .replace(/\\(tab|cell)\b ?/g, " ")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/\\([{}\\])/g, "$1")
    .replace(/[{}]/g, "");
  return s;
}

// ------------------------------------------------------------ ZIP (Office/OpenDocument)

function u16(b, o) {
  return b[o] | (b[o + 1] << 8);
}
function u32(b, o) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

/** Einträge des Zentralverzeichnisses: [{ name, method, compSize, size, offset }] (ohne ZIP64). */
export function zipEntries(b) {
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (u32(b, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return [];
  const count = u16(b, eocd + 10);
  let p = u32(b, eocd + 16);
  const out = [];
  const dec = new TextDecoder("utf-8");
  for (let n = 0; n < count && n < 5000 && p + 46 <= b.length; n++) {
    if (u32(b, p) !== 0x02014b50) break;
    const method = u16(b, p + 10);
    const compSize = u32(b, p + 20);
    const size = u32(b, p + 24);
    const nameLen = u16(b, p + 28);
    const extraLen = u16(b, p + 30);
    const commentLen = u16(b, p + 32);
    const offset = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    out.push({ name, method, compSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** Eintrag entpacken (gespeichert oder Deflate), höchstens MAX_ENTRY_BYTES; sonst null. */
export async function zipRead(b, e, budget = { left: MAX_ZIP_TOTAL }) {
  if (u32(b, e.offset) !== 0x04034b50) return null;
  const start = e.offset + 30 + u16(b, e.offset + 26) + u16(b, e.offset + 28);
  const comp = b.subarray(start, start + e.compSize);
  if (comp.length !== e.compSize) return null;
  if (e.method === 0) {
    if (comp.length > MAX_ENTRY_BYTES || comp.length > budget.left) return null;
    budget.left -= comp.length;
    return comp;
  }
  if (e.method !== 8 || typeof DecompressionStream === "undefined") return null;
  const limit = Math.min(MAX_ENTRY_BYTES, budget.left);
  const reader = new Blob([comp]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        return null; // zu groß entpackt
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
  budget.left -= total;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function zipXmlText(bytes, want) {
  const budget = { left: MAX_ZIP_TOTAL };
  const entries = zipEntries(bytes)
    .filter((e) => want(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const texts = [];
  for (const e of entries) {
    const data = await zipRead(bytes, e, budget);
    if (data) texts.push(xmlText(new TextDecoder("utf-8").decode(data)));
  }
  return texts.join("\n");
}

/** Excel: Texte (gemeinsame Zeichenketten, eingebettete Texte) und Zahlenwerte der Zellen. */
async function xlsxText(bytes) {
  const budget = { left: MAX_ZIP_TOTAL };
  const entries = zipEntries(bytes);
  const texts = [];
  const shared = entries.find((e) => e.name === "xl/sharedStrings.xml");
  if (shared) {
    const data = await zipRead(bytes, shared, budget);
    if (data) texts.push(xmlText(new TextDecoder("utf-8").decode(data).replace(/<\/si>/g, "</si>\n")));
  }
  const sheets = entries.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  for (const e of sheets) {
    const data = await zipRead(bytes, e, budget);
    if (!data) continue;
    const xml = new TextDecoder("utf-8").decode(data);
    const vals = [];
    // Zellen ohne t="s" (Verweis auf gemeinsame Zeichenkette): Zahlen und eingebettete Texte
    for (const m of xml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      if (/\bt="s"/.test(m[1])) continue;
      const v = /<v>([^<]*)<\/v>/.exec(m[2])?.[1] ?? /<t[^>]*>([^<]*)<\/t>/.exec(m[2])?.[1];
      if (v) vals.push(decodeEntities(v));
      if (vals.length > 50_000) break;
    }
    texts.push(vals.join(" "));
  }
  return texts.join("\n");
}

// ------------------------------------------------------------ PDF

async function pdfText(bytes, pdfjs) {
  if (!pdfjs) return "";
  const task = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false, // Inhaltsrichtlinie des Add-ons: kein eval
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch {
    await task.destroy?.().catch(() => {});
    return ""; // verschlüsselt, beschädigt …
  }
  const out = [];
  let chars = 0;
  try {
    const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
    for (let i = 1; i <= pages && chars < MAX_TEXT_CHARS; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const t = content.items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : " ")).join("");
      out.push(t);
      chars += t.length;
      page.cleanup();
    }
  } catch {
    // bis hierhin gelesenen Text behalten
  } finally {
    await (task.destroy?.() ?? doc.destroy?.())?.catch?.(() => {});
  }
  return out.join("\n");
}
