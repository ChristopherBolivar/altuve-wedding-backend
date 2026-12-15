create or replace function public.wedding_list_invitations()
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_set(entry.snapshot, '{guests}', classified.guests) order by i.id desc
  ), '[]'::jsonb)
  from public.invitations i
  cross join lateral (select public.wedding_invitation_snapshot(i.id) as snapshot) entry
  cross join lateral (
    select coalesce(jsonb_agg(guest.value || jsonb_build_object(
      'relationship', g.mailing_address->>'relationship',
      'partyRole', g.mailing_address->>'partyRole'
    ) order by guest.position), '[]'::jsonb) as guests
    from jsonb_array_elements(entry.snapshot->'guests') with ordinality guest(value, position)
    join public.guests g on g.id = (guest.value->>'id')::integer and g.invitation_id = i.id
  ) classified;
$$;
