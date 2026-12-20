import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { csvCell, fromBackup, normalizeTrip, toBackup } from '../src/data.js';
import { STATES, countryName, toWorld } from '../src/countries.js';
import { localStore } from '../src/store/local.js';
import { tripFromRow, tripToRow } from '../src/store/supabase.js';

const brno = { id: 'm1', n: 'Brno', iso: 'CZ', lat: 49.2, lon: 16.6 };
const trip = (extra) => normalizeTrip({ id: 'c1', name: 'Morava', year: 2025, places: [brno], ...extra });

test('normalizeTrip doplní chybějící údaje a vadná místa vynechá', () => {
  const t = trip({ places: [brno, { n: 'Bez polohy', iso: 'CZ' }, { ...brno, iso: '"><img>' }], stars: 9 });
  assert.equal(t.places.length, 1);
  assert.deepEqual([t.priv, t.who, t.stars, t.from, t.photos], [false, [], 0, '', []]);
});

test('normalizeTrip odmítne cestu bez názvu, roku nebo míst', () => {
  for (const bad of [{ name: ' ' }, { year: 'loni' }, { places: [] }, { places: 'x' }]) assert.equal(trip(bad), null);
  assert.equal(normalizeTrip(null), null);
});

test('záloha se načte zpátky s novými id', () => {
  const t = trip({ who: ['Petr'], stars: 4, from: '2025-05-01', to: '2025-05-03', priv: true, photos: ['f'] });
  const back = fromBackup(toBackup([t], [brno]));
  assert.equal(back.skipped, 0);
  assert.notEqual(back.trips[0].id, t.id);
  assert.notEqual(back.trips[0].places[0].id, brno.id);
  const plain = (x) => ({ ...x, id: '', photos: [], places: x.places.map((p) => ({ ...p, id: '' })) });
  assert.deepEqual(plain(back.trips[0]), plain(t));
  assert.equal(back.wishes[0].n, 'Brno');
});

test('záloha ohlásí cizí soubor a přeskočí vadné položky', () => {
  assert.throws(() => fromBackup('nic'), /platný JSON/);
  assert.throws(() => fromBackup('{}'), /není záloha/);
  assert.equal(fromBackup('{"format":"cestovani","trips":[{"name":"x"},null]}').skipped, 2);
});

test('csvCell zneškodní vzorce a nechá čísla', () => {
  assert.equal(csvCell('=1+1'), `"'=1+1"`);
  assert.equal(csvCell('-cmd'), `"'-cmd"`);
  assert.equal(csvCell('-12,5'), '"-12,5"');
  assert.equal(csvCell('a "b"'), '"a ""b"""');
});

test('převod do řádku databáze a zpět nic neztratí', () => {
  const t = trip({ who: ['Petr'], stars: 3, from: '2025-05-01', priv: true, photos: ['u/1.jpg'] });
  assert.deepEqual(tripFromRow(tripToRow('s1', t)), t);
});

test('mapa zná skoro všechny státy a česká jména', async () => {
  const url = new URL('../node_modules/world-atlas/countries-50m.json', import.meta.url);
  const onMap = new Set(toWorld(JSON.parse(await readFile(url, 'utf8'))).map((c) => c.iso));
  assert.equal(STATES.length, 195);
  // Tuvalu je na podklad 1 : 50 000 000 moc malé
  assert.deepEqual(
    STATES.filter((s) => !onMap.has(s)),
    ['TV'],
  );
  assert.equal(countryName('GR'), 'Řecko');
});

test('místní úložiště drží seznamy odděleně', async () => {
  const s = localStore();
  const a = await s.createList('A');
  const b = await s.createList('B');
  await s.saveTrip(a, trip());
  await s.saveWish(b, brno);
  assert.deepEqual((await s.load(a)).trips, [trip()]);
  assert.deepEqual((await s.load(b)).trips, []);
  assert.equal((await s.load(b)).wishes.length, 1);
  await s.updateList(a, { name: 'A2' });
  await s.deleteList(b);
  assert.deepEqual(
    (await s.lists()).map((l) => l.name),
    ['A2'],
  );
  await s.deleteTrip('c1');
  assert.deepEqual((await s.load(a)).trips, []);
});
