// Heizung: alle interessanten Werte der Therme (EMS-ESP), nur Anzeige – nichts ist schaltbar.
import { esc, relZeit } from "../ui.js";
import { fmt } from "../model.js";
import { chart, spanne } from "../chart.js";
import { WERTE } from "../heizung.js";

const offen = new Set(); // aufgeklappte Gruppen in „Alle Werte“ (bleiben beim Neuzeichnen offen)
const verlauf = { ts: 0, temp: null, mod: null, laden: false, fehler: null, key: "" };

async function ladeVerlauf(ctx, h) {
  const ids = [h.w.vorlauf?.id, h.w.modulation?.id].filter(Boolean);
  const key = ids.join(",");
  if (!ids.length || verlauf.laden || (verlauf.key === key && Date.now() - verlauf.ts < 5 * 60e3)) return;
  verlauf.laden = true;
  try {
    const r = await ctx.store.history(ids, 24);
    Object.assign(verlauf, { temp: r[h.w.vorlauf?.id] || [], mod: r[h.w.modulation?.id] || [], fehler: null, key });
  } catch (e) { verlauf.fehler = e.message; verlauf.temp = verlauf.temp || []; verlauf.mod = verlauf.mod || []; }
  verlauf.ts = Date.now(); verlauf.laden = false;
  ctx.rerender();
}

const zahl = (x, d = 1) => (typeof x?.wert === "number" ? fmt(x.wert, d) : "–");
const jaNein = x => (x == null ? "–" : x.wert ? "an" : "aus");

// Buderus-Betriebsanzeigen (keine Störungen). Quellen: Anleitungen Logamax plus GB172 (0A, 0H, 0Y)
// sowie GB132/GB142 (0E, 0U). Nur belegte Codes – unbekannte zeigt die App als „nicht hinterlegt“.
const CODES = {
  "-H": { kurz: "Heizbetrieb", lang: "Die Therme heizt für die Heizkörper." },
  "=H": { kurz: "Warmwasserbetrieb", lang: "Die Therme bereitet Warmwasser." },
  "0H": { kurz: "Betriebsbereitschaft", lang: "Betriebsbereit, gerade kein Wärmebedarf." },
  "0A": { kurz: "Taktsperre aktiv", lang: "Der Brenner darf noch nicht wieder starten, weil die Mindestpause seit dem letzten Start noch läuft. Das schont die Therme und ist normal." },
  "0Y": { kurz: "Vorlauf über Soll", lang: "Die Vorlauftemperatur ist höher als die Vorlauf-Solltemperatur. Der Brenner pausiert, bis sie gesunken ist." },
  "0E": { kurz: "Mehr Wärme als angefordert", lang: "Die Therme liefert mehr Leistung als gerade gebraucht wird und regelt herunter oder pausiert." },
  "0U": { kurz: "Initialisierung", lang: "Startphase der Therme, z. B. nach dem Einschalten." },
};
const codeInfo = c => CODES[String(c ?? "").trim().toUpperCase()] || CODES[String(c ?? "").trim()] || null;

