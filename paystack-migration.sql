-- Run once in Supabase SQL Editor before deploying the Paystack version.
-- Existing SellMyStar deployments already use these fields for Monnify; this
-- migration makes sure the Paystack checkout reference and metadata fields exist.
alter table public.orders add column if not exists pay_ref text not null default '';
alter table public.orders add column if not exists pay_info text not null default '';
alter table public.orders add column if not exists user_id uuid;

-- wallet_transactions is part of the existing wallet setup. Add pay_info only
-- when that table exists (the base schema.sql in this archive does not create it).
do $$
begin
  if to_regclass('public.wallet_transactions') is not null then
    execute $sql$alter table public.wallet_transactions add column if not exists pay_info text not null default ''$sql$;
  end if;
end $$;
