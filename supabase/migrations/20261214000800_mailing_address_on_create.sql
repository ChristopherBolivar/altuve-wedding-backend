create function public.wedding_create_invitation(
  p_name text, p_hash text, p_guests text[], p_plus_ones integer,
  p_code_encrypted text, p_mailing_address jsonb
)
returns jsonb language plpgsql set search_path = '' as $$
declare invitation jsonb;
begin
  invitation := public.wedding_create_invitation(p_name, p_hash, p_guests, p_plus_ones, p_code_encrypted);
  update public.guests
    set mailing_address = p_mailing_address
    where invitation_id = (invitation->>'id')::integer and not plus_one;
  return invitation;
end;
$$;

revoke execute on function public.wedding_create_invitation(text,text,text[],integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.wedding_create_invitation(text,text,text[],integer,text,jsonb) to service_role;
