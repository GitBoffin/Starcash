-- SellMyStar: normalize Telegram chat ownership for cross-surface order history.
-- Some earlier databases created tg_chat as bigint. The application stores chat IDs
-- as strings, so normalize the existing column before creating the index.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'tg_chat'
  ) THEN
    ALTER TABLE public.orders ADD COLUMN tg_chat text;
  ELSE
    ALTER TABLE public.orders
      ALTER COLUMN tg_chat TYPE text USING tg_chat::text;
  END IF;
END $$;

UPDATE public.orders SET tg_chat = '' WHERE tg_chat IS NULL;
ALTER TABLE public.orders ALTER COLUMN tg_chat SET DEFAULT '';
ALTER TABLE public.orders ALTER COLUMN tg_chat SET NOT NULL;

CREATE INDEX IF NOT EXISTS orders_tg_chat_id_idx
  ON public.orders (tg_chat, id DESC)
  WHERE tg_chat IS NOT NULL AND tg_chat <> '';
