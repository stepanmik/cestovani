// Export a import CSV. Jeden řádek je jedno místo, cestu tvoří řádky
// se stejným názvem a rokem.
import { STATES, countryName } from './countries.js';
import { normalizeTrip } from './data.js';

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

// Sloupec a názvy, pod kterými ho import pozná. První se používá při exportu.
const COLUMNS = {
  place: ['místo', 'město', 'place', 'city'],
  trip: ['dovolená', 'cesta', 'trip'],
  note: ['výlety', 'poznámka', 'poznámky', 'note', 'notes'],
  order: ['Order', 'pořadí'],
  year: ['Rok', 'year'],
  country: ['Země', 'stát', 'country'],
  lat: ['lat', 'latitude', 'šířka', 'zeměpisná šířka'],
  lon: ['lon', 'lng', 'longitude', 'délka', 'zeměpisná délka'],
  who: ['S kým', 'spolucestující'],
  stars: ['Hodnocení', 'rating'],
  from: ['Od', 'from'],
  to: ['Do', 'to'],
  priv: ['Soukromá', 'private'],
  iso: ['Kód země', 'iso'],
};
const REQUIRED = ['place', 'trip', 'year', 'lat', 'lon'];

/** Buňka CSV. Apostrof brání tomu, aby Excel spustil text jako vzorec. */
export function csvCell(v) {
  const s = String(v ?? '');
  const formula = /^[=+@\t\r]/.test(s) || /^-(?![\d.,]+$)/.test(s);
  return '"' + (formula ? "'" + s : s).replace(/"/g, '""') + '"';
}

export function toCsv(trips) {
  const decimal = (v) => String(v).replace('.', ',');
  const rows = trips.flatMap((t) =>
    t.places.map((p, i) => ({
      place: p.n,
      trip: t.name,
      note: p.note,
      order: i + 1,
      year: t.year,
      country: p.reg || countryName(p.iso),
      lat: decimal(p.lat),
      lon: decimal(p.lon),
      who: t.who.join(', '),
      stars: t.stars || '',
      from: t.from,
      to: t.to,
      priv: t.priv ? 'ano' : '',
      iso: p.iso,
    })),
  );
  const keys = Object.keys(COLUMNS);
  const lines = [keys.map((k) => COLUMNS[k][0]), ...rows.map((r) => keys.map((k) => r[k]))];
  // BOM, aby Excel poznal UTF-8
  return '\ufeff' + lines.map((l) => l.map(csvCell).join(';')).join('\r\n');
}

/** Text souboru: UTF-8, nebo windows-1250, ve kterém CSV ukládá český Excel. */
export function decodeText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1250').decode(buffer);
  }
}

/** Rozdělí CSV na řádky buněk. Oddělovač (; , nebo tabulátor) pozná z hlavičky. */
export function parseCsv(text) {
  text = text.replace(/^\ufeff/, '');
  const header = text.split(/\r?\n/, 1)[0];
  const count = (d) => header.split(d).length;
  const delimiter = [';', ',', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((x) => x.trim()));
}

const number = (s) => {
  const v = s.replace(/\s/g, '').replace(',', '.');
  return v === '' ? NaN : Number(v);
};

/** Datum 2025-06-03 i 3. 6. 2025, do kterého ho přepíše Excel. */
function day(s) {
  const m = s.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s.slice(0, 10);
}

let byName;
function isoFromName(name) {
  if (!byName) {
    const en = new Intl.DisplayNames(['en'], { type: 'region' });
    byName = new Map(STATES.flatMap((c) => [c, en.of(c), countryName(c)].map((n) => [norm(n), c])));
    byName.set('ceska republika', 'CZ');
  }
  return byName.get(norm(name));
}

/**
 * Načte cesty z CSV. `isoAt(lat, lon)` určí zemi podle polohy, když ji nejde
 * poznat z názvu. Řádky bez místa, cesty, roku nebo polohy vynechá.
 */
export function fromCsv(text, isoAt) {
  const [header = [], ...lines] = parseCsv(text);
  const names = header.map(norm);
  const at = {};
  for (const k in COLUMNS) at[k] = names.findIndex((n) => COLUMNS[k].some((c) => norm(c) === n));
  const missing = REQUIRED.filter((k) => at[k] < 0).map((k) => COLUMNS[k][0]);
  if (missing.length) throw new Error('V CSV chybí sloupce: ' + missing.join(', ') + '.');

  const groups = new Map();
  let skipped = 0;
  for (const line of lines) {
    // apostrof před vzorcem přidává náš export
    const get = (k) => (line[at[k]] ?? '').trim().replace(/^'(?=[=+@\t\r-])/, '');
    const lat = number(get('lat'));
    const lon = number(get('lon'));
    const country = get('country');
    const named = isoFromName(country);
    const iso = isoFromName(get('iso')) || named || (Number.isFinite(lat + lon) ? isoAt(lat, lon) : '');
    const place = { n: get('place'), iso, lat, lon, note: get('note'), reg: named ? '' : country };
    const name = get('trip');
    const year = number(get('year'));
    if (!normalizeTrip({ name, year, places: [place] })) {
      skipped++;
      continue;
    }
    const key = JSON.stringify([name, year]);
    if (!groups.has(key)) groups.set(key, { name, year, rows: [], who: '', stars: '', from: '', to: '', priv: '' });
    const trip = groups.get(key);
    trip.rows.push({ place, order: at.order < 0 ? NaN : number(get('order')) });
    for (const k of ['who', 'stars', 'from', 'to', 'priv']) trip[k] ||= get(k);
  }
  const trips = [...groups.values()].map((g) =>
    normalizeTrip({
      name: g.name,
      year: g.year,
      places: g.rows.sort((a, b) => (a.order || Infinity) - (b.order || Infinity) || 0).map((r) => r.place),
      who: g.who.split(','),
      stars: number(g.stars),
      from: day(g.from),
      to: day(g.to),
      priv: ['ano', 'yes', 'true', '1'].includes(norm(g.priv)),
    }),
  );
  return { trips, wishes: [], skipped };
}
