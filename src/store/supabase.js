import { normalizeTrip, normalizeWish } from '../data.js';

// Sdílené úložiště. Kdo co smí, hlídá databáze (supabase/migrations), ne tenhle soubor.
const BUCKET = 'photos';

const MESSAGES = {
  invalid_credentials: 'E-mail nebo heslo nesedí.',
  user_already_exists: 'Účet s tímhle e-mailem už existuje. Přihlas se.',
  email_exists: 'Účet s tímhle e-mailem už existuje. Přihlas se.',
  email_address_invalid: 'Tenhle e-mail Supabase nepřijal.',
  email_not_confirmed: 'E-mail ještě není potvrzený.',
  weak_password: 'Heslo je moc slabé. Zvol delší.',
  same_password: 'Nové heslo je stejné jako to dosavadní.',
  signup_disabled: 'Registrace je vypnutá.',
  otp_disabled: 'Účet s tímhle e-mailem neexistuje.',
  over_request_rate_limit: 'Moc pokusů za sebou. Zkus to za chvíli.',
  over_email_send_rate_limit: 'E-mailů odešlo moc. Zkus to za hodinu.',
  email_address_not_authorized: 'Na tuhle adresu odkaz poslat nejde. Přihlas se heslem.',
  reauthentication_needed: 'Odhlas se, znovu se přihlas a změnu zopakuj.',
};

const check = ({ data, error }) => {
  if (error) throw new Error(MESSAGES[error.code] || error.message);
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
    async signIn(email, password) {
      check(await sb.auth.signInWithPassword({ email, password }));
    },
    /** Vrátí false, když Supabase čeká na potvrzení e-mailu. */
    async signUp(email, password) {
      const emailRedirectTo = location.origin + location.pathname;
      return !!check(await sb.auth.signUp({ email, password, options: { emailRedirectTo } })).session;
    },
    async sendLink(email) {
      const emailRedirectTo = location.origin + location.pathname;
      check(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo, shouldCreateUser: false } }));
    },
    async setPassword(password) {
      check(await sb.auth.updateUser({ password }));
    },
    async signOut() {
      const { error } = await sb.auth.signOut();
      if (error) throw new Error(error.message);
    },

    async lists() {
      const columns = 'id, name, owner, list_members(user_id, email), list_invites(expires_at)';
      const rows = check(await sb.from('lists').select(columns).order('created_at'));
      return rows.map((l) => ({
        id: l.id,
        name: l.name,
        mine: l.owner === user?.id,
        members: l.list_members.map((m) => ({ id: m.user_id, email: m.email })),
        invites: l.list_invites.filter((i) => new Date(i.expires_at) > new Date()).length,
      }));
    },
    createList: async (name) => check(await sb.from('lists').insert({ name }).select('id').single()).id,
    async updateList(id, { name }) {
      check(await sb.from('lists').update({ name }).eq('id', id));
    },
    async removeMember(id, user) {
      check(await sb.from('list_members').delete().eq('list_id', id).eq('user_id', user));
    },
    /** Vrátí false, když účet s tímhle e-mailem není. */
    addMember: async (id, email) => check(await sb.rpc('add_member', { list: id, address: email })),
    createInvite: async (id) =>
      check(await sb.from('list_invites').insert({ list_id: id }).select('token').single()).token,
    async cancelInvites(id) {
      check(await sb.from('list_invites').delete().eq('list_id', id));
    },
    acceptInvite: async (invite) => check(await sb.rpc('accept_invite', { invite })),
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
