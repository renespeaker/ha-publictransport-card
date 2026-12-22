// Reine Rechenlogik ohne DOM, damit sie sich testen lässt.

export const API = 'https://api.transitous.org/api';
export const MIN = 60000;
export const DAY_START = 4; // Uhr: ab dann beginnt der neue Fahrplantag, Nachtbusse davor zählen zum Vortag
const RAIL_MODES = ['TRAM', 'SUBWAY', 'SUBURBAN', 'RAIL', 'REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'LONG_DISTANCE', 'HIGHSPEED_RAIL', 'NIGHT_RAIL', 'METRO'];
const MAP_MODES = ['BUS', 'TRAM', 'SUBWAY', 'SUBURBAN', 'REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'METRO', 'RAIL', 'FERRY'];

export const ms = (iso) => (iso ? Date.parse(iso) : NaN);
export const hhmm = (t) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** Volle Minuten bis zur Abfahrt, so wie an der Anzeigetafel. */
export const minutesTo = (t, now) => Math.floor((t - now) / MIN);
export const inText = (min) => (min <= 0 ? 'jetzt' : min < 60 ? `${min} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`);
export const durText = (sec) => {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
};
export const delayClass = (min) => (min >= 5 ? 'bad' : min >= 1 ? 'warn' : '');

/** „RB27 (10836)“ → „RB27“ */
export const lineName = (x) => String((x && (x.routeShortName || x.displayName)) || '').replace(/\s*\(.*\)$/, '').trim() || '?';
export function isRail(mode, line, railLines) {
  if ((railLines || []).map(String).includes(String(line))) return true;
  return RAIL_MODES.includes(mode);
}

/** Orts-Vorsilben wie „Musterstadt “ entfernen, damit die Namen in die Zeile passen. */
export function shortName(name, strip) {
  let s = String(name || '').replace(/\s*\([^)]*\)$/, '').trim();
  for (const p of [...(strip || [])].sort((a, b) => b.length - a.length)) {
    if (s.startsWith(`${p} `) && s.length > p.length + 4) {
      s = s.slice(p.length + 1);
      break;
    }
  }
  return s;
}

/** Haltestellen und Ziele aus der Konfiguration prüfen. */
export function readPlaces(list, what) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new Error(`ha-publictransport-card: "${what}" muss eine Liste sein`);
  return list.map((p) => {
    const lat = Number(p && p.lat);
    const lon = Number(p && p.lon);
    if (!p || !p.name || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || p.lat === undefined || p.lon === undefined) {
      throw new Error(`ha-publictransport-card: Jeder Eintrag in "${what}" braucht name, lat und lon`);
    }
    return { ...p, name: String(p.name), lat, lon };
  });
}

const norm = (s) => String(s || '').toLowerCase().replace(/straße\b/g, 'str.').replace(/[^a-z0-9äöüß]+/g, ' ').trim();

