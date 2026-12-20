import '@fontsource/figtree/400.css';
import '@fontsource/figtree/500.css';
import '@fontsource/figtree/600.css';
import '@fontsource/figtree/700.css';
import '@fontsource/gabarito/600.css';
import '@fontsource/gabarito/700.css';
import '@fontsource/gabarito/800.css';
import './style.css';
import * as d3 from 'd3';
import { CONTINENTS, STATES, countryName as land, loadWorld } from './countries.js';
import { decodeText, fromCsv, toCsv } from './csv.js';
import { fromBackup, toBackup } from './data.js';
import { geocode } from './geocode.js';
import { createStore } from './store/index.js';

const $ = (i) => document.getElementById(i),
  esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');
const norm = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const nf = new Intl.NumberFormat('cs'),
  cmp = new Intl.Collator('cs').compare;
const pl = (n, a, b, c) => nf.format(n) + '\u00a0' + (n === 1 ? a : n > 1 && n < 5 ? b : c);
const mista = (n) => pl(n, 'místo', 'místa', 'míst'),
  cest = (n) => pl(n, 'cesta', 'cesty', 'cest'),
  zemi = (n) => pl(n, 'země', 'země', 'zemí');
const still = matchMedia('(prefers-reduced-motion:reduce)').matches;

const store = await createStore(import.meta.env),
  sharing = store.mode === 'supabase';
let trips = [],
  wishes = [],
  loaded = false,
  world = [],
  hov = '',
  picking = false,
  edit = null,
  play = null;
const f = { q: '', year: '', iso: '', trip: '', place: '', who: '' };
// lists = všechny seznamy, které vidím; list = id otevřeného; can = patří mi, smím ho měnit
let list = '',
  lists = [],
  can = false,
  busy = false,
  urls = new Map(),
  urlsAt = 0,
  ticket = 0;
const D = (t) => ({ ...t, who: t.who || [], photos: t.photos || [] });
const day = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  },
  df = new Intl.DateTimeFormat('cs', { day: 'numeric', month: 'long', year: 'numeric' });
const when = (d) => {
  try {
    return d.from ? (d.to && d.to !== d.from ? df.formatRange(day(d.from), day(d.to)) : df.format(day(d.from))) : '';
  } catch {
    return '';
  }
};
const star = (n) => (n ? `<span class="stars" aria-label="${+n} z 5">${'★'.repeat(+n)}</span>` : '');
const src = (id) => urls.get(id) || '';

/* ---------- data ---------- */
function rows(skip) {
  const q = norm(f.q),
    o = [];
  for (const t of trips) {
    if (f.year && skip !== 'year' && t.year !== +f.year) continue;
    if (f.trip && skip !== 'trip' && skip !== 'year' && t.id !== f.trip) continue;
    if (f.who && skip !== 'who' && !D(t).who.includes(f.who)) continue;
    const tq = q && norm(t.name).includes(q);
    for (const p of t.places || []) {
      if (f.iso && skip !== 'iso' && p.iso !== f.iso) continue;
      if (q && !tq && !norm(p.n + ' ' + (p.reg || '') + ' ' + (p.note || '') + ' ' + land(p.iso)).includes(q)) continue;
      o.push({ t, p });
    }
  }
  return o;
}
const uniq = (r, k) => new Set(r.map(k)).size;
const key = (x) => x.p.n + x.p.iso;
const km = (t) => {
  let s = 0,
    a = t.places || [];
  for (let i = 1; i < a.length; i++) s += d3.geoDistance([a[i - 1].lon, a[i - 1].lat], [a[i].lon, a[i].lat]) * 6371;
  return s;
};
const where = (p) => (p.reg ? p.reg + ', ' : '') + land(p.iso);
const active = () => f.q || f.year || f.iso || f.trip || f.who;

/* ---------- vykreslení stránky ---------- */
function render() {
  const r = rows(),
    all = trips.flatMap((t) => (t.places || []).map((p) => ({ t, p })));
  if (loaded)
    $('sum').innerHTML =
      `<b>${mista(uniq(r, key))}</b> v <b>${uniq(r, (x) => x.p.iso) === 1 ? '1 zemi' : uniq(r, (x) => x.p.iso) + ' zemích'}</b>, <b>${cest(uniq(r, (x) => x.t.id))}</b>${active() ? ' podle filtru' : ''}`;
  $('clr').disabled = !active();
  $('clr').style.opacity = active() ? 1 : 0.55;
  const ys = [...new Set(trips.map((t) => t.year))].sort((a, b) => b - a);
  $('fy').innerHTML = '<option value="">Všechny roky</option>' + ys.map((y) => `<option>${+y}</option>`).join('');
  $('fy').value = f.year;
  const cs = [...new Set(all.map((x) => x.p.iso))].sort((a, b) => cmp(land(a), land(b)));
  $('fc').innerHTML =
    '<option value="">Všechny země</option>' +
    cs.map((c) => `<option value="${esc(c)}">${esc(land(c))}</option>`).join('');
  $('fc').value = f.iso;
  {
    const all = d3
      .rollups(
        trips.flatMap((t) => D(t).who),
        (v) => v.length,
        (x) => x,
      )
      .sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));
    if (f.who && !all.some((a) => a[0] === f.who)) f.who = '';
    $('fw').innerHTML =
      '<option value="">S kýmkoli</option>' + all.map((a) => `<option>${esc(a[0])}</option>`).join('');
    $('fw').value = f.who;
    const w = rows('who'),
      pp = all
        .map(([n]) => {
          const z = w.filter((x) => D(x.t).who.includes(n));
          return [n, uniq(z, (x) => x.t.id), uniq(z, (x) => x.p.iso)];
        })
        .filter((a) => a[1])
        .sort((a, b) => b[1] - a[1]),
      m = pp[0]?.[1] || 1;
    $('ppl').innerHTML =
      pp
        .map(
          ([n, c, z]) =>
            `<button data-who="${esc(n)}" aria-pressed="${f.who === n}"><span>${esc(n)}</span><u style="width:${(c / m) * 100}%"></u><span class="s">${cest(c)}, ${zemi(z)}</span></button>`,
        )
        .join('') || '<p class="s">Filtru neodpovídá nikdo.</p>';
    const be = [...new Set(r.map((x) => x.t))]
      .filter((t) => D(t).stars)
      .sort((a, b) => D(b).stars - D(a).stars || b.year - a.year)
      .slice(0, 8);
    $('best').innerHTML =
      be
        .map(
          (t) =>
            `<button data-t="${esc(t.id)}"><span>${sw(t.id)}${esc(t.name)}, ${t.year}</span>${star(D(t).stars)}</button>`,
        )
        .join('') || '<p class="s">Zatím tu není žádné hodnocení. Otevři dovolenou a zvol „Upravit dovolenou“.</p>';
  }
  // roky
  const ry = rows('year'),
    lo = Math.min(...ys),
    hi = Math.max(...ys),
    cur = +f.year || trips.find((t) => t.id === f.trip)?.year,
    n = (y) => ry.filter((x) => x.t.year === y).length,
    mx = Math.max(1, ...ys.map(n));
  $('years').innerHTML = ys.length
    ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
        .map((y) => {
          const v = n(y);
          return `<button data-y="${y}" aria-pressed="${+f.year === y}" class="${v ? '' : 'z'} ${cur && cur !== y ? 'off' : ''}" aria-label="${y}: ${mista(v)}"><span class="c"><b>${v || ''}</b><i style="height:${(v / mx) * 80}%"></i></span><span class="y">’${String(y).slice(2)}</span></button>`;
        })
        .join('')
    : '';
  // svět
  const vis = new Set(r.map((x) => x.p.iso)),
    st = [...vis].filter((c) => STATES.includes(c)).length;
  $('pct').textContent = ((st / 195) * 100).toLocaleString('cs', { maximumFractionDigits: 1 }) + ' %';
  $('pctt').textContent = `${st} ze 195 států světa` + (active() ? ' (podle filtru)' : '');
  $('dots').innerHTML = STATES.map((_, i) => `<i class="${i < st ? 'v' : ''}"></i>`).join('');
  $('conts').innerHTML = Object.entries(CONTINENTS)
    .map(([k, a]) => {
      const c = a.filter((x) => vis.has(x)).length;
      return `<div><span>${k}</span><u style="width:${(c / a.length) * 100}%;${c ? '' : 'visibility:hidden'}"></u><span class="s">${c} z ${a.length}</span></div>`;
    })
    .join('');
  const g = d3
      .rollups(
        rows('iso'),
        (v) => [uniq(v, key), uniq(v, (x) => x.t.id)],
        (x) => x.p.iso,
      )
      .sort((a, b) => b[1][0] - a[1][0] || cmp(land(a[0]), land(b[0]))),
    gm = g[0]?.[1][0] || 1;
  $('lands').innerHTML = g
    .map(
      ([c, [m, t]]) =>
        `<button data-c="${esc(c)}" aria-pressed="${f.iso === c}"><span>${esc(land(c))}</span><u style="width:${(m / gm) * 100}%"></u><span class="s">${mista(m)}, ${cest(t)}</span></button>`,
    )
    .join('');
  // rekordy
  const ex = [
    ['Nejseverněji', (x) => x.p.lat],
    ['Nejjižněji', (x) => -x.p.lat],
    ['Nejzápadněji', (x) => -x.p.lon],
    ['Nejvýchodněji', (x) => x.p.lon],
  ];
  let h = '';
  if (r.length) {
    for (const [l, fn] of ex) {
      const x = r[d3.maxIndex(r, fn)];
      h += `<button data-p="${esc(x.p.id)}"><small>${l}</small><span class="num">${esc(x.p.n)}</span><small>${esc(where(x.p))}, ${x.t.year}</small></button>`;
    }
    const ts = [...new Set(r.map((x) => x.t))],
      L = d3.greatest(ts, km),
      M = d3.greatest(ts, (t) => t.places.length);
    h += `<button data-t="${esc(L.id)}"><small>Nejdelší trasa</small><span class="num">${esc(L.name)}</span><small>${nf.format(Math.round(km(L)))} km, ${L.year}</small></button><button data-t="${esc(M.id)}"><small>Nejvíc zastávek</small><span class="num">${esc(M.name)}</span><small>${mista(M.places.length)}, ${M.year}</small></button>`;
    const yy = d3.greatest(
      d3.rollups(
        r,
        (v) => uniq(v, (x) => x.t.id),
        (x) => x.t.year,
      ),
      (a) => a[1],
    );
    h += `<button data-y="${yy[0]}"><small>Nejvíc cest za rok</small><span class="num">${yy[0]}</span><small>${cest(yy[1])}</small></button>`;
    const rep = d3
      .rollups(r, (v) => [...new Set(v.map((x) => x.t.year))].sort(), key)
      .map(([k, v]) => [
        r.find((x) => key(x) === k),
        v,
        uniq(
          r.filter((x) => key(x) === k),
          (x) => x.t.id,
        ),
      ])
      .filter((a) => a[2] > 1)
      .sort((a, b) => b[2] - a[2] || cmp(a[0].p.n, b[0].p.n));
    h += `<button data-q="" style="cursor:default"><small>Místa, kam vedlo víc cest</small><span class="num">${rep.length}</span><small>${rep.map((a) => esc(a[0].p.n) + (a[2] > 2 ? ' (' + a[2] + '×)' : '')).join(', ') || 'Zatím žádná'}</small></button>`;
  }
  $('recs').innerHTML = h || '<p class="s">Filtru neodpovídá žádné místo.</p>';
  // cesty
  const tt = new Set(rows('trip').map((x) => x.t)),
    by = d3.groups([...tt], (t) => t.year).sort((a, b) => b[0] - a[0]);
  $('trips').innerHTML =
    by
      .map(
        ([y, a]) =>
          `<div class="yr"><div class="num">${+y}<button data-rec="${+y}">Ohlédnutí</button></div><div class="tr">${a
            .sort((x, z) => cmp(x.name, z.name))
            .map(
              (t) =>
                `<button data-t="${esc(t.id)}" aria-pressed="${f.trip === t.id}"><h3>${sw(t.id)}${esc(t.name)}${t.priv ? ' <span class="lock">Soukromá</span>' : ''}</h3><small>${esc([...new Set(t.places.map((p) => land(p.iso)))].join(', '))} · ${mista(t.places.length)} ${star(D(t).stars)}</small><span class="pl">${esc(t.places.map((p) => p.n).join(' → '))}</span></button>`,
            )
            .join('')}</div></div>`,
      )
      .join('') ||
    `<p>${loaded ? (trips.length ? 'Filtru neodpovídá žádná cesta.' : 'Zatím tu nic není.' + (can ? ' Přidej první místo, nebo si v jiném seznamu otevři cestu a zkopíruj ji k sobě.' : '')) : 'Načítám cesty…'}</p>`;
  $('wish').innerHTML =
    wishes
      .map((w) => `<button data-w="${esc(w.id)}"><b>${esc(w.n)}</b><br><small>${esc(land(w.iso))}</small></button>`)
      .join('') ||
    '<p class="s">Zatím žádná přání. Přidané místo se ukáže na mapě jako prázdný kroužek a do statistik se nepočítá.</p>';
  $('tl').innerHTML = [...trips]
    .sort((a, b) => b.year - a.year)
    .map((t) => `<option value="${esc(t.name)}">${t.year}</option>`)
    .join('');
  card();
  draw();
}
// úpravy míst přímo v kartě: které místo je rozbalené a jestli se zrovna ukládá
let inline = '',
  saving = false;
