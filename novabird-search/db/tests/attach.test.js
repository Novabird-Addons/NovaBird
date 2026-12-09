// Text aus Anhängen (attach/extract.js): Office, OpenDocument, PDF (pdf.js aus db/lib, falls vorhanden), RTF, Grenzen.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractText, kindOf, rtfText, zipEntries } from "../attach/extract.js";
import { attachPass, attachStats } from "../attach/reader.js";
import { createNodeAdapter } from "./helpers/node-adapter.js";
import { migrate, repository, search } from "../src/search.js";
import { toRecord } from "../src/indexer/record.js";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "attach");
const LIB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lib");
const read = (n) => new Uint8Array(fs.readFileSync(path.join(DIR, n)));

describe("Anhänge: Art", () => {
  it("nach Endung, sonst nach Inhaltstyp", () => {
    expect(kindOf("a.PDF")).toBe("pdf");
    expect(kindOf("Angebot.docx")).toBe("docx");
    expect(kindOf("x.bin", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe("xlsx");
    expect(kindOf("bild.jpg", "image/jpeg")).toBe(null);
    expect(kindOf("programm.exe", "application/octet-stream")).toBe(null);
  });
});

describe("Anhänge: Text", () => {
  it("Word (docx) mit Entities und Tabulator", async () => {
    const t = await extractText(read("angebot.docx"), "angebot.docx");
    expect(t).toContain("Angebot für Hochbeete");
    expect(t).toContain("Auftragsnummer 2026-4711 Lärche");
  });
  it("Excel (xlsx): gemeinsame Texte, Zahlen, eingebettete Texte – keine Verweisnummern", async () => {
    const t = await extractText(read("liste.xlsx"), "liste.xlsx");
    expect(t).toContain("Zahnarztpraxis Sonnenschein");
    expect(t).toContain("99123456");
    expect(t).toContain("Inline Text");
    expect(t.split(/\s+/)).not.toContain("0");
  });
  it("OpenDocument (odt)", async () => {
    const t = await extractText(read("bericht.odt"), "bericht.odt");
    expect(t).toBe("Protokoll\nSitzung des Elternbeirats");
  });
  it("RTF mit Umlauten", async () => {
    const t = await extractText(read("brief.rtf"), "brief.rtf");
    expect(t).toContain("Frau Müller");
    expect(t).toContain("Heizkörper");
    expect(t).not.toContain("Arial");
  });
  it("Text mit Windows-1252 statt UTF-8", async () => {
    const t = await extractText(new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65]), "notiz.txt");
    expect(t).toBe("Grüße");
  });
  it("ZIP-Bombe: zu groß entpackt → kein Text, kein Absturz", async () => {
    expect(zipEntries(read("bombe.docx")).length).toBe(1);
    expect(await extractText(read("bombe.docx"), "bombe.docx")).toBe("");
  });
  it("kaputte Dateien liefern leeren Text", async () => {
    expect(await extractText(new Uint8Array([1, 2, 3, 4]), "x.docx")).toBe("");
    expect(rtfText("kein rtf")).toBe("");
  });
  it.skipIf(!fs.existsSync(path.join(LIB, "pdf.min.mjs")))("PDF über pdf.js", async () => {
    globalThis.pdfjsWorker = await import(path.join(LIB, "pdf.worker.min.mjs"));
    const pdfjs = await import(path.join(LIB, "pdf.min.mjs"));
    const t = await extractText(read("rechnung.pdf"), "rechnung.pdf", "application/pdf", { pdfjs });
    expect(t).toContain("Rechnung Nr. 815 Kaminofen Montage");
    expect(await extractText(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]), "kaputt.pdf", "", { pdfjs })).toBe("");
  });
});

