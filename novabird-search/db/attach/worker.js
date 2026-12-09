// Worker für Text aus Anhängen (attach/extract.js): eigener Thread, damit Thunderbird nicht hängt. Hängt ein Anhang trotzdem,
// beendet attach/reader.js den ganzen Worker (terminate) und startet einen neuen.
// pdf.js wird erst beim ersten PDF geladen und läuft hier ohne eigenen zweiten Worker (globalThis.pdfjsWorker).
import { extractText } from "./extract.js";

let pdfjs = null;
async function loadPdf() {
  if (!pdfjs) {
    globalThis.pdfjsWorker = await import("../lib/pdf.worker.min.mjs");
    pdfjs = await import("../lib/pdf.min.mjs");
  }
  return pdfjs;
}

self.onmessage = async (e) => {
  const { id, data, name, contentType } = e.data || {};
  try {
    const isPdf = /\.pdf$/i.test(String(name ?? "")) || /^application\/pdf$/i.test(String(contentType ?? ""));
    const text = await extractText(data, name, contentType, { pdfjs: isPdf ? await loadPdf() : null });
    self.postMessage({ id, text });
  } catch (err) {
    self.postMessage({ id, text: "", error: String(err?.message ?? err) });
  }
};
