alter table public.guests
  add column rsvp_status text not null default 'pending'
    check (rsvp_status in ('pending', 'attending', 'declined', 'tentative')),
  add column rsvp_reason text not null default '' check (char_length(rsvp_reason) <= 500);

update public.guests set rsvp_status = case when attending then 'attending' else 'declined' end
where attending is not null;

alter table public.guests add constraint guest_rsvp_status_consistent
  check (attending is not distinct from
    case rsvp_status when 'attending' then true when 'declined' then false else null end);

create or replace function public.wedding_invitation_snapshot(p_id integer)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'name', i.name, 'displayName', i.display_name, 'archived', i.archived, 'respondedAt', i.responded_at,
    'guests', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'attending', g.attending, 'meal', g.meal,
      'dietary', g.dietary, 'rsvpStatus', g.rsvp_status, 'reason', g.rsvp_reason, 'plusOne', g.plus_one, 'companionName', g.companion_name
    ) order by g.id), '[]'::jsonb) from public.guests g where g.invitation_id = i.id)
  ) from public.invitations i where i.id = p_id;
$$;
create or replace function public.wedding_rsvp(p_hash text, p_answers jsonb default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  invite_id integer;
  options public.wedding_settings%rowtype;
  answer jsonb;
  guest public.guests%rowtype;
  seen integer[] := '{}';
  accepted boolean;
  response_status text;
  reason text;
  selected_meal text;
  notes text;
  companion text;
  closed boolean;
begin
  if p_answers is null then
    select id into invite_id from public.invitations where token_hash = p_hash and not archived;
  else
    select id into invite_id from public.invitations where token_hash = p_hash and not archived for update;
  end if;
  if invite_id is null then
    raise sqlstate 'PT404' using message = 'Invitation code is invalid or inactive.';
  end if;

  select * into strict options from public.wedding_settings;
  closed := coalesce(clock_timestamp() >= options.deadline, false);
  if p_answers is not null then
    if closed then
      raise sqlstate 'PT409' using message = 'RSVPs are closed.';
    end if;
    if jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) <>
      (select count(*) from public.guests where invitation_id = invite_id) then
      raise sqlstate 'PT422' using message = 'Provide one response for each invited guest.';
    end if;
    for answer in select value from jsonb_array_elements(p_answers) loop
      if jsonb_typeof(answer) <> 'object'
        or jsonb_typeof(answer->'id') is distinct from 'number'
        or coalesce(answer->>'id', '') !~ '^[0-9]{1,10}$' then
        raise sqlstate 'PT422' using message = 'Each answer needs a guest ID.';
      end if;
      select * into guest from public.guests where invitation_id = invite_id and id = (answer->>'id')::bigint;
      if not found or guest.id = any(seen) then
        raise sqlstate 'PT422' using message = 'Each invited guest needs a unique ID.';
      end if;
      seen := array_append(seen, guest.id);
      if answer ? 'status' then
        response_status := answer->>'status';
        if jsonb_typeof(answer->'status') is distinct from 'string' or
           response_status not in ('attending', 'declined', 'tentative') then
          raise sqlstate 'PT422' using message = 'Choose attending, declined, or tentative for each guest.';
        end if;
      elsif jsonb_typeof(answer->'attending') = 'boolean' then
        response_status := case when (answer->>'attending')::boolean then 'attending' else 'declined' end;
      else
        raise sqlstate 'PT422' using message = 'Choose an RSVP response for each guest.';
      end if;
      accepted := case response_status when 'attending' then true when 'declined' then false else null end;
      reason := '';
      if response_status in ('declined', 'tentative') then
        if answer ? 'reason' and jsonb_typeof(answer->'reason') is distinct from 'string' then
          raise sqlstate 'PT422' using message = 'The RSVP reason must be text.';
        end if;
        reason := btrim(coalesce(answer->>'reason', ''), E' \n\r\t');
        if char_length(reason) > 500 then
          raise sqlstate 'PT422' using message = 'Keep the RSVP reason within 500 characters.';
        end if;
        if reason = '' and (not guest.plus_one or response_status = 'tentative') then
          raise sqlstate 'PT422' using message = 'Enter a brief reason for a declined or tentative response.';
        end if;
      end if;
      selected_meal := '';
      notes := '';
      companion := '';
      if accepted then
        if (answer ? 'meal' and jsonb_typeof(answer->'meal') <> 'string')
          or (answer ? 'dietary' and jsonb_typeof(answer->'dietary') <> 'string') then
          raise sqlstate 'PT422' using message = 'Meal and dietary notes must be text.';
        end if;
        selected_meal := btrim(coalesce(answer->>'meal', ''));
        notes := btrim(coalesce(answer->>'dietary', ''));
        if char_length(selected_meal) > 100 or char_length(notes) > 500
          or (selected_meal <> '' and selected_meal <> guest.meal and not (selected_meal = any(options.meals))) then
          raise sqlstate 'PT422' using message = 'Choose an available meal and keep dietary notes within 500 characters.';
        end if;
        if guest.plus_one then
          companion := btrim(coalesce(answer->>'companionName', ''));
          if jsonb_typeof(answer->'companionName') is distinct from 'string' or char_length(companion) not between 1 and 120 then
            raise sqlstate 'PT422' using message = 'Enter a name for the plus-one.';
          end if;
        end if;
      end if;
      update public.guests set attending = accepted, meal = selected_meal, dietary = notes, companion_name = companion,
            rsvp_status = response_status, rsvp_reason = reason
        where id = guest.id;
    end loop;
    update public.invitations set responded_at = clock_timestamp() where id = invite_id;
  end if;
  return jsonb_build_object('invitation', public.wedding_invitation_snapshot(invite_id),
    'mealOptions', options.meals, 'closed', closed, 'deadline', options.deadline);
end;
$$;
