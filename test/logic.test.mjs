import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/logic.js';
import { NOW, CONFIG, answer, encode } from './fixture.mjs';

const now = NOW.getTime();
const S = CONFIG.starts;
const opts = { strip: ['Musterstadt'], railLines: [] };
const iso = (t) => new Date(t).toISOString();
const dep = (s, extra = '') => L.departures(answer(`${L.API}/v5/stoptimes?center=${s.lat},${s.lon}&time=${iso(now)}${extra}`), s, opts);
const at = (h, m = 0, d = 12) => new Date(2026, 4, d, h, m).getTime();
const ev = (x = {}) => ({ place: { name: 'Ort Halt', departure: iso(at(8, 6)), scheduledDeparture: iso(at(8)), ...x.place }, mode: 'BUS', realTime: true, headsign: 'Ziel', directionId: '0', routeShortName: '5', tripId: 't', ...x, ...(x.place ? { place: { name: 'Ort Halt', departure: iso(at(8, 6)), scheduledDeparture: iso(at(8)), ...x.place } } : {}) });

test('Texte für Minuten, Dauer und Verspätung', () => {
  assert.equal(L.inText(0), 'jetzt');
  assert.equal(L.inText(59), '59 min');
  assert.equal(L.inText(130), '2:10 h');
  assert.equal(L.durText(1380), '23 min');
  assert.deepEqual([0, 1, 4, 5].map(L.delayClass), ['', 'warn', 'warn', 'bad']);
});

test('Linien und Bahn erkennen, auch wenn der Dienst eine Bahnlinie als Bus meldet', () => {
  assert.equal(L.lineName({ displayName: 'RB27 (10836)' }), 'RB27');
  assert.equal(L.isRail('TRAM', '1', []), true);
  assert.equal(L.isRail('BUS', '66', [66]), true);
  assert.equal(L.isRail('BUS', '603', [66]), false);
});

test('Ortsnamen kürzen, aber „Ort Hbf“ stehen lassen', () => {
  assert.equal(L.shortName('Musterstadt Nord Schule', ['Musterstadt', 'Musterstadt Nord']), 'Schule');
  assert.equal(L.shortName('Musterstadt Hbf', ['Musterstadt']), 'Musterstadt Hbf');
});

test('Konfiguration ohne Koordinaten wird abgelehnt', () => {
  assert.throws(() => L.readPlaces([{ name: 'X' }], 'starts'), /name, lat und lon/);
  assert.throws(() => L.readPlaces({}, 'starts'), /Liste/);
  assert.deepEqual(L.readPlaces(undefined, 'starts'), []);
});

test('Abfahrten: Verspätung, Ausfall, nur die gewählte Haltestelle, keine Doppelten', () => {
  const l = L.departures({ stopTimes: [ev(), ev(), ev({ tripId: 'u', place: { cancelled: true } }), ev({ tripId: 'v', place: { name: 'Anderer Halt' } }), ev({ tripId: 'w', mode: 'ODM' }), ev({ tripId: 'y', realTime: false })] }, { name: 'Ort Halt' }, {});
  assert.deepEqual(l.map((d) => d.tripId).sort(), ['t', 'u', 'y']);
  assert.equal(l.find((d) => d.tripId === 't').delay, 6);
  assert.equal(l.find((d) => d.tripId === 'u').gone, true);
  assert.equal(l.find((d) => d.tripId === 'y').delay, null);
  assert.deepEqual(L.departures(null, { name: 'x' }), []);
  const two = { stopTimes: [ev(), ev({ tripId: 'v', place: { name: 'Anderer Halt' } })] };
  assert.equal(L.departures(two, { name: 'Fehlt' }).length, 0);
  // Straße/Str. ist dasselbe
  assert.equal(L.departures({ stopTimes: [ev({ place: { name: 'Bergstr.' } }), ev({ tripId: 'z' })] }, { name: 'Bergstraße' }).length, 1);
});

test('Richtungen aus der Konfiguration oder aus dem Fahrplan', () => {
  const l = dep(S[0]);
  const g = L.splitDirections(l, S[0]);
  assert.deepEqual(g.map((x) => x.name), ['Richtung Zentrum', 'Richtung Dorfplatz']);
  assert.ok(g[0].deps.every((d) => d.to === 'Bahnhof') && g[1].deps.length > 0);
  assert.deepEqual(L.splitDirections(l, {}).map((x) => x.name).sort(), ['Richtung Bahnhof', 'Richtung Dorfplatz']);
});

test('Tafel bei vielen Linien, zwei Richtungen bei wenigen', () => {
  assert.equal(L.useBoard(S[0], dep(S[0])), false);
  assert.equal(L.useBoard(S[2], dep(S[2])), true);
  assert.equal(L.useBoard({ view: 'board' }, []), true);
});

test('Fahrplantag beginnt um 4 Uhr, Nachtbus zählt zum Vortag', () => {
  assert.equal(L.serviceDay(at(2, 30)), at(4, 0, 11));
  assert.equal(L.serviceDay(at(4, 0)), at(4));
  const d = (h, m, day) => ({ plan: at(h, m, day) });
  const g = L.hourGrid([d(7, 43), d(7, 3), d(1, 40, 13), d(4, 5, 13)], at(4));
  assert.deepEqual(Object.keys(g), ['7', '25']);
  assert.deepEqual(g[7].map((x) => new Date(x.plan).getMinutes()), [3, 43]);
  assert.deepEqual(L.hourRange([{ 5: [], 7: [] }, { 8: [] }]), [5, 6, 7, 8]);
});

