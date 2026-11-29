-- Run this once in Supabase: SQL Editor > New query > paste > Run.
create table if not exists public.orders (
  id bigint generated always as identity primary key,
  token text not null unique,
  type text not null,
  status text not null,
  username text not null default '',
  stars integer not null default 0,
  months integer not null default 0,
  amount bigint not null,
  bank_name text not null default '',
  account_number text not null default '',
  account_name text not null default '',
  api_order_id text not null default '',
  idem_key text not null default '',
  api_payload text not null default '',
  destination text not null default '',
  note text not null default '',
  created_at bigint not null,
  updated_at bigint not null
);

create table if not exists public.hits (
  id bigint generated always as identity primary key,
  ip text not null,
  action text not null,
  at bigint not null
);

alter table public.orders add column if not exists api_cost bigint not null default 0;

-- Your shop details and prices, edited on the admin page.
create table if not exists public.settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb
);
insert into public.settings (key) values ('shop'), ('costs') on conflict (key) do nothing;

-- Only your server (secret key) may read or change these tables.
alter table public.orders enable row level security;
alter table public.hits enable row level security;
alter table public.settings enable row level security;
revoke all on public.orders, public.hits, public.settings from anon, authenticated;
grant select, insert, update, delete on public.orders, public.hits, public.settings to service_role;
