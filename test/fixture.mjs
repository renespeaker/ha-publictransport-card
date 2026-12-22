// Ausgedachtes Netz „Musterstadt“ rund um 51.0/10.0, Antworten im Format der Transitous-API.
export const NOW = new Date('2026-05-12T07:38:20+02:00');
const F = {
  markt: ['Musterstadt Marktplatz', 51.0, 10.0], hbf: ['Musterstadt Bahnhof', 50.9925, 9.965], linden: ['Musterstadt Lindenallee', 51.011, 10.018],
  park: ['Musterstadt Stadtpark', 51.0055, 10.009], see: ['Musterstadt Seeufer', 51.0195, 10.031], uni: ['Musterstadt Universität', 50.984, 9.985],
  nord: ['Musterstadt Nordbahnhof', 51.021, 9.99], messe: ['Musterstadt Messe', 50.978, 10.02], alt: ['Musterstadt Altstadt', 50.996, 9.982],
  berg: ['Musterstadt Bergstr.', 51.008, 9.955], dorf: ['Dorfplatz', 51.026, 10.05], hafen: ['Musterstadt Hafen', 50.988, 10.045],
};
const L = {
  7: { c: ['dorf', 'see', 'linden', 'park', 'markt', 'alt', 'hbf'], step: 20, off: [7, 17], night: false },
  1: { c: ['nord', 'markt', 'messe'], step: 10, off: [2, 5], mode: 'TRAM' },
  2: { c: ['berg', 'alt', 'markt', 'hafen'], step: 10, off: [6, 9], mode: 'TRAM' },
  12: { c: ['uni', 'markt', 'park', 'nord'], step: 15, off: [4, 11] },
  21: { c: ['hbf', 'uni', 'messe', 'hafen'], step: 15, off: [1, 8] },
  34: { c: ['markt', 'hafen', 'dorf'], step: 30, off: [14, 26] },
  N1: { c: ['dorf', 'linden', 'markt', 'hbf'], step: 60, off: [40, 10], night: true },
};
const LEG = 3 * 60000; // Fahrzeit je Abschnitt
const bend = (a, b) => [[a[1], a[2]], [a[1] + (b[1] - a[1]) * 0.45, a[2] + (b[2] - a[2]) * 0.2], [a[1] + (b[1] - a[1]) * 0.6, a[2] + (b[2] - a[2]) * 0.75], [b[1], b[2]]];
export function encode(pts) {
  let out = '';
  let pa = 0;
  let pb = 0;
  const put = (v) => {
    let x = v < 0 ? ~(v << 1) : v << 1;
    while (x >= 32) { out += String.fromCharCode((32 | (x & 31)) + 63); x >>= 5; }
    out += String.fromCharCode(x + 63);
  };
  for (const [a, b] of pts) { const x = Math.round(a * 1e5); const y = Math.round(b * 1e5); put(x - pa); put(y - pb); pa = x; pb = y; }
  return out;
}
const DELAY = { 7: 1, 1: 0, 2: 0, 12: 6, 21: null, 34: 2, N1: null };
function trips(from, to) {
  const out = [];
  const day0 = new Date(from); day0.setHours(0, 0, 0, 0);
  for (let d = -1; d <= 2; d++) for (const [line, l] of Object.entries(L)) for (const dir of [0, 1]) {
    const stops = dir ? [...l.c].reverse() : l.c;
    for (let m = l.night ? 0 : 290; m < (l.night ? 180 : 1430); m += l.step) {
      const t0 = day0.getTime() + d * 86400000 + (m + l.off[dir]) * 60000;
      if (t0 > to || t0 + stops.length * LEG < from) continue;
      const near = Math.abs(t0 - NOW.getTime()) < 45 * 60000;
      const dl = near ? DELAY[line] : null;
      out.push({ id: `${line}-${dir}-${t0}`, line, mode: l.mode || 'BUS', dir, stops, t0, dl });
    }
  }
  return out;
}
const iso = (t) => new Date(t).toISOString();
const place = (k, n) => ({ name: F[k][0], stopId: `x_${k}`, lat: F[k][1], lon: F[k][2], ...(n ? { track: String(n) } : {}) });
export function answer(url) {
  const u = new URL(url);
  const q = (k) => u.searchParams.get(k);
  if (u.pathname.endsWith('/stoptimes')) {
    const [lat, lon] = q('center').split(',').map(Number);
    const key = Object.keys(F).find((k) => Math.hypot(F[k][1] - lat, F[k][2] - lon) < 0.002);
    const from = Date.parse(q('time'));
    const to = from + (q('window') ? Number(q('window')) * 1000 : 8 * 3600000);
    const st = [];
    for (const t of trips(from, to)) {
      const i = t.stops.indexOf(key);
      if (i < 0 || i === t.stops.length - 1) continue;
      const plan = t.t0 + i * LEG;
      const dep = plan + (t.dl || 0) * 60000;
      if (dep < from || dep > to) continue;
      st.push({ place: { ...place(key, t.mode === 'TRAM' ? t.dir + 1 : 0), departure: iso(dep), scheduledDeparture: iso(plan) }, mode: t.mode, realTime: t.dl !== null, headsign: F[t.stops.at(-1)][0], directionId: String(t.dir), routeShortName: t.line, displayName: t.line, tripId: t.id, cancelled: t.line === '34' && t.dir === 0 && t.dl !== null });
    }
    st.sort((a, b) => Date.parse(a.place.departure) - Date.parse(b.place.departure));
    return { stopTimes: q('window') ? st : st.slice(0, Number(q('n')) || 40) };
  }
  if (u.pathname.endsWith('/map/trips')) {
    const a = Date.parse(q('startTime'));
    const b = Date.parse(q('endTime'));
    const out = [];
    for (const t of trips(a, b)) for (let i = 0; i < t.stops.length - 1; i++) {
      const plan = t.t0 + i * LEG;
      const dep = plan + (t.dl || 0) * 60000;
      if (dep > b || dep + LEG < a) continue;
      const [p, r] = [F[t.stops[i]], F[t.stops[i + 1]]];
      const pts = t.dir ? bend(r, p).reverse() : bend(p, r);
      out.push({ trips: [{ tripId: t.id, displayName: t.line }], mode: t.mode, from: place(t.stops[i]), to: place(t.stops[i + 1]), departure: iso(dep), arrival: iso(dep + LEG - 30000), scheduledDeparture: iso(plan), scheduledArrival: iso(plan + LEG - 30000), realTime: t.dl !== null, polyline: encode(pts) });
    }
    return out;
  }
  if (u.pathname.endsWith('/plan')) {
    const at = (k) => { const [x, y] = q(k).split(',').map(Number); return Object.keys(F).find((s) => Math.hypot(F[s][1] - x, F[s][2] - y) < 0.002); };
    const [a, z] = [at('fromPlace'), at('toPlace')];
    const from = Date.parse(q('time'));
    const all = trips(from, from + 3 * 3600000);
    const ride = (t, s, e) => { const i = t.stops.indexOf(s); const j = t.stops.indexOf(e); return i < 0 || j <= i ? null : { mode: t.mode, displayName: t.line, headsign: F[t.stops.at(-1)][0], from: place(s), to: place(e), startTime: iso(t.t0 + i * LEG + (t.dl || 0) * 60000), scheduledStartTime: iso(t.t0 + i * LEG), endTime: iso(t.t0 + j * LEG + (t.dl || 0) * 60000), duration: ((j - i) * LEG) / 1000, realTime: t.dl !== null, tripId: t.id }; };
    const its = [];
    for (const t of all) {
      const one = ride(t, a, z);
      if (one && Date.parse(one.startTime) >= from) { its.push([one]); continue; }
      const r1 = ride(t, a, 'markt');
      if (!r1 || Date.parse(r1.startTime) < from) continue;
      const r2 = all.map((x) => ride(x, 'markt', z)).filter((x) => x && Date.parse(x.startTime) >= Date.parse(r1.endTime) + 120000).sort((x, y) => Date.parse(x.endTime) - Date.parse(y.endTime))[0];
      if (r2) its.push([r1, r2]);
    }
    its.sort((x, y) => Date.parse(x[0].startTime) - Date.parse(y[0].startTime));
    return { itineraries: its.slice(0, 6).map((rides) => {
      const end = Date.parse(rides.at(-1).endTime);
      const w = { mode: 'WALK', from: rides.at(-1).to, to: { name: 'END' }, startTime: iso(end), endTime: iso(end + 4 * 60000), duration: 240 };
      return { startTime: rides[0].startTime, endTime: w.endTime, transfers: rides.length - 1, legs: [...rides, w] };
    }) };
  }
  return {};
}
const P = (name, k, x = {}) => ({ name, lat: F[k][1], lon: F[k][2], ...x });
export const CONFIG = {
  theme: 'auto', height: '1024px', strip: ['Musterstadt'], tiles: false, board: 'Marktplatz',
  starts: [P('Lindenallee', 'linden', { walk: 4, directions: [{ name: 'Zentrum', sub: 'Marktplatz, Bahnhof', match: ['Bahnhof'] }, { name: 'Dorfplatz', sub: 'Seeufer' }] }), P('Stadtpark', 'park', { walk: 7 }), P('Marktplatz', 'markt', { walk: 12 }), P('Nordbahnhof', 'nord', { walk: 15 })],
  destinations: [P('Bahnhof', 'hbf'), P('Universität', 'uni'), P('Messe', 'messe'), P('Hafen', 'hafen'), P('Altstadt', 'alt'), P('Bergstraße', 'berg'), P('Nordbahnhof', 'nord'), P('Dorfplatz', 'dorf')],
};
