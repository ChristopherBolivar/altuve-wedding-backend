create table public.wedding_admins (
  handle text primary key,
  user_id uuid unique references auth.users(id) on delete set null
);
insert into public.wedding_admins (handle) values ('courtneybarrios'), ('davidaltuve'), ('fefe');

create table public.invitations (
  id integer generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 120),
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  archived boolean not null default false,
  responded_at timestamptz
);
create table public.guests (
  id integer generated always as identity primary key,
  invitation_id integer not null references public.invitations on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  attending boolean,
  meal text not null default '' check (char_length(meal) <= 100),
  dietary text not null default '' check (char_length(dietary) <= 500),
  plus_one boolean not null default false,
  companion_name text not null default '' check (char_length(companion_name) <= 120)
);
create index guests_invite_idx on public.guests(invitation_id);
create table public.wedding_content (
  section text primary key,
  content jsonb not null check (jsonb_typeof(content) = 'object')
);
create table public.wedding_settings (
  id boolean primary key default true check (id),
  calendar_uid uuid not null default gen_random_uuid(),
  deadline timestamptz,
  meals text[] not null default array['Chicken','Vegetarian']
);
insert into public.wedding_settings default values;
create table public.wedding_images (
  id uuid primary key,
  mime text not null,
  created_at timestamptz not null default now()
);

alter table public.wedding_admins enable row level security;
alter table public.invitations enable row level security;
alter table public.guests enable row level security;
alter table public.wedding_content enable row level security;
alter table public.wedding_settings enable row level security;
alter table public.wedding_images enable row level security;
revoke all on public.wedding_admins, public.invitations, public.guests, public.wedding_content, public.wedding_settings, public.wedding_images from public, anon, authenticated;
grant select, insert, update, delete on public.wedding_admins, public.invitations, public.guests, public.wedding_content, public.wedding_settings, public.wedding_images to service_role;
grant usage on sequence public.invitations_id_seq, public.guests_id_seq to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wedding-gallery', 'wedding-gallery', false, 8388608,
        array['image/jpeg','image/png','image/gif','image/webp']);

create function public.wedding_invitation_snapshot(p_id integer)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'name', i.name, 'archived', i.archived, 'respondedAt', i.responded_at,
    'guests', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'attending', g.attending, 'meal', g.meal,
      'dietary', g.dietary, 'plusOne', g.plus_one, 'companionName', g.companion_name
    ) order by g.id), '[]'::jsonb) from public.guests g where g.invitation_id = i.id)
  ) from public.invitations i where i.id = p_id;
$$;

create function public.wedding_list_invitations()
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(public.wedding_invitation_snapshot(id) order by id desc), '[]'::jsonb)
  from public.invitations;
$$;

create function public.wedding_create_invitation(p_name text, p_hash text, p_guests text[], p_plus_ones integer)
returns jsonb language plpgsql set search_path = '' as $$
declare invite_id integer;
begin
  insert into public.invitations(name, token_hash) values (p_name, p_hash) returning id into invite_id;
  insert into public.guests(invitation_id, name)
    select invite_id, guest from unnest(p_guests) as guest;
  insert into public.guests(invitation_id, name, plus_one)
    select invite_id, 'Plus-one ' || n, true from generate_series(1, p_plus_ones) as n;
  return public.wedding_invitation_snapshot(invite_id);
end;
$$;

create function public.wedding_update_invitation(p_id integer, p_name text, p_archived boolean, p_hash text)
returns jsonb language plpgsql set search_path = '' as $$
begin
  update public.invitations set name = coalesce(p_name, name), archived = coalesce(p_archived, archived),
    token_hash = coalesce(p_hash, token_hash) where id = p_id;
  return public.wedding_invitation_snapshot(p_id);
end;
$$;

create function public.wedding_rsvp(p_hash text, p_answers jsonb default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  invite_id integer;
  options public.wedding_settings%rowtype;
  answer jsonb;
  guest public.guests%rowtype;
  seen integer[] := '{}';
  accepted boolean;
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
        or coalesce(answer->>'id', '') !~ '^[0-9]{1,10}$'
        or jsonb_typeof(answer->'attending') is distinct from 'boolean' then
        raise sqlstate 'PT422' using message = 'Each answer needs a guest ID and a yes or no response.';
      end if;
      select * into guest from public.guests where invitation_id = invite_id and id = (answer->>'id')::bigint;
      if not found or guest.id = any(seen) then
        raise sqlstate 'PT422' using message = 'Each invited guest needs a unique ID.';
      end if;
      seen := array_append(seen, guest.id);
      accepted := (answer->>'attending')::boolean;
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
      update public.guests set attending = accepted, meal = selected_meal, dietary = notes, companion_name = companion
        where id = guest.id;
    end loop;
    update public.invitations set responded_at = clock_timestamp() where id = invite_id;
  end if;
  return jsonb_build_object('invitation', public.wedding_invitation_snapshot(invite_id),
    'mealOptions', options.meals, 'closed', closed, 'deadline', options.deadline);
end;
$$;

revoke execute on function public.wedding_invitation_snapshot(integer), public.wedding_list_invitations(),
  public.wedding_create_invitation(text,text,text[],integer), public.wedding_update_invitation(integer,text,boolean,text),
  public.wedding_rsvp(text,jsonb) from public, anon, authenticated;
grant execute on function public.wedding_invitation_snapshot(integer), public.wedding_list_invitations(),
  public.wedding_create_invitation(text,text,text[],integer), public.wedding_update_invitation(integer,text,boolean,text),
  public.wedding_rsvp(text,jsonb) to service_role;
