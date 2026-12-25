/* ha-publictransport-card – erzeugt aus src/, nicht von Hand ändern */
(() => {
// Reine Rechenlogik ohne DOM, damit sie sich testen lässt.

const API = 'https://api.transitous.org/api';
const MIN = 60000;
const DAY_START = 4; // Uhr: ab dann beginnt der neue Fahrplantag, Nachtbusse davor zählen zum Vortag
const RAIL_MODES = ['TRAM', 'SUBWAY', 'SUBURBAN', 'RAIL', 'REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'LONG_DISTANCE', 'HIGHSPEED_RAIL', 'NIGHT_RAIL', 'METRO'];
const MAP_MODES = ['BUS', 'TRAM', 'SUBWAY', 'SUBURBAN', 'REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'METRO', 'RAIL', 'FERRY'];

const ms = (iso) => (iso ? Date.parse(iso) : NaN);
const hhmm = (t) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
/** Volle Minuten bis zur Abfahrt, so wie an der Anzeigetafel. */
const minutesTo = (t, now) => Math.floor((t - now) / MIN);
const inText = (min) => (min <= 0 ? 'jetzt' : min < 60 ? `${min} min` : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} h`);
const durText = (sec) => {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
};
const delayClass = (min) => (min >= 5 ? 'bad' : min >= 1 ? 'warn' : '');

/** „RB27 (10836)“ → „RB27“ */
const lineName = (x) => String((x && (x.routeShortName || x.displayName)) || '').replace(/\s*\(.*\)$/, '').trim() || '?';
function isRail(mode, line, railLines) {
  if ((railLines || []).map(String).includes(String(line))) return true;
  return RAIL_MODES.includes(mode);
}

/** Orts-Vorsilben wie „Musterstadt “ entfernen, damit die Namen in die Zeile passen. */
function shortName(name, strip) {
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
function readPlaces(list, what) {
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
function departures(json, start, opts = {}) {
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
function splitDirections(deps, start) {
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

const linesOf = (deps) => {
  const m = new Map();
  for (const d of deps) if (!m.has(d.line)) m.set(d.line, { line: d.line, rail: d.rail, night: d.night });
  return [...m.values()].sort((a, b) => Number(a.night) - Number(b.night) || Number(b.rail) - Number(a.rail) || a.line.localeCompare(b.line, 'de', { numeric: true }));
};
/** Viele Linien (ohne Nachtbusse) → Abfahrtstafel statt zwei Richtungen. */
const useBoard = (start, deps) => (start.view ? start.view === 'board' : linesOf(deps).filter((l) => !l.night).length > 3);

/** Beginn des Fahrplantages. */
function serviceDay(now, offset = 0) {
  const d = new Date(now);
  if (d.getHours() < DAY_START) d.setDate(d.getDate() - 1);
  d.setDate(d.getDate() + offset);
  d.setHours(DAY_START, 0, 0, 0);
  return d.getTime();
}
/** Auswahl über dem Fahrplan: heute, morgen und die nächsten Samstage/Sonntage. */
function dayTabs(now) {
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
function hourGrid(deps, dayStart) {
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
function hourRange(grids) {
  const hs = grids.flatMap((g) => Object.keys(g).map(Number));
  if (!hs.length) return [];
  const a = Math.min(...hs);
  const b = Math.max(...hs);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** Antwort von /plan in Verbindungen umwandeln. */
function journeys(json, opts = {}) {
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
function liveJourney(j, deps) {
  const r = j.rides[0];
  const d = r.tripId && (deps || []).find((x) => x.tripId === r.tripId);
  const dep = d ? d.t : r.start;
  // Wege bis 2 min führen nur zum Steig derselben Haltestelle und stecken schon im Fußweg von zu Hause.
  const walk = j.legs[0].walk && j.legs[0].sec > 120 ? j.legs[0].sec * 1000 : 0;
  return { ...j, dep, leave: dep - walk, delay: d ? d.delay : r.live ? Math.round((r.start - r.plan) / MIN) : null, gone: !!(d && d.gone) };
}
/** Was als Nächstes erreichbar ist: noch nicht weg, früheste Ankunft zuerst; Umwege, die später ankommen, fallen raus. */
function nextJourneys(list, deps, now, walkMin = 0) {
  const ok = (list || []).map((j) => liveJourney(j, deps)).filter((j) => !j.gone && j.leave >= now + walkMin * MIN);
  ok.sort((a, b) => a.end - b.end || b.leave - a.leave);
  return ok.filter((j, i) => !ok.slice(0, i).some((k) => k.leave >= j.leave)).sort((a, b) => a.leave - b.leave);
}

// ---- Karte ----

function decodePolyline(str, precision = 5) {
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
function project(lat, lon, zoom) {
  const s = 256 * 2 ** zoom;
  const r = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * s, (0.5 - Math.log((1 + r) / (1 - r)) / (4 * Math.PI)) * s];
}
function unproject(x, y, zoom) {
  const s = 256 * 2 ** zoom;
  return [(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / s))) * 180) / Math.PI, (x / s) * 360 - 180];
}
function tiles(center, zoom, w, h) {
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
function segments(json, opts = {}) {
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
function along(pts, f) {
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
function vehicles(segs, now) {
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
function addNetwork(net, segs, max = 2500) {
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
function takeQuota(state, now, max, n = 1) {
  const day = new Date(now).toDateString();
  const s = state && state.day === day ? state : { day, n: 0 };
  return s.n + n > max ? { ok: false, state: s } : { ok: true, state: { day, n: s.n + n } };
}


const VERSION = '0.1.4';
const DESIGN_W = 1280;
const DESIGN_H = 1024;
const SEC = 1000;
const MAP_W = 912;
const MAP_H = 848;
const PAR = 3; // so viele Abfragen gleichzeitig, mehr verstopft langsame Leitungen
const PLAN_MAX = 600; // Verbindungsabfragen je Tag, Transitous erlaubt 720
const STORE = 'ha-publictransport-card';

const P = {
  tram: '<rect x="5" y="3" width="14" height="15" rx="2.5"/><path d="M5 11h14M8 21l1.5-3M16 21l-1.5-3"/><path d="M8.5 14.7h.01M15.5 14.7h.01"/>',
  walk: '<circle cx="13" cy="4.5" r="1.6"/><path d="M9 21l2.5-6 2.5 2.5V21M7.5 12l2-3.5 3.5-.8 2 3.3 2.5 1.2M11.5 15l1.2-7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  aim: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
};
const ic = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;
const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const chip = (l, cls = '') => `<span class="chip ${l.rail ? 'bahn' : ''} ${cls}">${esc(l.line)}</span>`;
const seg = (a, items, on) => `<div class="seg">${items.map((i) => `<button data-a="${a}" data-v="${esc(i.v)}" class="${String(i.v) === String(on) ? 'on' : ''}">${esc(i.label)}</button>`).join('')}</div>`;
const delayHtml = (d) => (d.gone ? '<span class="dl bad">fällt aus</span>' : d.delay ? `<span class="dl num ${delayClass(d.delay)}">${d.delay > 0 ? '+' : '−'}${Math.abs(d.delay)}</span>` : '<span class="dl"></span>');

const STYLE = `
:host{display:block;position:relative;overflow:hidden;box-sizing:border-box;font-family:Inter,Roboto,system-ui,sans-serif;background:var(--bg);
  --bg:#F2F4F6;--card:#FFFFFF;--inner:#EEF1F4;--line:#D9DFE5;--text:#16202A;--muted:#55626E;--border:#B5C0CA;
  --accent:#F2B544;--good:#1E9E7A;--warn:#C98A00;--bad:#D64545}
:host([data-theme="dark"]){--bg:#0F1418;--card:#182028;--inner:#1F2933;--line:#26313B;--text:#E8EEF2;--muted:#9AA8B4;--border:#33414D;
  --good:#5FD4B1;--warn:#F2B544;--bad:#FF6B6B}
*{box-sizing:border-box;margin:0}
.stage{position:absolute;left:0;top:0;width:${DESIGN_W}px;height:${DESIGN_H}px;transform-origin:0 0;padding:16px;display:grid;gap:12px;
  grid-template-columns:618px 618px;grid-template-rows:96px 46px 512px 302px;background:var(--bg);color:var(--text);font-size:13px;line-height:1.3}
.stage.netz{grid-template-columns:${MAP_W}px 324px;grid-template-rows:96px ${MAP_H}px 24px}
.c{background:var(--card);border-radius:12px;padding:14px 18px;display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden;position:relative}
.wide{grid-column:1/3}
h3{font-size:11.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:10px;min-height:44px;white-space:nowrap;flex:none}
h3 .r{margin-left:auto;letter-spacing:0;text-transform:none;font-weight:600;display:flex;gap:8px}
.num{font-variant-numeric:tabular-nums}
.mu{color:var(--muted)}
svg.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;border:0;background:none;padding:0;text-align:left}
.ell{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}

.head{flex-direction:row;align-items:center;gap:18px;padding:14px 22px}
.head .ico{width:52px;height:52px;border-radius:12px;background:var(--inner);display:grid;place-items:center;flex:none}
.head .ico svg{width:28px;height:28px}
.head .t{flex:1;min-width:0}
.head .t b{font-size:26px;font-weight:700;display:block}
.head .t span{font-size:15px;font-weight:600;display:block;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.head .clock{text-align:right;flex:none}
.head .clock b{font-size:34px;font-weight:700;display:block;line-height:1}
.head .clock span{font-size:13px;color:var(--muted)}
.seg{display:flex;border:1px solid var(--border);border-radius:10px;overflow:hidden;flex:none}
.seg button{height:44px;padding:0 14px;font-size:14px;font-weight:700;color:var(--muted);letter-spacing:0;text-transform:none}
.seg button+button{border-left:1px solid var(--border)}
.seg button.on{background:var(--inner);color:var(--text)}

.chip{display:inline-block;min-width:46px;text-align:center;font-weight:800;font-size:15px;line-height:20px;padding:3px 7px;border-radius:7px;border:1.5px solid var(--border);white-space:nowrap;letter-spacing:0;color:var(--text);flex:none}
.chip.bahn{background:var(--text);color:var(--card);border-color:var(--text)}
.chip.xl{font-size:22px;line-height:28px;padding:6px 12px}
.chip.s{font-size:13px;min-width:38px;line-height:18px;padding:2px 6px}
.chip.on{box-shadow:0 0 0 2.5px var(--accent)}

.starts{display:flex;gap:8px;align-items:stretch}
.starts button{flex:1 1 auto;min-width:min-content;background:var(--card);border-radius:10px;padding:0 9px;font-size:15px;line-height:17px;text-align:center;font-weight:700;color:var(--muted);display:flex;flex-direction:column;align-items:center;justify-content:center;white-space:nowrap;border:1.5px solid transparent}
.starts button.on{color:var(--text);border-color:var(--text)}
.starts button small{font-size:12px;line-height:14px;font-weight:600;color:var(--muted);white-space:nowrap}

.dirs{display:grid;grid-template-columns:1fr 1fr;gap:12px;flex:1;margin-top:6px;min-height:0}
.dir{background:var(--inner);border-radius:10px;padding:16px;display:flex;flex-direction:column;min-width:0}
.dh b{font-size:20px;display:block}.dh span{color:var(--muted);font-size:13px;display:block;min-height:17px}
.big{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;margin-top:12px}
.m{font-size:80px;font-weight:700;line-height:.95;white-space:nowrap}.m.w{font-size:52px;line-height:76px}.m small{font-size:24px;color:var(--muted);margin-left:6px;font-weight:700}
.big .t{flex-basis:100%;margin-top:4px;display:flex;align-items:baseline;gap:10px;min-width:0}.big .t b{font-size:24px}.big .t .ell{font-size:15px;color:var(--muted)}
.go{white-space:nowrap;margin-top:12px;background:var(--card);border-radius:8px;padding:10px 12px;font-size:14.5px;display:flex;gap:4px}.go span{margin-left:auto;color:var(--muted);font-size:13px}
.go.late b{color:var(--bad)}
.rest{margin-top:auto}.rest::before{content:'Danach';font-size:12px;font-weight:700;color:var(--muted);display:block;padding-bottom:4px}
.fr{display:grid;align-items:center;gap:7px;font-size:15px;grid-template-columns:38px minmax(0,1fr) auto auto 50px;height:42px;border-top:1px solid var(--line)}
.mi{text-align:right;color:var(--muted);white-space:nowrap}
.dl{font-weight:700;font-size:14px;text-align:right;white-space:nowrap}.dl.warn{color:var(--warn)}.dl.bad{color:var(--bad)}
.gone .to,.gone b{text-decoration:line-through;opacity:.55}
.kr{display:grid;align-items:center;gap:10px;grid-template-columns:50px minmax(0,1fr) 58px 58px 48px 62px;height:46px;border-top:1px solid var(--line);font-size:16px;flex:none}
.kr:first-child{border:0}.kr .to{font-weight:600}.kr .st{font-size:13px;color:var(--muted);white-space:nowrap}.kr .mi{color:var(--text);font-weight:700}

.zl{display:flex;flex-direction:column;flex:1;min-height:0;overflow-y:auto;scrollbar-width:none}
.z{display:grid;width:100%;align-items:center;gap:0 12px;grid-template-columns:minmax(0,1fr) 62px 118px 16px;flex:1 0 46px;max-height:62px;border-top:1px solid var(--line)}
.z:first-child{border-top:0}
.z .n{font-size:16px;font-weight:700;display:block}
.z .rt{display:flex;align-items:center;gap:5px;margin-top:3px;font-size:12.5px;color:var(--muted);min-width:0}
.z .rt .chip{font-size:12px;min-width:30px;line-height:15px;padding:0 5px;border-width:1.2px;border-radius:5px}
.z .in{font-size:17px;font-weight:700;text-align:right;white-space:nowrap}
.z .tm{text-align:right}.z .tm b{font-size:15px;display:block;white-space:nowrap}.z .tm>span{font-size:12.5px;color:var(--muted);white-space:nowrap}
.z svg{width:16px;height:16px;color:var(--muted)}
.j{background:var(--inner);border-radius:10px;padding:10px 14px;margin-top:8px}
.j .jt{display:flex;align-items:baseline;gap:10px;font-size:17px;font-weight:700}.j .jt span{margin-left:auto;font-size:13px;font-weight:600;color:var(--muted)}
.leg{display:flex;align-items:center;gap:8px;font-size:14px;height:32px;min-width:0}.leg .chip{width:46px}.leg .wi{width:46px;display:grid;place-items:center;color:var(--muted);flex:none}.leg .num{font-weight:700;flex:none}
.back{display:flex;align-items:center;gap:6px;height:44px;padding:0 12px 0 6px;border:1px solid var(--border);border-radius:10px;font-size:14px;font-weight:700;letter-spacing:0;text-transform:none;color:var(--text)}

.tt .lc{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;min-width:0}.tt .lc button{padding:7px 2px}
.g{display:grid;margin-top:2px;flex:1;min-height:0;align-content:start}
.g>div{border-top:1px solid var(--line)}.g>div.hh,.g>div.x{border:0}
.hh{text-align:center;font-size:14px;font-weight:700;color:var(--muted);padding:2px 0}.cur{background:var(--inner)}.hh.cur{color:var(--text)}
.lab{padding:8px 8px 0 0;min-width:0}.lab b{display:block;font-size:14px}.lab span{color:var(--muted);font-size:12px;display:block}
.h{padding:6px 0;height:86px;display:grid;align-content:start;overflow:hidden;font-variant-numeric:tabular-nums;text-align:center}
.h i{font-style:normal;font-weight:600;border-radius:6px}
.h i.past{color:var(--muted);opacity:.55}.h i.nx{background:var(--accent);color:#16202A}.h i.n{color:var(--muted);text-decoration:underline;text-underline-offset:3px}.h i.go0{text-decoration:line-through;color:var(--bad)}
.foot{color:var(--muted);font-size:12px;display:flex;justify-content:space-between;gap:16px;white-space:nowrap;flex:none;height:18px;align-items:end}
.foot a{color:inherit}
.stage.netz .foot{padding:0 4px;align-items:start}
.empty{flex:1;display:grid;place-items:center;text-align:center;color:var(--muted);font-size:14px;padding:20px}

.map{padding:0;touch-action:none;cursor:grab}
.map .ti{position:absolute;inset:0}.map .ti img{position:absolute;width:256px;height:256px}
.map svg.net,.map .veh{position:absolute;left:0;top:0;width:100%;height:100%}
.map path{fill:none;stroke-linecap:round;stroke-linejoin:round}
.map .bus{stroke:var(--muted);stroke-width:2.2;opacity:.55}.map .rail{stroke:var(--text);stroke-width:4.5;opacity:.85}
.map .case{stroke:var(--text);stroke-width:9}.map .hl{stroke:var(--accent);stroke-width:5.5}
.map .dim .bus{opacity:.18}.map .dim .rail{opacity:.25}
.map .stp{fill:var(--card);stroke:var(--text);stroke-width:1.6}
.map .own{fill:var(--accent);stroke:#16202A;stroke-width:2.2}
.map .aim{fill:var(--text);stroke:var(--card);stroke-width:2}
.map .hs circle{fill:var(--text);stroke:var(--card);stroke-width:2.5}.map .hs path{fill:var(--card)}
.map text{font-size:13px;font-weight:700;fill:var(--text);paint-order:stroke;stroke:var(--card);stroke-width:4px;stroke-linejoin:round}
.v{position:absolute;left:0;top:0;width:0;height:0;transition:transform 1s linear}
.v button{position:absolute;transform:translate(-50%,-50%);font-size:13px;font-weight:800;line-height:18px;min-width:34px;text-align:center;padding:2px 6px;border-radius:7px;border:2px solid var(--muted);background:var(--card);box-shadow:0 1px 4px rgba(0,0,0,.35);white-space:nowrap}
.v.bahn button{background:var(--text);color:var(--card);border-color:var(--text)}
.v.plan button{border-style:dashed}.v.bahn.plan button{border-color:var(--card)}
.v button::after{content:'';position:absolute;right:-6px;top:-6px;width:11px;height:11px;border-radius:50%;border:2px solid var(--card);background:var(--good)}
.v.warn button::after{background:var(--warn)}.v.bad button::after{background:var(--bad)}.v.plan button::after{display:none}
.v.off{opacity:.25}.v.sel{z-index:3}.v.sel button{box-shadow:0 0 0 3px var(--accent)}
.zoom{position:absolute;right:14px;top:14px;display:flex;flex-direction:column;gap:8px}
.zoom button{width:46px;height:46px;border-radius:10px;background:var(--card);border:1px solid var(--border);display:grid;place-items:center;font-size:24px;font-weight:600}
.info{position:absolute;left:14px;bottom:14px;max-width:640px;background:var(--card);border-radius:10px;padding:10px 14px;display:flex;align-items:center;gap:12px;font-size:15px;box-shadow:0 1px 6px rgba(0,0,0,.25)}
.info:empty{display:none}
.osm{position:absolute;right:0;bottom:0;font-size:11px;color:var(--muted);background:var(--card);padding:2px 6px;border-radius:6px 0 0 0}
.ll{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}
.lr{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:10px;align-items:center;width:100%;height:44px;border-top:1px solid var(--line);font-size:14px;flex:none;padding:0 6px;border-radius:0}
.lr.on{background:var(--inner);border-radius:8px}
.lr .cnt{font-weight:700;text-align:right}
.leg2{border-top:1px solid var(--line);padding-top:10px;margin-top:8px;font-size:12.5px;color:var(--muted);display:grid;gap:6px;flex:none}
.leg2 span{display:flex;align-items:center;gap:8px}.leg2 i{width:11px;height:11px;border-radius:50%;flex:none}.leg2 i.d{width:22px;height:14px;border-radius:4px;border:2px dashed var(--muted)}
`;

const store = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem(`${STORE}:${k}`));
    } catch (e) {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(`${STORE}:${k}`, JSON.stringify(v));
    } catch (e) {
      /* Speicher voll oder gesperrt: dann eben ohne Merken */
    }
  },
};

/** Wartezeit nach Fehlern: 30 s, 1, 2, 4, 8, höchstens 10 min. */
const pause = (fails) => Math.min(10 * MIN, 30 * SEC * 2 ** (fails - 1));

class HaPublictransportCard extends HTMLElement {
  setConfig(config) {
    const c = { theme: 'light', title: 'Bus & Bahn', rail_lines: [], strip: [], ...(config || {}) };
    this._starts = readPlaces(c.starts, 'starts');
    this._dests = readPlaces(c.destinations, 'destinations');
    if (!this._starts.length) throw new Error('ha-publictransport-card: Unter "starts" mindestens eine Haltestelle mit name, lat und lon eintragen');
    this._config = c;
    this._opts = { railLines: [].concat(c.rail_lines), strip: [].concat(c.strip) };
    const saved = store.get('start');
    this._start = Math.max(0, this._starts.findIndex((s) => s.name === saved));
    this._page = c.page === 'netz' ? 'netz' : 'ab';
    this._right = this._dests.length ? 'ziele' : 'board';
    this._mode = 'alle';
    this._day = 0;
    this._dep = {};
    this._plan = {};
    this._tt = {};
    this._segs = [];
    this._err = {};
    this._busy = {};
    this._net = {};
    const net = store.get('net');
    const fresh = net && net.v === 1 && Date.now() - net.t < 30 * 24 * 60 * MIN;
    if (fresh) this._net = net.d;
    this._netT = fresh ? net.t : Date.now();
    const m = c.map || {};
    this._home = { c: [Number(m.lat) || this._starts[0].lat, Number(m.lon) || this._starts[0].lon], z: Math.round(Number(m.zoom) || 13) };
    this._view = { ...this._home };
    this._houseKey = '';
    this._mounted = null;
    this._queue();
  }

  // Eigenes Haus: eigene Angabe unter "house", sonst der Zuhause-Standort von Home Assistant.
  _house() {
    const h = this._config.house;
    if (h === false) return null;
    const own = h && typeof h === 'object' ? h : {};
    const ha = (this._hass && this._hass.config) || {};
    const lat = Number(own.lat ?? ha.latitude);
    const lon = Number(own.lon ?? ha.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (!lat && !lon)) return null;
    return { lat, lon, name: String(own.name || 'Zuhause') };
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const dark = !!(hass && hass.themes && hass.themes.darkMode);
    if (this.isConnected && !this._root) this._build();
    if (dark !== this._dark) {
      this._dark = dark;
      this._mounted = null;
      this._queue();
    }
    const key = JSON.stringify(this._house());
    if (key !== this._houseKey) {
      this._houseKey = key;
      if (this._mounted === 'netz') this._drawMap();
    }
  }

  getCardSize() {
    return 12;
  }

  _now() {
    return new Date();
  }

  connectedCallback() {
    if (this._config && !this._root) this._build();
    clearInterval(this._tick);
    this._tick = setInterval(() => this._onTick(), SEC);
    if (typeof ResizeObserver !== 'undefined' && this._root && !this._ro) {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
    this._load();
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    if (this._ro) this._ro.disconnect();
    this._ro = null;
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.style.height = String(this._config.height || 'calc(100vh - var(--header-height, 56px))');
    this.shadowRoot.innerHTML = `<style>${STYLE}</style><div class="stage" id="stage"></div>`;
    this._root = this.shadowRoot;
    this._stage = this._root.getElementById('stage');
    this._root.addEventListener('click', (ev) => this._onClick(ev));
    this._root.addEventListener('pointerdown', (ev) => this._onDown(ev));
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._fit());
      this._ro.observe(this);
    }
    this._queue();
  }

  /** Die Entwurfsfläche 1280 × 1024 als Ganzes auf die verfügbare Größe skalieren und mittig setzen. */
  _fit() {
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h || !this._stage) return;
    const k = Math.min(w / DESIGN_W, h / DESIGN_H);
    this._k = k;
    this._stage.style.transform = `translate(${Math.max(0, (w - DESIGN_W * k) / 2)}px, ${Math.max(0, (h - DESIGN_H * k) / 2)}px) scale(${k})`;
  }

  _queue() {
    if (this._raf || !this._root) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = null;
      try {
        this._render();
      } catch (e) {
        console.error('ha-publictransport-card:', e);
      }
    });
  }

  _visible() {
    return this.isConnected && document.visibilityState !== 'hidden' && this.clientWidth > 0;
  }

  _onTick() {
    if (!this._root || !this._visible()) return;
    if (!this._k) this._fit();
    const now = this._now().getTime();
    this._load();
    if (this._page === 'netz' && this._mounted === 'netz') this._moveVehicles(now);
    const slot = Math.floor(now / (10 * SEC));
    if (slot !== this._slot) {
      this._slot = slot;
      this._queue();
    }
  }

  // ---- Daten holen (nur solange die Karte sichtbar ist) ----

  async _get(key, path, params, every) {
    const now = Date.now();
    const b = (this._busy[key] = this._busy[key] || { t: 0, on: false, fails: 0 });
    if (b.on || now - b.t < (b.fails ? pause(b.fails) : every)) return null;
    b.on = true;
    b.t = now;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 40 * SEC);
    try {
      const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, { signal: abort.signal, credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      b.fails = 0;
      this._err[path] = null;
      return json;
    } catch (e) {
      b.fails += 1;
      b.why = e.name === 'AbortError' ? 'antwortet nicht' : /^HTTP/.test(e.message) ? `meldet Fehler ${e.message.slice(5)}` : 'nicht erreichbar';
      this._err[path] = b.why;
      console.warn(`ha-publictransport-card: ${path} nicht geladen`, e);
      return null;
    } finally {
      clearTimeout(timer);
      b.on = false;
      this._queue();
    }
  }

  _load() {
    if (!this._config || !this._root || !this._visible()) return;
    const now = this._now().getTime();
    const s = this._starts[this._start];
    this._loadDep(this._start, now);
    if (this._page === 'ab') {
      this._loadDay(this._start, now);
      if (this._right === 'board') {
        const b = this._boardIndex();
        if (b >= 0) this._loadDep(b, now);
      } else this._loadPlans(s, now);
    } else this._loadMap(now);
  }

  _stopParams(s) {
    return { center: `${s.lat},${s.lon}`, radius: String(s.radius || 150), withAlerts: 'false' };
  }

  async _loadDep(i, now) {
    const s = this._starts[i];
    const json = await this._get(`dep${i}`, 'v5/stoptimes', { ...this._stopParams(s), time: new Date(now - MIN).toISOString(), n: '40' }, MIN);
    if (!json) return;
    // Selten bediente Haltestellen: der Dienst liefert auch Abfahrten in Tagen oder Wochen, die gehören nicht auf die Tafel.
    const all = departures(json, s, this._opts);
    this._dep[i] = { t: now, list: all.filter((d) => d.t < now + 24 * 60 * MIN), later: all.find((d) => d.t >= now + 24 * 60 * MIN) };
  }

  async _loadDay(i, now) {
    const s = this._starts[i];
    const day = serviceDay(now, this._day);
    const key = `${i}|${day}`;
    if (this._tt[key]) return;
    const json = await this._get(`tt${key}`, 'v5/stoptimes', { ...this._stopParams(s), time: new Date(day).toISOString(), n: '1', window: '86400' }, 5 * MIN);
    if (!json) return;
    const keys = Object.keys(this._tt);
    if (keys.length > 12) delete this._tt[keys[0]];
    this._tt[key] = departures(json, s, this._opts).filter((d) => d.plan >= day && d.plan < day + 24 * 60 * MIN);
  }

  /** Verbindungen zu den Zielen: eine Abfrage je Ziel, höchstens alle 30 Minuten oder wenn der Vorrat ausgeht. */
  _loadPlans(s, now) {
    const running = () => Object.values(this._busy).filter((b) => b.on).length;
    this._dests.forEach(async (d, i) => {
      const key = `${this._start}|${i}`;
      const have = this._plan[key];
      const left = have ? nextJourneys(have.list, [], now, s.walk).length : 0;
      const age = have ? now - have.t : Infinity;
      if (age < 5 * MIN || (left >= 2 && age < 30 * MIN)) return;
      const b = this._busy[`plan${key}`];
      if (b && (b.on || (b.fails && Date.now() - b.t < pause(b.fails)))) return;
      if (running() >= PAR) return;
      const q = takeQuota(store.get('quota'), now, PLAN_MAX);
      this._full = !q.ok;
      if (!q.ok) return;
      store.set('quota', q.state);
      const json = await this._get(`plan${key}`, 'v5/plan', {
        fromPlace: `${s.lat},${s.lon}`,
        toPlace: `${d.lat},${d.lon}`,
        time: new Date(now + ((s.walk || 0) - 2) * MIN).toISOString(),
        numItineraries: '6',
        detailedTransfers: 'false',
        detailedLegs: 'false',
      }, 0);
      if (json) this._plan[key] = { t: now, list: journeys(json, this._opts) };
      this._loadNext();
    });
  }

  /** Sobald eine Abfrage fertig ist, gleich die nächste starten und nicht auf den Sekundentakt warten. */
  _loadNext() {
    if (this._page === 'ab' && this._right !== 'board' && this._visible()) this._loadPlans(this._starts[this._start], this._now().getTime());
  }

  /** Warum für ein Ziel nichts dasteht: je Ziel, nicht für alle gemeinsam. */
  _whyHtml(i, p) {
    if (p) return 'Gerade keine Verbindung';
    const b = this._busy[`plan${this._start}|${i}`];
    if (b && b.fails) return b.on ? 'Neuer Versuch …' : `Fahrplandienst ${b.why}, neuer Versuch folgt`;
    return this._full && !(b && b.on) ? 'Tageslimit erreicht' : 'Wird geladen …';
  }

  async _loadMap(now) {
    const [cx, cy] = project(this._home.c[0], this._home.c[1], this._home.z);
    const max = unproject(cx - MAP_W / 2, cy - MAP_H / 2, this._home.z);
    const min = unproject(cx + MAP_W / 2, cy + MAP_H / 2, this._home.z);
    const box = { zoom: String(Math.max(13, this._home.z)), min: min.map((x) => x.toFixed(4)).join(','), max: max.map((x) => x.toFixed(4)).join(',') };
    const at = (t) => new Date(t).toISOString();
    this._get('trips', 'v5/map/trips', { ...box, startTime: at(now - 2 * MIN), endTime: at(now + 3 * MIN) }, MIN).then((json) => {
      if (!json) return;
      this._segs = segments(json, this._opts);
      this._segsT = now;
      this._collect(this._segs);
      this._moveVehicles(this._now().getTime(), true);
      this._queue();
    });
    if (!this._segsT) return; // erst die Fahrzeuge, dann die Linienwege
    // Einmal je Stunde ein längeres Zeitfenster: daraus entstehen die vollständigen Linienwege.
    this._get('net', 'v5/map/trips', { ...box, startTime: at(now), endTime: at(now + 40 * MIN) }, 60 * MIN).then((json) => json && this._collect(segments(json, this._opts)));
  }

  _collect(segs) {
    if (!addNetwork(this._net, segs)) return;
    store.set('net', { v: 1, t: this._netT, d: this._net });
    if (this._mounted === 'netz') this._drawMap();
  }

  // ---- Anzeige ----

  _boardIndex() {
    const b = this._config.board;
    const i = b ? this._starts.findIndex((s) => s.name === b) : -1;
    return i;
  }

  _render() {
    if (!this._config || !this._stage) return;
    const theme = this._config.theme;
    const dark = theme === 'dark' || (theme === 'auto' && this._dark);
    if (this.getAttribute('data-theme') !== (dark ? 'dark' : 'light')) {
      this.setAttribute('data-theme', dark ? 'dark' : 'light');
      this._mounted = null;
    }
    const now = this._now();
    this._stage.classList.toggle('netz', this._page === 'netz');
    if (this._page === 'netz') this._renderNet(now);
    else this._renderDep(now);
    this._fit();
  }

  _headHtml(now) {
    const s = this._starts[this._start];
    const dep = this._dep[this._start];
    const t = now.getTime();
    let text = 'Abfahrten werden geladen …';
    if (dep) {
      const n = dep.list.find((d) => !d.gone && d.t - (s.walk || 0) * MIN >= t - 30 * SEC);
      const m = n ? minutesTo(n.t, t) : 0;
      text = n ? `${s.name}: ${n.rail ? 'Bahn' : 'Bus'} ${n.line} nach ${n.to} ${m <= 0 ? 'jetzt' : `in ${inText(m)}`}, um ${hhmm(n.t)}` : `${s.name}: keine Abfahrten in den nächsten 24 Stunden`;
    } else if (this._err['v5/stoptimes']) text = 'Keine Verbindung zum Fahrplandienst';
    const date = now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    return `<div class="ico">${ic('tram')}</div>
      <div class="t"><b>${esc(this._config.title)}</b><span>${esc(text)}</span></div>
      ${seg('page', [{ v: 'ab', label: 'Abfahrten' }, { v: 'netz', label: 'Liniennetz' }], this._page)}
      <div class="clock"><b class="num">${hhmm(now)}</b><span>${esc(date)}</span></div>`;
  }

  _footHtml(left) {
    const errs = Object.values(this._err).filter(Boolean);
    const d = this._dep[this._start];
    const stand = d ? ` · Stand ${hhmm(d.t)}` : '';
    const mid = errs.length ? `<b style="color:var(--bad)">Fahrplandienst ${errs[0]}, neuer Versuch folgt</b>` : this._full ? 'Tageslimit für Verbindungen erreicht' : '';
    return `<div class="foot"><span>${left}</span><span>${mid}</span><span>Daten: <a href="https://transitous.org/sources/" target="_blank" rel="noopener">Transitous</a>, © OpenStreetMap${stand}</span></div>`;
  }

  _renderDep(now) {
    const t = now.getTime();
    const s = this._starts[this._start];
    this._mounted = 'ab';
    const starts = this._starts.map((x, i) => `<button data-a="start" data-v="${i}" class="${i === this._start ? 'on' : ''}"><span>${esc(x.name)}</span>${x.walk ? `<small>${esc(x.walk)} min Weg</small>` : ''}</button>`).join('');
    this._stage.innerHTML = `<div class="c head wide">${this._headHtml(now)}</div>
      <div class="starts wide">${starts}</div>
      <div class="c">${this._leftHtml(s, t)}</div>
      <div class="c">${this._rightHtml(s, t)}</div>
      <div class="c tt wide">${this._timetableHtml(s, t)}</div>`;
  }

  _loadingHtml(path) {
    return `<div class="empty">${this._err[path] ? 'Der Fahrplandienst antwortet gerade nicht.<br>Die Karte versucht es von selbst wieder.' : 'Wird geladen …'}</div>`;
  }

  _leftHtml(s, t) {
    const data = this._dep[this._start];
    if (!data) return `<h3>${esc(s.name)}</h3>${this._loadingHtml('v5/stoptimes')}`;
    const list = data.list.filter((d) => d.t >= t - 30 * SEC);
    const day = this._tt[`${this._start}|${serviceDay(t)}`];
    const known = day && day.length ? day : data.list;
    if (useBoard(s, known)) return this._boardHtml(s, list, t, true);
    if (!list.length) return `<h3>${esc(s.name)}</h3><div class="empty"><div>${this._noneHtml(data.later)}</div></div>`;
    const lines = linesOf(known).filter((l) => !l.night).map((l) => `${l.rail ? 'Bahn' : 'Bus'} ${l.line}`).join(', ');
    const groups = splitDirections(list, s).slice(0, 2);
    return `<h3>${esc(s.name)}<span class="r">${esc(lines)}</span></h3><div class="dirs">${groups.map((g) => this._dirHtml(g, s, t)).join('')}</div>`;
  }

  _noneHtml(d) {
    if (!d) return 'Gerade keine Abfahrten.';
    const day = new Date(d.t).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    return `In den nächsten 24 Stunden keine Abfahrten.<br>Die nächste: <b>${d.rail ? 'Bahn' : 'Bus'} ${esc(d.line)}</b> nach ${esc(d.to)}, ${esc(day)}, <b>${hhmm(d.t)}</b>`;
  }

  _dirHtml(g, s, t) {
    const live = g.deps.filter((d) => !d.gone);
    const n = live[0];
    const head = `<div class="dh"><b class="ell">${esc(g.name)}</b><span class="ell">${esc(g.sub)}</span></div>`;
    if (!n) return `<div class="dir">${head}<div class="empty">Keine Abfahrt in Sicht</div></div>`;
    const m = minutesTo(n.t, t);
    const big = m <= 0 ? '<div class="m w">jetzt</div>' : m < 60 ? `<div class="m num">${m}<small>min</small></div>` : `<div class="m w num">${inText(m)}</div>`;
    const walk = Number(s.walk) || 0;
    const go = m - walk;
    const after = live.find((d) => minutesTo(d.t, t) >= walk);
    const goHtml = !walk ? '' : go > 0 ? `<div class="go">Losgehen in <b>${inText(go)}</b><span>${walk} min Weg</span></div>`
      : go === 0 ? `<div class="go"><b>Jetzt losgehen</b><span>${walk} min Weg</span></div>`
        : `<div class="go late"><b>Zu knapp</b>${after ? `<span>nächste ${hhmm(after.t)}</span>` : ''}</div>`;
    const rest = g.deps.filter((d) => d !== n).slice(0, 3).map((d) => `<div class="fr ${d.gone ? 'gone' : ''}">${chip(d, 's')}<span class="to ell">${esc(d.to)}</span>${delayHtml(d)}<b class="num">${hhmm(d.t)}</b><span class="mi num">${d.gone ? '' : inText(minutesTo(d.t, t))}</span></div>`).join('');
    return `<div class="dir">${head}
      <div class="big">${chip(n, 'xl')}${big}<div class="t"><b class="num">${hhmm(n.t)}</b>${delayHtml(n)}<span class="ell">${esc(n.to)}</span></div></div>
      ${goHtml}${rest ? `<div class="rest">${rest}</div>` : ''}</div>`;
  }

  _boardHtml(s, list, t, title) {
    const both = list.some((d) => d.rail) && list.some((d) => !d.rail);
    const rows = list.filter((d) => !both || this._shown(d.rail)).slice(0, 9);
    const f = both ? this._modeSeg() : '';
    const body = rows.map((d) => `<div class="kr ${d.gone ? 'gone' : ''}">${chip(d)}<span class="to ell">${esc(d.to)}</span><span class="st">${d.track ? `${d.rail ? 'Gleis' : 'Steig'} ${esc(d.track)}` : ''}</span>${delayHtml(d)}<b class="num">${hhmm(d.t)}</b><span class="mi num">${d.gone ? '' : inText(minutesTo(d.t, t))}</span></div>`).join('');
    return `<h3>${title ? esc(s.name) : ''}<span class="r">${f}</span></h3><div style="margin-top:4px">${body || '<div class="empty">Gerade keine Abfahrten.</div>'}</div>`;
  }

  _rightHtml(s, t) {
    const bi = this._boardIndex();
    const tabs = [];
    if (this._dests.length) tabs.push({ v: 'ziele', label: 'Ziele' });
    if (bi >= 0) tabs.push({ v: 'board', label: this._starts[bi].name });
    const tab = tabs.length > 1 ? seg('right', tabs, this._right) : '';
    if (this._right === 'board') {
      if (bi < 0) return '<h3>Ziele</h3><div class="empty">Unter „destinations“ lassen sich Ziele eintragen.</div>';
      const d = this._dep[bi];
      if (!d) return `<h3>${tab}</h3>${this._loadingHtml('v5/stoptimes')}`;
      return this._boardHtml(this._starts[bi], d.list.filter((x) => x.t >= t - 30 * SEC), t, false).replace('<h3>', `<h3>${tab}`);
    }
    const deps = (this._dep[this._start] || {}).list;
    const walk = Number(s.walk) || 0;
    const all = this._dests.map((d, i) => {
      const p = this._plan[`${this._start}|${i}`];
      return { d, i, p, js: p ? nextJourneys(p.list, deps, t, walk) : [] };
    });
    if (this._dest !== undefined && all[this._dest]) return this._destHtml(all[this._dest], s, t);
    const rows = all.map(({ d, i, p, js }) => {
      const j = js[0];
      if (!j) {
        return `<button class="z" data-a="dest" data-v="${i}"><span><span class="n ell">${esc(d.name)}</span><span class="rt">${this._whyHtml(i, p)}</span></span></button>`;
      }
      const first = j.rides[0];
      return `<button class="z" data-a="dest" data-v="${i}"><span style="min-width:0"><span class="n ell">${esc(d.name)}</span><span class="rt">${j.rides.map((r) => chip(r)).join('›')}<span class="ell">ab ${esc(first.from)}</span></span></span>
        <span class="in num">${inText(minutesTo(j.dep, t))}</span>
        <span class="tm num"><b>${hhmm(j.dep)} – ${hhmm(j.end)}</b><span>${j.delay >= 1 ? `<span class="dl ${delayClass(j.delay)}" style="font-size:12.5px">+${j.delay}</span> · ` : ''}${durText((j.end - j.dep) / 1000)}</span></span>${ic('next')}</button>`;
    }).join('');
    return `<h3>${tab || 'Ziele'}<span class="r">ab ${esc(s.name)}</span></h3><div class="zl">${rows}</div>`;
  }

  _destHtml({ d, i, js, p }, s, t) {
    let room = 392;
    const list = [];
    for (const j of js) {
      const h = 58 + 32 * j.legs.length;
      if (h > room) break;
      room -= h;
      list.push(j);
    }
    const body = list.map((j) => `<div class="j"><div class="jt num">${hhmm(j.dep)} – ${hhmm(j.end)} ${j.delay >= 1 ? `<i class="dl ${delayClass(j.delay)}" style="font-style:normal">+${j.delay}</i>` : ''}<span>in ${inText(minutesTo(j.dep, t))} · ${durText((j.end - j.dep) / 1000)} · ${j.transfers ? `${j.transfers}× umsteigen` : 'direkt'}</span></div>
      ${j.legs.map((l) => (l.walk
    ? `<div class="leg mu"><span class="wi">${ic('walk')}</span>${durText(l.sec)} zu Fuß</div>`
    : `<div class="leg">${chip(l, 's')}<span class="num">${hhmm(l === j.rides[0] ? j.dep : l.start)}</span><span class="ell">${esc(l.from)}</span><span class="mu">bis</span><span class="num">${hhmm(l.end)}</span><span class="ell">${esc(l.dest)}</span></div>`)).join('')}</div>`).join('');
    return `<h3><button class="back" data-a="dest" data-v="">${ic('back')}Ziele</button><span class="ell" style="font-size:17px;letter-spacing:0;text-transform:none;color:var(--text)">${esc(d.name)}</span><span class="r">ab ${esc(s.name)}</span></h3>${body || `<div class="empty">${this._whyHtml(i, p)}</div>`}`;
  }

  _timetableHtml(s, t) {
    const day = serviceDay(t, this._day);
    const all = this._tt[`${this._start}|${day}`];
    const tabs = `<span class="r">${seg('day', dayTabs(t).map((x) => ({ v: x.off, label: x.label })), this._day)}</span>`;
    const title = `Fahrplan ${esc(s.name)}`;
    if (!all) return `<h3>${title}${tabs}</h3>${this._loadingHtml('v5/stoptimes')}${this._footHtml('')}`;
    if (!all.length) return `<h3>${title}${tabs}</h3><div class="empty">An diesem Tag keine Abfahrten.</div>${this._footHtml('')}`;
    const lines = linesOf(all);
    let list = all;
    let chips = '';
    if (useBoard(s, all)) {
      const on = lines.some((l) => l.line === this._line) ? this._line : lines[0].line;
      list = all.filter((d) => d.line === on);
      chips = `<span class="lc">${lines.map((l) => `<button data-a="line" data-v="${esc(l.line)}">${chip(l, `s ${l.line === on ? 'on' : ''}`)}</button>`).join('')}</span>`;
    }
    const live = (this._dep[this._start] || {}).list || [];
    const groups = splitDirections(list, useBoard(s, all) ? {} : s).slice(0, 2);
    const grids = groups.map((g) => hourGrid(g.deps, day));
    const hs = hourRange([...grids, { 5: [], 23: [] }]);
    const today = this._day === 0;
    const curH = new Date(t).getHours() + (new Date(t).getHours() < DAY_START ? 24 : 0);
    const cols = `grid-template-columns:160px repeat(${hs.length},minmax(0,1fr))`;
    const headRow = `<div class="x"></div>${hs.map((h) => `<div class="hh ${today && h === curH ? 'cur' : ''}">${h % 24}</div>`).join('')}`;
    const rows = groups.map((g, gi) => {
      const real = (d) => live.find((x) => x.tripId === d.tripId && x.plan === d.plan) || d;
      const nx = today ? g.deps.find((d) => real(d).t >= t - 30 * SEC && !real(d).gone) : null;
      const max = Math.max(1, ...Object.values(grids[gi]).map((x) => x.length));
      const per = max <= 3 ? 1 : 2;
      const lh = per === 1 ? 23 : Math.min(23, Math.floor(74 / Math.ceil(max / per)));
      const fs = per === 1 ? 15 : Math.max(9, Math.min(13, lh - 1));
      const cells = hs.map((h) => `<div class="h ${today && h === curH ? 'cur' : ''}" style="grid-template-columns:repeat(${per},1fr);font-size:${fs}px;line-height:${lh}px;${per === 1 ? 'padding-left:5px;padding-right:5px' : ''}">${(grids[gi][h] || []).map((d) => {
        const r = real(d);
        const cls = d === nx ? 'nx' : r.gone ? 'go0' : today && r.t < t - 30 * SEC ? 'past' : d.night ? 'n' : '';
        return `<i class="${cls}">${String(new Date(d.plan).getMinutes()).padStart(2, '0')}</i>`;
      }).join('')}</div>`).join('');
      return `<div class="lab"><b class="ell">${esc(g.name)}</b><span class="ell">${esc(g.sub)}</span></div>${cells}`;
    }).join('');
    const night = lines.filter((l) => l.night && list.some((d) => d.line === l.line)).map((l) => l.line).join(', ');
    return `<h3>${chips ? 'Fahrplan' : title}${chips}${tabs}</h3><div class="g" style="${cols}">${headRow}${rows}</div>${this._footHtml(`Minuten je Stunde. Gelb = nächste Abfahrt${night ? `, unterstrichen = Nachtbus ${esc(night)}` : ''}`)}`;
  }

  // ---- Liniennetz ----

  _renderNet(now) {
    if (this._mounted !== 'netz') {
      this._mounted = 'netz';
      this._stage.innerHTML = `<div class="c head wide" id="head"></div>
        <div class="c map" id="map"><div class="ti" id="tiles"></div><div id="net"></div><div class="veh" id="veh"></div>
          <div class="zoom"><button data-a="zoom" data-v="1" aria-label="Größer">+</button><button data-a="zoom" data-v="-1" aria-label="Kleiner">−</button><button data-a="zoom" data-v="0" aria-label="Zurück zum Ausgangspunkt">${ic('aim')}</button></div>
          <div class="info" id="info"></div><div class="osm">${esc(this._config.tiles_attribution || '© OpenStreetMap')}</div></div>
        <div class="c" id="side"></div><div class="wide" id="foot"></div>`;
      this._veh = new Map();
      this._drawMap();
      this._moveVehicles(now.getTime(), true);
    }
    const set = (id, html) => {
      const el = this._root.getElementById(id);
      if (el && el._html !== html) {
        el._html = html;
        el.innerHTML = html;
      }
    };
    set('head', this._headHtml(now));
    set('side', this._sideHtml(now.getTime()));
    set('foot', this._footHtml('Linienwege entstehen aus den Fahrten des Tages und werden nach und nach vollständiger.'));
  }

  _sideHtml(t) {
    const [hx, hy] = project(this._home.c[0], this._home.c[1], this._home.z);
    const near = (v) => {
      const [x, y] = project(v.pos[0], v.pos[1], this._home.z);
      return Math.abs(x - hx) < MAP_W / 2 && Math.abs(y - hy) < MAP_H / 2;
    };
    const vs = vehicles(this._segs, t).filter((v) => near(v) && this._shown(v.rail));
    const m = new Map();
    for (const [line, rail] of Object.values(this._net)) if (!m.has(line) && this._shown(rail)) m.set(line, { line, rail: !!rail, night: /^N\d/.test(line), n: 0, live: 0 });
    for (const v of vs) {
      if (!m.has(v.line)) m.set(v.line, { line: v.line, rail: v.rail, night: /^N\d/.test(v.line), n: 0, live: 0 });
      const x = m.get(v.line);
      x.n += 1;
      if (v.live) x.live += 1;
    }
    const s = this._starts[this._start];
    const own = new Map();
    for (const d of (this._dep[this._start] || { list: [] }).list) if (!d.gone && d.t >= t && !own.has(d.line)) own.set(d.line, d.t);
    const rows = [...m.values()].filter((l) => l.n || l.line === this._sel).sort((a, b) => Number(own.has(b.line)) - Number(own.has(a.line)) || Number(b.rail) - Number(a.rail) || a.line.localeCompare(b.line, 'de', { numeric: true }));
    const show = rows.slice(0, 13);
    const body = show.map((l) => `<button class="lr ${l.line === this._sel ? 'on' : ''}" data-a="sel" data-v="${esc(l.line)}">${chip(l, 's')}<span class="ell ${own.has(l.line) ? '' : 'mu'}">${own.has(l.line) ? `ab ${esc(s.name)}` : l.live < l.n ? (l.live ? 'teils nach Fahrplan' : 'nach Fahrplan') : 'live'}</span><span class="cnt num">${own.has(l.line) ? `${inText(minutesTo(own.get(l.line), t))}` : `${l.n}×`}</span></button>`).join('');
    const wait = !this._segsT ? this._loadingHtml('v5/map/trips') : '<div class="empty">Gerade ist nichts unterwegs.</div>';
    return `<h3>${vs.length || ''} unterwegs<span class="r">${this._modeSeg()}</span></h3><div class="ll">${body || wait}</div>
      ${rows.length > show.length ? `<div class="mu" style="padding-top:8px">und ${rows.length - show.length} weitere Linien</div>` : ''}
      <div class="leg2"><span><i style="background:var(--good)"></i>pünktlich</span><span><i style="background:var(--warn)"></i>1 bis 4 min später</span><span><i style="background:var(--bad)"></i>ab 5 min später</span><span><i class="d"></i>ohne Live-Daten, Lage nach Fahrplan berechnet</span></div>`;
  }

  _shown(rail) {
    return this._mode === 'alle' || (this._mode === 'bahn') === !!rail;
  }

  _modeSeg() {
    return seg('mode', [{ v: 'alle', label: 'Alle' }, { v: 'bahn', label: 'Bahn' }, { v: 'bus', label: 'Bus' }], this._mode);
  }

  _xy(lat, lon) {
    const [x, y] = project(lat, lon, this._view.z);
    const [cx, cy] = project(this._view.c[0], this._view.c[1], this._view.z);
    return [x - cx + MAP_W / 2, y - cy + MAP_H / 2];
  }

  _drawMap() {
    const el = this._root.getElementById('net');
    if (!el) return;
    const v = this._view;
    const url = typeof this._config.tiles === 'string' ? this._config.tiles : '';
    this._root.getElementById('tiles').innerHTML = !url ? '' : tiles(v.c, v.z, MAP_W, MAP_H).map((t) => `<img alt="" draggable="false" style="left:${t.left}px;top:${t.top}px" src="${esc(url.replace('{z}', v.z).replace('{x}', t.x).replace('{y}', t.y))}" onerror="this.remove()">`).join('');
    this._pts = this._pts || new Map();
    const path = (poly) => {
      if (!this._pts.has(poly)) this._pts.set(poly, decodePolyline(poly, 5));
      return this._pts.get(poly).map(([a, b], i) => {
        const [x, y] = this._xy(a, b);
        return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      }).join('');
    };
    const groups = { bus: '', rail: '', hl: '' };
    const stops = new Map();
    const inside = ([x, y]) => x > -20 && y > -20 && x < MAP_W + 20 && y < MAP_H + 20;
    for (const [line, rail, poly, a, b] of Object.values(this._net)) {
      if (!this._shown(rail)) continue;
      const d = path(poly);
      if (line === this._sel) groups.hl += d;
      else groups[rail ? 'rail' : 'bus'] += d;
      const pts = this._pts.get(poly);
      if (rail || line === this._sel) {
        stops.set(a, this._xy(...pts[0]));
        stops.set(b, this._xy(...pts[pts.length - 1]));
      }
    }
    // Beschriftungen, die sich überdecken würden, weglassen; eigene Haltestellen und Ziele zuerst.
    const boxes = [[MAP_W - 70, 0, MAP_W, 220]];
    const own = [...this._starts, ...this._dests].map((p) => this._xy(p.lat, p.lon)).filter(inside);
    own.forEach(([x, y]) => boxes.push([x - 7, y - 7, x + 7, y + 7]));
    const house = this._house();
    const hxy = house && this._xy(house.lat, house.lon);
    const showHouse = !!hxy && inside(hxy);
    if (showHouse) boxes.push([hxy[0] - 13, hxy[1] - 13, hxy[0] + 13, hxy[1] + 13]);
    const label = (x, y, text, r = 0) => {
      const w = text.length * 7.6 + 6;
      const spots = [[x + 10 + r, y - 9, 'start'], [x - 10 - r - w, y - 9, 'end'], [x - w / 2, y - 27 - r, 'middle'], [x - w / 2, y + 9 + r, 'middle']];
      for (const [l, t, anchor] of spots) {
        const q = [l, t, l + w, t + 18];
        if (l < 4 || q[2] > MAP_W - 4 || t < 4 || q[3] > MAP_H - 4 || boxes.some((o) => q[0] < o[2] && q[2] > o[0] && q[1] < o[3] && q[3] > o[1])) continue;
        boxes.push(q);
        const tx = anchor === 'start' ? l + 1 : anchor === 'end' ? q[2] - 1 : x;
        return `<text x="${tx.toFixed(1)}" y="${(t + 13.5).toFixed(1)}" text-anchor="${anchor}">${esc(text)}</text>`;
      }
      return '';
    };
    let marks = '';
    let texts = '';
    let home = '';
    if (showHouse) {
      const [x, y] = hxy;
      home = `<g class="hs" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="12"/><path d="M0-7 7-.8H5V6H1.6V1.8h-3.2V6H-5V-.8h-2Z"/></g>`;
      texts += label(x, y, house.name, 6);
    }
    this._starts.forEach((s, i) => {
      const [x, y] = this._xy(s.lat, s.lon);
      if (!inside([x, y])) return;
      marks += `<circle class="${i === this._start ? 'own' : 'stp'}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === this._start ? 8 : 6}"/>`;
      texts += label(x, y, s.name);
    });
    for (const d of this._dests) {
      const [x, y] = this._xy(d.lat, d.lon);
      if (!inside([x, y])) continue;
      marks += `<rect class="aim" x="${(x - 6).toFixed(1)}" y="${(y - 6).toFixed(1)}" width="12" height="12" rx="3"/>`;
      texts += label(x, y, d.name);
    }
    let small = '';
    for (const [name, xy] of stops) {
      if (!inside(xy)) continue;
      small += `<circle class="stp" cx="${xy[0].toFixed(1)}" cy="${xy[1].toFixed(1)}" r="3.4"/>`;
      if (this._sel || v.z >= 14) texts += label(xy[0], xy[1], name);
    }
    el.innerHTML = `<svg class="net" viewBox="0 0 ${MAP_W} ${MAP_H}"><g class="${this._sel ? 'dim' : ''}"><path class="bus" d="${groups.bus}"/><path class="rail" d="${groups.rail}"/></g>${groups.hl ? `<path class="case" d="${groups.hl}"/><path class="hl" d="${groups.hl}"/>` : ''}${small}${marks}${home}${texts}</svg>`;
  }

  _moveVehicles(t, jump) {
    const box = this._root && this._root.getElementById('veh');
    if (!box || !this._veh) return;
    const seen = new Set();
    for (const v of vehicles(this._segs, t)) {
      const [x, y] = this._xy(v.pos[0], v.pos[1]);
      if (x < -30 || y < -30 || x > MAP_W + 30 || y > MAP_H + 30) continue;
      seen.add(v.trip);
      let el = this._veh.get(v.trip);
      const fresh = !el;
      if (fresh) {
        el = document.createElement('div');
        el.innerHTML = `<button data-a="veh" data-v="${esc(v.trip)}">${esc(v.line)}</button>`;
        this._veh.set(v.trip, el);
        box.appendChild(el);
      }
      const off = this._sel && this._sel !== v.line;
      el.style.display = this._shown(v.rail) ? '' : 'none';
      el.className = `v ${v.rail ? 'bahn' : ''} ${v.live ? delayClass(v.delay) : 'plan'} ${off ? 'off' : ''} ${v.trip === this._trip ? 'sel' : ''}`;
      el.style.transition = fresh || jump ? 'none' : '';
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      if (v.trip === this._trip) this._info(v, t);
    }
    for (const [k, el] of this._veh) {
      if (!seen.has(k)) {
        el.remove();
        this._veh.delete(k);
        if (k === this._trip) this._info(null);
      }
    }
  }

  _info(v, t) {
    const el = this._root.getElementById('info');
    if (!el) return;
    const html = v ? `${chip(v)}<span>${v.atStop ? 'hält an' : 'nächster Halt'} <b>${esc(v.next)}</b>${v.atStop ? '' : `, ${inText(minutesTo(v.nextT, t))}`}</span><span class="dl ${v.live ? delayClass(v.delay) : ''}">${!v.live ? 'nach Fahrplan' : v.delay >= 1 ? `+${v.delay} min` : 'pünktlich'}</span>` : '';
    if (el._html !== html) {
      el._html = html;
      el.innerHTML = html;
    }
  }

  // ---- Bedienung ----

  _onClick(ev) {
    if (this._dragged) {
      this._dragged = false;
      return;
    }
    const el = ev.composedPath().find((n) => n.dataset && n.dataset.a);
    if (!el) return;
    const { a, v } = el.dataset;
    if (a === 'page') {
      this._page = v;
      this._mounted = null;
    } else if (a === 'start') {
      this._start = Number(v);
      this._line = undefined;
      store.set('start', this._starts[this._start].name);
    } else if (a === 'right') {
      this._right = v;
      this._dest = undefined;
    } else if (a === 'mode') {
      this._mode = v;
      this._sel = undefined;
      this._drawMap();
      this._moveVehicles(this._now().getTime());
    }
    else if (a === 'day') this._day = Number(v);
    else if (a === 'line') this._line = v;
    else if (a === 'dest') this._dest = v === '' ? undefined : Number(v);
    else if (a === 'sel') {
      this._sel = this._sel === v ? undefined : v;
      this._drawMap();
      this._moveVehicles(this._now().getTime());
    } else if (a === 'veh') {
      this._trip = this._trip === v ? undefined : v;
      if (!this._trip) this._info(null);
      this._moveVehicles(this._now().getTime());
    } else if (a === 'zoom') {
      const d = Number(v);
      this._view = d ? { c: this._view.c, z: Math.max(10, Math.min(17, this._view.z + d)) } : { ...this._home };
      this._drawMap();
      this._moveVehicles(this._now().getTime(), true);
    }
    this._load();
    this._queue();
  }

  _onDown(ev) {
    this._dragged = false;
    const map = ev.composedPath().find((n) => n.id === 'map');
    if (!map || ev.composedPath().some((n) => n.className === 'zoom')) return;
    const from = project(this._view.c[0], this._view.c[1], this._view.z);
    const x0 = ev.clientX;
    const y0 = ev.clientY;
    const k = this._k || 1;
    let raf = null;
    const move = (e) => {
      const dx = (e.clientX - x0) / k;
      const dy = (e.clientY - y0) / k;
      if (!this._dragged && Math.hypot(dx, dy) < 8) return;
      this._dragged = true;
      this._view = { c: unproject(from[0] - dx, from[1] - dy, this._view.z), z: this._view.z };
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = null;
          this._drawMap();
          this._moveVehicles(this._now().getTime(), true);
        });
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setTimeout(() => (this._dragged = false), 0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  static getStubConfig() {
    return { theme: 'auto', starts: [{ name: 'Berlin Hbf', lat: 52.5251, lon: 13.3694, radius: 200 }], destinations: [{ name: 'Alexanderplatz', lat: 52.5219, lon: 13.4132 }] };
  }
}

if (!customElements.get('ha-publictransport-card')) {
  customElements.define('ha-publictransport-card', HaPublictransportCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'ha-publictransport-card',
    name: 'ha-publictransport-card',
    description: 'Bus und Bahn: Live-Abfahrten, Tagesfahrplan, Verbindungen zu deinen Zielen und Liniennetz mit fahrenden Fahrzeugen.',
  });
  console.info(`%c ha-publictransport-card ${VERSION} `, 'background:#1E9E7A;color:#fff;border-radius:3px');
}

})();