/** Antwort von /stoptimes in einfache Abfahrten umwandeln, nur die gewählte Haltestelle. */
export function departures(json, start, opts = {}) {
  const all = ((json && json.stopTimes) || []).filter((s) => s.place && (s.place.departure || s.place.scheduledDeparture) && s.mode !== 'ODM' && s.mode !== 'COACH');
  const want = norm(start.match || start.name);
  const hit = all.filter((s) => norm(s.place.name).includes(want));
  const seen = new Set();
  const out = [];
  // Ohne Treffer gilt der Umkreis nur, wenn er eine einzige Haltestelle enthält, sonst stünden fremde Abfahrten unter dem Namen.
  const one = new Set(all.map((s) => s.place.name)).size <= 1;
  for (const s of hit.length || !one ? hit : all) {
    const plan = ms(s.place.scheduledDeparture || s.place.departure);
    const t = ms(s.place.departure || s.place.scheduledDeparture);
    const line = lineName(s);
    if (line === '?') continue;
    const key = `${s.tripId || line + s.headsign}|${plan}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      line,
      rail: isRail(s.mode, line, opts.railLines),
      night: /^N\d/.test(line),
      to: shortName(s.headsign || (s.tripTo && s.tripTo.name), opts.strip),
      dir: String(s.directionId ?? ''),
      plan,
      t,
      delay: s.realTime ? Math.round((t - plan) / MIN) : null,
      live: !!s.realTime,
      gone: !!(s.cancelled || s.tripCancelled || s.place.cancelled),
      track: s.place.track || s.place.scheduledTrack || '',
      tripId: s.tripId || '',
    });
  }
  return out.sort((a, b) => a.t - b.t);
}

const matches = (d, words) => [].concat(words || []).some((w) => norm(d.to).includes(norm(w)));

/**
 * Abfahrten in Richtungen aufteilen. Mit `directions` in der Konfiguration bestimmt der Zieltext die Richtung
 * (der letzte Eintrag ohne `match` nimmt den Rest), sonst die Richtungskennung aus dem Fahrplan.
 */
export function splitDirections(deps, start) {
  const conf = start.directions;
  if (Array.isArray(conf) && conf.length) {
    const groups = conf.map((c) => ({ name: `Richtung ${c.name}`, sub: c.sub || '', deps: [] }));
    const rest = conf.findIndex((c) => !c.match);
    for (const d of deps) {
      let i = conf.findIndex((c) => c.match && matches(d, c.match));
      if (i < 0) i = rest;
      if (i >= 0) groups[i].deps.push(d);
    }
    return groups;
  }
  const by = new Map();
  for (const d of deps) {
    if (!by.has(d.dir)) by.set(d.dir, []);
    by.get(d.dir).push(d);
  }
  return [...by.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([, list]) => {
      const n = new Map();
      for (const d of list) n.set(d.to, (n.get(d.to) || 0) + 1);
      const names = [...n.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
      return { name: `Richtung ${names[0]}`, sub: names.slice(1, 3).join(', '), deps: list };
    });
}

export const linesOf = (deps) => {
  const m = new Map();
  for (const d of deps) if (!m.has(d.line)) m.set(d.line, { line: d.line, rail: d.rail, night: d.night });
  return [...m.values()].sort((a, b) => Number(a.night) - Number(b.night) || Number(b.rail) - Number(a.rail) || a.line.localeCompare(b.line, 'de', { numeric: true }));
};
/** Viele Linien (ohne Nachtbusse) → Abfahrtstafel statt zwei Richtungen. */
export const useBoard = (start, deps) => (start.view ? start.view === 'board' : linesOf(deps).filter((l) => !l.night).length > 3);

/** Beginn des Fahrplantages. */
export function serviceDay(now, offset = 0) {
  const d = new Date(now);
  if (d.getHours() < DAY_START) d.setDate(d.getDate() - 1);
  d.setDate(d.getDate() + offset);
  d.setHours(DAY_START, 0, 0, 0);
  return d.getTime();
}
/** Auswahl über dem Fahrplan: heute, morgen und die nächsten Samstage/Sonntage. */
export function dayTabs(now) {
  const wd = new Date(serviceDay(now)).getDay();
  const tabs = [{ label: 'Heute', off: 0 }, { label: 'Morgen', off: 1 }];
  for (const [label, day] of [['Samstag', 6], ['Sonntag', 0]]) {
    const off = (day - wd + 7) % 7;
    if (off > 1) tabs.push({ label, off });
  }
  if (tabs.length < 4) tabs.push({ label: 'Montag', off: (1 - wd + 7) % 7 || 7 });
  return tabs.sort((a, b) => a.off - b.off).filter((t, i, l) => !i || t.off !== l[i - 1].off);
}

/** Stundenraster für eine Richtung: { 5: [Abfahrt…], …, 26: […] } (Stunden über 24 = nach Mitternacht). */
export function hourGrid(deps, dayStart) {
  const base = new Date(dayStart);
  const out = {};
  for (const d of deps) {
    if (d.plan < dayStart || d.plan >= dayStart + 24 * 60 * MIN) continue;
    const x = new Date(d.plan);
    const h = x.getHours() + (x.getDate() !== base.getDate() ? 24 : 0);
    (out[h] = out[h] || []).push(d);
  }
  for (const h of Object.keys(out)) out[h].sort((a, b) => a.plan - b.plan);
  return out;
}
export function hourRange(grids) {
  const hs = grids.flatMap((g) => Object.keys(g).map(Number));
  if (!hs.length) return [];
  const a = Math.min(...hs);
  const b = Math.max(...hs);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** Antwort von /plan in Verbindungen umwandeln. */
export function journeys(json, opts = {}) {
  return ((json && json.itineraries) || [])
    .map((it) => {
      const legs = (it.legs || []).map((l) => {
        const walk = l.mode === 'WALK';
        const line = walk ? '' : lineName(l);
        return {
          walk,
          line,
          rail: !walk && isRail(l.mode, line, opts.railLines),
          to: shortName(l.headsign, opts.strip),
          from: shortName(l.from && l.from.name, opts.strip),
          dest: shortName(l.to && l.to.name, opts.strip),
          track: (l.from && (l.from.track || l.from.scheduledTrack)) || '',
          start: ms(l.startTime),
          end: ms(l.endTime),
          plan: ms(l.scheduledStartTime || l.startTime),
          live: !!l.realTime,
          gone: !!l.cancelled,
          tripId: l.tripId || '',
          sec: l.duration || 0,
        };
      });
      const rides = legs.filter((l) => !l.walk);
      return { legs, rides, start: ms(it.startTime), end: ms(it.endTime), transfers: Math.max(0, rides.length - 1) };
    })
    .filter((j) => j.rides.length && !j.rides.some((r) => r.gone));
}
/** Die gerade geladenen Live-Abfahrten in eine ältere Verbindung einrechnen. */
export function liveJourney(j, deps) {
  const r = j.rides[0];
  const d = r.tripId && (deps || []).find((x) => x.tripId === r.tripId);
  const dep = d ? d.t : r.start;
  // Wege bis 2 min führen nur zum Steig derselben Haltestelle und stecken schon im Fußweg von zu Hause.
  const walk = j.legs[0].walk && j.legs[0].sec > 120 ? j.legs[0].sec * 1000 : 0;
  return { ...j, dep, leave: dep - walk, delay: d ? d.delay : r.live ? Math.round((r.start - r.plan) / MIN) : null, gone: !!(d && d.gone) };
}
/** Was als Nächstes erreichbar ist: noch nicht weg, früheste Ankunft zuerst; Umwege, die später ankommen, fallen raus. */
export function nextJourneys(list, deps, now, walkMin = 0) {
  const ok = (list || []).map((j) => liveJourney(j, deps)).filter((j) => !j.gone && j.leave >= now + walkMin * MIN);
  ok.sort((a, b) => a.end - b.end || b.leave - a.leave);
  return ok.filter((j, i) => !ok.slice(0, i).some((k) => k.leave >= j.leave)).sort((a, b) => a.leave - b.leave);
}

// ---- Karte ----

export function decodePolyline(str, precision = 5) {
  const f = 10 ** precision;
  const pts = [];
  let i = 0;
  let lat = 0;
  let lon = 0;
  const next = () => {
    let r = 0;
    let mul = 1;
    let b;
    do {
      if (i >= str.length) return NaN;
      b = str.charCodeAt(i++) - 63;
      r += (b & 31) * mul;
      mul *= 32;
    } while (b >= 32);
    return r % 2 ? -(r + 1) / 2 : r / 2;
  };
  while (i < str.length) {
    lat += next();
    lon += next();
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) break;
    pts.push([lat / f, lon / f]);
  }
  return pts;
}

/** Web-Mercator, Weltgröße 256 × 2^zoom Pixel. */
export function project(lat, lon, zoom) {
  const s = 256 * 2 ** zoom;
  const r = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * s, (0.5 - Math.log((1 + r) / (1 - r)) / (4 * Math.PI)) * s];
}
export function unproject(x, y, zoom) {
  const s = 256 * 2 ** zoom;
  return [(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / s))) * 180) / Math.PI, (x / s) * 360 - 180];
}
export function tiles(center, zoom, w, h) {
  const [cx, cy] = project(center[0], center[1], zoom);
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const n = 2 ** zoom;
  const out = [];
  for (let ty = Math.floor(y0 / 256); ty * 256 < y0 + h; ty++) {
    for (let tx = Math.floor(x0 / 256); tx * 256 < x0 + w; tx++) {
      if (ty >= 0 && ty < n) out.push({ x: ((tx % n) + n) % n, y: ty, left: tx * 256 - x0, top: ty * 256 - y0 });
    }
  }
  return out;
}

/** Fahrtabschnitte aus /map/trips: nur Nahverkehr, mit Linienweg und Zeiten. */
export function segments(json, opts = {}) {
  const out = [];
  for (const s of Array.isArray(json) ? json : []) {
    const trip = (s.trips || [])[0];
    if (!trip || !MAP_MODES.includes(s.mode) || !s.from || !s.to) continue;
    const line = lineName(trip);
    let pts = decodePolyline(s.polyline || '', 5);
    if (pts.length < 2) pts = [[s.from.lat, s.from.lon], [s.to.lat, s.to.lon]];
    const dep = ms(s.departure || s.scheduledDeparture);
    const plan = ms(s.scheduledDeparture || s.departure);
    out.push({
      trip: trip.tripId,
      line,
      rail: isRail(s.mode, line, opts.railLines),
      from: { name: shortName(s.from.name, opts.strip), lat: s.from.lat, lon: s.from.lon },
      to: { name: shortName(s.to.name, opts.strip), lat: s.to.lat, lon: s.to.lon },
      dep,
      arr: ms(s.arrival || s.scheduledArrival),
      live: !!s.realTime,
      delay: s.realTime ? Math.round((dep - plan) / MIN) : null,
      pts,
      poly: s.polyline || '',
    });
  }
  return out;
}

/** Punkt auf dem Linienweg bei Anteil f (0…1) der Strecke. */
export function along(pts, f) {
  if (f <= 0 || pts.length < 2) return pts[0];
  if (f >= 1) return pts[pts.length - 1];
  const k = Math.cos((pts[0][0] * Math.PI) / 180);
  const len = [];
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * k);
    len.push(l);
    sum += l;
  }
  let rest = f * sum;
  for (let i = 0; i < len.length; i++) {
    if (rest <= len[i] && len[i] > 0) {
      const q = rest / len[i];
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * q, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * q];
    }
    rest -= len[i];
  }
  return pts[pts.length - 1];
}

/** Wo jedes Fahrzeug jetzt ist: unterwegs auf dem Abschnitt, sonst an der letzten bzw. nächsten Haltestelle. */
export function vehicles(segs, now) {
  const by = new Map();
  for (const s of segs) {
    if (!by.has(s.trip)) by.set(s.trip, []);
    by.get(s.trip).push(s);
  }
  const out = [];
  for (const list of by.values()) {
    list.sort((a, b) => a.dep - b.dep);
    let s = list.find((x) => now >= x.dep && now < x.arr);
    let pos;
    let atStop = false;
    if (s) {
      pos = along(s.pts, (now - s.dep) / Math.max(1, s.arr - s.dep));
    } else {
      s = list.find((x) => now < x.dep);
      const prev = [...list].reverse().find((x) => now >= x.arr);
      if (s && (prev || s.dep - now <= MIN)) {
        pos = [s.from.lat, s.from.lon];
        atStop = true;
      } else if (prev && now - prev.arr <= MIN) {
        s = prev;
        pos = [prev.to.lat, prev.to.lon];
        atStop = true;
      } else continue;
    }
    out.push({ trip: s.trip, line: s.line, rail: s.rail, live: s.live, delay: s.delay, pos, atStop, next: atStop && now < s.dep ? s.from.name : s.to.name, nextT: atStop ? s.dep : s.arr });
  }
  return out;
}

/** Linienwege sammeln: ein Eintrag je Linie und Abschnitt, damit das Netz mit der Zeit vollständig wird. */
export function addNetwork(net, segs, max = 2500) {
  let added = 0;
  for (const s of segs) {
    if (!s.poly) continue;
    const a = `${s.from.lat.toFixed(4)},${s.from.lon.toFixed(4)}`;
    const b = `${s.to.lat.toFixed(4)},${s.to.lon.toFixed(4)}`;
    const key = `${s.line}|${a < b ? `${a}|${b}` : `${b}|${a}`}`;
    if (net[key] || Object.keys(net).length >= max) continue;
    net[key] = [s.line, s.rail ? 1 : 0, s.poly, s.from.name, s.to.name];
    added += 1;
  }
  return added;
}

/** Zähler für Abfragen je Tag, damit das Limit des Dienstes sicher eingehalten wird. */
export function takeQuota(state, now, max, n = 1) {
  const day = new Date(now).toDateString();
  const s = state && state.day === day ? state : { day, n: 0 };
  return s.n + n > max ? { ok: false, state: s } : { ok: true, state: { day, n: s.n + n } };
}
