// Spustí skutečné schéma v Postgresu (PGlite) a ověří, kdo se k čemu dostane.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Náhrada za části, které v ostrém provozu dodává Supabase.
const SUPABASE = `
  create role anon; create role authenticated;
  create schema auth; create schema storage;
  grant usage on schema public, auth, storage to anon, authenticated;
  create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable
    as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable
    as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant select, insert, update, delete on storage.objects to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;
const ANNA = { id: '00000000-0000-4000-8000-00000000000a', email: 'Anna@example.com' };
const PETR = { id: '00000000-0000-4000-8000-00000000000b', email: 'Petr@example.com' };
const CIZI = { id: '00000000-0000-4000-8000-00000000000c', email: 'cizi@example.com' };
const LIST = '10000000-0000-4000-8000-000000000001';
const PLACE = JSON.stringify([{ id: 'x', n: 'Brno', iso: 'CZ', lat: 49.2, lon: 16.6 }]);
const PUBLIC_PHOTO = ANNA.id + '/verejna.jpg';
const PRIVATE_PHOTO = ANNA.id + '/soukroma.jpg';

const db = new PGlite();
const as = (who, sql, params) =>
  db.transaction(async (tx) => {
    const claims = who ? JSON.stringify({ sub: who.id, email: who.email }) : '';
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
    return tx.query(sql, params);
  });
const names = async (who, table) => (await as(who, `select name from ${table} order by name`)).rows.map((r) => r.name);

test.before(async () => {
  await db.exec(SUPABASE);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const [first, ...rest] = (await readdir(dir)).sort();
  const run = async (file) => db.exec(await readFile(new URL(file, dir), 'utf8'));
  await run(first);
  // Petr má ověřený e-mail, cizí člověk ne. Oba jsou pozvaní postaru, přes adresu.
  for (const u of [ANNA, PETR, CIZI])
    await db.query('insert into auth.users values ($1, $2, $3)', [u.id, u.email, u === CIZI ? null : new Date()]);
  await as(ANNA, 'insert into lists (id, name) values ($1, $2)', [LIST, 'Annin']);
  for (const email of ['petr@example.com', 'cizi@example.com'])
    await as(ANNA, 'insert into list_shares values ($1, $2)', [LIST, email]);
  for (const file of rest) await run(file);
  const trip = 'insert into trips (list_id, name, year, places, is_private, photos) values ($1, $2, 2025, $3, $4, $5)';
  await as(ANNA, trip, [LIST, 'Veřejná', PLACE, false, [PUBLIC_PHOTO]]);
  await as(ANNA, trip, [LIST, 'Soukromá', PLACE, true, [PRIVATE_PHOTO]]);
  await as(ANNA, `insert into wishes (list_id, name, iso, lat, lon) values ($1, 'Kjóto', 'JP', 35, 135)`, [LIST]);
  for (const p of [PUBLIC_PHOTO, PRIVATE_PHOTO])
    await as(ANNA, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [p]);
});

test('vlastník vidí všechno', async () => {
  assert.deepEqual(await names(ANNA, 'lists'), ['Annin']);
  assert.deepEqual(await names(ANNA, 'trips'), ['Soukromá', 'Veřejná']);
  assert.equal((await names(ANNA, 'storage.objects')).length, 2);
});

test('pozvaný vidí seznam, přání a veřejnou cestu, ale ne soukromou', async () => {
  assert.deepEqual(await names(PETR, 'lists'), ['Annin']);
  assert.deepEqual(await names(PETR, 'trips'), ['Veřejná']);
  assert.deepEqual(await names(PETR, 'wishes'), ['Kjóto']);
});

test('pozvaný vidí jen fotku z veřejné cesty', async () => {
  assert.deepEqual(await names(PETR, 'storage.objects'), [PUBLIC_PHOTO]);
});

test('pozvaný nevidí, s kým dalším je seznam sdílený', async () => {
  for (const t of ['list_members', 'list_invites'])
    assert.equal((await as(PETR, `select * from ${t}`)).rows.length, 0, t);
});

test('cizí člověk nevidí nic', async () => {
  for (const t of ['lists', 'trips', 'wishes', 'storage.objects']) assert.deepEqual(await names(CIZI, t), [], t);
});

test('nepřihlášený nemá k tabulkám přístup', async () => {
  for (const t of ['lists', 'trips', 'wishes', 'list_members', 'list_invites'])
    await assert.rejects(as(null, `select * from ${t}`), /permission denied/, t);
  assert.equal((await as(null, 'select * from storage.objects')).rows.length, 0);
});

test('pozvaný nic nezmění ani nesmaže', async () => {
  for (const sql of [
    `update trips set name = 'x'`,
    'delete from trips',
    `update lists set name = 'x'`,
    'delete from lists',
    'delete from wishes',
    'delete from storage.objects',
    'delete from list_members',
  ])
    assert.equal((await as(PETR, sql)).affectedRows, 0, sql);
  await assert.rejects(
    as(PETR, `insert into trips (list_id, name, year) values ($1, 'x', 2025)`, [LIST]),
    /row-level security/,
  );
  await assert.rejects(as(PETR, 'insert into list_invites (list_id) values ($1)', [LIST]), /row-level security/);
});

test('seznam nejde založit jménem někoho jiného ani mu ho podstrčit', async () => {
  await assert.rejects(as(CIZI, `insert into lists (owner, name) values ($1, 'x')`, [ANNA.id]), /row-level security/);
  await assert.rejects(as(ANNA, 'update lists set owner = $1', [CIZI.id]), /row-level security/);
});

test('fotka nejde nahrát do cizí složky', async () => {
  await assert.rejects(
    as(CIZI, `insert into storage.objects (bucket_id, name) values ('photos', $1)`, [ANNA.id + '/x.jpg']),
    /row-level security/,
  );
});

test('cizí fotku si nikdo nezpřístupní zápisem do vlastní cesty', async () => {
  const { rows } = await as(CIZI, `insert into lists (name) values ('Past') returning id`);
  await as(CIZI, `insert into trips (list_id, name, year, photos) values ($1, 'Past', 2025, $2)`, [
    rows[0].id,
    [PRIVATE_PHOTO],
  ]);
  assert.deepEqual(await names(CIZI, 'storage.objects'), []);
});

test('přístup si nikdo nezapíše sám, ani do tabulky pozvaných', async () => {
  for (const who of [CIZI, ANNA])
    await assert.rejects(
      as(who, 'insert into list_members (list_id, user_id) values ($1, $2)', [LIST, CIZI.id]),
      /permission denied/,
    );
  await assert.rejects(as(CIZI, 'insert into list_invites (list_id) values ($1)', [LIST]), /row-level security/);
});

test('účet se stejným e-mailem jako pozvaný se k seznamu nedostane', async () => {
  const fake = { id: '00000000-0000-4000-8000-00000000000d', email: PETR.email };
  await db.query('insert into auth.users values ($1, $2, now())', [fake.id, fake.email]);
  assert.deepEqual(await names(fake, 'lists'), []);
  assert.deepEqual(await names(fake, 'trips'), []);
});

const accept = async (who, token) => (await as(who, 'select accept_invite($1) as id', [token])).rows[0].id;
const invite = async () =>
  (await as(ANNA, 'insert into list_invites (list_id) values ($1) returning token', [LIST])).rows[0].token;

test('pozvánka funguje jednou a jen přihlášenému', async () => {
  const token = await invite();
  await assert.rejects(accept(null, token), /permission denied/);
  assert.equal(await accept(ANNA, token), LIST);
  assert.equal(await accept(PETR, token), LIST);
  assert.equal(await accept(CIZI, token), LIST);
  assert.deepEqual(await names(CIZI, 'trips'), ['Past', 'Veřejná']);
  await as(ANNA, 'delete from list_members where user_id = $1', [CIZI.id]);
  assert.deepEqual(await names(CIZI, 'trips'), ['Past']);
  assert.equal(await accept(CIZI, token), null);
});

test('podle e-mailu přidá vlastník jen existující účet', async () => {
  const add = async (who, email) => (await as(who, 'select add_member($1, $2) as ok', [LIST, email])).rows[0].ok;
  const eva = { id: '00000000-0000-4000-8000-00000000000e', email: 'Eva@example.com' };
  assert.equal(await add(ANNA, eva.email), false);
  await db.query('insert into auth.users values ($1, $2, now())', [eva.id, eva.email]);
  // pozdější registrace sama přístup nezíská
  assert.deepEqual(await names(eva, 'lists'), []);
  await assert.rejects(add(eva, eva.email), /not allowed/);
  await assert.rejects(add(PETR, eva.email), /not allowed/);
  await assert.rejects(add(null, eva.email), /permission denied/);
  assert.equal(await add(ANNA, ' eva@EXAMPLE.com '), true);
  assert.equal(await add(ANNA, eva.email), true);
  assert.deepEqual(await names(eva, 'trips'), ['Veřejná']);
  assert.equal(await add(ANNA, ANNA.email), false);
  // neověřený účet se přidat nedá
  assert.equal(await add(ANNA, CIZI.email), false);
});

test('prošlá a zrušená pozvánka neplatí', async () => {
  const old = await invite();
  await db.query(`update list_invites set expires_at = now() - interval '1 minute' where token = $1`, [old]);
  assert.equal(await accept(CIZI, old), null);
  const token = await invite();
  await as(ANNA, 'delete from list_invites where list_id = $1', [LIST]);
  assert.equal(await accept(CIZI, token), null);
});

test('zrušené sdílení platí hned', async () => {
  await as(ANNA, 'delete from list_members where list_id = $1', [LIST]);
  assert.deepEqual(await names(PETR, 'trips'), []);
  assert.deepEqual(await names(PETR, 'storage.objects'), []);
});
