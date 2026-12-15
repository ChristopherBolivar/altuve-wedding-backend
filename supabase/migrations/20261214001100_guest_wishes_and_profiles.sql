alter table public.invitations
  add column guest_wish text not null default '' check (char_length(guest_wish) <= 1000);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'wedding-guest-profiles', 'wedding-guest-profiles', false, 4194304,
  array['image/jpeg', 'image/png', 'image/gif', 'image/webp']
);