const field = (k) => $('card').querySelector(`[data-k="${k}"]`);
const placeRow = (p) =>
  `<li class="${f.place === p.id ? 'on' : ''}"><button data-p="${esc(p.id)}">${esc(p.n)}<br><small>${esc(where(p))}</small>${p.note ? `<small class="note">${esc(p.note)}</small>` : ''}</button><button class="ed" data-e="${esc(p.id)}" aria-label="Upravit ${esc(p.n)}">Upravit</button></li>`;
const placeEdit = (p, i, all) =>
  `<li class="edit"><form data-edit="${esc(p.id)}" novalidate><label>Místo<input data-k="n" autocomplete="off" value="${esc(p.n)}"></label><label>Poznámka a výlety<textarea data-k="no" rows="3">${esc(p.note || '')}</textarea></label><div class="act"><button type="button" data-pa="up"${i ? '' : ' disabled'}>Posunout výš</button><button type="button" data-pa="down"${i < all.length - 1 ? '' : ' disabled'}>Posunout níž</button><button type="button" data-pa="loc">Poloha a země</button><button type="button" data-pa="del">Smazat</button></div><div class="act"><button class="go">Uložit</button><button type="button" data-pa="close">Zavřít</button></div></form></li>`;
function card() {
  const t = trips.find((x) => x.id === f.trip),
    c = $('card');
  c.hidden = !t || !!play;
  if (c.hidden) return size();
  const same = c.dataset.id === t.id,
    top = (same && c.querySelector('.body')?.scrollTop) || 0,
    left = (same && c.querySelector('.strip')?.scrollLeft) || 0,
    d = D(t);
  if (!same || !can) inline = '';
  // překreslení nesmí zahodit rozepsaný text ani kurzor
  const key = c.querySelector('[data-edit]')?.dataset.edit,
    draft = same ? [...c.querySelectorAll('[data-k]')].map((x) => [x.dataset.k, x.value]) : [],
    focus = same && c.contains(document.activeElement) ? document.activeElement.dataset.k : '';
  c.dataset.id = t.id;
  c.innerHTML = `<header><div><h2>${sw(t.id)}${esc(t.name)}</h2><button id="cx" aria-label="Zavřít cestu">✕</button></div><small>${t.year} · ${mista(t.places.length)} · ${nf.format(Math.round(km(t)))} km</small>${t.priv ? ' <span class="lock">Soukromá</span>' : ''}</header><div class="body"><div class="det">${d.from || d.stars ? `<p>${esc(when(d))} ${star(d.stars)}</p>` : ''}${d.who.length ? `<p>S kým: ${esc(d.who.join(', '))}</p>` : ''}${d.photos.length ? `<div class="strip">${d.photos.map((x, i) => `<button data-ph="${i}" aria-label="Otevřít fotku ${i + 1}"><img src="${esc(src(x))}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}<div class="act"><button data-det="1">Upravit dovolenou</button><button data-up="1">Přidat fotky</button>${targets().length ? `<button data-cp="1">${can ? 'Zkopírovat do jiného seznamu' : 'Přidat do mého seznamu'}</button>` : ''}</div></div><ol>${t.places.map((p, i, all) => (p.id === inline ? placeEdit(p, i, all) : placeRow(p))).join('')}</ol></div>${can ? `<form class="qa" data-qa="1" novalidate><input data-k="qa" autocomplete="off" placeholder="Přidat další místo" aria-label="Název dalšího místa"><button class="go"${saving ? ' disabled' : ''}>${saving ? 'Ukládám…' : 'Přidat'}</button></form>` : ''}<footer><button data-s="-1">Předchozí</button><button data-s="1">Další cesta</button></footer>`;
  for (const [k, v] of draft) if (k === 'qa' || key === inline) if (field(k)) field(k).value = v;
  if (focus) field(focus)?.focus({ preventScroll: true });
  c.querySelector('.body').scrollTop = top;
  if (c.querySelector('.strip')) c.querySelector('.strip').scrollLeft = left;
  size();
}
function set(o, refit = true) {
  stop();
  if ('trip' in o && !('place' in o)) o.place = '';
  Object.assign(f, o);
  render();
  if (refit) fit();
}
const toMap = () => {
  if ($('stage').getBoundingClientRect().bottom < 200)
    document.querySelector('.sea').scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
};
function openPlace(id) {
  for (const t of trips) {
    const p = t.places.find((p) => p.id === id);
    if (p) {
      const ch = f.trip !== t.id;
      if (ch && !rows('trip').some((x) => x.t === t))
        (Object.assign(f, { q: '', year: '', iso: '', who: '' }), ($('q').value = ''));
      set({ trip: t.id, place: id }, false);
      fly(p.lon, p.lat, Math.max(view.k, 2600));
      toMap();
      return;
    }
  }
}

/* ---------- mapa: jeden pohled {lon,lat,k} pro plochou mapu i glóbus ---------- */
const cv = $('cv'),
  cx = cv.getContext('2d'),
  R = Math.PI / 180;
let W = 0,
  H = 0,
  view = { lon: 45, lat: 38, k: 300 },
  globe = false,
  proj,
  raf = 0,
  anim = 0,
  hits = [];
const my = (l) => Math.log(Math.tan(Math.PI / 4 + (l * R) / 2)),
  iy = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / R;
const free = () => (!$('card').hidden && innerWidth > 860 ? 360 : 0); // šířka zakrytá kartou
const minK = () => (globe ? Math.min(W, H) * 0.44 : Math.max(W / 6.28, H / 5.2));
function clamp() {
  view.k = Math.min(90000, Math.max(minK(), view.k));
  view.lon = ((view.lon + 540) % 360) - 180;
  if (globe) view.lat = Math.max(-85, Math.min(85, view.lat));
  else {
    const m = Math.max(0, 2.85 - H / 2 / view.k);
    view.lat = iy(Math.max(-m * 0.75, Math.min(m, my(view.lat))));
  }
}
function mk() {
  clamp();
  proj = globe
    ? d3
        .geoOrthographic()
        .rotate([-view.lon, -view.lat])
        .scale(view.k)
        .translate([W / 2, H / 2])
        .clipAngle(90)
    : d3
        .geoMercator()
        .rotate([-view.lon, 0])
        .scale(view.k)
        .translate([W / 2, H / 2 + view.k * my(view.lat)]);
  proj.precision(0.6).clipExtent([
    [-30, -30],
    [W + 30, H + 30],
  ]);
}
// každá dovolená má svou barvu; blízké dovolené dostanou co nejvzdálenější barvy
const PAL = [
  '#1f4fd8,#8ab4ff',
  '#c4157a,#ff8fc8',
  '#1b7a36,#86e08d',
  '#d14a00,#ffb056',
  '#7a2bbf,#cfa0ff',
  '#5a3413,#ffe04a',
  '#0b3440,#8ff0e6',
].map((c) => c.split(','));
let hue = new Map();
function paintTrips() {
  hue = new Map();
  const done = [];
  for (const t of [...trips].sort((a, b) => b.places.length - a.places.length || (a.id < b.id ? -1 : 1))) {
    let best = 0,
      bs = -1;
    PAL.forEach((_, i) => {
      let m = 9,
        n = 0;
      for (const d of done)
        if (d.c === i) {
          n++;
          for (const p of t.places)
            for (const q of d.t.places) m = Math.min(m, Math.hypot(p.lon - q.lon, p.lat - q.lat) / 9);
        }
      const s = m - n * 0.02;
      if (s > bs) ((bs = s), (best = i));
    });
    done.push({ t, c: best });
    hue.set(t.id, best);
  }
}
const tone = (id) => PAL[hue.get(id) ?? 0][matchMediaDark() ? 1 : 0],
  sw = (id) => {
    const c = PAL[hue.get(id) ?? 0];
    return `<i class="sw" style="background:light-dark(${c[0]},${c[1]})"></i>`;
  };
const front = (p) => !globe || d3.geoDistance([p.lon, p.lat], [view.lon, view.lat]) < 1.55;
const draw = () => {
  if (!raf)
    raf = requestAnimationFrame(() => {
      raf = 0;
      paint();
    });
};
let col = {};
function cols() {
  const e = document.createElement('i');
  document.body.append(e);
  for (const k of ['been', 'sea', 'sea2', 'land', 'edge', 'hit', 'hitedge', 'dot', 'lab'])
    ((e.style.color = `var(--${k})`), (col[k] = getComputedStyle(e).color));
  e.remove();
}
function paint() {
  if (!W) return;
  mk();
  const d = devicePixelRatio || 1;
  cx.setTransform(d, 0, 0, d, 0, 0);
  cx.fillStyle = col.sea;
  cx.fillRect(0, 0, W, H);
  const path = d3.geoPath(proj, cx);
  if (globe) {
    cx.beginPath();
    path({ type: 'Sphere' });
    cx.fillStyle = col.sea2;
    cx.fill();
  }
  let rs = rows();
  if (play) rs = trips.filter((t) => t.year <= play.y).flatMap((t) => t.places.map((p) => ({ t, p })));
  const vis = new Set(rs.map((x) => x.p.iso));
  // jen země v záběru
  const vw = W / 2 / view.k / R + 2,
    cull = !globe && vw < 60,
    t0 = iy(my(view.lat) + H / 2 / view.k) + 1,
    b0 = iy(my(view.lat) - H / 2 / view.k) - 1;
  for (const pass of [0, 1]) {
    cx.beginPath();
    for (const c of world) {
      if (vis.has(c.iso) != pass) continue;
      const b = c.b;
      if (
        cull &&
        (b[0][1] > t0 || b[1][1] < b0 || (b[0][0] <= b[1][0] && (b[0][0] > view.lon + vw || b[1][0] < view.lon - vw)))
      )
        continue;
      path(c.f);
    }
    cx.fillStyle = pass ? col.been : col.land;
    cx.fill();
    cx.lineWidth = 0.8;
    cx.strokeStyle = pass ? col.hitedge : col.edge;
    cx.stroke();
  }
  // trasy
  const ts = [...new Set(rs.map((x) => x.t))],
    sel = f.trip && !play,
    dark = matchMediaDark(),
    rim = dark ? '#06262b' : '#fff',
    hi = !play && !sel && hov;
  cx.lineJoin = cx.lineCap = 'round';
  if (hi) ts.sort((a, b) => (a.id === hi) - (b.id === hi));
  hits = [];
  const boxes = [],
    seen = new Set(),
    shown = new Set(rs.map((x) => x.p.id)),
    part = !sel && !play && (f.iso || f.q),
    names = [];
  for (const t of ts) {
    const ps = part ? t.places.filter((p) => shown.has(p.id)) : t.places,
      pts = ps.map((p) => [p.lon, p.lat]),
      now = play && t.year === play.y,
      q = now ? play.f * (pts.length - 1) : pts.length,
      on = sel || hi === t.id,
      c = tone(t.id),
      rad = sel ? 4 : on ? 3.6 : 2.6;
    let l = pts;
    cx.globalAlpha = hi && !on ? 0.22 : 1;
    if (now) {
      const i = Math.floor(q);
      l = pts.slice(0, i + 1);
      if (pts[i + 1]) l.push(d3.geoInterpolate(pts[i], pts[i + 1])(q - i));
    }
    if (l.length > 1) {
      cx.beginPath();
      path({ type: 'LineString', coordinates: l });
      cx.strokeStyle = rim;
      cx.lineWidth = on ? 5 : 3;
      cx.stroke();
      cx.strokeStyle = c;
      cx.lineWidth = on ? 2.6 : 1.5;
      cx.stroke();
    }
    const xy = [];
    ps.forEach((p, i) => {
      if (i > q + 0.01 || !front(p)) return;
      const a = proj([p.lon, p.lat]);
      if (!a || a[0] < -9 || a[1] < -9 || a[0] > W + 9 || a[1] > H + 9) return;
      const pick = p.id === f.place,
        r = pick ? rad + 2 : rad;
      cx.beginPath();
      cx.arc(a[0], a[1], r + 1, 0, 7);
      cx.fillStyle = pick ? '#10292c' : rim;
      cx.fill();
      cx.beginPath();
      cx.arc(a[0], a[1], r, 0, 7);
      cx.fillStyle = pick ? col.dot : c;
      cx.fill();
      hits.push({ x: a[0], y: a[1], r: r + 1, t, p });
      xy.push(a);
    });
    if (xy.length) names.push({ t, c, x: d3.mean(xy, (a) => a[0]), y: d3.min(xy, (a) => a[1]) - 12, n: xy.length });
  }
  cx.globalAlpha = 1;
  // názvy dovolených: při středním přiblížení všechny, co se vejdou, jinak jen ta pod myší
  cx.font = '700 14px Figtree,sans-serif';
  cx.textBaseline = 'middle';
  cx.lineWidth = 4;
  cx.strokeStyle = dark ? '#06262be6' : '#ffffffe6';
  for (const n of names.sort((a, b) => (b.t.id === hi) - (a.t.id === hi) || b.n - a.n)) {
    if (sel || play || (hi && n.t.id !== hi) || (!hi && (view.k < 650 || view.k > 1500))) continue;
    const w = cx.measureText(n.t.name).width,
      x = Math.max(6, Math.min(W - w - 6, n.x - w / 2)),
      y = Math.max(12, n.y),
      b = [x - 4, y - 10, x + w + 4, y + 10];
    if (boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
    boxes.push(b);
    cx.strokeText(n.t.name, x, y);
    cx.fillStyle = n.c;
    cx.fillText(n.t.name, x, y);
  }
  if (!play && !active())
    for (const w of wishes)
      if (front(w)) {
        const a = proj([w.lon, w.lat]);
        if (a) {
          cx.beginPath();
          cx.arc(a[0], a[1], 4, 0, 7);
          cx.lineWidth = 1.8;
          cx.strokeStyle = col.lab;
          cx.stroke();
          hits.push({ x: a[0], y: a[1], r: 4, p: w, w: 1 });
        }
      }
  // popisky bez překryvu
  const rad = sel ? 4 : 2.6;
  if (sel || (!play && (view.k > 1500 || rs.length < 14))) {
    cx.font = '600 13px Figtree,sans-serif';
    cx.textBaseline = 'middle';
    cx.lineWidth = 3.5;
    cx.strokeStyle = matchMediaDark() ? '#06262bdd' : '#ffffffd9';
    cx.fillStyle = col.lab;
    for (const h of [...hits].sort((a, b) => (b.p.id === f.place) - (a.p.id === f.place))) {
      if ((hi && h.t?.id !== hi) || seen.has(h.p.n)) continue;
      const w = cx.measureText(h.p.n).width;
      for (const [x, y] of [
        [h.x + rad + 5, h.y],
        [h.x - rad - 5 - w, h.y],
        [h.x - w / 2, h.y - rad - 11],
        [h.x - w / 2, h.y + rad + 11],
      ]) {
        const b = [x - 2, y - 8, x + w + 2, y + 8];
        if (x < 4 || x + w > W - 4) continue;
        if (
          boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) ||
          hits.some(
            (o) =>
              o !== h &&
              o.x > b[0] - o.r &&
              o.x < b[2] + o.r &&
              o.y > b[1] - o.r &&
              o.y < b[3] + o.r &&
              o.p.n !== h.p.n,
          )
        )
          continue;
        boxes.push(b);
        seen.add(h.p.n);
        cx.strokeText(h.p.n, x, y);
        cx.fillText(h.p.n, x, y);
        break;
      }
    }
  }
}
const dm = matchMedia('(prefers-color-scheme:dark)'),
  matchMediaDark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === 'dark' : dm.matches;
  };
function size() {
  const r = cv.getBoundingClientRect(),
    d = devicePixelRatio || 1;
  if (!r.width) return;
  W = r.width;
  H = r.height;
  if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) {
    cv.width = Math.round(W * d);
    cv.height = Math.round(H * d);
  }
  draw();
}
function fly(lon, lat, k) {
  cancelAnimationFrame(anim);
  const a = { ...view };
  k = Math.min(90000, Math.max(minK(), k));
  const off = free() / 2 / k / R;
  lon += off;
  if (still) {
    view = { lon, lat, k };
    return draw();
  }
  let dl = ((lon - a.lon + 540) % 360) - 180;
  const s = performance.now(),
    ya = my(a.lat),
    yb = my(lat),
    far = (Math.hypot(dl * R, yb - ya) * Math.min(a.k, k)) / W,
    dip = Math.min(1.6, Math.max(0, far - 0.6) * 0.5),
    T = 700 + Math.min(700, far * 250);
  const go = (n) => {
    const u = Math.min(1, Math.max(0, (n - s) / T)),
      e = d3.easeCubicInOut(u),
      kk = Math.exp(Math.log(a.k) * (1 - e) + Math.log(k) * e - dip * Math.sin(Math.PI * e));
    view = { lon: a.lon + dl * e, lat: iy(ya + (yb - ya) * e), k: kk };
    draw();
    if (u < 1) anim = requestAnimationFrame(go);
  };
  anim = requestAnimationFrame(go);
}
function fitOf(ps) {
  if (!ps.length) return null;
  const x = d3.extent(ps, (p) => p.lon),
    y = d3.extent(ps, (p) => my(p.lat)),
    w = Math.max(80, W - free());
  const k = Math.min(
    (w * 0.84) / Math.max(0.0012, (x[1] - x[0]) * R),
    (H * 0.72) / Math.max(0.0012, y[1] - y[0]),
    ps.length < 2 ? 2600 : 14000,
  );
  return [(x[0] + x[1]) / 2, iy((y[0] + y[1]) / 2), k];
}
function fit() {
  const a = fitOf(f.trip ? trips.find((t) => t.id === f.trip)?.places || [] : rows().map((x) => x.p));
  if (a) fly(...a);
}
const zoom = (m, x = W / 2, y = H / 2) => {
  cancelAnimationFrame(anim);
  mk();
  const a = proj.invert([x, y]);
  view.k *= m;
  mk();
  const b = proj.invert([x, y]);
  if (a && b && isFinite(a[0] + b[0])) {
    view.lon += ((a[0] - b[0] + 540) % 360) - 180;
    view.lat = globe ? view.lat + a[1] - b[1] : iy(my(view.lat) + my(a[1]) - my(b[1]));
  }
  draw();
};
const near = (x, y, r = 13) => {
  let b = null,
    m = r;
  for (const h of hits) {
    const d = Math.hypot(h.x - x, h.y - y);
    if (d < m) ((m = d), (b = h));
  }
  return b;
};
const pt = new Map();
let moved = 0,
  pinch = 0,
  touched = false;
