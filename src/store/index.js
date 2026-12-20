// Obě úložiště mají stejné rozhraní:
//
//   mode                         'local' | 'supabase'
//   ready()                      přihlášený člověk {id, email}, nebo null
//   onAuth(fn)                   zavolá fn při přihlášení a odhlášení
//   signIn(email), signOut()
//   lists()                      [{id, name, mine, shared: [e-mail]}]
//   createList(name)             vrátí id
//   updateList(id, {name, shared}), deleteList(id)
//   load(listId)                 {trips, wishes}
//   saveTrip(listId, trip), deleteTrip(id)
//   saveWish(listId, wish), deleteWish(id)
//   uploadPhoto(blob)            vrátí klíč fotky
//   photoUrls(keys)              Map klíč -> adresa
//   deletePhotos(keys)
export async function createStore(env) {
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return (await import('./local.js')).localStore();
  const [{ createClient }, { supabaseStore }] = await Promise.all([
    import('@supabase/supabase-js'),
    import('./supabase.js'),
  ]);
  return supabaseStore(createClient(url, key));
}
