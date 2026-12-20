import { normalizeTrip, normalizeWish } from '../data.js';

// Sdílené úložiště. Kdo co smí, hlídá databáze (supabase/migrations), ne tenhle soubor.
const BUCKET = 'photos';

const check = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

export const tripFromRow = (r) =>
  normalizeTrip({ ...r, priv: r.is_private, from: r.date_from || '', to: r.date_to || '' });

export const tripToRow = (list, t) => ({
  id: t.id,
  list_id: list,
  name: t.name,
  year: t.year,
  is_private: !!t.priv,
  places: t.places,
  who: t.who || [],
  stars: t.stars || 0,
  date_from: t.from || null,
  date_to: t.to || null,
  photos: t.photos || [],
});

export function supabaseStore(sb) {
  let user = null;
  const toUser = (session) => (session ? { id: session.user.id, email: session.user.email || '' } : null);
  const photos = () => sb.storage.from(BUCKET);

  return {
    mode: 'supabase',
    async ready() {
      user = toUser(check(await sb.auth.getSession()).session);
      return user;
    },
    onAuth(fn) {
      sb.auth.onAuthStateChange((_event, session) => {
        const next = toUser(session);
        if (next?.id === user?.id) return;
        user = next;
        // uvnitř této události nejde volat Supabase, proto až po ní
        setTimeout(() => fn(user), 0);
      });
    },
    async signIn(email) {
      const emailRedirectTo = location.origin + location.pathname;
      check(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo } }));
    },
    async signOut() {
      const { error } = await sb.auth.signOut();
      if (error) throw new Error(error.message);
    },

    async lists() {
      const rows = check(await sb.from('lists').select('id, name, owner, list_shares(email)').order('created_at'));
      return rows.map((l) => ({
        id: l.id,
        name: l.name,
        mine: l.owner === user?.id,
        shared: l.list_shares.map((s) => s.email).sort(),
      }));
    },
    createList: async (name) => check(await sb.from('lists').insert({ name }).select('id').single()).id,
    async updateList(id, { name, shared }) {
      check(await sb.from('lists').update({ name }).eq('id', id));
      const old = check(await sb.from('list_shares').select('email').eq('list_id', id)).map((s) => s.email);
      const removed = old.filter((e) => !shared.includes(e));
      const added = shared.filter((e) => !old.includes(e));
      if (removed.length) check(await sb.from('list_shares').delete().eq('list_id', id).in('email', removed));
      if (added.length) check(await sb.from('list_shares').insert(added.map((email) => ({ list_id: id, email }))));
    },
    async deleteList(id) {
      check(await sb.from('lists').delete().eq('id', id));
    },

    async load(list) {
      const [trips, wishes] = await Promise.all([
        sb.from('trips').select('*').eq('list_id', list),
        sb.from('wishes').select('*').eq('list_id', list),
      ]);
      return {
        trips: check(trips).map(tripFromRow).filter(Boolean),
        wishes: check(wishes)
          .map((r) => normalizeWish({ ...r, n: r.name }))
          .filter(Boolean),
      };
    },
    async saveTrip(list, trip) {
      check(await sb.from('trips').upsert(tripToRow(list, trip)));
    },
    async deleteTrip(id) {
      check(await sb.from('trips').delete().eq('id', id));
    },
    async saveWish(list, w) {
      const row = { id: w.id, list_id: list, name: w.n, iso: w.iso, lat: w.lat, lon: w.lon, note: w.note || '' };
      check(await sb.from('wishes').upsert(row));
    },
    async deleteWish(id) {
      check(await sb.from('wishes').delete().eq('id', id));
    },

    async uploadPhoto(blob) {
      const key = user.id + '/' + crypto.randomUUID() + '.jpg';
      check(await photos().upload(key, blob, { contentType: 'image/jpeg' }));
      return key;
    },
    // adresy platí hodinu, aplikace si je průběžně obnovuje
    async photoUrls(keys) {
      if (!keys.length) return new Map();
      const rows = check(await photos().createSignedUrls(keys, 3600));
      return new Map(rows.filter((r) => r.signedUrl).map((r) => [r.path, r.signedUrl]));
    },
    async deletePhotos(keys) {
      if (keys.length) check(await photos().remove(keys));
    },
  };
}