for (const e of ['pointerdown', 'wheel']) $('stage').addEventListener(e, () => (touched = true), { passive: true });
const xy = (e) => {
  const r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
};
cv.onpointerdown = (e) => {
  cancelAnimationFrame(anim);
  try {
    cv.setPointerCapture(e.pointerId);
  } catch {}
  pt.set(e.pointerId, xy(e));
  if (pt.size === 1) moved = 0;
  pinch = 0;
  $('tip').hidden = true;
};
cv.onpointermove = (e) => {
  const p = xy(e),
    o = pt.get(e.pointerId);
  if (!o) {
    const h = near(...p);
    cv.style.cursor = h && !picking ? 'pointer' : '';
    const t = $('tip');
    t.hidden = !h || picking;
    const id = h?.t?.id || '';
    if (id !== hov) ((hov = id), draw());
    if (h) {
      t.innerHTML = `<b>${esc(h.p.n)}</b><br>${esc(where(h.p))}<br>${h.w ? 'Přání' : esc(h.t.name) + ', ' + h.t.year}`;
      t.style.left = Math.min(h.x + 14, W - t.offsetWidth - 8) + 'px';
      t.style.top = Math.max(6, h.y - t.offsetHeight - 10) + 'px';
    }
    return;
  }
  pt.set(e.pointerId, p);
  if (pt.size > 1) {
    const [a, b] = [...pt.values()],
      d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    moved = 99;
    if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    pinch = d;
    return;
  }
  const dx = p[0] - o[0],
    dy = p[1] - o[1];
  moved += Math.abs(dx) + Math.abs(dy);
  if (moved < 4) return;
  cv.classList.add('drag');
  view.lon -= dx / view.k / R / (globe ? Math.max(0.3, Math.cos(view.lat * R)) : 1);
  view.lat = globe ? view.lat + dy / view.k / R : iy(my(view.lat) + dy / view.k);
  draw();
};
cv.onpointerup = (e) => {
  const tap = moved < 6 && pt.size === 1;
  pt.delete(e.pointerId);
  pinch = 0;
  cv.classList.remove('drag');
  if (!tap) return;
  const p = xy(e);
  if (picking) {
    const g = proj.invert(p);
    if (g) picked(g);
    return;
  }
  const h = near(...p, e.pointerType === 'touch' ? 22 : 13);
  if (h) {
    stop();
    h.w ? form(h.p, null) : openPlace(h.p.id);
    return;
  }
  const g = proj.invert(p),
    c = g && at(g);
  if (f.trip) set({ trip: '' }, false);
  else if (c && trips.some((t) => t.places.some((p) => p.iso === c))) set({ iso: f.iso === c ? '' : c });
};
cv.onpointercancel = (e) => {
  pt.delete(e.pointerId);
  pinch = 0;
};
cv.onpointerleave = () => {
  $('tip').hidden = true;
  if (hov) ((hov = ''), draw());
};
cv.addEventListener(
  'wheel',
  (e) => {
    if (e.deltaY > 0 && view.k <= minK() * 1.01) return;
    e.preventDefault();
    zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0022), ...xy(e));
  },
  { passive: false },
);
const at = (g) => {
  for (const d of [0, 0.05, 0.15, 0.4])
    for (const [a, b] of d
      ? [
          [d, 0],
          [-d, 0],
          [0, d],
          [0, -d],
          [d, d],
          [-d, -d],
          [d, -d],
          [-d, d],
        ]
      : [[0, 0]]) {
      const c = inside([g[0] + a, g[1] + b]);
      if (c) return c;
    }
};
const inside = (g) =>
  world.find(
    (c) =>
      (c.b[0][0] > c.b[1][0] || (g[0] >= c.b[0][0] && g[0] <= c.b[1][0])) &&
      g[1] >= c.b[0][1] &&
      g[1] <= c.b[1][1] &&
      d3.geoContains(c.f, g),
  )?.iso;

