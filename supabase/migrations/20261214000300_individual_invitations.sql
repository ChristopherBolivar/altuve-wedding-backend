create or replace function public.wedding_create_invitation(p_name text, p_hash text, p_guests text[], p_plus_ones integer)
returns jsonb language plpgsql set search_path = '' as $$
declare invite_id integer;
begin
  if cardinality(p_guests) is distinct from 1 or p_guests[1] is distinct from p_name
    or p_plus_ones is null or p_plus_ones not between 0 and 1 then
    raise sqlstate 'PT422' using message = 'Each invitation needs one named guest and can include one plus-one.';
  end if;
  insert into public.invitations(name, token_hash) values (p_name, p_hash) returning id into invite_id;
  insert into public.guests(invitation_id, name) values (invite_id, p_name);
  if p_plus_ones = 1 then
    insert into public.guests(invitation_id, name, plus_one) values (invite_id, 'Plus-one', true);
  end if;
  return public.wedding_invitation_snapshot(invite_id);
end;
$$;

create or replace function public.wedding_update_invitation(p_id integer, p_name text, p_archived boolean, p_hash text)
returns jsonb language plpgsql set search_path = '' as $$
begin
  update public.invitations set name = coalesce(p_name, name), archived = coalesce(p_archived, archived),
    token_hash = coalesce(p_hash, token_hash) where id = p_id;
  if p_name is not null and (select count(*) from public.guests where invitation_id = p_id and not plus_one) = 1 then
    update public.guests set name = p_name where invitation_id = p_id and not plus_one;
  end if;
  return public.wedding_invitation_snapshot(p_id);
end;
$$;
