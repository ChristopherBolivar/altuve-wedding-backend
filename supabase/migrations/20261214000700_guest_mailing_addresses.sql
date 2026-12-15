alter table public.guests
  add column mailing_address jsonb not null default '{}'::jsonb
  check (jsonb_typeof(mailing_address) = 'object');
