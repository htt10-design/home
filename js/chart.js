// Kleines SVG-Liniendiagramm: Temperatur (linke Achse, Fläche) + Luftfeuchte (rechte Achse, gestrichelt).
const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

/**
 * temp/hum: [{t, v}] gemessen · forecast: [{t, v}] Vorhersage (gestrichelt, nach „jetzt“)
 * now: Zeitpunkt „jetzt“ (Standard: end) · marks: Tiefst-/Höchstwert im Diagramm beschriften
 */
export function chart({ temp = [], hum = [], forecast = [], start, end, now = end, days, marks = false }) {
  const W = 340, H = 180, L = 30, R = 32, T = 10, B = 22, iw = W - L - R, ih = H - T - B;
  if (!temp.length && !hum.length) return `<div class="chart-empty">Noch keine Verlaufsdaten.</div>`;
  const x = t => L + (t - start) / (end - start) * iw;

  const tv = [...temp, ...forecast].map(p => p.v), hv = hum.map(p => p.v);
  let tlo = Math.floor(Math.min(...tv)) - 1, thi = Math.ceil(Math.max(...tv)) + 1;
  if (!tv.length) { tlo = 0; thi = 1; }
  let hlo = Math.floor(Math.min(...hv) / 10) * 10, hhi = Math.ceil(Math.max(...hv) / 10) * 10;
  if (!hv.length) { hlo = 0; hhi = 100; }
  if (hhi - hlo < 20) { hlo = Math.max(0, hlo - 10); hhi = Math.min(100, hhi + 10); }
  const yt = v => T + ih - (v - tlo) / (thi - tlo) * ih;
  const yh = v => T + ih - (v - hlo) / (hhi - hlo) * ih;
  const path = (pts, y) => pts.map((p, i) => (i ? "L" : "M") + x(p.t).toFixed(1) + " " + y(p.v).toFixed(1)).join("");

  let g = "";
  // Nachtbereiche (22–6 Uhr) bei 24 h
  if (days === 1) {
    const d = new Date(start); d.setHours(22, 0, 0, 0);
    for (let n = d.getTime() - 86400e3; n < end; n += 86400e3) {
      const a = Math.max(n, start), b = Math.min(n + 8 * 3600e3, end);
      if (b > a) g += `<rect class="c-night" x="${x(a).toFixed(1)}" y="${T}" width="${(x(b) - x(a)).toFixed(1)}" height="${ih}"/>`;
    }
  }
  const span = thi - tlo, step = span > 12 ? 4 : span > 6 ? 2 : 1;
  for (let v = Math.ceil(tlo / step) * step; v <= thi; v += step) {
    g += `<line class="c-grid" x1="${L}" x2="${W - R}" y1="${yt(v).toFixed(1)}" y2="${yt(v).toFixed(1)}"/><text class="c-lab" x="${L - 6}" y="${(yt(v) + 3.5).toFixed(1)}" text-anchor="end">${v}°</text>`;
  }
  for (let v = hlo; v <= hhi; v += 10) g += `<text class="c-lab" x="${W - R + 6}" y="${(yh(v) + 3.5).toFixed(1)}">${v}%</text>`;
  // Zeitachse
  if (days === 1) {
    const d = new Date(start); d.setMinutes(0, 0, 0); d.setHours(Math.ceil((d.getHours() + 1) / 6) * 6);
    for (let t = d.getTime(); t < end - 2 * 3600e3; t += 6 * 3600e3) {
      if (Math.abs(x(t) - x(now)) < 36 || (now >= end && x(t) > W - R - 44)) continue; // Platz für „jetzt“
      g += `<text class="c-lab" x="${x(t).toFixed(1)}" y="${H - 6}" text-anchor="middle">${String(new Date(t).getHours()).padStart(2, "0")}:00</text>`;
    }
  } else {
    const d = new Date(start); d.setHours(24, 0, 0, 0);
    for (let t = d.getTime(); t < end; t += 86400e3) {
      g += `<line class="c-grid" x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${T}" y2="${T + ih}"/>`;
      const mid = (x(t) + x(Math.min(t + 86400e3, end))) / 2;
      if (mid < W - R - 34 && t + 86400e3 - end < 12 * 3600e3) g += `<text class="c-lab" x="${mid.toFixed(1)}" y="${H - 6}" text-anchor="middle">${WD[new Date(t).getDay()]}</text>`;
    }
  }
  if (now < end) {
    g += `<line class="c-now" x1="${x(now).toFixed(1)}" x2="${x(now).toFixed(1)}" y1="${T}" y2="${T + ih}"/><text class="c-lab c-nowlab" x="${x(now).toFixed(1)}" y="${H - 6}" text-anchor="middle">jetzt</text>`;
  } else g += `<text class="c-lab" x="${W - R}" y="${H - 6}" text-anchor="end">jetzt</text>`;

  let body = "";
  if (temp.length) {
    const area = path(temp, yt) + `L${x(temp.at(-1).t).toFixed(1)} ${T + ih}L${x(temp[0].t).toFixed(1)} ${T + ih}Z`;
    body += `<path class="c-area" d="${area}"/>`;
  }
  if (hum.length) body += `<path class="c-hum" d="${path(hum, yh)}"/>`;
  if (temp.length) {
    const l = temp.at(-1);
    if (forecast.length) body += `<path class="c-fc" d="${path([l, ...forecast.filter(p => p.t > l.t)], yt)}"/>`;
    body += `<path class="c-temp" d="${path(temp, yt)}"/><circle class="c-dot" cx="${x(l.t).toFixed(1)}" cy="${yt(l.v).toFixed(1)}" r="4"/>`;
    if (marks && temp.length > 2) {
      const sp = spanne(temp);
      const lab = (p, above) => {
        const cx = Math.min(Math.max(x(p.t), L + 16), W - R - 16), cy = yt(p.v);
        const ty = above ? Math.max(cy - 7, T + 9) : Math.min(cy + 14, T + ih - 3);
        return `<circle class="c-mark" cx="${x(p.t).toFixed(1)}" cy="${cy.toFixed(1)}" r="2.5"/><text class="c-marklab" x="${cx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle">${p.v.toFixed(1).replace(".", ",")}°</text>`;
      };
      body += lab(sp.hi, true) + lab(sp.lo, false);
    }
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf Temperatur und Luftfeuchte">${g}${body}</svg>`;
}

/** Spanne (min/max) einer Reihe inkl. Zeitpunkt */
export function spanne(pts) {
  if (!pts.length) return null;
  let lo = pts[0], hi = pts[0];
  for (const p of pts) { if (p.v < lo.v) lo = p; if (p.v > hi.v) hi = p; }
  return { lo, hi };
}

const wFmt = v => v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(".", ",") + " kW" : Math.round(v) + " W";
function schoenesMax(v) {
  if (v <= 0) return 10;
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/**
 * Leistung als Stufenkurve (Wert gilt bis zum nächsten Punkt), optional mit hinterlegten Läufen.
 * pts: [{t, v}] in W · laeufe: [{start, ende}] · start/end: Zeitfenster
 */
export function leistungChart({ pts = [], laeufe = [], start, end }) {
  const W = 340, H = 170, L = 40, R = 10, T = 12, B = 22, iw = W - L - R, ih = H - T - B;
  const sicht = pts.filter((p, i) => i === pts.length - 1 || pts[i + 1].t >= start);
  if (!sicht.length) return `<div class="chart-empty">Noch keine Leistungsdaten.</div>`;
  const max = schoenesMax(Math.max(...sicht.map(p => p.v)) * 1.05);
  const x = t => L + (Math.max(t, start) - start) / (end - start) * iw;
  const y = v => T + ih - Math.min(v, max) / max * ih;
  let g = "";
  for (const l of laeufe) {
    const a = x(l.start), b = x(l.ende ?? end);
    if (b > L) g += `<rect class="c-run" x="${a.toFixed(1)}" y="${T}" width="${Math.max(b - a, 1.5).toFixed(1)}" height="${ih}"/>`;
  }
  for (const v of [0, max / 2, max]) g += `<line class="c-grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="c-lab" x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${wFmt(v)}</text>`;
  const d = new Date(start); d.setMinutes(0, 0, 0); d.setHours(Math.ceil((d.getHours() + 1) / 6) * 6);
  for (let t = d.getTime(); t < end - 2 * 3600e3; t += 6 * 3600e3) {
    if (x(t) > W - R - 44) continue;
    g += `<text class="c-lab" x="${x(t).toFixed(1)}" y="${H - 6}" text-anchor="middle">${String(new Date(t).getHours()).padStart(2, "0")}:00</text>`;
  }
  g += `<text class="c-lab" x="${W - R}" y="${H - 6}" text-anchor="end">jetzt</text>`;
  // Stufenpfad
  let path = `M${x(sicht[0].t).toFixed(1)} ${y(sicht[0].v).toFixed(1)}`;
  for (let i = 1; i < sicht.length; i++) path += `H${x(sicht[i].t).toFixed(1)}V${y(sicht[i].v).toFixed(1)}`;
  path += `H${x(end).toFixed(1)}`;
  const area = path + `V${T + ih}H${x(sicht[0].t).toFixed(1)}Z`;
  const last = sicht.at(-1);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Leistungsverlauf">${g}
    <path class="c-pow-area" d="${area}"/><path class="c-pow" d="${path}"/>
    <circle class="c-pow-dot" cx="${x(end).toFixed(1)}" cy="${y(last.v).toFixed(1)}" r="4"/></svg>`;
}

/** Tagesbalken (z. B. kWh pro Tag). tage: [{t (Tagesbeginn), v, heute?}] */
export function balkenChart({ tage = [], einheit = "kWh" }) {
  const W = 340, H = 170, L = 8, R = 8, T = 22, B = 22, iw = W - L - R, ih = H - T - B;
  if (!tage.length) return `<div class="chart-empty">Noch keine Verbrauchsdaten.</div>`;
  const max = Math.max(...tage.map(d => d.v), 0.001);
  const bw = iw / tage.length, gap = Math.min(10, bw * 0.25);
  let g = `<line class="c-grid" x1="${L}" x2="${W - R}" y1="${T + ih}" y2="${T + ih}"/>`;
  tage.forEach((d, i) => {
    const h = d.v / max * ih, xx = L + i * bw + gap / 2, w = bw - gap;
    g += `<rect class="${d.heute ? "c-bar heute" : "c-bar"}" x="${xx.toFixed(1)}" y="${(T + ih - h).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}"/>`;
    g += `<text class="c-barlab" x="${(xx + w / 2).toFixed(1)}" y="${(T + ih - h - 5).toFixed(1)}" text-anchor="middle">${d.v.toFixed(d.v < 10 ? 2 : tage.length > 8 ? 0 : 1).replace(".", ",")}</text>`;
    // bei vielen Balken auch heute nur den Wochentag (der gestrichelte Balken zeigt „heute“)
    g += `<text class="c-lab" x="${(xx + w / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${d.heute && tage.length <= 8 ? "heute" : WD[new Date(d.t).getDay()]}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verbrauch pro Tag in ${einheit}">${g}</svg>`;
}
