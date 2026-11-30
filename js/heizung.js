// Heizung (EMS-ESP über MQTT): Entitäten erkennen und interessante Werte zuordnen.
// Nur lesen – die App schaltet an der Heizung grundsätzlich nichts.
//
// EMS-ESP kann Entity-IDs in drei Formaten anlegen (Einstellung „Entity ID format“):
//   kurze Namen:              sensor.boiler_curflowtemp
//   lange Namen:              sensor.boiler_current_flow_temperature
//   mit Präfix (mehrere):     sensor.ems_esp_boiler_curflowtemp
// Ab EMS-ESP 3.7 heißen Warmwasser-Werte „dhw…“ statt „ww…“. Alles wird unterstützt.

const num = s => {
  if (!s || s.state === "unavailable" || s.state === "unknown") return null;
  // streng: „6A(227) …“ ist ein Code, keine Zahl
  const t = String(s.state).trim();
  if (!/^-?\d+([.,]\d+)?$/.test(t)) return null;
  const v = Number(t.replace(",", "."));
  return Number.isFinite(v) ? v : null;
};
const an = s => s && ["on", "true", "1", "an", "ein"].includes(String(s.state).toLowerCase());

// Schlüssel → mögliche Namensenden (ohne Domain, ohne Präfix)
export const WERTE = {
  vorlauf:      { name: "Vorlauf", einheit: "°C", muster: ["boiler_curflowtemp", "boiler_current_flow_temperature"] },
  vorlaufSoll:  { name: "Vorlauf Soll", einheit: "°C", muster: ["boiler_selflowtemp", "boiler_selected_flow_temperature"] },
  ruecklauf:    { name: "Rücklauf", einheit: "°C", muster: ["boiler_rettemp", "boiler_return_temperature"] },
  kessel:       { name: "Kessel", einheit: "°C", muster: ["boiler_boiltemp", "boiler_actual_boiler_temperature"] },
  abgas:        { name: "Abgas", einheit: "°C", muster: ["boiler_exhausttemp", "boiler_exhaust_temperature"] },
  modulation:   { name: "Modulation", einheit: "%", muster: ["boiler_curburnpow", "boiler_burner_current_power"] },
  brenner:      { name: "Brenner", bool: true, muster: ["boiler_burngas", "boiler_gas"] },
  flamme:       { name: "Flammenstrom", einheit: "µA", muster: ["boiler_flamecurr", "boiler_flame_current"] },
  heizbetrieb:  { name: "Heizbetrieb", bool: true, muster: ["boiler_heatingactive", "boiler_heating_active"] },
  wwBetrieb:    { name: "Warmwasserbetrieb", bool: true, muster: ["boiler_wwactive", "boiler_dhw_active", "boiler_tapwateractive", "boiler_dhw_tapwateractive", "boiler_tapwater_active", "boiler_dhw_tapwater_active"] },
  pumpe:        { name: "Heizungspumpe", bool: true, muster: ["boiler_heatingpump", "boiler_heating_pump"] },
  pumpeMod:     { name: "Pumpenmodulation", einheit: "%", muster: ["boiler_heatingpumpmod", "boiler_heating_pump_modulation"] },
  druck:        { name: "Anlagendruck", einheit: "bar", muster: ["boiler_syspress", "boiler_system_pressure"] },
  wwIst:        { name: "Warmwasser", einheit: "°C", muster: ["boiler_wwcurtemp", "boiler_dhw_curtemp", "boiler_dhw_current_intern_temperature", "boiler_dhw_current_temperature", "boiler_ww_current_intern_temperature"] },
  wwSoll:       { name: "Warmwasser Soll", einheit: "°C", muster: ["boiler_wwseltemp", "boiler_dhw_seltemp", "boiler_dhw_selected_temperature", "boiler_wwsettemp", "boiler_dhw_settemp", "boiler_dhw_set_temperature"] },
  aussen:       { name: "Außen (Kessel)", einheit: "°C", muster: ["boiler_outdoortemp", "boiler_outside_temperature", "thermostat_dampedoutdoortemp", "thermostat_damped_outdoor_temperature"] },
  starts:       { name: "Brennerstarts", einheit: "", muster: ["boiler_burnstarts", "boiler_burner_starts"] },
  brennerMin:   { name: "Brennerlaufzeit", einheit: "min", muster: ["boiler_burnworkmin", "boiler_total_burner_operating_time"] },
  heizMin:      { name: "Laufzeit Heizen", einheit: "min", muster: ["boiler_heatworkmin", "boiler_total_heat_operating_time"] },
  serviceCode:  { name: "Betriebscode", muster: ["boiler_servicecode", "boiler_service_code"] },
  serviceNr:    { name: "Code-Nummer", muster: ["boiler_servicecodenumber", "boiler_service_code_number"] },
  fehler:       { name: "Letzter Fehler", muster: ["boiler_lastcode", "boiler_last_error_code"] },
  wartung:      { name: "Wartungsmeldung", muster: ["boiler_maintenancemessage", "boiler_maintenance_message"] },
  wartungDatum: { name: "Nächste Wartung", muster: ["boiler_maintenancedate", "boiler_next_maintenance_date"] },
  raumIst:      { name: "Raum (RC310)", einheit: "°C", muster: ["thermostat_hc1_currtemp", "thermostat_hc1_current_room_temperature"] },
  raumSoll:     { name: "Raum Soll", einheit: "°C", muster: ["thermostat_hc1_seltemp", "thermostat_hc1_selected_room_temperature"] },
  hkVorlaufSoll:{ name: "HK1 Vorlauf Soll", einheit: "°C", muster: ["thermostat_hc1_targetflowtemp", "thermostat_hc1_target_flow_temperature"] },
  hkModus:      { name: "Betriebsart HK1", muster: ["thermostat_hc1_mode", "thermostat_hc1_operating_mode"] },
  hkSommer:     { name: "Sommerbetrieb", muster: ["thermostat_hc1_summermode", "thermostat_hc1_summer_mode"] },
};

