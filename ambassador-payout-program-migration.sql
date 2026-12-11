-- Run in Supabase SQL Editor before deploying the payout-program application flow.
-- An eligible affiliate is approved automatically by the server after clicking Apply.
create table if not exists public.ambassador_payout_program (
  id bigint generated always as identity primary key,
  ambassador_id bigint not null unique references public.ambassadors(id) on delete cascade,
  status text not null default 'approved' check (status in ('approved')),
  applied_at bigint not null,
  approved_at bigint not null,
  refs_at_approval integer not null default 0,
  stars_at_approval bigint not null default 0
);
create index if not exists ambassador_payout_program_amb_idx
  on public.ambassador_payout_program(ambassador_id);
alter table public.ambassador_payout_program enable row level security;
revoke all on public.ambassador_payout_program from anon, authenticated;
grant select, insert, update, delete on public.ambassador_payout_program to service_role;
