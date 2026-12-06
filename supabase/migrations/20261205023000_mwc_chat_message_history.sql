-- Public Minason Chat history
-- Run once in Supabase SQL Editor. Messages are shared by every visitor using this project.
begin;

create table if not exists public.mwc_chat_messages (
  mid text primary key check (char_length(mid) between 1 and 40),
  did text not null check (did ~ '^[a-z0-9]{12,24}$'),
  display_name text not null default 'Guest' check (char_length(display_name) between 1 and 24),
  role text not null default 'user' check (role in ('user', 'mod', 'owner')),
  text text not null default '' check (char_length(text) <= 500),
  sticker text check (sticker is null or char_length(sticker) <= 2000),
  reply jsonb,
  created_at timestamptz not null default now(),
  constraint mwc_chat_messages_has_content check (length(text) > 0 or sticker is not null)
);

create index if not exists mwc_chat_messages_created_at_idx
  on public.mwc_chat_messages (created_at desc);

alter table public.mwc_chat_messages enable row level security;

drop policy if exists "mwc_chat_messages_public_read" on public.mwc_chat_messages;
create policy "mwc_chat_messages_public_read"
  on public.mwc_chat_messages
  for select
  to anon, authenticated
  using (true);

drop policy if exists "mwc_chat_messages_public_insert" on public.mwc_chat_messages;
create policy "mwc_chat_messages_public_insert"
  on public.mwc_chat_messages
  for insert
  to anon, authenticated
  with check (
    char_length(mid) between 1 and 40
    and did ~ '^[a-z0-9]{12,24}$'
    and char_length(display_name) between 1 and 24
    and role in ('user', 'mod', 'owner')
    and char_length(text) <= 500
    and (sticker is null or char_length(sticker) <= 2000)
    and (length(text) > 0 or sticker is not null)
  );

grant select, insert on public.mwc_chat_messages to anon, authenticated;

commit;