const objektId = id => id.slice(id.indexOf(".") + 1).replace(/^ems_esp_/, "");
const HEIZ_RE = /^(boiler|thermostat|mixer|solar|heatpump|dhw|ems_esp)_/;
const GERAET_RE = /ems-?esp|boiler|kessel|thermostat|rc3\d0|logamax|buderus|junkers|nefit|worcester|sieger/i;

/** Gehört eine Entität zur Heizung? (Wird auch genutzt, um Heizungs-Schalter aus „Geräte“ fernzuhalten.) */
export function istHeizung(entityId, reg, dev) {
  const oid = entityId.slice(entityId.indexOf(".") + 1);
  if (reg?.platform === "mqtt" && HEIZ_RE.test(oid)) return true;
  if (dev && GERAET_RE.test(`${dev.manufacturer || ""} ${dev.model || ""} ${dev.name || ""} ${dev.name_by_user || ""}`) && reg?.platform === "mqtt") return true;
  return false;
}

/** Alle Heizungsdaten aus dem Store zusammenstellen. Gibt null zurück, wenn keine Heizung gefunden wurde. */
export function heizungModell(store) {
  const { states, entities, devices } = store;
  const liste = [];
  for (const e of Object.values(entities)) {
    if (e.disabled_by) continue;
    const st = states[e.entity_id];
    if (!st) continue;
    const dev = e.device_id ? devices[e.device_id] : null;
    if (!istHeizung(e.entity_id, e, dev)) continue;
    liste.push({ id: e.entity_id, oid: objektId(e.entity_id), st, dev, reg: e, name: e.name || st.attributes.friendly_name || e.original_name || e.entity_id });
  }
  if (!liste.length) return null;

  const w = {};
  for (const [key, def] of Object.entries(WERTE)) {
    const treffer = liste.find(i => def.muster.some(m => i.oid === m || new RegExp(`^${m}(_\\d+)?$`).test(i.oid)));
    if (!treffer) continue;
    const st = treffer.st;
    w[key] = {
      id: treffer.id, st, def,
      wert: def.bool ? an(st) : num(st) ?? (st.state === "unavailable" || st.state === "unknown" ? null : st.state),
      einheit: st.attributes.unit_of_measurement ?? def.einheit ?? "",
    };
  }
  const v = k => (w[k] && typeof w[k].wert === "number" ? w[k].wert : null);

  const abgeleitet = {
    spreizung: v("vorlauf") != null && v("ruecklauf") != null ? v("vorlauf") - v("ruecklauf") : null,
    brennerStunden: v("brennerMin") != null ? v("brennerMin") / 60 : null,
    startsProStunde: v("starts") != null && v("brennerMin") ? v("starts") / (v("brennerMin") / 60) : null,
    offline: liste.every(i => i.st.state === "unavailable"),
  };

  // Zustand in Worten
  let zustand = "Bereitschaft";
  if (abgeleitet.offline) zustand = "Gateway offline";
  else if (w.brenner?.wert && w.wwBetrieb?.wert) zustand = "Warmwasser wird bereitet";
  else if (w.brenner?.wert) zustand = "Heizt";
  else if (w.heizbetrieb?.wert) zustand = "Heizbetrieb, Brenner aus";

  // Nach Geräten gruppiert für „Alle Werte“
  const gruppen = new Map();
  for (const i of liste.sort((a, b) => a.name.localeCompare(b.name, "de"))) {
    const g = i.dev?.name_by_user || i.dev?.name || (i.oid.split("_")[0] === "thermostat" ? "Thermostat" : "Kessel");
    if (!gruppen.has(g)) gruppen.set(g, []);
    gruppen.get(g).push(i);
  }
  return { w, abgeleitet, zustand, gruppen, anzahl: liste.length };
}

/** Hinweise für die Hinweis-Liste */
export function heizungHinweise(h) {
  const out = [];
  if (!h) return out;
  if (h.abgeleitet.offline) out.push({ lvl: "warn", kind: "EMS", title: "Heizung: Gateway meldet sich nicht", sub: "EMS-ESP oder MQTT prüfen", since: null, heizung: true });
  const druck = h.w.druck?.wert;
  if (typeof druck === "number") {
    if (druck < 0.8) out.push({ lvl: "crit", kind: "bar", title: `Heizung: Anlagendruck ${druck.toFixed(1).replace(".", ",")} bar`, sub: "Sehr niedrig – Wasser nachfüllen oder Fachbetrieb fragen", since: null, heizung: true });
    else if (druck < 1.0) out.push({ lvl: "warn", kind: "bar", title: `Heizung: Anlagendruck ${druck.toFixed(1).replace(".", ",")} bar`, sub: "Niedrig – bald Wasser nachfüllen", since: null, heizung: true });
    else if (druck > 2.5) out.push({ lvl: "warn", kind: "bar", title: `Heizung: Anlagendruck ${druck.toFixed(1).replace(".", ",")} bar`, sub: "Hoch – Fachbetrieb fragen", since: null, heizung: true });
  }
  const wart = h.w.wartung?.wert;
  if (wart && typeof wart === "string" && !/^(none|keine|-|0|h00)$/i.test(wart.trim())) {
    out.push({ lvl: "info", kind: "SERV", title: "Heizung: Wartung fällig", sub: wart, since: null, heizung: true });
  }
  return out;
}
