-- SellMyStar: Paystack Dedicated Virtual Accounts (DVA) for customer wallet funding.
-- Run once in Supabase SQL Editor before deploying this version.

create table if not exists public.personal_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_ref text not null unique,
  status text not null default 'creating',
  provider text not null default 'paystack',
  email text not null default '',
  phone text not null default '',
  paystack_customer_code text not null default '',
  paystack_customer_id bigint,
  bank_name text not null default '',
  bank_code text not null default '',
  account_number text not null default '',
  account_name text not null default '',
  fee_ref text not null default '',
  error text not null default '',
  created_at timestamptz not null default now()
);

alter table public.personal_accounts add column if not exists provider text not null default 'monnify';
alter table public.personal_accounts add column if not exists email text not null default '';
alter table public.personal_accounts add column if not exists phone text not null default '';
alter table public.personal_accounts add column if not exists paystack_customer_code text not null default '';
alter table public.personal_accounts add column if not exists paystack_customer_id bigint;
alter table public.personal_accounts add column if not exists bank_name text not null default '';
alter table public.personal_accounts add column if not exists bank_code text not null default '';
alter table public.personal_accounts add column if not exists account_number text not null default '';
alter table public.personal_accounts add column if not exists account_name text not null default '';
alter table public.personal_accounts add column if not exists fee_ref text not null default '';
alter table public.personal_accounts add column if not exists error text not null default '';

create unique index if not exists personal_accounts_user_id_unique on public.personal_accounts (user_id);
create unique index if not exists personal_accounts_account_ref_unique on public.personal_accounts (account_ref);
create index if not exists personal_accounts_paystack_customer_idx on public.personal_accounts (paystack_customer_code) where paystack_customer_code <> '';
create unique index if not exists personal_accounts_account_number_unique on public.personal_accounts (account_number) where account_number <> '';

-- DVA and setup-refund webhook retries must never credit the same transaction twice.
create unique index if not exists wallet_transactions_reference_unique
  on public.wallet_transactions (reference) where reference is not null and reference <> '';

alter table public.personal_accounts enable row level security;
revoke all on public.personal_accounts from anon, authenticated;
grant select, insert, update, delete on public.personal_accounts to service_role;
