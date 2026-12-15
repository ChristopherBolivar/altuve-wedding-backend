create function public.wedding_save_guest_details(
  p_invitation_id integer, p_guest_id integer, p_name text, p_display_name text, p_mailing_address jsonb
)
returns jsonb language plpgsql set search_path = '' as $$
declare selected_guest public.guests%rowtype;
begin
  perform 1 from public.invitations where id = p_invitation_id for update;
  select * into selected_guest from public.guests where id = p_guest_id and invitation_id = p_invitation_id;
  if not found then
    raise sqlstate 'PT404' using message = 'Guest not found on this invitation.';
  end if;
  update public.guests set
    name = case when plus_one then name else coalesce(p_name, name) end,
    mailing_address = p_mailing_address
  where id = p_guest_id;
  if not selected_guest.plus_one and
    (select count(*) from public.guests where invitation_id = p_invitation_id and not plus_one) = 1 then
    update public.invitations set name = coalesce(p_name, name), display_name = coalesce(p_display_name, display_name)
    where id = p_invitation_id;
  end if;
  return public.wedding_invitation_snapshot(p_invitation_id);
end;
$$;

revoke execute on function public.wedding_save_guest_details(integer,integer,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.wedding_save_guest_details(integer,integer,text,text,jsonb) to service_role;
