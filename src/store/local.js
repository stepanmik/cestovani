import { normalizeTrip, normalizeWish } from '../data.js';

// Úložiště v prohlížeči (IndexedDB): bez účtu, data neopustí zařízení.
const DB = 'cestovani';
const STORES = ['lists', 'trips', 'wishes', 'photos'];

const result = (request) =>
  new Promise((ok, no) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => no(request.error);
  });

export function localStore() {
  let opening;
  const open = () => {
    if (!opening) {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => STORES.forEach((s) => r.result.createObjectStore(s, { keyPath: 'id' }));
      opening = result(r);
    }
    return opening;
  };
  // zápis je hotový až po potvrzení celé transakce
  const write = async (store, fn) => {
    const tx = (await open()).transaction(store, 'readwrite');
    const finished = new Promise((ok, no) => {
      tx.oncomplete = () => ok();
      tx.onerror = tx.onabort = () => no(tx.error);
    });
    fn(tx.objectStore(store));
    return finished;
  };
  const all = async (store) => result((await open()).transaction(store).objectStore(store).getAll());
  const put = (store, row) => write(store, (s) => s.put(row));
  const del = (store, id) => write(store, (s) => s.delete(id));
  const urls = new Map();

  return {
    mode: 'local',
    ready: async () => ({ id: 'local', email: '' }),
    onAuth() {},
    async signIn() {},
    async signOut() {},

    lists: async () =>
      (await all('lists')).map((l) => ({ id: l.id, name: l.name, mine: true, members: [], invites: 0 })),
    async createList(name) {
      const id = crypto.randomUUID();
      await put('lists', { id, name });
      return id;
    },
    updateList: (id, { name }) => put('lists', { id, name }),
    async deleteList(id) {
      for (const store of ['trips', 'wishes']) {
        for (const row of await all(store)) if (row.list === id) await del(store, row.id);
      }
      await del('lists', id);
    },

    async load(list) {
      const pick = async (store, fn) =>
        (await all(store))
          .filter((r) => r.list === list)
          .map(fn)
          .filter(Boolean);
      return { trips: await pick('trips', normalizeTrip), wishes: await pick('wishes', normalizeWish) };
    },
    saveTrip: (list, trip) => put('trips', { ...trip, list }),
    deleteTrip: (id) => del('trips', id),
    saveWish: (list, wish) => put('wishes', { ...wish, list }),
    deleteWish: (id) => del('wishes', id),

    async uploadPhoto(blob) {
      const id = crypto.randomUUID();
      await put('photos', { id, blob });
      return id;
    },
    async photoUrls(keys) {
      const store = (await open()).transaction('photos').objectStore('photos');
      await Promise.all(
        keys.map(async (k) => {
          if (urls.has(k)) return;
          const row = await result(store.get(k));
          if (row) urls.set(k, URL.createObjectURL(row.blob));
        }),
      );
      return new Map(keys.filter((k) => urls.has(k)).map((k) => [k, urls.get(k)]));
    },
    async deletePhotos(keys) {
      for (const k of keys) {
        await del('photos', k);
        if (urls.has(k)) URL.revokeObjectURL(urls.get(k));
        urls.delete(k);
      }
    },
  };
}
