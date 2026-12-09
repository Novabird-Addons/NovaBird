// Warum eine Mail nicht gefunden wurde – die Fälle aus der Bewertung vom 07.12.2026 (RC4): Weitergeleitetes, Zitate,
// Signatur, Nummern, seltene Wörter, Rückfall „ein Wort weniger“. Indexiert wie im Add-on (toRecord → upsertMessages).
import { describe, expect, it } from "vitest";
import { createNodeAdapter } from "./helpers/node-adapter.js";
import { migrate, repository, search, searchHints, refreshVocabWords } from "../src/search.js";
import { toRecord } from "../src/indexer/record.js";
import { splitBody, isForwardSubject } from "../src/text/clean.js";
import { numberTokens, joinedNumber } from "../src/text/numbers.js";
import { parseQuery } from "../src/parser/parseQuery.js";

const NOW = new Date(2026, 11, 7, 12, 0);

describe("splitBody", () => {
  it("Thunderbird-Weiterleitung: Inhalt und Kopfzeilen sind Weitergeleitetes", () => {
    const p = splitBody({ plain: "Hallo, siehe unten.\n\n-------- Weitergeleitete Nachricht --------\nBetreff: Strom\nDatum: 1.12.2026\nVon: Stadtwerke <info@sw.de>\nAn: Ich\n\nIhre Vertragsnummer lautet 4711." }, { subject: "WG: Strom" });
    expect(p.own).toBe("Hallo, siehe unten.");
    expect(p.forwarded).toContain("Vertragsnummer lautet 4711");
    expect(p.forwarded).toContain("Stadtwerke");
    expect(p.quoted).toBe("");
  });
  it("Outlook-Weiterleitung (WG:) mit Von:/Gesendet:", () => {
    const p = splitBody({ plain: "Zur Info\n\nVon: Hans Huber <hans@lieferant.de>\nGesendet: Montag, 1. Dezember 2026 09:00\nAn: Petra\nBetreff: Angebot\n\nAngebot über 12 Hochbeete." }, { subject: "WG: Angebot" });
    expect(p.own).toBe("Zur Info");
    expect(p.forwarded).toContain("Hochbeete");
    expect(p.forwarded).toContain("Hans Huber");
  });
  it("Antwort (AW:) mit Outlook-Kopf: Rest ist Zitat", () => {
    const p = splitBody({ plain: "Passt so.\n\nVon: Jonas\nGesendet: Montag\nAn: Firma\nBetreff: Speiseplan\n\nAlter Inhalt" }, { subject: "AW: Speiseplan" });
    expect(p.own).toBe("Passt so.");
    expect(p.forwarded).toBe("");
    expect(p.quoted).toContain("Alter Inhalt");
  });
  it("Zitat mit > und „Am … schrieb“", () => {
    const p = splitBody({ plain: "Passt mir.\n\nAm 01.12.2026 um 10:00 schrieb Max Muster:\n> Treffen wir uns im Gasthaus Krone?" }, { subject: "AW: Termin" });
    expect(p.own).toBe("Passt mir.");
    expect(p.quoted).toContain("Gasthaus Krone");
  });
  it("HTML-Zitatblock", () => {
    const p = splitBody({ html: '<p>Neu</p><blockquote type="cite"><p>Alt und wichtig</p></blockquote>' });
    expect(p.own).toBe("Neu");
    expect(p.quoted).toContain("Alt und wichtig");
  });
  it("Signatur bleibt durchsuchbar, Weiterleitung danach auch", () => {
    const p = splitBody({ plain: "Text\n-- \nDr. Muster · Tel. 0170 1234567\n\n-------- Forwarded Message --------\nSubject: X\n\nInhalt der Weiterleitung" });
    expect(p.own).toBe("Text");
    expect(p.signature).toContain("0170 1234567");
    expect(p.forwarded).toContain("Inhalt der Weiterleitung");
  });
  it("Weiterleitungs-Betreff", () => {
    for (const s of ["WG: x", "Fwd: x", "FW: x", "TR: x", "[Liste] Fwd: x", "RV: x"]) expect(isForwardSubject(s), s).toBe(true);
    for (const s of ["AW: x", "Re: x", "Wg. Termin", "Fwdx"]) expect(isForwardSubject(s), s).toBe(false);
  });
});