test('Tagesauswahl: am Freitag und Samstag kein Tag doppelt', () => {
  assert.deepEqual(L.dayTabs(now).map((t) => [t.label, t.off]), [['Heute', 0], ['Morgen', 1], ['Samstag', 4], ['Sonntag', 5]]);
  for (let d = 11; d < 18; d++) {
    const offs = L.dayTabs(at(9, 0, d)).map((t) => t.off);
    assert.equal(new Set(offs).size, offs.length);
  }
});

const plan = (z) => L.journeys(answer(`${L.API}/v5/plan?fromPlace=${S[0].lat},${S[0].lon}&toPlace=${z.lat},${z.lon}&time=${iso(now)}`), opts);
test('Verbindungen: Umstieg, Live-Abfahrt einrechnen, Ausfall überspringen', () => {
  const list = plan(CONFIG.destinations[2]);
  assert.equal(list[0].transfers, 1);
  assert.deepEqual(list[0].rides.map((r) => r.line), ['7', '1']);
  const first = list[0].rides[0];
  const base = L.nextJourneys(list, [], now, 0);
  assert.ok(base.every((j) => j.leave >= now));
  const late = L.nextJourneys(list, [{ tripId: first.tripId, t: first.plan + 9 * L.MIN, delay: 9 }], now, 0);
  assert.equal(late.find((j) => j.rides[0].tripId === first.tripId).delay, 9);
  const gone = L.nextJourneys(list, [{ tripId: first.tripId, t: first.plan, gone: true }], now, 0);
  assert.ok(!gone.some((j) => j.rides[0].tripId === first.tripId));
  assert.ok(L.nextJourneys(list, [], now, 10).every((j) => j.leave >= now + 10 * L.MIN));
});

test('Linienweg: Kodierung, Lage auf der Strecke, Projektion hin und zurück', () => {
  const pts = [[51, 10], [51.01, 10], [51.01, 10.02]];
  assert.deepEqual(L.decodePolyline(encode(pts)), pts);
  assert.deepEqual(L.along(pts, 0), pts[0]);
  assert.deepEqual(L.along(pts, 1), pts[2]);
  const mid = L.along(pts, 0.5);
  assert.ok(mid[0] === 51.01 && mid[1] > 10 && mid[1] < 10.02);
  const [x, y] = L.project(51, 10, 13);
  const [a, b] = L.unproject(x, y, 13);
  assert.ok(Math.abs(a - 51) < 1e-9 && Math.abs(b - 10) < 1e-9);
  assert.ok(L.tiles([51, 10], 13, 912, 848).length >= 16);
});

test('Fahrzeuge: Ort nach Uhrzeit, Halt, live oder nach Fahrplan', () => {
  const seg = (dep_, arr, o = {}) => ({ trip: 'a', line: '7', rail: false, live: true, delay: 0, dep: dep_, arr, from: { name: 'A', lat: 51, lon: 10 }, to: { name: 'B', lat: 51.01, lon: 10 }, pts: [[51, 10], [51.01, 10]], poly: 'x', ...o });
  const two = [seg(at(8), at(8, 2)), seg(at(8, 3), at(8, 5), { from: { name: 'B', lat: 51.01, lon: 10 }, to: { name: 'C', lat: 51.02, lon: 10 }, pts: [[51.01, 10], [51.02, 10]] })];
  const half = L.vehicles(two, at(8, 1))[0];
  assert.ok(Math.abs(half.pos[0] - 51.005) < 1e-9 && half.next === 'B' && !half.atStop);
  const stop = L.vehicles(two, at(8, 2) + 20000)[0];
  assert.ok(stop.atStop && stop.next === 'B');
  assert.equal(L.vehicles(two, at(7, 30)).length, 0);
  assert.equal(L.vehicles(two, at(8, 30)).length, 0);
});

test('Netz sammelt jeden Abschnitt einmal, Flug- und Fernverkehr bleibt draußen', () => {
  const json = answer(`${L.API}/v5/map/trips?startTime=${iso(now)}&endTime=${iso(now + 5 * L.MIN)}`);
  const segs = L.segments([...json, { ...json[0], mode: 'AIRPLANE' }, { ...json[0], mode: 'COACH' }], opts);
  assert.equal(segs.length, json.length);
  const net = {};
  assert.ok(L.addNetwork(net, segs) > 5);
  assert.equal(L.addNetwork(net, segs), 0);
  assert.deepEqual(L.segments({ error: 'x' }), []);
});

test('Tageslimit für Verbindungsabfragen', () => {
  let q = L.takeQuota(null, now, 2);
  q = L.takeQuota(q.state, now, 2);
  assert.equal(q.ok, true);
  assert.equal(L.takeQuota(q.state, now, 2).ok, false);
  assert.equal(L.takeQuota(q.state, now + 864e5, 2).ok, true);
});

test('Kurzer Weg zum Steig zählt nicht doppelt', () => {
  const j = (sec) => ({ legs: [{ walk: true, sec }], rides: [{ start: now + 6 * L.MIN, plan: now + 6 * L.MIN, tripId: 'x' }], end: now + 20 * L.MIN });
  assert.equal(L.nextJourneys([j(90)], [], now, 6).length, 1);
  assert.equal(L.nextJourneys([j(300)], [], now, 6).length, 0);
});
