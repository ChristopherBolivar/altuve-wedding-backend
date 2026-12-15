create table public.wedding_rsvp_form (
  id boolean primary key default true check (id),
  draft jsonb,
  published jsonb,
  revision integer not null default 0,
  published_revision integer not null default 0
);
insert into public.wedding_rsvp_form default values;
alter table public.wedding_rsvp_form enable row level security;
revoke all on public.wedding_rsvp_form from public, anon, authenticated;
grant select, update on public.wedding_rsvp_form to service_role;

alter table public.invitations add column rsvp_form_answers jsonb not null default '{}'::jsonb
  check (jsonb_typeof(rsvp_form_answers) = 'object');

create function public.wedding_rsvp_with_form(p_hash text, p_answers jsonb, p_version integer, p_form_answers jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare current_version integer;
  result jsonb;
begin
  select published_revision into current_version from public.wedding_rsvp_form where id for share;
  if p_version is distinct from current_version then
    raise sqlstate 'PT409' using message = 'The RSVP form has changed. Refresh your invitation before submitting.';
  end if;
  result := public.wedding_rsvp(p_hash, p_answers);
  update public.invitations set rsvp_form_answers = p_form_answers where token_hash = p_hash;
  return result;
end;
$$;
revoke execute on function public.wedding_rsvp_with_form(text,jsonb,integer,jsonb) from public, anon, authenticated;
grant execute on function public.wedding_rsvp_with_form(text,jsonb,integer,jsonb) to service_role;
