alter table public.invitations add column code_encrypted text
  check (code_encrypted is null or code_encrypted ~ '^[0-9a-f]{24}\.[0-9a-f]{80,232}$');

drop function public.wedding_create_invitation(text,text,text[],integer);

create function public.wedding_create_invitation(p_name text, p_hash text, p_guests text[], p_plus_ones integer, p_code_encrypted text)
returns jsonb language plpgsql set search_path = '' as $$
declare invite_id integer;
begin
  if cardinality(p_guests) is distinct from 1 or p_guests[1] is distinct from p_name
    or p_plus_ones is null or p_plus_ones not between 0 and 1 or p_code_encrypted is null then
    raise sqlstate 'PT422' using message = 'Each invitation needs one named guest and can include one plus-one.';
  end if;
  insert into public.invitations(name, token_hash, code_encrypted)
    values (p_name, p_hash, p_code_encrypted) returning id into invite_id;
  insert into public.guests(invitation_id, name) values (invite_id, p_name);
  if p_plus_ones = 1 then
    insert into public.guests(invitation_id, name, plus_one) values (invite_id, 'Plus-one', true);
  end if;
  return public.wedding_invitation_snapshot(invite_id);
end;
$$;

revoke execute on function public.wedding_create_invitation(text,text,text[],integer,text) from public, anon, authenticated;
grant execute on function public.wedding_create_invitation(text,text,text[],integer,text) to service_role;
