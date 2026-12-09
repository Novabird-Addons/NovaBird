#!/usr/bin/env python3
"""Legt die Laufzeit der semantischen Suche nach novabird-search/semantic/lib und pdf.js (Text aus PDF-Anhängen) nach
novabird-search/db/lib (beides nicht in Git, siehe .gitignore).

  tools/vendor-semantic.py                 prüft die Dateien; fehlende werden von cdn.jsdelivr.net geladen
  tools/vendor-semantic.py --from DIR      nimmt die Dateien aus DIR (z. B. einem früheren Download)

Jede Datei wird mit der hier festgelegten SHA-256-Prüfsumme verglichen; passt eine nicht, bricht das Skript ab.
transformers.js 4.3.1 (Apache-2.0) und onnxruntime-web in der Version, die transformers.js 4.3.1 angibt (MIT);
pdf.js 6.5.438 (pdfjs-dist, Apache-2.0), „legacy“-Fassung (läuft auch in Thunderbird ESR 128).
"""
import argparse, hashlib, os, shutil, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = os.path.join(ROOT, "novabird-search", "semantic", "lib")
PDF_LIB = os.path.join(ROOT, "novabird-search", "db", "lib")
TJS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.1/dist/"
ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/"
PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/"
FILES = {
    "transformers.min.js": (TJS, "8d6716d9086f57c30a4bf367dba61b887593573c770c454465e8019b2703e743"),
    "ort-wasm-simd-threaded.asyncify.mjs": (ORT, "0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611"),
    "ort-wasm-simd-threaded.asyncify.wasm": (ORT, "49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082"),
}
# pdf.js: geprüft gegen die npm-Prüfsumme (sha512) des Pakets pdfjs-dist-6.5.438.tgz, daraus diese SHA-256-Werte
PDF_FILES = {
    "pdf.min.mjs": (PDFJS, "522ad2c83bc8a0010e7f0cc60d0892b77c8d2bf2c9702dc12288311d94270f42"),
    "pdf.worker.min.mjs": (PDFJS, "b4c8353ded0d88d2e2009574a29eb4e0c3ff7e942ecdf51ef5f71566a9667f31"),
}


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from", dest="src", metavar="DIR")
    a = ap.parse_args()
    for lib, files in ((LIB, FILES), (PDF_LIB, PDF_FILES)):
        fetch(lib, files, a.src)
    print("Laufzeit vollständig:", LIB, PDF_LIB)


def fetch(lib, files, src):
    os.makedirs(lib, exist_ok=True)
    for name, (base, want) in files.items():
        dst = os.path.join(lib, name)
        if os.path.isfile(dst) and sha256(dst) == want:
            continue
        if src:
            shutil.copyfile(os.path.join(src, name), dst)
        else:
            print("lade", base + name)
            with urllib.request.urlopen(base + name, timeout=120) as r, open(dst, "wb") as f:
                shutil.copyfileobj(r, f)
        got = sha256(dst)
        if got != want:
            os.remove(dst)
            sys.exit(f"Prüfsumme falsch: {name} ({got})")


if __name__ == "__main__":
    main()