/** Schema: Kessel mit Flamme, Vorlauf/Rücklauf, Pumpe, Warmwasser */
function schema(h) {
  const w = h.w, an = !!w.brenner?.wert, pumpe = !!w.pumpe?.wert, ww = !!w.wwBetrieb?.wert;
  const mod = typeof w.modulation?.wert === "number" ? w.modulation.wert : null;
  const fl = an ? 0.55 + Math.min(mod ?? 50, 100) / 100 * 0.45 : 0.55; // Flammengröße nach Modulation
  const flamme = `<g transform="translate(75 150) scale(${fl.toFixed(2)})"><path class="sc-flame${an ? " an" : ""}" d="M0 0c-22 0-30-16-24-32 4-11 14-18 12-32 12 8 20 20 18 34 6-4 8-10 8-16 10 10 14 22 10 32-4 10-12 14-24 14z"/></g>`;
  const fluss = pumpe ? " fliesst" : "";
  return `<svg class="schema" viewBox="0 0 340 210" role="img" aria-label="Schema der Heizung: Kessel, Vorlauf, Rücklauf, Warmwasser">
    <rect class="sc-box" x="16" y="18" width="118" height="176"/>
    <text class="sc-lab" x="26" y="36">KESSEL</text>
    ${w.druck ? `<text class="sc-val" x="26" y="56">${zahl(w.druck)} bar</text>` : ""}
    ${w.kessel ? `<text class="sc-small" x="26" y="72">${zahl(w.kessel)}° Kessel</text>` : ""}
    ${flamme}
    <text class="sc-small" x="75" y="182" text-anchor="middle">${an ? `Brenner ${mod != null ? fmt(mod, 0) + " %" : "an"}` : "Brenner aus"}</text>

    <path class="sc-pipe vl${fluss}" d="M134 62H324"/>
    <path class="sc-arrow vl" d="M316 56l8 6-8 6"/>
    <text class="sc-lab" x="150" y="50">VORLAUF</text>
    <text class="sc-big" x="324" y="50" text-anchor="end">${zahl(w.vorlauf)}°</text>
    ${w.vorlaufSoll ? `<text class="sc-small" x="324" y="80" text-anchor="end">Soll ${zahl(w.vorlaufSoll, 0)}°</text>` : ""}

    <path class="sc-pipe rl${fluss}" d="M324 112H134"/>
    <path class="sc-arrow rl" d="M142 106l-8 6 8 6"/>
    <text class="sc-lab" x="150" y="102">RÜCKLAUF</text>
    <text class="sc-big" x="324" y="102" text-anchor="end">${zahl(w.ruecklauf)}°</text>
    ${h.abgeleitet.spreizung != null ? `<text class="sc-small" x="324" y="130" text-anchor="end">Spreizung ${fmt(h.abgeleitet.spreizung)} K</text>` : ""}

    ${w.pumpe ? `<g transform="translate(228 112)"><circle class="sc-pump${pumpe ? " an" : ""}" r="11"/><path class="sc-pumptri" d="M-4-6l9 6-9 6z"/></g>` : ""}

    ${w.wwIst || w.wwSoll ? `
    <path class="sc-pipe ww${ww ? " fliesst" : ""}" d="M134 166H292"/>
    <path class="sc-tap" d="M292 158h18v6h-8v10"/>
    <text class="sc-lab" x="150" y="156">WARMWASSER</text>
    <text class="sc-big" x="282" y="156" text-anchor="end">${zahl(w.wwIst)}°</text>
    ${w.wwSoll ? `<text class="sc-small" x="282" y="184" text-anchor="end">Soll ${zahl(w.wwSoll, 0)}°${ww ? " · wird bereitet" : ""}</text>` : ""}` : ""}
  </svg>`;
}

/** Kachel für einen Wert (wird ausgelassen, wenn es den Wert nicht gibt) */
function kachel(h, key, opt = {}) {
  const x = h.w[key];
  if (!x && opt.wert == null) return "";
  const label = opt.label || x?.def.name || WERTE[key]?.name;
  let wert = opt.wert;
  if (wert == null) wert = x.def.bool ? jaNein(x) : typeof x.wert === "number" ? fmt(x.wert, opt.d ?? 1) : esc(x.wert ?? "–");
  const einheit = opt.einheit ?? (x?.def.bool || typeof x?.wert !== "number" ? "" : x.einheit);
  return `<div class="hz-tile${opt.cls ? " " + opt.cls : ""}"><span>${esc(label)}</span><b>${wert}${einheit ? `<small> ${esc(einheit)}</small>` : ""}</b>${opt.sub ? `<small>${opt.sub}</small>` : ""}</div>`;
}

function gruppe(titel, inhalt) {
  return inhalt.trim() ? `<h3>${titel}</h3><div class="hz-grid">${inhalt}</div>` : "";
}