describe("Anhang-Durchgang", async () => {
  const db = createNodeAdapter();
  const caps = await migrate(db);
  const NOW = new Date(2026, 11, 7);
  const mk = (id, subject, att, extra = {}) => ({
    ...toRecord({ headerMessageId: id, folder: { accountId: "a", path: "/INBOX", name: "INBOX", type: "inbox" }, date: NOW, author: "A <a@x.de>", subject },
      { content: { plain: "siehe Anhang" }, attachments: att.map((name) => ({ name, contentType: "", size: 1 })) }),
    ...extra,
  });
  await repository.upsertMessages(db, caps, [
    mk("1@x", "Angebot", ["angebot.docx", "foto.jpg"]),
    mk("2@x", "Liste", ["liste.xlsx"]),
    mk("3@x", "Nur Kopf", ["bericht.odt"], { bodyHash: "headers-only" }),
    mk("4@x", "Kein Anhang", []),
  ], +NOW);
  const files = { "1@x": ["angebot.docx", "foto.jpg"], "2@x": ["liste.xlsx"], "3@x": ["bericht.odt"] };
  const fetched = [];
  const api = {
    resolveMessages: async (items) => items.map((it) => ({ id: it.headerMessageId, offline: it.headerMessageId !== "3@x" })),
    listAttachments: async (id) => files[id].map((name, i) => ({ name, partName: `1.${i + 2}`, contentType: "", size: 10 })),
    getAttachmentFile: async (id, part) => {
      const name = files[id][Number(part.split(".")[1]) - 2];
      fetched.push(name);
      const b = name.endsWith(".jpg") ? new Uint8Array([0xff, 0xd8]) : read(name);
      return { size: b.length, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
    },
  };
  const worker = { extract: (data, name, type) => extractText(data, name, type) };
  const write = (stmts) => db.batch(stmts);

  it("liest Anhänge lokaler Mails, überspringt Bilder und nicht lokale Mails, Text ist durchsuchbar", async () => {
    const r = await attachPass(db, api, worker, write);
    expect(r.done).toBe(3);
    expect(fetched.sort()).toEqual(["angebot.docx", "liste.xlsx"]); // Bild nicht geladen, nicht lokale Mail nicht angefasst
    expect(await attachStats(db)).toEqual({ read: 2, none: 1, open: 0 });
    const ids = async (q) => (await search(db, caps, q, { now: NOW })).rows.map((x) => x.header_msg_id).sort();
    expect(await ids("Hochbeete")).toEqual(["1@x"]);
    expect(await ids("Zahnarztpraxis")).toEqual(["2@x"]);
    expect(await ids("Elternbeirat")).toEqual([]);
    expect(await ids("2026-4711")).toEqual(["1@x"]);
    expect(await ids("20264711")).toEqual(["1@x"]); // Nummer zusammengezogen
    expect((await attachPass(db, api, worker, write)).done).toBe(0);
  });
  it("neuer Text der Mail setzt den Anhang-Zustand zurück", async () => {
    await repository.upsertMessages(db, caps, [mk("3@x", "Nur Kopf", ["bericht.odt"])], +NOW);
    expect((await attachStats(db)).open).toBe(1);
    api.resolveMessages = async (items) => items.map((it) => ({ id: it.headerMessageId, offline: true }));
    await attachPass(db, api, worker, write);
    expect((await search(db, caps, "Elternbeirat", { now: NOW })).rows.map((x) => x.header_msg_id)).toEqual(["3@x"]);
  });
});

describe("Anhang-Durchgang: Worker-Fehler", async () => {
  const db = createNodeAdapter();
  const caps = await migrate(db);
  const NOW = new Date(2026, 11, 7);
  const rec = toRecord({ headerMessageId: "w@x", folder: { accountId: "a", path: "/INBOX", name: "INBOX", type: "inbox" }, date: NOW, author: "A <a@x.de>", subject: "PDF" },
    { content: { plain: "anbei" }, attachments: [{ name: "rechnung.pdf", contentType: "application/pdf", size: 1 }] });
  await repository.upsertMessages(db, caps, [rec], +NOW);
  const api = {
    resolveMessages: async (items) => items.map(() => ({ id: 1, offline: true })),
    listAttachments: async () => [{ name: "rechnung.pdf", partName: "1.2", contentType: "application/pdf", size: 10 }],
    getAttachmentFile: async () => ({ size: 4, arrayBuffer: async () => new ArrayBuffer(4) }),
  };
  it("geht der Worker nicht, bleibt die Mail offen (kein Abhaken als „nichts lesbar“)", async () => {
    const broken = { extract: async () => { throw Object.assign(new Error("pdf.js nicht ladbar"), { worker: true }); } };
    const r = await attachPass(db, api, broken, (s) => db.batch(s));
    expect(r.failed).toBe(true);
    expect(await attachStats(db)).toEqual({ read: 0, none: 0, open: 1 });
  });
  it("Zeitüberschreitung eines Anhangs: Mail wird abgehakt (ohne Text), der Rest läuft weiter", async () => {
    const slow = { extract: async () => { throw Object.assign(new Error("timeout"), { timeout: true }); } };
    const r = await attachPass(db, api, slow, (s) => db.batch(s));
    expect(r.failed).toBe(false);
    expect(await attachStats(db)).toEqual({ read: 0, none: 1, open: 0 });
  });
});
