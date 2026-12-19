-- Run once in Supabase SQL Editor to support cross-surface order history.
-- Existing orders remain unchanged; new bot orders store their originating private chat ID.
alter table public.orders add column if not exists tg_chat text not null default '';
create index if not exists orders_tg_chat_id_idx on public.orders (tg_chat, id desc) where tg_chat <> '';
