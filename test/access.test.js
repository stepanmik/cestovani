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
  create table auth.users (id uuid primary key);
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
  for (const file of (await readdir(dir)).sort()) await db.exec(await readFile(new URL(file, dir), 'utf8'));
  for (const u of [ANNA, PETR, CIZI]) await db.query('insert into auth.users values ($1)', [u.id]);
  await as(ANNA, 'insert into lists (id, name) values ($1, $2)', [LIST, 'Annin']);
  await as(ANNA, 'insert into list_shares values ($1, $2)', [LIST, 'petr@example.com']);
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
  assert.equal((await as(PETR, 'select * from list_shares')).rows.length, 0);
});

test('cizí člověk nevidí nic', async () => {
  for (const t of ['lists', 'trips', 'wishes', 'storage.objects']) assert.deepEqual(await names(CIZI, t), [], t);
});

test('nepřihlášený nemá k tabulkám přístup', async () => {
  for (const t of ['lists', 'trips', 'wishes', 'list_shares'])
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
  ])
    assert.equal((await as(PETR, sql)).affectedRows, 0, sql);
  await assert.rejects(
    as(PETR, `insert into trips (list_id, name, year) values ($1, 'x', 2025)`, [LIST]),
    /row-level security/,
  );
  await assert.rejects(
    as(PETR, 'insert into list_shares values ($1, $2)', [LIST, 'cizi@example.com']),
    /row-level security/,
  );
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

test('zrušené sdílení platí hned', async () => {
  await as(ANNA, 'delete from list_shares where list_id = $1', [LIST]);
  assert.deepEqual(await names(PETR, 'trips'), []);
  assert.deepEqual(await names(PETR, 'storage.objects'), []);
});