/* ---------- přehrávání ---------- */
function stop() {
  if (!play) return;
  cancelAnimationFrame(play.r);
  clearTimeout(play.r);
  play = null;
  $('bigyear').hidden = true;
  $('shots').innerHTML = '';
  $('play').textContent = 'Přehrát cesty';
}
const shots = (y) => {
  $('shots').innerHTML = trips
    .filter((t) => t.year === y)
    .flatMap((t) => D(t).photos.slice(0, 1))
    .slice(0, 3)
    .map((x) => `<img src="${esc(src(x))}" alt="">`)
    .join('');
};
$('play').onclick = () => {
  if (play) {
    stop();
    render();
    return;
  }
  if (!trips.length) return;
  Object.assign(f, { q: '', year: '', iso: '', trip: '', place: '', who: '' });
  $('q').value = '';
  render();
  const ys = [...new Set(trips.map((t) => t.year))].sort((a, b) => a - b);
  let i = 0,
    s = performance.now();
  play = { y: ys[0], f: 0, r: 0 };
  card();
  fit();
  toMap();
  $('play').textContent = 'Zastavit';
  const B = $('bigyear');
  B.hidden = false;
  B.textContent = ys[0];
  shots(ys[0]);
  const go = (n) => {
    if (!play) return;
    const u = (n - s) / 1500;
    play.f = still ? 1 : Math.min(1, u / 0.8);
    if (u >= 1) {
      i++;
      s = n;
      if (i >= ys.length) {
        play.f = 1;
        draw();
        play.r = setTimeout(() => {
          stop();
          render();
        }, 1500);
        return;
      }
      play.y = ys[i];
      play.f = still ? 1 : 0;
      B.textContent = ys[i];
      shots(ys[i]);
    }
    draw();
    play.r = requestAnimationFrame(go);
  };
  play.r = requestAnimationFrame(go);
};

/* ---------- ovládání ---------- */
$('q').oninput = (e) => set({ q: e.target.value, trip: '' });
$('fy').onchange = (e) => set({ year: e.target.value, trip: '' });
$('fc').onchange = (e) => set({ iso: e.target.value, trip: '' });
$('fw').onchange = (e) => set({ who: e.target.value, trip: '' });
$('recap').onclick = () =>
  recap(+f.year || trips.find((t) => t.id === f.trip)?.year || Math.max(...trips.map((t) => t.year)));
$('clr').onclick = () => {
  $('q').value = '';
  set({ q: '', year: '', iso: '', trip: '', who: '' });
};
$('zi').onclick = () => zoom(1.7, (W - free()) / 2);
$('zo').onclick = () => zoom(1 / 1.7, (W - free()) / 2);
$('fit').onclick = () => {
  const a = fitOf(trips.flatMap((t) => t.places));
  if (a) fly(...a);
};
$('globe').onclick = (e) => {
  globe = !globe;
  e.target.setAttribute('aria-pressed', globe);
  e.target.textContent = globe ? 'Plochá mapa' : 'Glóbus';
  if (globe && !f.trip) fly(view.lon, Math.min(50, view.lat), minK());
  draw();
};
$('add').onclick = () => form(null, f.trip || null);
$('addw').onclick = () => form(null, null, true);
$('nopick').onclick = () => {
  endpick();
  $('dlg').showModal();
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.cp) return pickList(f.trip);
  if ('to' in d) {
    $('cd').close();
    return copy(f.trip, d.to);
  }
  if (d.rec) return recap(+d.rec);
  if (d.pa) return placeAction(d.pa);
  if (d.det) return tripForm(f.trip);
  if (d.up) {
    upTo = f.trip;
    $('pf').click();
    return;
  }
  if (d.ph) return light(f.trip, +d.ph);
  if (d.who) return set({ who: f.who === d.who ? '' : d.who, trip: '' });
  if (b.id === 'cx') set({ trip: '' }, false);
  else if (d.e) {
    inline = d.e;
    card();
    field('n')?.focus({ preventScroll: true });
    $('card').querySelector('.edit')?.scrollIntoView({ block: 'nearest' });
  } else if (d.s) {
    const l = [...new Set(rows('trip').map((x) => x.t))].sort((a, b) => a.year - b.year || cmp(a.name, b.name)),
      i = l.findIndex((t) => t.id === f.trip);
    set({ trip: l[(i + +d.s + l.length) % l.length].id });
  } else if (d.p) openPlace(d.p);
  else if (d.t) {
    set({ trip: d.t });
    toMap();
  } else if (d.y) {
    set({ year: f.year === d.y ? '' : d.y, trip: '' });
    if (b.closest('main')) toMap();
  } else if (d.c) set({ iso: f.iso === d.c ? '' : d.c, trip: '' });
  else if (d.w)
    form(
      wishes.find((w) => w.id === d.w),
      null,
    );
});

/* ---------- formulář ---------- */
const F = ['n', 'tn', 'yr', 'or', 'la', 'lo', 'co', 'no'];
$('co').innerHTML =
  '<option value="">Vyber</option>' +
  STATES.map((c) => [c, land(c)])
    .sort((a, b) => cmp(a[1], b[1]))
    .map((a) => `<option value="${a[0]}">${esc(a[1])}</option>`)
    .join('');
const isW = () => $('k2').checked,
  pvis = () => ($('pvl').hidden = isW() || !sharing || trips.some((t) => t.name === $('tn').value.trim())),
  kind = () => {
    document.querySelectorAll('.been').forEach((x) => (x.hidden = isW()));
    pvis();
  };
