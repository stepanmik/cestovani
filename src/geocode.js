/**
 * Najde polohu místa v OpenStreetMap. Volá se jen po kliknutí na tlačítko:
 * pravidla služby Nominatim nedovolují našeptávání ani hromadné dotazy.
 */
export async function geocode(name) {
  const query = new URLSearchParams({
    format: 'jsonv2',
    limit: '1',
    addressdetails: '1',
    'accept-language': 'cs',
    q: name,
  });
  const r = await fetch('https://nominatim.openstreetmap.org/search?' + query);
  if (!r.ok) throw new Error('Nominatim ' + r.status);
  const [hit] = await r.json();
  return hit ? { lat: +hit.lat, lon: +hit.lon, iso: (hit.address?.country_code || '').toUpperCase() } : null;
}