describe("Nummern", () => {
  it("zusammengezogen, Ländervorwahl auch mit 0, IBAN; keine Kalenderdaten", () => {
    const t = numberTokens("Kundennummer 99-123-456, Tel. +49 170 1234567, IBAN DE89 3704 0044 0532 0130 00, am 01.12.2026, Fax 0711/987654");
    const set = new Set(t.split(" "));
    for (const x of ["99123456", "491701234567", "01701234567", "de89370400440532013000", "0711987654"]) expect(set.has(x), x).toBe(true);
    expect(set.has("01122026")).toBe(false);
  });
  it("kurze Zahlen und Einzelzahlen bleiben weg", () => {
    expect(numberTokens("Seite 1 von 2, 12 Stück")).toBe("");
  });
  it("Nummer mit Jahreszahl vorn ist kein Zeitraum („2026-4711“, „RE-2026-0815“), echte Jahre schon", () => {
    for (const lang of ["de", "en", "fr", "es"]) {
      const q = parseQuery("2026-4711", { langs: [lang], now: NOW });
      expect(q.dateFrom, lang).toBe(null);
      expect(q.phrases, lang).toEqual(["2026 4711"]);
    }
    expect(parseQuery("RE-2026-0815", { now: NOW }).dateFrom).toBe(null);
    expect(parseQuery("im Jahr 2025", { now: NOW }).dateFrom).not.toBe(null);
    expect(parseQuery("2026-03-12", { now: NOW }).dateFrom).not.toBe(null);
  });
  it("joinedNumber für Anfragen", () => {
    expect(joinedNumber("99 123 456")).toBe("99123456");
    expect(joinedNumber("erp software")).toBe(null);
    expect(joinedNumber("1 2")).toBe(null);
  });
});

