alter table public.invitations add column display_name text not null default ''
  check (char_length(display_name) <= 120);

create or replace function public.wedding_invitation_snapshot(p_id integer)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'name', i.name, 'displayName', i.display_name, 'archived', i.archived, 'respondedAt', i.responded_at,
    'guests', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'attending', g.attending, 'meal', g.meal,
      'dietary', g.dietary, 'plusOne', g.plus_one, 'companionName', g.companion_name
    ) order by g.id), '[]'::jsonb) from public.guests g where g.invitation_id = i.id)
  ) from public.invitations i where i.id = p_id;
$$;

create function public.wedding_create_invitation(
  p_name text, p_hash text, p_guests text[], p_plus_ones integer,
  p_code_encrypted text, p_mailing_address jsonb, p_display_name text
)
returns jsonb language plpgsql set search_path = '' as $$
declare invitation jsonb;
  invitation_id integer;
begin
  invitation := public.wedding_create_invitation(p_name, p_hash, p_guests, p_plus_ones, p_code_encrypted, p_mailing_address);
  invitation_id := (invitation->>'id')::integer;
  update public.invitations set display_name = p_display_name where id = invitation_id;
  return public.wedding_invitation_snapshot(invitation_id);
end;
$$;

create function public.wedding_update_invitation(p_id integer, p_name text, p_archived boolean, p_display_name text)
returns jsonb language plpgsql set search_path = '' as $$
begin
  perform public.wedding_update_invitation(p_id, p_name, p_archived);
  if p_display_name is not null then
    update public.invitations set display_name = p_display_name where id = p_id;
  end if;
  return public.wedding_invitation_snapshot(p_id);
end;
$$;

revoke execute on function public.wedding_create_invitation(text,text,text[],integer,text,jsonb,text),
  public.wedding_update_invitation(integer,text,boolean,text) from public, anon, authenticated;
grant execute on function public.wedding_create_invitation(text,text,text[],integer,text,jsonb,text),
  public.wedding_update_invitation(integer,text,boolean,text) to service_role;