$('k1').onchange = $('k2').onchange = kind;
function form(p, tid, w) {
  stop();
  if (!can) {
    if (p) (fly(p.lon, p.lat, 2600), toMap());
    return;
  }
  const t = trips.find((x) => x.id === tid);
  edit = p ? { id: p.id, trip: tid, wish: !tid } : null;
  $('dt').textContent = p ? 'Upravit místo' : w ? 'Přidat přání' : 'Přidat místo';
  $('k2').checked = p ? !tid : !!w;
  $('k1').checked = !$('k2').checked;
  kind();
  $('n').value = p?.n || '';
  $('tn').value = t?.name || '';
  $('yr').value = t?.year || new Date().getFullYear();
  $('or').value = p && t ? t.places.indexOf(p) + 1 : t ? t.places.length + 1 : '';
  $('la').value = p?.lat ?? '';
  $('lo').value = p?.lon ?? '';
  $('co').value = p?.iso || '';
  $('no').value = p?.note || '';
  $('del').hidden = !p;
  $('pv').checked = false;
  pvis();
  say();
  $('dlg').showModal();
}
const say = (m) => {
  $('err').hidden = !m;
  $('err').textContent = m || '';
};
$('tn').oninput = pvis;
$('tn').onchange = () => {
  pvis();
  const t = trips.find((t) => t.name === $('tn').value.trim());
  if (t) {
    $('yr').value = t.year;
    if (!edit || edit.trip !== t.id) $('or').value = t.places.length + 1;
  } else if (!edit) $('or').value = 1;
};
function coords(lat, lon) {
  $('la').value = (+lat).toFixed(4);
  $('lo').value = (+lon).toFixed(4);
  const c = at([+lon, +lat]);
  if (c && STATES.includes(c)) $('co').value = c;
  return c;
}
$('pk').onclick = () => {
  $('dlg').close();
  picking = true;
  $('stage').classList.add('pick');
  $('hint').hidden = false;
  document.querySelector('.sea').scrollIntoView();
};
function endpick() {
  picking = false;
  $('stage').classList.remove('pick');
  $('hint').hidden = true;
}
function picked(g) {
  endpick();
  coords(g[1], g[0]);
  say();
  $('dlg').showModal();
}
$('cn').onclick = () => $('dlg').close();
const num = (s) => {
  const v = String(s).trim().replace(',', '.');
  return v === '' ? NaN : +v;
};
const uid = () => crypto.randomUUID();
const bare = ({ id, ...t }) => structuredClone(t);
// uloží nový stav {'trips/id': data|null, 'wishes/id': data|null}; zpět umí vrátit předchozí
async function commit(ch, msg) {
  const l = list,
    old = {},
    lost = [];
  for (const k in ch) {
    const [c, id] = k.split('/'),
      x = (c === 'trips' ? trips : wishes).find((x) => x.id === id);
    old[k] = x ? bare(x) : null;
    if (c === 'trips' && x && !ch[k]) lost.push(...x.photos);
  }
  await write(l, ch);
  const t = lost.length ? setTimeout(() => store.deletePhotos(lost).catch(() => {}), 12000) : 0;
  toast(msg, async () => {
    clearTimeout(t);
    try {
      await write(l, old);
      toast('Vráceno zpět');
    } catch {
      toast('Vrácení se nepovedlo, zkus to znovu.');
    }
  });
}
async function write(l, ch) {
  // nejdřív zápisy, mazání až potom, aby se při chybě nic neztratilo
  for (const [k, v] of Object.entries(ch).sort((a, b) => (a[1] === null) - (b[1] === null))) {
    const [c, id] = k.split('/');
    if (c === 'trips') await (v ? store.saveTrip(l, { id, ...v }) : store.deleteTrip(id));
    else await (v ? store.saveWish(l, { id, ...v }) : store.deleteWish(id));
  }
  await reload();
}
let tm;
function toast(m, undo) {
  $('tt').textContent = m;
  $('un').hidden = !undo;
  $('un').onclick = undo || null;
  $('toast').hidden = false;
  clearTimeout(tm);
  tm = setTimeout(() => ($('toast').hidden = true), undo ? 9000 : 4000);
}
$('frm').onsubmit = async (e) => {
  e.preventDefault();
  const n = $('n').value.trim(),
    lat = num($('la').value),
    lon = num($('lo').value),
    iso = $('co').value,
    w = isW();
  if (!n) return say('Doplň název místa.');
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180))
    return say('Doplň polohu: vyber ji na mapě, nebo napiš šířku a délku.');
  if (!iso) return say('Vyber zemi.');
  const ch = {},
    src = edit && !edit.wish ? trips.find((t) => t.id === edit.trip) : null,
    old = src ? src.places.find((p) => p.id === edit.id) : edit ? wishes.find((x) => x.id === edit.id) : null,
    p = { ...(old || {}), id: old?.id || uid(), n, iso, lat, lon, note: $('no').value.trim() };
  if (!p.note) delete p.note;
  if (old && old.iso !== iso) delete p.reg;
  let goTo = '';
  if (w && src?.priv)
    return say(
      'Přání vidí i lidé, se kterými seznam sdílíš, a tahle cesta je soukromá. Nejdřív ji v „Upravit dovolenou“ přepni na veřejnou.',
    );
  if (w) {
    if (src) {
      const s = bare(src);
      s.places = s.places.filter((x) => x.id !== old.id);
      ch['trips/' + src.id] = s.places.length ? s : null;
    }
    const { id, ...r } = p;
    ch['wishes/' + id] = r;
  } else {
    const name = $('tn').value.trim(),
      year = +$('yr').value;
    if (!name) return say('Napiš, ke které cestě místo patří.');
    if (!(year >= 1900 && year <= 2100)) return say('Zkontroluj rok.');
    const ex = trips.find((t) => t.name === name),
      id = ex?.id || uid(),
      d = ex
        ? bare(ex)
        : {
            name,
            year,
            places: [],
            priv: !$('pvl').hidden && $('pv').checked,
            who: [],
            stars: 0,
            from: '',
            to: '',
            photos: [],
          };
    d.year = year;
    d.places = d.places.filter((x) => x.id !== p.id);
    d.places.splice(Math.max(0, (+$('or').value || d.places.length + 1) - 1), 0, p);
    ch['trips/' + id] = d;
    goTo = id;
    if (src && src.id !== id) {
      const s = bare(src);
      s.places = s.places.filter((x) => x.id !== p.id);
      ch['trips/' + src.id] = s.places.length ? s : null;
    }
    if (edit?.wish) ch['wishes/' + p.id] = null;
  }
  $('sv').disabled = true;
  say();
  try {
    await commit(ch, old ? 'Změna je uložená.' : 'Místo je uložené.');
    $('dlg').close();
    $('q').value = '';
    set({ q: '', year: '', iso: '', who: '', trip: goTo, place: goTo ? p.id : '' }, false);
    fly(lon, lat, Math.max(1200, Math.min(view.k, 5000)));
    if (!old && innerWidth > 860) field('qa')?.focus({ preventScroll: true });
  } catch (x) {
    say('Uložení se nepovedlo. ' + (x?.message || ''));
  }
  $('sv').disabled = false;
};
$('del').onclick = async () => {
  const ch = {};
  if (edit.wish) ch['wishes/' + edit.id] = null;
  else {
    const s = bare(trips.find((t) => t.id === edit.trip));
    s.places = s.places.filter((p) => p.id !== edit.id);
    ch['trips/' + edit.trip] = s.places.length ? s : null;
  }
  try {
    await commit(ch, 'Místo je smazané.');
    $('dlg').close();
  } catch (x) {
    say('Smazání se nepovedlo. ' + (x?.message || ''));
  }
};

/* ---------- úpravy míst v otevřené dovolené ---------- */
// uloží jiný seznam míst otevřené cesty; poslední smazané místo smaže i cestu
async function savePlaces(id, change, msg) {
  if (saving) return false;
  const t = trips.find((t) => t.id === id);
  if (!t || !can) return false;
  const s = bare(t);
  s.places = change(s.places);
  saving = true;
  try {
    await commit({ ['trips/' + id]: s.places.length ? s : null }, msg);
    return true;
  } catch (x) {
    toast('Uložení se nepovedlo. ' + (x?.message || ''));
    return false;
  } finally {
    saving = false;
  }
}
async function placeAction(a) {
  const id = f.trip,
    t = trips.find((t) => t.id === id),
    i = t ? t.places.findIndex((p) => p.id === inline) : -1,
    p = t?.places[i];
  if (a === 'close' || !p) {
    inline = '';
    return card();
  }
  if (a === 'loc') {
    const n = field('n').value,
      no = field('no').value;
    form(p, id);
    $('n').value = n;
    $('no').value = no;
    return;
  }
  if (a === 'del') {
    await savePlaces(id, (l) => l.filter((x) => x.id !== p.id), 'Místo je smazané.');
    return card();
  }
  const to = i + (a === 'up' ? -1 : 1);
  if (to < 0 || to >= t.places.length) return;
  await savePlaces(
    id,
    (l) => {
      l.splice(to, 0, ...l.splice(i, 1));
      return l;
    },
    'Pořadí je změněné.',
  );
  card();
  $('card').querySelector('.edit')?.scrollIntoView({ block: 'nearest' });
}
async function editPlace(pid) {
  const n = field('n').value.trim(),
    note = field('no').value.trim();
  if (!n) return toast('Doplň název místa.');
  const ok = await savePlaces(
    f.trip,
    (l) =>
      l.map((p) => {
        if (p.id !== pid) return p;
        const { note: _, ...r } = p;
        return note ? { ...r, n, note } : { ...r, n };
      }),
    'Změna je uložená.',
  );
  if (ok && inline === pid) inline = '';
  card();
}
// polohu i zemi najde podle názvu; když to nejde, otevře celý formulář
async function quickAdd() {
  const id = f.trip,
    l = list,
    n = field('qa').value.trim();
  if (!n || saving) return;
  const byHand = (why) => {
    form(null, id);
    $('n').value = n;
    say(why);
    if (field('qa')) field('qa').value = '';
  };
  let r,
    failed = false;
  saving = true;
  card();
  try {
    r = await geocode(n);
  } catch {
    failed = true;
  }
  saving = false;
  // mezitím se mohl otevřít jiný seznam nebo cesta
  if (list !== l || f.trip !== id || !trips.some((t) => t.id === id)) return card();
  card();
  if (failed) return byHand('Hledání se nepovedlo. Vyber místo na mapě.');
  if (!r) return byHand('Místo jsem nenašel. Vyber ho na mapě.');
  const lat = +(+r.lat).toFixed(4),
    lon = +(+r.lon).toFixed(4),
    iso = [r.iso, at([lon, lat])].find((c) => STATES.includes(c));
  if (!iso) {
    byHand('Doplň zemi, tu se zjistit nepovedlo.');
    $('la').value = lat;
    $('lo').value = lon;
    return;
  }
  const p = { id: uid(), n, iso, lat, lon };
  const ok = await savePlaces(id, (all) => [...all, p], `Přidáno: ${n}, ${land(iso)}.`);
  if (!ok) return card();
  if (field('qa')) field('qa').value = '';
  if (f.trip !== id) return card();
  $('q').value = '';
  set({ q: '', year: '', iso: '', who: '', place: p.id });
  const b = $('card').querySelector('.body');
  b.scrollTop = b.scrollHeight;
  field('qa')?.focus({ preventScroll: true });
}
$('card').addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.dataset.qa) quickAdd();
  else if (e.target.dataset.edit) editPlace(e.target.dataset.edit);
});

