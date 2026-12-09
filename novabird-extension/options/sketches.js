"use strict";
/* Skizzen der Nachrichtenliste als SVG: Stil (listSvg), Dichte (denSvg), Kontofarbe (acctSvg). Gemeinsam für die
 * Einstellungen (options/options.js) und den Einrichtungs-Assistenten (setup/setup.js, Schritt „Aussehen“).
 * Die Klassen fr, bar, band, acc, accl kommen aus dem CSS der jeweiligen Seite. */
function listSvg(style) {
  let o = `<rect x="1.5" y="1.5" width="117" height="77" rx="5" class="fr"/>`;
  for (let i = 0; i < 3; i++) {
    const y = style === "clear" ? 8 + i * 15 : 7 + i * 24;
    if (style === "soft") {
      o += `<rect x="6" y="${y}" width="108" height="20" rx="5" class="fr"/><circle cx="17" cy="${y + 10}" r="5" class="${i === 0 ? "accl" : "band"}"/>`;
      o += `<rect x="27" y="${y + 3}" width="${40 + i * 6}" height="3.5" rx="1.7" class="bar"/><rect x="95" y="${y + 3}" width="12" height="3" rx="1.5" class="bar" fill-opacity=".18"/>`;
      o += `<rect x="27" y="${y + 9}" width="${60 - i * 8}" height="3" rx="1.5" class="bar" fill-opacity=".45"/><rect x="27" y="${y + 14}" width="${70 + i * 4}" height="2.5" rx="1.2" class="bar" fill-opacity=".18"/>`;
    } else if (style === "thread") {
      o += `<line x1="30" y1="${y - 4}" x2="30" y2="${y + 24}" class="fr" stroke-opacity=".5"/><circle cx="30" cy="${y + 8}" r="3" class="${i === 0 ? "acc" : "band"}"/>`;
      o += `<rect x="6" y="${y + 5}" width="14" height="3" rx="1.5" class="bar" fill-opacity=".3"/><rect x="6" y="${y + 11}" width="10" height="2.5" rx="1.2" class="bar" fill-opacity=".2"/>`;
      o += `<rect x="38" y="${y}" width="76" height="20" rx="5" class="fr"/><rect x="43" y="${y + 4}" width="${34 + i * 6}" height="3.5" rx="1.7" class="bar"/><rect x="43" y="${y + 11}" width="${54 - i * 6}" height="3" rx="1.5" class="bar" fill-opacity=".45"/>`;
    } else if (style === "clear") {
      o += `<line x1="2" y1="${y + 12}" x2="118" y2="${y + 12}" class="fr" stroke-opacity=".25"/>`;
      if (i === 0) o += `<rect x="2" y="${y}" width="2" height="12" class="acc"/>`;
      o += `<rect x="8" y="${y + 4}" width="26" height="3.5" rx="1.7" class="bar"/><rect x="40" y="${y + 4}" width="${34 - i * 4}" height="3.5" rx="1.7" class="bar" fill-opacity=".4"/><rect x="${78 - i * 4}" y="${y + 4.2}" width="24" height="3" rx="1.5" class="bar" fill-opacity=".18"/><rect x="104" y="${y + 4}" width="10" height="3" rx="1.5" class="bar" fill-opacity=".18"/>`;
    } else {
      o += `<rect x="6" y="${y}" width="108" height="20" rx="5" class="fr"/><rect x="11" y="${y + 4}" width="${36 + i * 6}" height="3.5" rx="1.7" class="bar"/><rect x="11" y="${y + 11}" width="${64 - i * 6}" height="3" rx="1.5" class="bar" fill-opacity=".45"/><rect x="92" y="${y + 4}" width="16" height="3" rx="1.5" class="bar" fill-opacity=".18"/>`;
    }
  }
  return `<svg viewBox="0 0 120 80" role="img" aria-label="${style}" style="width:120px">${o}</svg>`;
}

// Skizzen für Dichte und Kontofarbe
function denSvg(kind) {
  let o = `<rect x="1.5" y="1.5" width="117" height="77" rx="5" class="fr"/>`;
  const h = { airy: 24, normal: 17, compact: 9 }[kind], n = Math.floor(70 / h);
  for (let i = 0; i < n; i++) {
    const y = 6 + i * h;
    if (kind === "compact") {
      o += `<line x1="2" y1="${y + h}" x2="118" y2="${y + h}" class="fr" stroke-opacity=".25"/><rect x="8" y="${y + 3}" width="22" height="3" rx="1.5" class="bar"/><rect x="36" y="${y + 3}" width="${40 - (i % 3) * 6}" height="3" rx="1.5" class="bar" fill-opacity=".4"/><rect x="100" y="${y + 3}" width="12" height="3" rx="1.5" class="bar" fill-opacity=".18"/>`;
    } else {
      o += `<rect x="6" y="${y}" width="108" height="${h - 3}" rx="4" class="fr"/>`;
      if (kind === "airy") o += `<circle cx="17" cy="${y + 10}" r="5" class="band"/>`;
      const x = kind === "airy" ? 27 : 12;
      o += `<rect x="${x}" y="${y + 4}" width="${40 + (i % 3) * 6}" height="3.5" rx="1.7" class="bar"/><rect x="${x}" y="${y + 10}" width="${56 - (i % 3) * 8}" height="3" rx="1.5" class="bar" fill-opacity=".45"/>`;
      if (kind === "airy") o += `<rect x="${x}" y="${y + 15}" width="${66 + (i % 3) * 4}" height="2.5" rx="1.2" class="bar" fill-opacity=".18"/>`;
    }
  }
  return `<svg viewBox="0 0 120 80" role="img" aria-label="${kind}" style="width:120px">${o}</svg>`;
}
const ACCT_COLORS = ["#378ADD", "#1D9E75", "#D85A30"];
function acctSvg(kind) {
  let o = `<rect x="1.5" y="1.5" width="117" height="47" rx="5" class="fr"/>`;
  for (let i = 0; i < 3; i++) {
    const y = 5 + i * 14, c = ACCT_COLORS[i];
    o += `<rect x="6" y="${y}" width="108" height="12" rx="3" class="fr" stroke-opacity=".25"/>`;
    if (kind === "bar") o += `<rect x="6" y="${y}" width="3" height="12" fill="${c}"/>`;
    if (kind === "ring") o += `<circle cx="16" cy="${y + 6}" r="4" fill="none" stroke="${c}" stroke-width="1.8"/>`;
    if (kind === "dot") o += `<circle cx="14" cy="${y + 6}" r="2.6" fill="${c}"/><rect x="19" y="${y + 4.5}" width="14" height="3" rx="1.5" class="bar" fill-opacity=".3"/>`;
    const x = kind === "dot" ? 38 : 24;
    o += `<rect x="${x}" y="${y + 4.5}" width="${46 - i * 6}" height="3" rx="1.5" class="bar"/><rect x="98" y="${y + 4.5}" width="10" height="3" rx="1.5" class="bar" fill-opacity=".18"/>`;
  }
  return `<svg viewBox="0 0 120 52" role="img" aria-label="${kind}" style="width:120px">${o}</svg>`;
}
