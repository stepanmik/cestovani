-- Pozvánky přes osobní odkaz místo e-mailu.
--
-- Přihlášení heslem neověřuje, komu e-mail patří. Přístup proto nesmí záviset
-- na adrese: pozvaného určuje jeho účet, který si pozvánku vyzvedl odkazem.

create table public.list_members (
  list_id uuid not null references public.lists (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- jen popisek pro vlastníka, adresa nemusí být ověřená
  email text not null default '',
  created_at timestamptz not null default now(),
  primary key (list_id, user_id)
);
create index on public.list_members (user_id);

-- Odkaz je pro jednoho člověka a platí 14 dní.
create table public.list_invites (
  token uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days'
);
create index on public.list_invites (list_id);

-- Dosavadní pozvaní s ověřeným e-mailem přístup neztratí.
insert into public.list_members (list_id, user_id, email)
select s.list_id, u.id, s.email
from public.list_shares s
join auth.users u on lower(u.email) = s.email
join public.lists l on l.id = s.list_id
where u.email_confirmed_at is not null and l.owner <> u.id;

create or replace function public.list_shared_with_me(l uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.list_members where list_id = l and user_id = auth.uid());
$$;

drop table public.list_shares;

alter table public.list_members enable row level security;
alter table public.list_invites enable row level security;

revoke all on public.list_members, public.list_invites from anon, authenticated;
grant select, delete on public.list_members to authenticated;
grant select, delete, insert (list_id) on public.list_invites to authenticated;

create policy "pozvané vidí vlastník" on public.list_members for select to authenticated
  using (public.owns_list(list_id));
create policy "pozvané odebírá vlastník" on public.list_members for delete to authenticated
  using (public.owns_list(list_id));

create policy "odkazy vidí vlastník" on public.list_invites for select to authenticated
  using (public.owns_list(list_id));
create policy "odkazy zakládá vlastník" on public.list_invites for insert to authenticated
  with check (public.owns_list(list_id));
create policy "odkazy ruší vlastník" on public.list_invites for delete to authenticated
  using (public.owns_list(list_id));

-- Jediná cesta, jak se stát pozvaným. Vrátí id seznamu, nebo null, když odkaz neplatí.
create function public.accept_invite(invite uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  l uuid;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  select list_id into l from public.list_invites
    where token = invite and expires_at > now() for update;
  if l is null then
    return null;
  end if;
  -- vlastník ani ten, kdo už přístup má, odkaz nespotřebuje
  if exists (select 1 from public.lists where id = l and owner = auth.uid())
    or exists (select 1 from public.list_members where list_id = l and user_id = auth.uid()) then
    return l;
  end if;
  delete from public.list_invites where token = invite;
  insert into public.list_members (list_id, user_id, email)
    values (l, auth.uid(), lower(coalesce(auth.jwt() ->> 'email', '')));
  return l;
end;
$$;
revoke execute on function public.accept_invite(uuid) from public, anon;
grant execute on function public.accept_invite(uuid) to authenticated;
