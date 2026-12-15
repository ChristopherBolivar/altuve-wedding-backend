create or replace function public.wedding_rsvp_with_form(p_hash text, p_answers jsonb, p_version integer, p_form_answers jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  current_version integer;
  result jsonb;
  invite_id integer;
  companion_id integer;
  primary_status text;
begin
  select published_revision into current_version from public.wedding_rsvp_form where id for share;
  if p_version is distinct from current_version then
    raise sqlstate 'PT409' using message = 'The RSVP form has changed. Refresh your invitation before submitting.';
  end if;

  if jsonb_array_length(p_answers) = 1 then
    primary_status := p_answers->0->>'status';
    if primary_status in ('declined', 'tentative') then
      select id into invite_id from public.invitations where token_hash = p_hash and not archived for update;
      if exists (
        select 1 from public.guests where invitation_id = invite_id and not plus_one
          and id::text = p_answers->0->>'id'
      ) and (select count(*) from public.guests where invitation_id = invite_id and not plus_one) = 1 then
        select id into companion_id from public.guests where invitation_id = invite_id and plus_one;
        if companion_id is not null then
          p_answers := p_answers || jsonb_build_array(jsonb_build_object('id', companion_id, 'status', 'declined'));
        end if;
      end if;
    end if;
  end if;

  result := public.wedding_rsvp(p_hash, p_answers);
  if companion_id is not null and primary_status = 'tentative' then
    update public.guests set attending = null, rsvp_status = 'pending' where id = companion_id;
    result := jsonb_set(result, '{invitation}', public.wedding_invitation_snapshot(invite_id));
  end if;
  update public.invitations set rsvp_form_answers = p_form_answers where token_hash = p_hash;
  return result;
end;
$$;
