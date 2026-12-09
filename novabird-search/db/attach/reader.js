// Anhang-Durchgang des Suchindex: liest im Leerlauf den Text aus Anhängen (PDF, Office, OpenDocument, Text) in attach_fts.
// Nur Mails, die lokal vorliegen (keine IMAP-Mail wird dafür vom Server geladen). Neueste zuerst, in kleinen Paketen.
// Zustand je Mail in messages.attach_state: 0 offen, 1 gelesen, 2 nichts Lesbares/nicht lokal/Fehler (bei neuem Text der Mail
// setzt repository.js den Zustand wieder auf 0).
import { kindOf, MAX_FILE_BYTES } from "./extract.js";
import { numberTokens } from "../src/text/numbers.js";
import { foldDe } from "../src/util/normalize.js";
import { MAX_ATTACHMENT_TEXT_CHARS } from "../src/db/repository.js";

export const ATTACH_TIMEOUT_MS = 30_000; // je Anhang; danach wird der Worker beendet
export const BATCH = 20; // Mails je Durchgang
export const TICK_BUDGET_MS = 20_000; // Rechenzeit je Durchgang

/** Worker mit Zeitgrenze: hängt ein Anhang, wird der Worker beendet und beim nächsten Mal neu gestartet. */
export class AttachWorker {
  constructor(url) {
    this.url = url;
    this.worker = null;
    this.seq = 0;
    this.pending = new Map();
    this.idleTimer = null;
  }
  start() {
    if (this.worker) return this.worker;
    this.worker = new Worker(this.url, { type: "module" });
    this.worker.onmessage = (e) => {
      const p = this.pending.get(e.data?.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      clearTimeout(p.timer);
      // Fehler des Workers selbst (z. B. pdf.js nicht ladbar) melden statt „kein Text“: sonst gälte der Anhang als gelesen
      if (e.data.error) p.reject(Object.assign(new Error(String(e.data.error)), { worker: true }));
      else p.resolve(String(e.data.text ?? ""));
    };
    this.worker.onerror = () => this.stop(new Error("Worker-Fehler"));
    return this.worker;
  }
  stop(err) {
    try {
      this.worker?.terminate();
    } catch {
      /* schon beendet */
    }
    this.worker = null;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err ?? new Error("beendet"));
    }
    this.pending.clear();
  }
  /** Text eines Anhangs; bei Zeitüberschreitung wird der Worker beendet (Fehler „timeout“). */
  extract(data, name, contentType, timeoutMs = ATTACH_TIMEOUT_MS) {
    clearTimeout(this.idleTimer);
    const w = this.start();
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.stop(new Error("timeout"));
        reject(Object.assign(new Error("timeout"), { timeout: true }));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      w.postMessage({ id, data, name, contentType }, [data]);
    }).finally(() => {
      // pdf.js braucht einige MB: Worker nach einer Minute ohne Arbeit beenden
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => this.stop(), 60_000);
    });
  }
}

/**
 * Ein Durchgang: Pakete zu BATCH Mails mit offenem Anhang-Zustand, bis das Zeitbudget aufgebraucht ist.
 * api: { resolveMessages, listAttachments, getAttachmentFile }, write(statements): seriell mit dem Indexer schreiben.
 * Ergebnis: { done, read, left, failed } – left: es gibt noch offene Mails; failed: der Worker selbst ging nicht (dann bleibt der
 * Zustand der Mail offen und der Durchgang bricht ab, statt alle Mails als „nichts lesbar“ abzuhaken).
 */