/* ---------- údaje k dovolené ---------- */
let tid = '',
  stars = 0,
  upTo = '';
async function keep(id, ch) {
  const t = trips.find((t) => t.id === id);
  if (!t || !can) throw Error('Cesta už neexistuje.');
  await store.saveTrip(list, { ...t, ...ch });
  await reload();
}
const people = () =>
  $('wh')
    .value.split(',')
    .map((s) => s.trim())
    .filter((s, i, a) => s && a.indexOf(s) === i);
function chips() {
  const on = people(),
    all = [...new Set([...trips.flatMap((t) => D(t).who), ...on])].sort(cmp);
  $('wc').innerHTML = all
    .map((n) => `<button type="button" data-n="${esc(n)}" aria-pressed="${on.includes(n)}">${esc(n)}</button>`)
    .join('');
}
const rate = (n) => {
  stars = n;
  document.querySelectorAll('#st button').forEach((b) => {
    b.classList.toggle('on', +b.dataset.star <= n);
    b.setAttribute('aria-pressed', +b.dataset.star === n);
  });
};
const tsay = (m) => {
  $('te').hidden = !m;
  $('te').textContent = m || '';
};
function tripForm(id) {
  if (!can) return;
  if (busy) return toast('Počkej, až se fotky nahrají.');
  const t = trips.find((t) => t.id === id);
  if (!t) return;
  stop();
  tid = id;
  const d = D(t);
  $('tdt').textContent = t.name + ', ' + t.year;
  $('wh').value = d.who.join(', ');
  $('df').value = d.from || '';
  $('dq').value = d.to || '';
  rate(d.stars || 0);
  $('tpw').hidden = !sharing;
  $(t.priv ? 'tp2' : 'tp1').checked = true;
  chips();
  tsay();
  $('td').showModal();
}
$('wh').oninput = chips;
$('wc').onclick = (e) => {
  const n = e.target.closest('button')?.dataset.n;
  if (!n) return;
  const a = people();
  $('wh').value = (a.includes(n) ? a.filter((x) => x !== n) : [...a, n]).join(', ');
  chips();
};
$('st').onclick = (e) => {
  const n = +e.target.closest('button')?.dataset.star;
  if (n) rate(n === stars ? 0 : n);
};
$('tc').onclick = () => $('td').close();
$('tf').onsubmit = async (e) => {
  e.preventDefault();
  const t = trips.find((t) => t.id === tid),
    from = $('df').value,
    to = $('dq').value;
  if (!from && to) return tsay('Doplň i datum začátku.');
  if (from && to && to < from) return tsay('Konec je dřív než začátek.');
  if (from && +from.slice(0, 4) !== t.year)
    return tsay('Začátek nesedí s rokem dovolené ' + t.year + '. Rok změníš úpravou některého z jejích míst.');
  $('ts').disabled = true;
  try {
    const priv = $('tp2').checked,
      mv = priv !== t.priv;
    await keep(tid, { who: people(), stars, from, to, priv });
    $('td').close();
    render();
    toast(!mv ? 'Dovolená je uložená.' : priv ? 'Cesta je soukromá, vidíš ji jen ty.' : 'Cesta je veřejná.');
  } catch (x) {
    tsay('Uložení se nepovedlo. ' + (x?.message || ''));
  }
  $('ts').disabled = false;
};

/* ---------- fotky ---------- */
// zmenší fotku; překreslením zmizí i údaje o poloze uložené ve snímku
async function shrink(file) {
  const b = await createImageBitmap(file),
    s = Math.min(1, 1600 / Math.max(b.width, b.height)),
    c = document.createElement('canvas');
  c.width = Math.round(b.width * s);
  c.height = Math.round(b.height * s);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(b, 0, 0, c.width, c.height);
  b.close();
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(Error())), 'image/jpeg', 0.84));
}
$('pf').onchange = async (e) => {
  const fs = [...e.target.files],
    id = upTo;
  e.target.value = '';
  if (!fs.length) return;
  const ids = [];
  let bad = 0,
    why = '';
  busy = true;
  for (const [i, x] of fs.entries()) {
    toast(`Nahrávám fotku ${i + 1} z ${fs.length}…`);
    let b;
    try {
      b = await shrink(x);
    } catch {
      bad++;
      why = 'Formát neumí prohlížeč otevřít, zkus JPEG.';
      continue;
    }
    try {
      ids.push(await store.uploadPhoto(b));
    } catch {
      bad++;
      why = 'Nahrání selhalo, zkus to znovu.';
    }
  }
  try {
    if (ids.length) await keep(id, { photos: [...(trips.find((t) => t.id === id)?.photos || []), ...ids] });
    toast(bad || ids.length < fs.length ? `Nahráno ${ids.length} z ${fs.length}. ${why}` : 'Fotky jsou uložené.');
  } catch {
    store.deletePhotos(ids).catch(() => {});
    toast('Fotky se nepovedlo uložit, zkus to znovu.');
  }
  busy = false;
};
let lt = '',
  ln = 0;
const lph = () => D(trips.find((t) => t.id === lt) || { id: '', name: '' }).photos;
function light(id, i) {
  lt = id;
  const a = lph();
  if (!a.length) return $('lb').close();
  ln = (i + a.length) % a.length;
  $('li').src = src(a[ln]);
  $('li').alt = `Fotka ${ln + 1} z ${a.length}`;
  $('lbd').textContent = 'Smazat fotku';
  $('lp').hidden = $('ln').hidden = a.length < 2;
  if (!$('lb').open) $('lb').showModal();
}
$('lp').onclick = () => light(lt, ln - 1);
$('ln').onclick = () => light(lt, ln + 1);
$('lc').onclick = () => $('lb').close();
$('lb').onkeydown = (e) => {
  if (e.key === 'ArrowLeft') light(lt, ln - 1);
  if (e.key === 'ArrowRight') light(lt, ln + 1);
};
$('lbd').onclick = async () => {
  const b = $('lbd');
  if (b.textContent === 'Smazat fotku') {
    b.textContent = 'Opravdu natrvalo smazat?';
    return;
  }
  const a = lph(),
    x = a[ln];
  b.disabled = true;
  try {
    await keep(lt, { photos: a.filter((y) => y !== x) });
    store.deletePhotos([x]).catch(() => {});
    light(lt, ln);
  } catch {
    b.textContent = 'Nepovedlo se, zkusit znovu?';
  }
  b.disabled = false;
};

/* ---------- seznamy ---------- */
const isMine = (id) => !!lists.find((l) => l.id === id)?.mine,
  targets = () => lists.filter((l) => l.mine && l.id !== list);
async function loadLists() {
  lists = (await store.lists()).sort((a, b) => b.mine - a.mine || cmp(a.name, b.name));
}
function head() {
  can = isMine(list);
  document.body.classList.toggle('ro', !can);
  $('ls').hidden = $('lm').hidden = false;
  $('led').hidden = $('imp').hidden = !can;
  $('lm').textContent = 'Nový seznam';
  $('ls').innerHTML = lists
    .map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${sharing && x.mine ? ' (můj)' : ''}</option>`)
    .join('');
  $('ls').value = list;
}
// načte otevřený seznam; ticket zahodí odpověď, kterou mezitím předběhla novější
async function reload() {
  const l = list,
    n = ++ticket,
    r = await store.load(l);
  if (n !== ticket) return;
  const keys = r.trips.flatMap((t) => t.photos),
    old = Date.now() - urlsAt > 45 * 60e3;
  if (keys.some((k) => !urls.has(k)) || (old && keys.length)) {
    try {
      urls = await store.photoUrls(keys);
      urlsAt = Date.now();
    } catch {}
    if (n !== ticket) return;
  }
  const first = !loaded;
  trips = r.trips;
  wishes = r.wishes;
  loaded = true;
  paintTrips();
  if (f.trip && !trips.some((t) => t.id === f.trip)) f.trip = '';
  if (play) {
    draw();
    return;
  }
  render();
  if (first) fit();
}
async function openList(id) {
  stop();
  list = id;
  try {
    localStorage.setItem('seznam', id);
  } catch {}
  trips = [];
  wishes = [];
  loaded = false;
  hov = '';
  Object.assign(f, { q: '', year: '', iso: '', trip: '', place: '', who: '' });
  $('q').value = '';
  $('sum').textContent = 'Načítám cesty…';
  head();
  render();
  try {
    await reload();
  } catch {
    if (list === id) $('sum').textContent = 'Data se nepovedlo načíst. Obnov stránku.';
  }
}
$('ls').onchange = (e) => {
  if (busy) {
    e.target.value = list;
    return toast('Počkej, až se fotky nahrají.');
  }
  openList(e.target.value);
};
const lsay = (m) => {
  $('le').hidden = !m;
  $('le').textContent = m || '';
};
function members(l) {
  $('lmb').innerHTML =
    l.members
      .map(
        (m) => `<li>${esc(m.email || 'Bez e-mailu')}<button type="button" data-rm="${esc(m.id)}">Odebrat</button></li>`,
      )
      .join('') || '<li>Zatím nikdo.</li>';
  $('inx').hidden = !l.invites;
  $('inx').textContent = `Zrušit nepoužité odkazy (${l.invites})`;
}
// změna pozvaných platí hned, na uložení formuláře nečeká
async function share(b, fn) {
  const id = list;
  b.disabled = true;
  lsay();
  try {
    await fn(id);
    await loadLists();
    const l = lists.find((l) => l.id === id);
    if (l) members(l);
  } catch (x) {
    lsay(x?.message || 'Nepovedlo se to, zkus to znovu.');
  }
  b.disabled = false;
}
$('lmb').onclick = (e) => {
  const b = e.target.closest('[data-rm]');
  if (b) share(b, (id) => store.removeMember(id, b.dataset.rm));
};
$('ima').onclick = () => {
  const email = $('ime').value.trim().toLowerCase(),
    l = lists.find((l) => l.id === list);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return lsay('Zkontroluj e-mail.');
  if (email === $('pwu').value.toLowerCase()) return lsay('To je tvůj vlastní e-mail.');
  if (l.members.some((m) => m.email === email)) return lsay('Tenhle člověk už seznam vidí.');
  share($('ima'), async (id) => {
    if (!(await store.addMember(id, email)))
      throw Error('Účet s tímhle e-mailem zatím není. Ať si ho nejdřív založí, nebo pošli odkaz.');
    $('ime').value = '';
    toast(`Seznam teď vidí ${email}.`);
  });
};
$('ime').onkeydown = (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  $('ima').click();
};
$('inv').onclick = () =>
  share($('inv'), async (id) => {
    $('inu').value = `${location.origin}${location.pathname}#pozvanka=${await store.createInvite(id)}`;
    $('inl').hidden = false;
    $('inu').select();
    try {
      await navigator.clipboard.writeText($('inu').value);
      toast('Odkaz je zkopírovaný.');
    } catch {}
  });
