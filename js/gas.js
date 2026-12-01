// Gasverbrauch und Kosten der Heizung.
//
// Die Therme misst kein Gas. Quellen, in dieser Reihenfolge:
//  1. echter Gaszähler in HA (device_class „gas“, m³) → × Umrechnung kWh/m³ (von der Gasrechnung)
//  2. Energiewerte von EMS-ESP (nrgheat / nrgww): EMS-ESP schätzt aus Modulation × Nennleistung
//  3. eigene Schätzung der App: Tagesmittel der Modulation × Nennleistung × Stunden
//
// EMS-ESP und die App rechnen mit dem Heizwert (Hi, wie auf dem Typenschild).
// Gasversorger rechnen mit dem Brennwert (Hs). Für Erdgas ist Hs ≈ 1,11 × Hi.
// Damit die Kosten zur Gasrechnung passen, werden Hi-Werte mit 1,11 multipliziert.
import { getSettings } from "./settings.js";

export const HS_HI = 1.11;

const MUSTER = {
  heiz: ["boiler_nrgheat", "boiler_energy_heating", "boiler_energy_consumption_heating"],
  ww: ["boiler_nrgww", "boiler_nrgdhw", "boiler_energy_dhw", "boiler_energy_warm_water", "boiler_dhw_energy", "boiler_energy_consumption_dhw"],
};
const passt = (oid, liste) => liste.some(m => new RegExp(`^(ems_esp_)?${m}(_\\d+)?$`).test(oid));

/** Welche Quelle gibt es? */
export function gasQuelle(store, h) {
  const { states, entities } = store;
  const set = getSettings();
  // 1. Gaszähler (vom Nutzer gewählt oder automatisch erkannt)
  const zaehlerId = set.gasZaehler && states[set.gasZaehler] ? set.gasZaehler
    : Object.keys(states).find(id => id.startsWith("sensor.") && states[id].attributes.device_class === "gas" && !entities[id]?.disabled_by);
  if (zaehlerId) return { art: "zaehler", zaehler: zaehlerId, einheit: states[zaehlerId].attributes.unit_of_measurement || "m³" };
  if (!h) return null;
  // 2. EMS-ESP-Energiewerte
  let heiz = null, ww = null;
  for (const grp of h.gruppen.values()) for (const i of grp) {
    if (!heiz && passt(i.oid, MUSTER.heiz)) heiz = i.id;
    if (!ww && passt(i.oid, MUSTER.ww)) ww = i.id;
  }
  if (heiz || ww) return { art: "ems", heiz, ww };
  // 3. Schätzung aus Modulation
  if (h.w.modulation) return { art: "modulation", modulation: h.w.modulation.id };
  return null;
}

const cache = { key: "", ts: 0, daten: null, laden: false, fehler: null };
export const gasDaten = () => cache;

function tagBeginn(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

/** Lädt Tageswerte seit dem 1. Januar (mind. 14 Tage zurück) in kWh (Brennwert, wie auf der Rechnung). */
export async function ladeGas(store, q, onDone) {
  if (!q) return;
  const set = getSettings();
  const key = JSON.stringify([q, set.gasNennleistung, set.gasM3kWh]);
  if (cache.laden || (cache.key === key && Date.now() - cache.ts < 10 * 60e3)) return;
  cache.laden = true;
  const heute = tagBeginn(Date.now());
  const jan = new Date(heute.getFullYear(), 0, 1);
  const start = new Date(Math.min(jan, heute - 14 * 86400e3));
  try {
    const tage = new Map(); // Tagesbeginn ms → {heiz, ww}
    const add = (t, feld, kwh) => { const k = tagBeginn(t).getTime(); const e = tage.get(k) || { t: k, heiz: 0, ww: 0 }; e[feld] += kwh; tage.set(k, e); };

    if (q.art === "zaehler") {
      const s = await store.statistics([q.zaehler], start, null, "day", ["change"]);
      const faktor = /m/.test(q.einheit) ? (set.gasM3kWh || 10.5) : 1; // m³ → kWh (Brennwert), kWh bleibt
      for (const p of s[q.zaehler] || []) if (p.change != null) add(p.start, "heiz", p.change * faktor);
    } else if (q.art === "ems") {
      const ids = [q.heiz, q.ww].filter(Boolean);
      const s = await store.statistics(ids, start, null, "day", ["change"]);
      for (const p of s[q.heiz] || []) if (p.change != null) add(p.start, "heiz", p.change * HS_HI);
      for (const p of s[q.ww] || []) if (p.change != null) add(p.start, "ww", p.change * HS_HI);
    } else if (q.art === "modulation") {
      const kw = set.gasNennleistung || 13.3;
      // volle Tage: Tagesmittel × 24 h; heute: Stundenmittel der vergangenen Stunden
      const [tg, std] = await Promise.all([
        store.statistics([q.modulation], start, heute, "day", ["mean"]),
        store.statistics([q.modulation], heute, null, "hour", ["mean"]),
      ]);
      for (const p of tg[q.modulation] || []) if (p.mean != null) add(p.start, "heiz", p.mean / 100 * kw * 24 * HS_HI);
      for (const p of std[q.modulation] || []) if (p.mean != null) add(p.start, "heiz", p.mean / 100 * kw * 1 * HS_HI);
    }

    const liste = [...tage.values()].sort((a, b) => a.t - b.t).map(d => ({ ...d, kwh: d.heiz + d.ww }));
    const summe = (von, bis = Infinity) => liste.filter(d => d.t >= von && d.t < bis);
    const sum = (arr, f = "kwh") => arr.reduce((s, d) => s + d[f], 0);
    const monatStart = new Date(heute.getFullYear(), heute.getMonth(), 1).getTime();
    const hj = summe(heute.getTime()), gj = summe(heute - 86400e3, heute.getTime()), mo = summe(monatStart), ja = summe(jan.getTime());
    cache.daten = {
      heute: sum(hj), gestern: sum(gj), monat: sum(mo), jahr: sum(ja),
      monatHeiz: sum(mo, "heiz"), monatWw: sum(mo, "ww"),
      jahrSeit: ja[0]?.t ?? null, // erster Tag mit Daten in diesem Jahr
      letzte14: liste.filter(d => d.t >= heute - 13 * 86400e3).map(d => ({ t: d.t, v: d.kwh, heute: d.t === heute.getTime() })),
      tageMitDaten: liste.length,
    };
    cache.fehler = null;
  } catch (e) {
    cache.fehler = e.message;
  }
  cache.key = key; cache.ts = Date.now(); cache.laden = false;
  onDone?.();
}

/** kWh → Euro (Arbeitspreis in ct/kWh aus den Einstellungen), null ohne Preis */
export function kosten(kwh) {
  const p = getSettings().gasPreis;
  return p > 0 && kwh != null ? kwh * p / 100 : null;
}
