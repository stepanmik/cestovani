-- Databáze pro Cestování. Nasazenou migraci už neměň, další úpravy patří do nového souboru.
--
-- Kdo co vidí:
--   seznam          vlastník a lidé, jejichž e-mail je v list_shares
--   veřejná cesta   vlastník a lidé, se kterými sdílí seznam
--   soukromá cesta  jen vlastník
--   fotka           stejně jako cesta, ke které patří
-- Zapisuje vždy jen vlastník seznamu.

create table public.lists (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.list_shares (
  list_id uuid not null references public.lists (id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) <= 254),
  primary key (list_id, email)
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  year int not null check (year between 1900 and 2100),
  is_private boolean not null default false,
  places jsonb not null default '[]' check (jsonb_typeof(places) = 'array'),
  who text[] not null default '{}',
  stars smallint not null default 0 check (stars between 0 and 5),
  date_from date,
  date_to date,
  photos text[] not null default '{}',
  check (date_to is null or date_from is not null and date_to >= date_from)
);

create table public.wishes (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  iso text not null check (char_length(iso) = 2),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  note text not null default ''
);

create index on public.lists (owner);
create index on public.list_shares (email);
create index on public.trips (list_id);
create index on public.trips using gin (photos);
create index on public.wishes (list_id);

-- Pomocné funkce běží s právy autora schématu, aby se pravidla tabulek
-- lists a list_shares nevolala navzájem dokola.
create function public.owns_list(l uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.lists where id = l and owner = auth.uid());
$$;

create function public.list_shared_with_me(l uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.list_shares
    where list_id = l and email = lower(auth.jwt() ->> 'email')
  );
$$;

alter table public.lists enable row level security;
alter table public.list_shares enable row level security;
alter table public.trips enable row level security;
alter table public.wishes enable row level security;

revoke all on public.lists, public.list_shares, public.trips, public.wishes from anon;
grant select, insert, update, delete
  on public.lists, public.list_shares, public.trips, public.wishes to authenticated;
revoke execute on function public.owns_list(uuid), public.list_shared_with_me(uuid) from public, anon;
grant execute on function public.owns_list(uuid), public.list_shared_with_me(uuid) to authenticated;

create policy "seznam čte vlastník a pozvaní" on public.lists for select to authenticated
  using (owner = auth.uid() or public.list_shared_with_me(id));
create policy "seznam zakládá vlastník" on public.lists for insert to authenticated
  with check (owner = auth.uid());
create policy "seznam mění vlastník" on public.lists for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
create policy "seznam maže vlastník" on public.lists for delete to authenticated
  using (owner = auth.uid());

create policy "pozvánky spravuje vlastník" on public.list_shares for all to authenticated
  using (public.owns_list(list_id)) with check (public.owns_list(list_id));

create policy "cestu čte vlastník, veřejnou i pozvaní" on public.trips for select to authenticated
  using (public.owns_list(list_id) or (not is_private and public.list_shared_with_me(list_id)));
create policy "cestu zakládá vlastník" on public.trips for insert to authenticated
  with check (public.owns_list(list_id));
create policy "cestu mění vlastník" on public.trips for update to authenticated
  using (public.owns_list(list_id)) with check (public.owns_list(list_id));
create policy "cestu maže vlastník" on public.trips for delete to authenticated
  using (public.owns_list(list_id));

create policy "přání čte vlastník a pozvaní" on public.wishes for select to authenticated
  using (public.owns_list(list_id) or public.list_shared_with_me(list_id));
create policy "přání zakládá vlastník" on public.wishes for insert to authenticated
  with check (public.owns_list(list_id));
create policy "přání mění vlastník" on public.wishes for update to authenticated
  using (public.owns_list(list_id)) with check (public.owns_list(list_id));
create policy "přání maže vlastník" on public.wishes for delete to authenticated
  using (public.owns_list(list_id));

-- Fotky: neveřejné úložiště, cesta k souboru je <id vlastníka>/<náhodné id>.jpg
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg']);

create policy "fotku nahrává vlastník" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "fotku maže vlastník" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- Cizí fotku uvidí jen ten, kdo vidí cestu, a ta musí patřit majiteli fotky.
-- Bez druhé podmínky by si kdokoli mohl cizí fotku zpřístupnit zápisem do vlastní cesty.
create policy "fotku čte, kdo vidí cestu" on storage.objects for select to authenticated
  using (
    bucket_id = 'photos'
    and (
      (storage.foldername(storage.objects.name))[1] = auth.uid()::text
      or exists (
        select 1
        from public.trips t
        join public.lists l on l.id = t.list_id
        where t.photos @> array[storage.objects.name]
          and l.owner::text = (storage.foldername(storage.objects.name))[1]
      )
    )
  );