export const heizungView = {
  live: true,
  render(ctx) {
    const h = ctx.model.heizung;
    const kopf = `<header class="pagehead"><h1>Heizung</h1><p class="mono dim">NUR ANZEIGE · AN DER HEIZUNG WIRD NICHTS GESCHALTET</p></header>`;
    if (!h) return `${kopf}
      <div class="verdict"><b>Noch keine Heizungswerte</b>Sobald das EMS-ESP-Gateway an der Therme hängt und seine Werte per MQTT an Home Assistant schickt, erscheinen sie hier automatisch.</div>
      <h3>Was dafür nötig ist</h3>
      <div class="prose"><ol class="steps">
        <li>MQTT-Broker (Mosquitto) läuft, und in HA ist die Integration <b>MQTT</b> eingerichtet.</li>
        <li>Im EMS-ESP unter <b>Einstellungen → MQTT</b> den Broker eintragen und <b>MQTT Discovery</b> (Home Assistant) einschalten.</li>
        <li>Für reine Anzeige im EMS-ESP den <b>Nur-Lese-Modus</b> („Read only mode“) einschalten.</li>
      </ol></div>`;
    const w = h.w, a = h.abgeleitet;
    const druck = w.druck?.wert;
    const druckCls = typeof druck === "number" ? (druck < 0.8 ? "crit" : druck < 1.0 || druck > 2.5 ? "warn" : "ok") : "";
    const code = w.serviceCode?.wert;
    const zustandCls = a.offline ? "warn" : w.brenner?.wert ? "heiz" : "ok";
    const zuletzt = Math.max(...[...h.gruppen.values()].flat().map(i => i.st.last_updated || 0));

    const temps = kachel(h, "vorlauf", { sub: w.vorlaufSoll ? `Soll ${zahl(w.vorlaufSoll, 0)} °C` : "" })
      + kachel(h, "ruecklauf")
      + kachel(h, "spreizung", { label: "Spreizung", wert: a.spreizung != null ? fmt(a.spreizung) : null, einheit: "K", sub: "Vorlauf − Rücklauf" })
      + kachel(h, "wwIst", { sub: w.wwSoll ? `Soll ${zahl(w.wwSoll, 0)} °C` : "" })
      + kachel(h, "kessel") + kachel(h, "abgas") + kachel(h, "aussen");
    const brenner = kachel(h, "brenner", { cls: w.brenner?.wert ? "heiz" : "" })
      + kachel(h, "modulation", { d: 0 }) + kachel(h, "flamme")
      + kachel(h, "pumpe") + kachel(h, "pumpeMod", { d: 0 })
      + kachel(h, "heizbetrieb") + kachel(h, "wwBetrieb");
    const anlage = kachel(h, "druck", { cls: druckCls, sub: druckCls === "ok" ? "im üblichen Bereich" : druckCls === "warn" ? (druck > 2.5 ? "hoch" : "niedrig") : druckCls === "crit" ? "sehr niedrig" : "" })
      + kachel(h, "serviceCode", { sub: [codeInfo(code)?.kurz || (code ? "nicht hinterlegt" : ""), w.serviceNr ? `Nr. ${esc(w.serviceNr.wert)}` : ""].filter(Boolean).join(" · ") })
      + kachel(h, "fehler") + kachel(h, "wartung") + kachel(h, "wartungDatum");
    const rc = kachel(h, "raumIst", { sub: w.raumSoll ? `Soll ${zahl(w.raumSoll)} °C` : "" })
      + kachel(h, "hkVorlaufSoll", { d: 0 }) + kachel(h, "hkModus") + kachel(h, "hkSommer");
    const statistik = kachel(h, "starts", { d: 0 })
      + kachel(h, "brennerStd", { label: "Brennerlaufzeit", wert: a.brennerStunden != null ? fmt(a.brennerStunden, 0) : null, einheit: "h" })
      + kachel(h, "spH", { label: "Starts je Betriebsstunde", wert: a.startsProStunde != null ? fmt(a.startsProStunde, 1) : null, einheit: "", sub: "viele Starts = häufiges Takten" });

    const v = verlauf;
    const now = Date.now();
    const vlSp = v.temp?.length ? spanne(v.temp) : null;
    const diagramm = w.vorlauf || w.modulation ? `
      <h3>Verlauf <span>24 h</span></h3>
      ${v.temp == null ? `<div class="chart-empty">Lädt …</div>` : chart({ temp: v.temp, hum: v.mod || [], start: now - 86400e3, end: now, days: 1, marks: true })}
      <div class="legend mono"><span>━ Vorlauf °C</span>${w.modulation ? "<span>┅ Modulation %</span>" : ""}<span>▒ Nacht</span></div>
      ${vlSp ? `<p class="dim mono hz-note">Vorlauf ${fmt(vlSp.lo.v)}–${fmt(vlSp.hi.v)} °C in 24 h</p>` : ""}
      ${v.fehler ? `<p class="dim">Verlauf konnte nicht geladen werden: ${esc(v.fehler)}</p>` : ""}` : "";

    const alle = [...h.gruppen.entries()].map(([g, items]) => `
      <details class="hz-all" data-g="${esc(g)}"${offen.has(g) ? " open" : ""}><summary>${esc(g)} <span class="mono dim">${items.length} Werte</span></summary>
        <table class="ents">${items.map(i => {
          const st = i.st, u = st.attributes.unit_of_measurement || "";
          const val = st.state === "unavailable" ? "nicht verfügbar" : st.state === "on" ? "an" : st.state === "off" ? "aus" : `${esc(st.state)}${u ? " " + esc(u) : ""}`;
          return `<tr><td>${esc(i.name)}<small>${esc(i.id)}</small></td><td>${val}</td></tr>`;
        }).join("")}</table>
      </details>`).join("");

    return `${kopf}
      <div class="verdict ${zustandCls}"><b>${esc(h.zustand)}</b>${w.serviceCode ? `Betriebscode <span class="mono">${esc(code)}</span>${codeInfo(code) ? ` – ${codeInfo(code).kurz}` : ""} · ` : ""}zuletzt aktualisiert ${relZeit(zuletzt)}
        ${codeInfo(code) && !["-H", "=H", "0H"].includes(String(code).trim()) ? `<span class="hz-codeinfo">${codeInfo(code).lang}</span>` : ""}</div>
      <div class="hz-schema">${schema(h)}</div>
      ${gruppe("Temperaturen", temps)}
      ${gruppe("Brenner &amp; Pumpe", brenner)}
      ${gruppe("Anlage", anlage)}
      ${gruppe("Thermostat RC310", rc)}
      ${gruppe("Statistik", statistik)}
      ${diagramm}
      <details class="hz-all hz-codes" data-g="__codes"${offen.has("__codes") ? " open" : ""}><summary>Was bedeuten die Betriebscodes? <span class="mono dim">${Object.keys(CODES).length} Codes</span></summary>
        <table class="ents">${Object.entries(CODES).map(([c, i]) => `<tr${String(code).trim() === c ? ' class="jetzt"' : ""}><td><b class="mono">${esc(c)}</b> ${esc(i.kurz)}<small>${esc(i.lang)}</small></td><td>${String(code).trim() === c ? "jetzt" : ""}</td></tr>`).join("")}</table>
        <p class="hint">Betriebscodes sind normale Zustandsmeldungen, keine Störungen. Störungen erscheinen als „Letzter Fehler“. Fehlt ein Code hier, steht er in der Installations- und Wartungsanleitung der GB172 oder ist beim Heizungsbauer zu erfragen.</p>
      </details>
      <h3>Alle Werte <span>${h.anzahl} aus EMS-ESP</span></h3>
      ${alle}
      <p class="hint hz-note">Die App liest nur. Einstellungen an der Heizung bitte am RC310 oder im EMS-ESP vornehmen.</p>`;
  },
  mount(el, ctx) {
    if (ctx.model.heizung) ladeVerlauf(ctx, ctx.model.heizung);
    el.querySelectorAll("details[data-g]").forEach(d => d.addEventListener("toggle", () => {
      if (d.open) offen.add(d.dataset.g); else offen.delete(d.dataset.g);
    }));
  },
};