$('inx').onclick = () =>
  share($('inx'), async (id) => {
    await store.cancelInvites(id);
    $('inl').hidden = true;
  });
let fresh = true;
function listForm(n) {
  if (busy) return toast('Počkej, až se fotky nahrají.');
  fresh = n;
  const l = lists.find((l) => l.id === list);
  $('ldt').textContent = n ? 'Nový seznam' : 'Upravit seznam';
  $('lsv').textContent = n ? 'Založit' : 'Uložit';
  $('lnm').value = n ? '' : l.name;
  $('lshw').hidden = n || !sharing;
  $('inl').hidden = true;
  $('ime').value = '';
  if (!n) members(l);
  $('lnote').textContent = sharing
    ? n
      ? 'Lidi pozveš po založení přes „Upravit seznam“.'
      : 'E-mailem přidáš toho, kdo už tu má účet. Ostatním pošli odkaz: funguje jednou a platí 14 dní. Pozvaní si seznam prohlížejí, měnit ho můžeš jen ty.'
    : 'Seznam je uložený jen v tomhle prohlížeči.';
  $('ldel').hidden = n || !loaded || trips.length > 0 || wishes.length > 0;
  lsay();
  $('ld').showModal();
}
$('led').onclick = () => listForm(false);
$('lm').onclick = () => listForm(true);
$('lcn').onclick = () => $('ld').close();
$('lf').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('lnm').value.trim(),
    n = fresh,
    cur = list;
  if (!name) return lsay('Napiš název seznamu.');
  if (lists.some((l) => l.mine && l.name === name && (n || l.id !== cur)))
    return lsay('Seznam s tímhle názvem už máš.');
  $('lsv').disabled = true;
  try {
    const id = n ? await store.createList(name) : cur;
    if (!n) await store.updateList(id, { name });
    await loadLists();
    $('ld').close();
    if (n) openList(id);
    else head();
    toast(n ? 'Seznam je založený. Přidej do něj první místo.' : 'Seznam je uložený.');
  } catch (x) {
    lsay('Uložení se nepovedlo. ' + (x?.message || ''));
  }
  $('lsv').disabled = false;
};
$('ldel').onclick = async () => {
  $('ldel').disabled = true;
  try {
    await store.deleteList(list);
    $('ld').close();
    await start();
    toast('Seznam je smazaný.');
  } catch (x) {
    lsay('Smazání se nepovedlo. ' + (x?.message || ''));
  }
  $('ldel').disabled = false;
};
function pickList(id) {
  const l = targets();
  if (l.length === 1) return copy(id, l[0].id);
  $('cdl').innerHTML = l.map((x) => `<button data-to="${esc(x.id)}">${esc(x.name)}</button>`).join('');
  $('cd').showModal();
}
$('cdc').onclick = () => $('cd').close();
// zkopíruje cestu do vlastního seznamu, bez spolucestujících, hodnocení a fotek
async function copy(id, to) {
  const t = trips.find((t) => t.id === id),
    l = lists.find((l) => l.id === to);
  if (!t || !l) return;
  try {
    if ((await store.load(to)).trips.some((x) => x.name === t.name && x.year === t.year))
      return toast(`V seznamu ${l.name} už tahle cesta je.`);
    const n = uid();
    await store.saveTrip(to, { ...bare(t), id: n, who: [], stars: 0, from: '', to: '', photos: [] });
    toast(`Cesta je v seznamu ${l.name}${t.priv ? ' a zůstává soukromá' : ''}.`, async () => {
      try {
        await store.deleteTrip(n);
        toast('Vráceno zpět');
      } catch {
        toast('Vrácení se nepovedlo, zkus to znovu.');
      }
    });
  } catch {
    toast('Cestu se nepovedlo zkopírovat, zkus to znovu.');
  }
}