describe("Suche: Fälle, die früher nichts fanden", async () => {
  const db = createNodeAdapter();
  const caps = await migrate(db);
  let n = 0;
  const mk = (subject, plain, extra = {}) => {
    const h = {
      headerMessageId: `m${++n}@x`, folder: { accountId: "a", path: "/INBOX", name: "INBOX", type: "inbox" }, date: new Date(+NOW - n * 86_400_000),
      author: extra.author ?? "Petra Klein <petra@firma.de>", recipients: extra.to ?? ["Ich <ich@home.de>"], subject, read: true, flagged: false, tags: [],
    };
    return toRecord(h, { content: { plain }, attachments: [] });
  };
  await repository.upsertMessages(db, caps, [
    mk("WG: Unterlagen", "Hallo, siehe unten.\n\n-------- Weitergeleitete Nachricht --------\nBetreff: Strom\n\nIhre Vertragsnummer lautet 4711. Stromlieferung ab Januar."),
    mk("AW: Termin", "Passt mir.\n\nAm 01.12.2026 um 10:00 schrieb Max Muster:\n> Treffen wir uns im Gasthaus Krone?"),
    mk("WG: Angebot", "Zur Info\n\nVon: Hans Huber <hans@lieferant.de>\nGesendet: Montag, 1. Dezember 2026 09:00\nAn: Petra Klein\nBetreff: Angebot\n\nAngebot über 12 Hochbeete aus Lärchenholz."),
    mk("Rechnung Dezember", "Anbei die Stromrechnung für Dezember, Kundennummer 99-123-456."),
    mk("Projekt", "Der Wartungsvertrag für die ERP-Software läuft aus.", { to: ["Bernd Schmidt <bernd@kunde.de>"] }),
    mk("Kontakt", "Ruf an: +49 170 1234567"),
    mk("Heizung", "Der Ofen wird am Montag geliefert. Rechnung folgt.", { to: ["Anna Müller <anna@ofenbau.de>"] }),
    mk("Heizung 2", "Der Ofen wurde geliefert."),
    mk("Server", "Die Wartung am Samstag ist erledigt."),
  ], +NOW);
  await refreshVocabWords(db);
  const c = { ...caps, vocabWords: true };
  const find = (text, opts = {}) => search(db, c, text, { now: NOW, sort: "best", ...opts });
  const subjects = async (text, opts) => (await find(text, opts)).rows.map((r) => r.subject).sort();

  it("Weitergeleitetes (Thunderbird und Outlook) wird gefunden", async () => {
    expect(await subjects("Stromlieferung")).toEqual(["WG: Unterlagen"]);
    expect(await subjects("4711")).toEqual(["WG: Unterlagen"]);
    expect(await subjects("Hochbeete")).toEqual(["WG: Angebot"]);
    expect(await subjects("Huber")).toEqual(["WG: Angebot"]);
  });
  it("Zitierter Text wird gefunden", async () => {
    expect(await subjects("Gasthaus Krone")).toEqual(["AW: Termin"]);
  });
  it("Nummern in anderer Schreibweise", async () => {
    expect(await subjects("99123456")).toEqual(["Rechnung Dezember"]);
    expect(await subjects("99-123-456")).toEqual(["Rechnung Dezember"]);
    expect(await subjects("01701234567")).toEqual(["Kontakt"]);
    expect(await subjects("0170 1234567")).toEqual(["Kontakt"]);
    expect(await subjects("99 123 456")).toEqual(["Rechnung Dezember"]); // mit Leerzeichen getippt
    expect(await subjects("+49 170 1234567")).toEqual(["Kontakt"]);
  });
  it("Empfängername als Wort (alle Felder)", async () => {
    expect(await subjects("müller rechnung ofen")).toEqual(["Heizung"]);
  });
  it("seltenes Wort: Wortmitte und Tippfehler, auch wenn es nur in einer Mail steht", async () => {
    const r = await find("vertrag");
    expect(r.rows.map((x) => x.subject).sort()).toEqual(["Projekt", "WG: Unterlagen"]); // Wartungsvertrag + Vertragsnummer
    const t = await find("Wartungsvetrag");
    expect(t.rows).toEqual([]);
    expect(t.suggest?.text).toBe("wartungsvertrag");
  });
  it("Rückfall: ein Wort zu viel → Treffer mit den übrigen, fehlendes Wort genannt", async () => {
    const r = await find("Rechnung Dezember Strom bezahlt");
    expect(r.rows.map((x) => x.subject)).toEqual(["Rechnung Dezember"]);
    expect(r.partial?.missing).toEqual(["bezahlt"]);
  });
  it("Tippfehler bei mehreren Wörtern: Vorschlag UND Rückfall", async () => {
    const r = await find("Rechnug Dezember Strom");
    expect(r.suggest?.text).toBe("rechnung Dezember Strom");
    expect(r.partial?.missing).toEqual(["rechnug"]);
    expect(r.rows.map((x) => x.subject)).toEqual(["Rechnung Dezember"]);
  });
  it("Rückfall abschaltbar (partial: false), Vorschlag bleibt", async () => {
    const r = await find("Rechnug Dezember Strom", { partial: false });
    expect(r.rows).toEqual([]);
    expect(r.partial).toBe(null);
    expect(r.suggest?.text).toBe("rechnung Dezember Strom");
  });
  it("Rückfall nicht bei einem einzigen Wort und nicht, wenn alle Wörter treffen", async () => {
    expect((await find("Zebrastreifen")).partial).toBe(null);
    expect((await find("Ofen geliefert")).partial).toBe(null);
  });
  it("Rückfall behält Personen und Zeitraum", async () => {
    const r = await find("von Petra Ofen Zebrastreifen seit:2t");
    // „Heizung 2“ ist 8 Tage alt, „Heizung“ 7: beide außerhalb von 2 Tagen → nichts, auch im Rückfall
    expect(r.rows).toEqual([]);
  });

  it("Hinweise: Papierkorb, Zeitfenster, Ordner, Felder, nur Kopfdaten", async () => {
    const trash = (subject, plain, type) => {
      const r = mk(subject, plain);
      return { ...r, folderId: `a:///${type}`, folderName: type, folderType: type };
    };
    await repository.upsertMessages(db, caps, [trash("Alt", "Kaminholz bestellt", "trash")], +NOW);
    const h = await searchHints(db, c, "Kaminholz", { now: NOW });
    expect(h.trash).toBe(true);
    const r = await searchHints(db, c, "Ofen", { now: NOW, filters: { dateFrom: +NOW - 86_400_000 } });
    expect(r.range).toBe(true);
    const f = await searchHints(db, c, "Ofen", { now: NOW, folderId: "a:///trash" });
    expect(f.folder).toBe(true);
    const fl = await searchHints(db, c, "Schmidt", { now: NOW, fields: ["from", "subject", "body"] });
    expect(fl.fields).toBe(true);
    const none = await searchHints(db, c, "Ofen", { now: NOW });
    expect(none).toMatchObject({ trash: false, range: false, folder: false, fields: false });
    await repository.upsertMessages(db, caps, [{ ...mk("Nur Kopf", ""), bodyHash: "headers-only" }], +NOW);
    expect((await searchHints(db, c, "Ofen", { now: NOW })).headersOnly).toBe(1);
  });
});