export async function attachPass(db, api, worker, write, { log, budgetMs = TICK_BUDGET_MS, shouldStop = () => false } = {}) {
  const t0 = Date.now();
  let done = 0;
  let read = 0;
  const skip = new Set(); // in diesem Durchgang nicht auflösbar: nicht im selben Durchgang erneut holen
  while (Date.now() - t0 < budgetMs && !shouldStop()) {
    const rows = (await db.select(
      `SELECT id, header_msg_id, folder_id, body_hash FROM messages WHERE attach_state = 0 AND has_attachment = 1 ORDER BY date DESC LIMIT ?`,
      [BATCH + skip.size],
      ["id", "header_msg_id", "folder_id", "body_hash"],
    )).filter((r) => !skip.has(r.id)).slice(0, BATCH);
    if (!rows.length) return { done, read, left: false, failed: false };
    let resolved = [];
    try {
      resolved = await api.resolveMessages(rows.map((r) => ({ headerMessageId: r.header_msg_id, folderId: r.folder_id })));
    } catch (e) {
      log?.warn?.("[novabird-db] Anhänge: Mails nicht auflösbar", e);
      return { done, read, left: true, failed: false };
    }
    for (let i = 0; i < rows.length; i++) {
      if (shouldStop() || Date.now() - t0 > budgetMs) return { done, read, left: true, failed: false };
      const r = rows[i];
      const m = resolved?.[i];
      let state = 2;
      let text = "";
      if (m?.id && m.offline && r.body_hash !== "headers-only") {
        const parts = [];
        let chars = 0;
        let list = null;
        try {
          list = (await api.listAttachments(m.id)) ?? [];
        } catch (e) {
          log?.warn?.("[novabird-db] Anhänge nicht lesbar", e);
          skip.add(r.id); // später erneut (Mail gerade nicht lesbar), Zustand bleibt offen
          continue;
        }
        for (const a of list) {
          if (chars >= MAX_ATTACHMENT_TEXT_CHARS || shouldStop()) break;
          if (!a?.partName || !kindOf(a.name, a.contentType) || (a.size && a.size > MAX_FILE_BYTES)) continue;
          let file = null;
          try {
            file = await api.getAttachmentFile(m.id, a.partName);
          } catch {
            continue; // Anhang entfernt/abgetrennt: übergehen
          }
          if (!file || file.size > MAX_FILE_BYTES) continue;
          try {
            const t = await worker.extract(await file.arrayBuffer(), a.name ?? "", a.contentType ?? "");
            if (t) {
              parts.push(t);
              chars += t.length;
              read++;
            }
          } catch (e) {
            if (e?.timeout) {
              log?.warn?.(`[novabird-db] Anhang nach ${ATTACH_TIMEOUT_MS / 1000} s übersprungen: ${a.name}`);
              continue;
            }
            // Worker geht nicht (pdf.js/Worker nicht ladbar …): nichts abhaken, Durchgang beenden
            log?.warn?.("[novabird-db] Anhänge: Worker-Fehler, später erneut", e);
            return { done, read, left: true, failed: true };
          }
        }
        text = parts.join("\n\n").slice(0, MAX_ATTACHMENT_TEXT_CHARS);
        state = text ? 1 : 2;
      }
      const nums = text ? numberTokens(text) : "";
      await write([
        { sql: "DELETE FROM attach_fts WHERE rowid = ?", params: [r.id] },
        ...(text ? [{ sql: "INSERT INTO attach_fts (rowid, text) VALUES (?, ?)", params: [r.id, foldDe(nums ? `${text}\n${nums}` : text)] }] : []),
        // nur, wenn die Mail inzwischen nicht neu eingelesen wurde (dann ist der Zustand wieder 0 und gilt dem neuen Text)
        { sql: "UPDATE messages SET attach_state = ? WHERE id = ? AND body_hash = ?", params: [state, r.id, r.body_hash] },
      ]);
      done++;
    }
  }
  return { done, read, left: true, failed: false };
}

/** Stand für die Einstellungen: Mails mit Anhang, davon gelesen (mit Text), ohne lesbaren Text, offen. */
export async function attachStats(db) {
  const rows = await db.select(
    "SELECT attach_state AS s, count(*) AS n FROM messages WHERE has_attachment = 1 GROUP BY attach_state",
    [],
    ["s", "n"],
  );
  const by = Object.fromEntries(rows.map((r) => [Number(r.s), Number(r.n)]));
  return { read: by[1] ?? 0, none: by[2] ?? 0, open: by[0] ?? 0 };
}