/* ---------- soubory ---------- */
function download(name, type, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$('csv').onclick = () => download('cestovani.csv', 'text/csv', toCsv(trips));
$('bak').onclick = () => download('cestovani-zaloha.json', 'application/json', toBackup(trips, wishes));
$('imp').onclick = () => $('bf').click();
$('bf').onchange = async (e) => {
  const file = e.target.files[0],
    l = list;
  e.target.value = '';
  if (!file || busy) return;
  busy = true;
  let done = 0;
  try {
    const text = decodeText(await file.arrayBuffer());
    if (!text.trim()) throw new Error('Soubor je prázdný.');
    await worldReady;
    const b = /^\s*[{[]/.test(text) ? fromBackup(text) : fromCsv(text, (lat, lon) => at([lon, lat]));
    // cesta se stejným názvem a rokem už v seznamu je, druhou kopii nezakládá
    const saved = await store.load(l),
      fresh = b.trips.filter((t) => !saved.trips.some((s) => s.name === t.name && s.year === t.year)),
      wished = b.wishes.filter((w) => !saved.wishes.some((s) => s.n === w.n && s.iso === w.iso)),
      known = b.trips.length + b.wishes.length - fresh.length - wished.length;
    toast(`Načítám ${fresh.length + wished.length} položek…`);
    for (const t of fresh) {
      await store.saveTrip(l, t);
      done++;
    }
    for (const w of wished) {
      await store.saveWish(l, w);
      done++;
    }
    toast(
      [
        `Načteno: ${cest(fresh.length)}${wished.length ? ', ' + pl(wished.length, 'přání', 'přání', 'přání') : ''}.`,
        known ? `Už v seznamu: ${known}.` : '',
        b.skipped ? `Vynecháno neúplných řádků: ${b.skipped}.` : '',
      ].join(' '),
    );
  } catch (x) {
    toast(done ? `Načtení se přerušilo po ${done} položkách. Spusť ho znovu, hotové se nezdvojí.` : x.message);
  }
  busy = false;
  loaded = false;
  reload().catch(() => {});
};

/* ---------- ohlédnutí za rokem ---------- */
function mini(c, ts) {
  const r = c.getBoundingClientRect(),
    d = devicePixelRatio || 1,
    w = r.width,
    h = r.height;
  if (!w) return;
  c.width = w * d;
  c.height = h * d;
  const g = c.getContext('2d');
  g.scale(d, d);
  g.fillStyle = col.sea;
  g.fillRect(0, 0, w, h);
  const ps = ts.flatMap((t) => t.places),
    x = d3.extent(ps, (p) => p.lon),
    y = d3.extent(ps, (p) => my(p.lat)),
    k = Math.max(
      w / 6.28,
      Math.min((w * 0.74) / Math.max(0.01, (x[1] - x[0]) * R), (h * 0.5) / Math.max(0.01, y[1] - y[0]), 3200),
    ),
    P = d3
      .geoMercator()
      .center([(x[0] + x[1]) / 2, iy((y[0] + y[1]) / 2)])
      .scale(k)
      .translate([w / 2, h * 0.46])
      .precision(0.6)
      .clipExtent([
        [-9, -9],
        [w + 9, h + 9],
      ]),
    path = d3.geoPath(P, g),
    vis = new Set(ps.map((p) => p.iso)),
    dark = matchMediaDark(),
    rim = dark ? '#06262b' : '#fff';
  for (const q of [false, true]) {
    g.beginPath();
    for (const c of world) if (vis.has(c.iso) === q) path(c.f);
    g.fillStyle = q ? col.been : col.land;
    g.fill();
    g.lineWidth = 0.8;
    g.strokeStyle = q ? col.hitedge : col.edge;
    g.stroke();
  }
  g.lineJoin = 'round';
  const lab = [],
    box = [];
  for (const t of ts) {
    const a = t.places.map((p) => P([p.lon, p.lat])),
      c = tone(t.id);
    if (a.length > 1) {
      g.beginPath();
      path({ type: 'LineString', coordinates: t.places.map((p) => [p.lon, p.lat]) });
      g.strokeStyle = rim;
      g.lineWidth = 5;
      g.stroke();
      g.strokeStyle = c;
      g.lineWidth = 2.6;
      g.stroke();
    }
    for (const q of a) {
      g.beginPath();
      g.arc(q[0], q[1], 5, 0, 7);
      g.fillStyle = rim;
      g.fill();
      g.beginPath();
      g.arc(q[0], q[1], 3.8, 0, 7);
      g.fillStyle = c;
      g.fill();
    }
    lab.push([t.name, d3.mean(a, (q) => q[0]), d3.min(a, (q) => q[1]) - 15, c]);
  }
  g.font = '700 16px Figtree,sans-serif';
  g.textBaseline = 'middle';
  g.lineWidth = 5;
  g.strokeStyle = dark ? '#06262be6' : '#ffffffe6';
  for (const [n, X, Y, c] of lab) {
    const m = g.measureText(n).width,
      x0 = Math.max(8, Math.min(w - m - 8, X - m / 2)),
      y0 = Math.max(84, Y),
      b = [x0 - 4, y0 - 11, x0 + m + 4, y0 + 11];
    if (box.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue;
    box.push(b);
    g.strokeText(n, x0, y0);
    g.fillStyle = c;
    g.fillText(n, x0, y0);
  }
}
let ryr = 0;
function recap(y) {
  const ts = trips.filter((t) => t.year === y);
  if (!ts.length) return;
  stop();
  render();
  ryr = y;
  const ys = [...new Set(trips.map((t) => t.year))].sort((a, b) => b - a),
    ps = ts.flatMap((t) => t.places.map((p) => ({ t, p }))),
    n = uniq(ps, key),
    z = [...new Set(ps.map((x) => x.p.iso))],
    prev = ys.find((v) => v < y),
    before = new Set(trips.filter((t) => t.year < y).flatMap((t) => t.places.map((p) => p.iso))),
    neu = z
      .filter((c) => !before.has(c))
      .map(land)
      .sort(cmp),
    L = d3.greatest(ts, km),
    total = d3.sum(ts, km);
  const pn =
      prev &&
      uniq(
        trips.filter((t) => t.year === prev).flatMap((t) => t.places.map((p) => ({ p }))),
        key,
      ),
    dif = prev ? n - pn : 0,
    vs = !prev
      ? 'Tady tvoje zapsané cesty začínají.'
      : dif
        ? `To je o ${mista(Math.abs(dif))} ${dif > 0 ? 'víc' : 'míň'} než v roce ${prev}.`
        : `Přesně tolik míst jako v roce ${prev}.`;
  const who = d3
      .rollups(
        ts.flatMap((t) => D(t).who),
        (v) => v.length,
        (x) => x,
      )
      .sort((a, b) => b[1] - a[1]),
    top = ts.filter((t) => D(t).stars).sort((a, b) => D(b).stars - D(a).stars)[0],
    ph = ts.flatMap((t) => D(t).photos).slice(0, 9),
    s = [];
  s.push(
    `<article class="a"><div class="num big">${y}</div><p>${cest(ts.length)}, ${pl(n, 'různé místo', 'různá místa', 'různých míst')} a ${zemi(z.length)}. ${vs}</p></article>`,
  );
  s.push(
    `<article class="m"><canvas role="img" aria-label="Mapa cest v roce ${y}"></canvas><h2>Kudy to vedlo</h2></article>`,
  );
  s.push(
    `<article class="b"><h2>${neu.length ? 'Poprvé' : 'Bez nové země'}</h2><div class="num mid">${neu.length ? esc(neu.join(', ')) : esc(z.map(land).sort(cmp).join(', '))}</div><p>${neu.length ? 'Sbírka se rozrostla na ' + zemi(new Set([...before, ...z]).size) + '.' : 'Všechno známá místa na mapě světa.'}</p></article>`,
  );
  if (km(L) > 1)
    s.push(
      `<article class="c"><h2>Nejdelší trasa</h2><div class="num mid">${esc(L.name)}</div><p>${nf.format(Math.round(km(L)))} km: ${esc(L.places.map((p) => p.n).join(' → '))}</p>${ts.length > 1 ? `<p>Za celý rok ${nf.format(Math.round(total))} km mezi místy.</p>` : ''}</article>`,
    );
  if (who.length || top)
    s.push(
      `<article class="d">${who.length ? `<h2>Parta roku</h2><div class="num mid">${esc(who.map((w) => w[0]).join(', '))}</div>${who[0][1] > 1 ? `<p>Nejčastěji: ${esc(who[0][0])}, ${cest(who[0][1])}.</p>` : ''}` : ''}${top ? `<h2>Nejlepší dovolená</h2><p>${esc(top.name)} ${star(D(top).stars)}</p>` : ''}</article>`,
    );
  if (ph.length)
    s.push(
      `<article class="a"><h2>Fotky z roku ${y}</h2><div class="ph">${ph.map((x) => `<img src="${esc(src(x))}" alt="">`).join('')}</div></article>`,
    );
  $('ry').innerHTML = ys.map((v) => `<option>${v}</option>`).join('');
  $('ry').value = y;
  $('rs').innerHTML = s.join('');
  if (!$('rec').open) $('rec').showModal();
  $('rs').scrollLeft = 0;
  $('rs').focus({ preventScroll: true });
  mini($('rs').querySelector('canvas'), ts);
  pos();
}
const pi = () => Math.round($('rs').scrollLeft / ($('rs').clientWidth || 1)),
  pos = () => {
    const i = pi(),
      n = $('rs').children.length;
    $('rn').textContent = `${i + 1} z ${n}`;
    $('rp').disabled = !i;
    $('rr').disabled = i >= n - 1;
    $('rp').style.opacity = i ? 1 : 0.4;
    $('rr').style.opacity = i < n - 1 ? 1 : 0.4;
  };
const go = (d) => {
  const r = $('rs');
  r.scrollTo({ left: (pi() + d) * r.clientWidth, behavior: still ? 'auto' : 'smooth' });
};
$('rs').onscroll = pos;
$('rp').onclick = () => go(-1);
$('rr').onclick = () => go(1);
$('rx').onclick = () => $('rec').close();
$('ry').onchange = (e) => recap(+e.target.value);
$('rec').onkeydown = (e) => {
  if (e.target.id === 'ry') return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    go(e.key === 'ArrowLeft' ? -1 : 1);
  }
};
const rmap = new ResizeObserver(() => {
  if ($('rec').open)
    mini(
      $('rs').querySelector('canvas'),
      trips.filter((t) => t.year === ryr),
    );
});
rmap.observe($('rec'));

/* ---------- start ---------- */
new ResizeObserver(() => {
  size();
  if (!touched) fit();
}).observe($('stage'));
const theme = () => {
  cols();
  draw();
};
new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
dm.addEventListener('change', theme);
cols();
document.fonts?.ready.then(draw);
render();
const worldReady = loadWorld()
  .then((w) => {
    world = w;
    $('msg').hidden = true;
    draw();
  })
  .catch(() => ($('msg').textContent = 'Podklad mapy se nenačetl. Obnov stránku.'));
$('ask').onclick = async () => {
  const b = $('ask'),
    n = $('n').value.trim();
  if (!n) return say('Nejdřív napiš název místa.');
  b.disabled = true;
  b.textContent = 'Hledám…';
  say();
  try {
    const r = await geocode(n);
    if (!r) say('Místo jsem nenašel. Vyber ho na mapě.');
    else {
      const c = coords(r.lat, r.lon);
      if (STATES.includes(r.iso)) $('co').value = r.iso;
      else if (!c) say('Doplň zemi, tu se zjistit nepovedlo.');
    }
  } catch {
    say('Hledání se nepovedlo. Vyber místo na mapě.');
  }
  b.disabled = false;
  b.textContent = 'Najít polohu podle názvu';
};
const PENDING = 'pozvanka';
// pozvánku z adresy si pamatuje, než se člověk přihlásí
function readInvite() {
  const m = location.hash.match(/^#pozvanka=([0-9a-f-]{36})$/i);
  if (!m || !sharing) return false;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    localStorage.setItem(PENDING, m[1]);
  } catch {}
  return true;
}
const invited = () => {
  try {
    return localStorage.getItem(PENDING);
  } catch {
    return null;
  }
};
const smsg = (t) => {
  $('sm').hidden = !t;
  $('sm').textContent = t || '';
};
let joining = false;
function signForm(up) {
  joining = up;
  $('si').textContent =
    (invited() ? 'Máš pozvánku k prohlížení cest. ' : '') +
    (up ? 'Založ si účet e-mailem a heslem.' : 'Přihlas se e-mailem a heslem.');
  $('sb').textContent = up ? 'Založit účet' : 'Přihlásit';
  $('sw').textContent = up ? 'Už účet mám' : 'Založit účet';
  $('sp').autocomplete = up ? 'new-password' : 'current-password';
  $('sn').hidden = !up;
  $('sl').hidden = up;
  smsg();
}
const signEmail = () => {
  const email = $('se').value.trim();
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return email;
  smsg('Zkontroluj e-mail.');
};
async function sign(fn) {
  $('sb').disabled = $('sl').disabled = true;
  smsg();
  try {
    smsg(await fn());
  } catch (x) {
    smsg(x.message === 'Failed to fetch' ? 'Server neodpovídá. Zkontroluj připojení.' : x.message);
  }
  $('sb').disabled = $('sl').disabled = false;
}
$('sw').onclick = () => signForm(!joining);
$('sf').onsubmit = (e) => {
  e.preventDefault();
  const email = signEmail(),
    password = $('sp').value;
  if (!email) return;
  if (!password) return smsg('Napiš heslo.');
  if (joining && password.length < 8) return smsg('Heslo musí mít aspoň 8 znaků.');
  sign(async () => {
    if (!joining) await store.signIn(email, password);
    else if (!(await store.signUp(email, password))) return 'Ještě potvrď e-mail odkazem, který ti přišel.';
    $('sp').value = '';
  });
};
$('sl').onclick = () => {
  const email = signEmail();
  if (email)
    sign(async () => {
      await store.sendLink(email);
      return 'Odkaz je na cestě. Otevři ho v tomhle prohlížeči.';
    });
};
$('hsh').hidden = !sharing;
document.querySelectorAll('[data-help]').forEach(
  (b) =>
    (b.onclick = () => {
      $('hd').showModal();
      $('hdt').focus();
      $('hd').scrollTop = 0;
    }),
);
$('hc').onclick = () => $('hd').close();
const pwsay = (m) => {
  $('pwe').hidden = !m;
  $('pwe').textContent = m || '';
};
$('pwb').onclick = () => {
  $('pw1').value = '';
  pwsay();
  $('pd').showModal();
};
$('pwc').onclick = () => $('pd').close();
$('pwf').onsubmit = async (e) => {
  e.preventDefault();
  if ($('pw1').value.length < 8) return pwsay('Heslo musí mít aspoň 8 znaků.');
  $('pws').disabled = true;
  try {
    await store.setPassword($('pw1').value);
    $('pw1').value = '';
    $('pd').close();
    toast('Heslo je změněné.');
  } catch (x) {
    pwsay(x.message);
  }
  $('pws').disabled = false;
};
// vyzvedne pozvánku a vrátí id seznamu, který se má otevřít
async function acceptInvite() {
  const token = sharing && invited();
  if (!token) return '';
  try {
    const id = await store.acceptInvite(token);
    localStorage.removeItem(PENDING);
    toast(id ? 'Pozvánka je přijatá.' : 'Odkaz už neplatí. Řekni si o nový.');
    return id || '';
  } catch {
    toast('Pozvánku se nepovedlo přijmout. Obnov stránku a zkusím to znovu.');
    return '';
  }
}
$('out').onclick = () => store.signOut().catch(() => toast('Odhlášení se nepovedlo.'));
// ukáže seznamy přihlášeného člověka, nebo přihlášení
async function start() {
  const user = await store.ready();
  $('login').hidden = !!user;
  $('app').hidden = !user;
  $('out').hidden = $('pwb').hidden = !sharing;
  if (!user) {
    signForm(!!invited());
    ticket++;
    trips = [];
    wishes = [];
    lists = [];
    urls = new Map();
    return;
  }
  $('pwu').value = user.email;
  const joined = await acceptInvite();
  await loadLists();
  if (!lists.some((l) => l.mine)) {
    await store.createList('Moje cesty');
    await loadLists();
  }
  let l = joined;
  try {
    l ||= localStorage.getItem('seznam');
  } catch {}
  await openList(lists.some((x) => x.id === l) ? l : lists[0].id);
}
const boot = () =>
  start().catch(() => {
    $('app').hidden = false;
    $('sum').textContent = 'Data se nepovedlo načíst. Obnov stránku.';
  });
readInvite();
store.onAuth(boot);
boot();
window.addEventListener('hashchange', () => readInvite() && boot());
// po návratu na stránku ukáže změny od ostatních a obnoví adresy fotek
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && sharing && loaded && !busy && !document.querySelector('dialog[open]'))
    reload().catch(() => {});
});
