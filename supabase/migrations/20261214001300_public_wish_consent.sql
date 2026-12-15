alter table public.invitations
  add column wish_public_consent boolean not null default false;
