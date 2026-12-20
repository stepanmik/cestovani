import { feature } from 'topojson-client';
import { geoBounds } from 'd3';
import numeric from './iso-numeric.json' with { type: 'json' };

export const CONTINENTS = {
  Evropa:
    'AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA',
  Asie: 'AF AM AZ BH BD BT BN KH CN GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PH QA SA SG KR LK SY TJ TH TL TR TM AE UZ VN YE PS',
  Afrika:
    'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW',
  'Severní Amerika': 'AG BS BB BZ CA CR CU DM DO SV GD GT HT HN JM MX NI PA KN LC VC TT US',
  'Jižní Amerika': 'AR BO BR CL CO EC GY PY PE SR UY VE',
  Oceánie: 'AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU',
};
for (const k in CONTINENTS) CONTINENTS[k] = CONTINENTS[k].split(' ');

/** 195 států: členové OSN, Vatikán a Palestina. */
export const STATES = Object.values(CONTINENTS).flat();

// území, která se počítají ke státu
const PARENT = { HK: 'CN', MO: 'CN', GI: 'GB', JE: 'GB', GG: 'GB', IM: 'GB' };
export const parentOf = (iso) => PARENT[iso] || iso;

const names = new Intl.DisplayNames(['cs'], { type: 'region' });
const SHORT = { BA: 'Bosna a Hercegovina', GB: 'Spojené království', VA: 'Vatikán' };
export function countryName(iso) {
  try {
    return SHORT[iso] || names.of(iso);
  } catch {
    return iso || 'Neznámá země';
  }
}

/** Převede mapový podklad na [{iso, f: GeoJSON, b: hranice}], bez Antarktidy. */
export const toWorld = (topology) =>
  feature(topology, topology.objects.countries)
    .features.map((f) => ({
      iso: parentOf(numeric[f.id] || (f.properties.name === 'Kosovo' ? 'XK' : '')),
      f,
      b: geoBounds(f),
    }))
    .filter((c) => c.iso !== 'AQ');

export const loadWorld = async () => toWorld((await import('world-atlas/countries-50m.json')).default);
