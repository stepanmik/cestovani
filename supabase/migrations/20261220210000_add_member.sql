-- Přidání pozvaného podle e-mailu, bez odkazu.
--
-- Přístup dostane účet, který s touhle adresou právě existuje. Adresa se
-- neukládá jako čekající pozvánka: kdo by se na ni zaregistroval později,
-- nemusel by být ten, koho vlastník zval.
create function public.add_member(list uuid, address text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  person uuid;
begin
  if not public.owns_list(list) then
    raise exception 'not allowed';
  end if;
  select id into person from auth.users
    where lower(email) = lower(trim(address)) and email_confirmed_at is not null
    limit 1;
  if person is null or person = auth.uid() then
    return false;
  end if;
  insert into public.list_members (list_id, user_id, email)
    values (list, person, lower(trim(address)))
    on conflict do nothing;
  return true;
end;
$$;
revoke execute on function public.add_member(uuid, text) from public, anon;
grant execute on function public.add_member(uuid, text) to authenticated;
