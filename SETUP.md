# StarCash setup (phone friendly)

## 1. GitHub
Create a **private** repository named `starcash`. Put all these files in it,
keeping the `api` and `public` folders.

## 2. Supabase (saves your orders)
1. Create a project at supabase.com.
2. Open **SQL Editor**, paste everything in `schema.sql`, and press **Run**.
3. Copy your **Project URL** and a **secret key** (starts with `sb_secret_`).

## 3. Vercel
1. Import the `starcash` repository. Framework preset: **Other**.
2. Add these **Environment Variables**:

| Name | Value |
|---|---|
| STAR_RIGHT_API_KEY | your NEW STAR RIGHT key |
| SUPABASE_URL | your Project URL |
| SUPABASE_SECRET_KEY | your Supabase secret key |
| ADMIN_PASSWORD | your own password, 10 characters or more |

3. Press **Deploy**. If you change a variable later, redeploy.

Vercel's free Hobby plan is for non-commercial use. A shop needs the Pro plan.

## 4. Set your shop and prices
1. Open `https://your-site.vercel.app/admin.html` and sign in.
2. Under **Shop details**, add your bank details and a Telegram username for
   price checks, then **Save**.
3. Press **Get latest STAR RIGHT prices**.
4. For each product choose **Add an amount**, **Add a percentage** or
   **Set my own price**, then **Save**. The starting amounts are samples.

Amount and percentage prices follow STAR RIGHT's price (checked about every
15 minutes when people visit). A fixed price stays the same.

## 5. Test
1. On the admin page use **Test API connection**. Nothing is bought.
2. Fund your STAR RIGHT wallet, then buy 50 Stars for yourself.
3. Sell 50 Stars and check that the destination shows correctly.

## Daily use
- Buy orders: confirm the money in your **bank app** (not a screenshot),
  then tick the box and press **Send order**.
- Sell orders: when status is `to_pay`, pay the customer, then **Mark as paid**.
- `review` means unclear: use **Retry safely** or **Check status**.
  Use **Start a new attempt** only after STAR RIGHT shows nothing was bought.
- Check the admin page often. There are no alerts.
