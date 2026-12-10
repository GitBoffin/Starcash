-- SellMyStar Brand Ambassador programme. Run in Supabase SQL Editor.
create table if not exists public.ambassador_applications (
 id bigint generated always as identity primary key, user_id uuid not null unique, email text not null,
 full_name text not null, phone text not null, whatsapp text not null, telegram_username text not null default '',
 status text not null default 'pending' check(status in ('pending','approved','rejected','suspended')),
 created_at bigint not null, reviewed_at bigint, review_note text not null default ''
);
create table if not exists public.ambassadors (
 id bigint generated always as identity primary key, user_id uuid not null unique,
 code text not null unique, created_at bigint not null, status text not null default 'active'
);
create table if not exists public.ambassador_referrals (
 id bigint generated always as identity primary key, ambassador_id bigint not null references public.ambassadors(id),
 referred_user_id uuid not null unique, created_at bigint not null
);
create table if not exists public.ambassador_commissions (
 id bigint generated always as identity primary key, ambassador_id bigint not null references public.ambassadors(id),
 referred_user_id uuid not null, order_id bigint not null unique, purchase_amount bigint not null,
 amount bigint not null, status text not null default 'available' check(status in ('available','withdrawn','reversed')),
 created_at bigint not null, withdrawn_at bigint
);
create index if not exists ambassador_referrals_amb_idx on public.ambassador_referrals(ambassador_id);
create index if not exists ambassador_commissions_amb_idx on public.ambassador_commissions(ambassador_id,status);
alter table public.ambassador_applications enable row level security;
alter table public.ambassadors enable row level security;
alter table public.ambassador_referrals enable row level security;
alter table public.ambassador_commissions enable row level security;
revoke all on public.ambassador_applications,public.ambassadors,public.ambassador_referrals,public.ambassador_commissions from anon,authenticated;
grant select,insert,update,delete on public.ambassador_applications,public.ambassadors,public.ambassador_referrals,public.ambassador_commissions to service_role;
