// Kontrola a převod dat. Všechno, co přijde z databáze nebo ze souboru,
// projde přes normalizeTrip / normalizeWish, takže zbytek aplikace
// nemusí počítat s chybějícími nebo podvrženými hodnotami.

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isIso = (v) => typeof v === 'string' && /^[A-Z]{2}$/.test(v);
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const inRange = (v, max) => typeof v === 'number' && Math.abs(v) <= max;

function normalizePlace(p) {
  const n = text(p?.n, 200);
  if (!n || !isIso(p.iso) || !inRange(p.lat, 90) || !inRange(p.lon, 180)) return null;
  const place = { id: text(p.id, 60) || crypto.randomUUID(), n, iso: p.iso, lat: p.lat, lon: p.lon };
  const note = text(p.note, 5000);
  const reg = text(p.reg, 200);
  if (note) place.note = note;
  if (reg) place.reg = reg;
  return place;
}

/** Vrátí cestu v jednotném tvaru, nebo null, když jí chybí to podstatné. */
export function normalizeTrip(t) {
  const name = text(t?.name, 200);
  const year = Number(t?.year);
  const places = Array.isArray(t?.places) ? t.places.map(normalizePlace).filter(Boolean) : [];
  if (!name || !Number.isInteger(year) || year < 1900 || year > 2100 || !places.length) return null;
  const from = isDay(t.from) ? t.from : '';
  const to = from && isDay(t.to) && t.to >= from ? t.to : '';
  const who = (Array.isArray(t.who) ? t.who : []).map((x) => text(x, 80)).filter(Boolean);
  return {
    id: text(t.id, 60) || crypto.randomUUID(),
    name,
    year,
    places,
    priv: t.priv === true,
    who: [...new Set(who)],
    stars: Number.isInteger(t.stars) && t.stars >= 0 && t.stars <= 5 ? t.stars : 0,
    from,
    to,
    photos: (Array.isArray(t.photos) ? t.photos : []).filter((x) => typeof x === 'string' && x),
  };
}

/** Přání je místo bez cesty. */
export const normalizeWish = normalizePlace;

/** Záloha seznamu. Fotky v ní nejsou, protože soubor by byl obrovský. */
export const toBackup = (trips, wishes) =>
  JSON.stringify(
    {
      format: 'cestovani',
      version: 1,
      trips: trips.map(({ photos, id, ...t }) => t),
      wishes: wishes.map(({ id, ...w }) => w),
    },
    null,
    2,
  );

/** Načte zálohu. Vadné položky přeskočí a jejich počet vrátí v `skipped`. */
export function fromBackup(json) {
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('Soubor není platný JSON.');
  }
  if (data?.format !== 'cestovani' || !Array.isArray(data.trips)) throw new Error('Tohle není záloha z Cestování.');
  const rawWishes = Array.isArray(data.wishes) ? data.wishes : [];
  // nová id, aby import nikdy nepřepsal existující cestu nebo místo
  const places = (t) => (Array.isArray(t?.places) ? t.places.map((p) => ({ ...p, id: '' })) : []);
  const trips = data.trips.map((t) => normalizeTrip({ ...t, id: '', places: places(t), photos: [] })).filter(Boolean);
  const wishes = rawWishes.map((w) => normalizeWish({ ...w, id: '' })).filter(Boolean);
  return { trips, wishes, skipped: data.trips.length + rawWishes.length - trips.length - wishes.length };
}

/** Buňka CSV. Apostrof brání tomu, aby Excel spustil text jako vzorec. */
export function csvCell(v) {
  const s = String(v ?? '');
  const formula = /^[=+@\t\r]/.test(s) || /^-(?![\d.,]+$)/.test(s);
  return '"' + (formula ? "'" + s : s).replace(/"/g, '""') + '"';
}
