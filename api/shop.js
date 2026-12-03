// StarCash server. Secrets are read from Vercel environment variables and never sent to visitors.
const crypto = require('crypto');

const env = (name) => process.env[name] || '';

class UserError extends Error {
  constructor(message, code = 400) { super(message); this.code = code; }
}

const kobo = (naira) => Math.round(Number(naira) * 100);
const naira = (k) => '₦' + (k / 100).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const text = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
// Deposit bank charges (Naira): [largest amount in this band, charge]. The charge is added on top of the deposit.
const DEPOSIT_TIERS = [[10000, 200], [20000, 400], [30000, 500], [50000, 600], [100000, 1000], [200000, 1500]];
const MIN_DEPOSIT = 1000, MAX_DEPOSIT = DEPOSIT_TIERS[DEPOSIT_TIERS.length - 1][0];
const depositFee = (amount) => (DEPOSIT_TIERS.find(([upTo]) => amount <= upTo) || DEPOSIT_TIERS[DEPOSIT_TIERS.length - 1])[1];
const MIN_WITHDRAW = 500, MAX_WITHDRAW = 500000; // Naira, the amount that leaves the wallet
// Withdrawal charge (Naira): [largest amount in this band, charge]. It comes out of the amount: the bank gets the amount minus the charge.
const WITHDRAW_TIERS = [[9999, 100], [20000, 200], [50000, 500], [100000, 1000], [MAX_WITHDRAW, 2000]];
const withdrawFee = (amount) => (WITHDRAW_TIERS.find(([upTo]) => amount <= upTo) || WITHDRAW_TIERS[WITHDRAW_TIERS.length - 1])[1];
const random = (bytes) => crypto.randomBytes(bytes).toString('hex');

/* ---------- Database (Supabase REST) ---------- */

async function db(method, table, query = {}, body) {
  const key = env('SUPABASE_SECRET_KEY');
  const headers = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; // older service_role keys
  const url = env('SUPABASE_URL').replace(/\/+$/, '') + '/rest/v1/' + table + '?' + new URLSearchParams(query);
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const raw = await res.text();
  if (!res.ok) throw new Error('Database error ' + res.status + ': ' + raw);
  return raw ? JSON.parse(raw) : [];
}

async function findOrder(field, value) {
  const rows = await db('GET', 'orders', { [field]: 'eq.' + value, limit: '1' });
  return rows[0] || null;
}

async function insertOrder(order) {
  const now = Date.now();
  const rows = await db('POST', 'orders', {}, { token: random(16), created_at: now, updated_at: now, ...order });
  return rows[0];
}

// Changes an order. "only" limits the change to rows still in that state.
async function updateOrder(id, changes, only = {}) {
  const query = { id: 'eq.' + id };
  for (const [k, v] of Object.entries(only)) query[k] = 'eq.' + v;
  const rows = await db('PATCH', 'orders', query, { ...changes, updated_at: Date.now() });
  return rows.length === 1;
}

async function limit(req, action, max, seconds) {
  const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  const now = Date.now();
  await db('DELETE', 'hits', { at: 'lt.' + (now - 3600000) });
  await db('POST', 'hits', {}, { ip, action, at: now }); // record first, then count
  const rows = await db('GET', 'hits', { ip: 'eq.' + ip, action: 'eq.' + action, at: 'gt.' + (now - seconds * 1000), select: 'at' });
  if (rows.length > max) throw new UserError('Too many tries. Wait a few minutes.', 429);
}

/* ---------- STAR RIGHT API ---------- */

async function sr(method, path, body, idemKey, seconds = 25) {
  let base = env('STAR_API_BASE') || 'https://starright.com.ng/api/v1';
  if (!base.startsWith('https://') && !base.startsWith('http://127.0.0.1')) base = 'https://starright.com.ng/api/v1';
  if (!env('STAR_RIGHT_API_KEY')) return { http: 0, data: {}, error: 'STAR_RIGHT_API_KEY is not set in Vercel.' };

  const headers = { Authorization: 'Bearer ' + env('STAR_RIGHT_API_KEY'), Accept: 'application/json' };
  let url = base + path;
  const options = { method, headers, redirect: 'manual', signal: AbortSignal.timeout(seconds * 1000) };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  } else if (body) {
    url += '?' + new URLSearchParams(body);
  }
  if (idemKey) headers['Idempotency-Key'] = idemKey;

  let res, json;
  try {
    res = await fetch(url, options);
  } catch (e) {
    return { http: 0, data: {}, error: 'No answer from the API.' };
  }
  try {
    json = await res.json();
    if (!json || typeof json !== 'object') throw new Error();
  } catch (e) {
    return { http: res.status, data: {}, error: 'The API sent an unreadable answer (HTTP ' + res.status + ').' };
  }
  // The docs show results inside "data". Top-level fields are kept as a fallback.
  const data = json.data && typeof json.data === 'object' ? { ...json, ...json.data } : { ...json };
  delete data.data;
  const message = [json.message, json.error, data.message, json.error && json.error.message, data.error].find((m) => typeof m === 'string' && m) || '';
  return { http: res.status, data, error: res.ok ? '' : message || 'API error (HTTP ' + res.status + ').' };
}

const orderIdOf = (data) => String(data.order_id ?? data.id ?? '');
const statusOf = (data) => (typeof data.status === 'string' ? data.status.toLowerCase() : '');
const isNumber = (v) => v !== null && v !== '' && !Number.isNaN(Number(v));

/* ---------- Settings and prices ---------- */

const PRODUCTS = ['buy', 'sell', 'p3', 'p6', 'p12'];
const DEFAULTS = {
  siteName: 'StarCash', supportTelegram: '', bankName: '', accountNumber: '', accountName: '', priceUsername: '',
  // mode "amount" or "percent" follows STAR RIGHT's price. Mode "fixed" is your own price.
  pricing: {
    buy: { mode: 'amount', value: 5 }, sell: { mode: 'amount', value: 1 },
    p3: { mode: 'amount', value: 1000 }, p6: { mode: 'amount', value: 1500 }, p12: { mode: 'amount', value: 2000 },
  },
};
const COSTS_LAST = 15 * 60 * 1000;

async function readRow(key) {
  const rows = await db('GET', 'settings', { key: 'eq.' + key, limit: '1' });
  if (!rows.length) throw new Error('The settings table is empty. Run schema.sql in Supabase.');
  return rows[0].value || {};
}
const writeRow = (key, value) => db('PATCH', 'settings', { key: 'eq.' + key }, { value });

async function loadShop() {
  const saved = await readRow('shop');
  return { ...DEFAULTS, ...saved, pricing: { ...DEFAULTS.pricing, ...saved.pricing } };
}

function ready(shop) {
  return Boolean(env('STAR_RIGHT_API_KEY') && shop.bankName && shop.accountNumber && shop.accountName);
}

// Your price in kobo, worked out from STAR RIGHT's price (cost) for "units" items.
function priceFor(rule, product, cost, units) {
  const value = Number(rule.value);
  if (rule.mode === 'fixed') return units * kobo(value);
  if (cost === null || cost === undefined) return null;
  const sign = product === 'sell' ? -1 : 1; // when buying from customers you keep the difference
  if (rule.mode === 'amount') {
    const price = cost + sign * units * kobo(value);
    return sign < 0 ? Math.floor(price + 1e-6) : Math.ceil(price - 1e-6);
  }
  const price = (cost * (100 + sign * value)) / 100;
  return sign < 0 ? Math.floor(price + 1e-6) : Math.ceil(price - 1e-6);
}

const costOf = (costs, product) => (costs[product] === undefined ? null : costs[product]);

// Asks STAR RIGHT for current prices. Quotes do not buy anything.
async function fetchCosts(shop) {
  const old = await readRow('costs');
  const costs = { ...old, tried: Date.now() };
  await writeRow('costs', costs); // marked first, so many visitors do not all ask at once
  const errors = [];
  const ask = async (product, path, body, field, units) => {
    const r = await sr('POST', path, body, '', 15);
    const total = r.data[field];
    if (r.error || r.data.currency !== 'NGN' || !isNumber(total)) {
      errors.push(product + ': ' + (r.error || 'unexpected price answer'));
      return;
    }
    costs[product] = kobo(total) / units;
    const balance = r.data.wallet_balance ?? r.data.balance;
    if (isNumber(balance)) costs.balance = kobo(balance);
  };
  const jobs = [ask('sell', '/stars/sell/quote.php', { stars: 100 }, 'min_payout', 100)];
  if (shop.priceUsername) {
    jobs.push(ask('buy', '/stars/quote.php', { username: shop.priceUsername, stars: 100 }, 'max_total', 100));
    for (const months of [3, 6, 12]) {
      jobs.push(ask('p' + months, '/premium/quote.php', { username: shop.priceUsername, months }, 'max_total', 1));
    }
  } else {
    errors.push('Save a "Telegram username for price checks" to get buy and Premium prices.');
  }
  await Promise.all(jobs);
  if (errors.length < jobs.length) costs.at = Date.now();
  await writeRow('costs', costs);
  return { costs, errors };
}

async function publicConfig() {
  const shop = await loadShop();
  let costs = await readRow('costs');
  if (ready(shop) && Date.now() - (costs.tried || 0) > COSTS_LAST) {
    ({ costs } = await fetchCosts(shop));
  }
  const prices = {};
  for (const p of PRODUCTS) {
    const k = priceFor(shop.pricing[p], p, costOf(costs, p), 1);
    prices[p] = k !== null && k > 0 ? k / 100 : null;
  }
  const supabaseKey = env('SUPABASE_PUBLISHABLE_KEY'); // the public key is meant for browsers; never put the secret key here
  return { siteName: shop.siteName, supportTelegram: shop.supportTelegram, prices, ready: ready(shop), fees: { depositTiers: DEPOSIT_TIERS, minDeposit: MIN_DEPOSIT, withdrawTiers: WITHDRAW_TIERS, minWithdraw: MIN_WITHDRAW }, autoPayout: payoutOn(),
    wallet: !!supabaseKey, supabaseUrl: supabaseKey ? env('SUPABASE_URL') : '', supabaseKey };
}

async function saveSettings(input) {
  const shop = {
    siteName: text(input.siteName, 40) || 'StarCash',
    supportTelegram: text(input.supportTelegram, 40).replace(/^@+/, ''),
    bankName: text(input.bankName, 60),
    accountNumber: text(input.accountNumber, 20),
    accountName: text(input.accountName, 100),
    priceUsername: text(input.priceUsername, 40) ? cleanUsername(input.priceUsername) : '',
    pricing: {},
  };
  if (shop.accountNumber && !/^\d{10}$/.test(shop.accountNumber)) throw new UserError('The account number must be 10 digits.');
  const costs = await readRow('costs');
  const names = { buy: 'Buy Stars', sell: 'Sell Stars', p3: 'Premium 3 months', p6: 'Premium 6 months', p12: 'Premium 12 months' };
  for (const p of PRODUCTS) {
    const rule = (input.pricing || {})[p] || {};
    const raw = String(rule.value ?? '').trim();
    const value = Number(raw);
    if (!['fixed', 'amount', 'percent'].includes(rule.mode) || raw === '' || !Number.isFinite(value) || value < 0 || value > 10000000) {
      throw new UserError(names[p] + ': enter a number that is 0 or more.');
    }
    if (rule.mode === 'fixed' && value <= 0) throw new UserError(names[p] + ': your price must be more than 0.');
    if (p === 'sell' && rule.mode === 'percent' && value >= 100) throw new UserError('Sell Stars: the percentage must be below 100.');
    shop.pricing[p] = { mode: rule.mode, value };
    const cost = costOf(costs, p);
    const price = priceFor(shop.pricing[p], p, cost, 1);
    if (cost !== null && price !== null && (p === 'sell' ? price > cost || price <= 0 : price < cost)) {
      throw new UserError(names[p] + ': this price would lose money. STAR RIGHT price is ' + naira(cost) + '.');
    }
  }
  await writeRow('shop', shop);
  return shop;
}

/* ---------- Orders ---------- */

function cleanUsername(value) {
  const u = text(value, 40).replace(/^@+/, '');
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u)) throw new UserError('Enter a correct Telegram username, for example @yourname.');
  return '@' + u;
}

const quoteBody = (o) => (o.type === 'premium' ? { username: o.username, months: o.months } : { username: o.username, stars: o.stars });

// Gets a fresh API price and refuses it if it would lose you money.
async function buyQuote(o) {
  const r = await sr('POST', o.type === 'premium' ? '/premium/quote.php' : '/stars/quote.php', quoteBody(o));
  if (r.error) return { error: r.error };
  const { currency, max_total: max } = r.data;
  if (typeof currency !== 'string' || !isNumber(max)) return { error: 'The price answer did not contain currency and max_total.' };
  if (currency !== 'NGN') return { error: 'Your API wallet is in ' + currency + ', but this shop sells in NGN.' };
  if (o.amount !== undefined && kobo(max) > Number(o.amount)) return { error: 'API cost ' + naira(kobo(max)) + ' is higher than the customer price. Check your prices.' };
  const balance = r.data.wallet_balance ?? r.data.balance;
  if (isNumber(balance) && kobo(balance) < kobo(max)) {
    return { low: true, error: 'Your STAR RIGHT wallet is too low: it has ' + naira(kobo(balance)) + ' and this order needs ' + naira(kobo(max)) + '. Add money to the wallet.' };
  }
  return { error: '', currency, max_total: String(max) };
}

async function createBuy(shop, type, input) {
  const o = { type, status: 'awaiting_payment', username: cleanUsername(input.username), stars: 0, months: 0 };
  if (type === 'premium') {
    const months = Number(input.months);
    if (![3, 6, 12].includes(months)) throw new UserError('Choose 3, 6 or 12 months.');
    o.months = months;
  } else {
    const stars = Number(input.stars);
    if (!Number.isInteger(stars) || stars < 50 || stars > 100000) throw new UserError('Enter between 50 and 100,000 Stars.');
    o.stars = stars;
  }
  const quote = await buyQuote(o); // check it can be delivered before the customer pays
  if (quote.error) {
    console.error('Quote failed:', quote.error);
    throw new UserError(quote.low ? 'This amount is not available right now. Try a smaller amount or contact support.' : 'We cannot take this order right now. Check the username or contact support.');
  }
  const product = type === 'premium' ? 'p' + o.months : 'buy';
  o.api_cost = kobo(quote.max_total);
  o.amount = priceFor(shop.pricing[product], product, o.api_cost, type === 'premium' ? 1 : o.stars);
  if (o.amount < o.api_cost) {
    console.error('Your fixed price for ' + product + ' is below the API cost.');
    throw new UserError('We cannot take this order right now. Please contact support.');
  }
  return insertOrder(o);
}

// Sends a PAID order. Retries reuse the same Idempotency-Key and details.
async function sendBuy(id) {
  const o = await findOrder('id', id);
  if (!o || o.type === 'sell') return 'Order not found.';
  const from = o.status;
  const stuck = from === 'sending' && Date.now() - Number(o.updated_at) > 120000;
  if (!['awaiting_payment', 'payment_reported', 'review'].includes(from) && !stuck) return 'This order cannot be sent in its present state.';
  if (o.api_order_id) return 'The API already has this order. Use "Check status".';
  // Claim the order so two clicks cannot send it at the same time.
  if (!(await updateOrder(id, { status: 'sending' }, { status: from, updated_at: o.updated_at }))) return 'This order is already being processed.';

  const first = !o.api_payload;
  let payload, key;
  if (first) {
    const quote = await buyQuote(o);
    if (quote.error) {
      await updateOrder(id, { status: from === 'sending' ? 'payment_reported' : from, note: quote.error });
      return quote.error;
    }
    payload = { ...quoteBody(o), currency: quote.currency, max_total: quote.max_total };
    key = 'shop-' + o.type + '-' + id + '-' + random(8);
    // Saved BEFORE buying, so a lost connection can be retried safely.
    await updateOrder(id, { api_payload: JSON.stringify(payload), idem_key: key, api_cost: kobo(quote.max_total) });
  } else {
    payload = JSON.parse(o.api_payload);
    key = o.idem_key;
  }

  const r = await sr('POST', o.type === 'premium' ? '/premium/purchase.php' : '/stars/purchase.php', payload, key, 40);
  const s = statusOf(r.data);
  let changes = { api_order_id: orderIdOf(r.data), note: r.error };
  if (s === 'completed' && r.http === 200) changes.status = 'completed';
  else if (s === 'rejected') {
    changes.status = 'rejected';
    changes.note = 'Rejected by the provider. ' + (r.data.refunded ? 'Your API wallet was refunded. ' : 'Check your API wallet. ') + r.error;
  } else if (r.http === 202) changes.status = 'pending';
  else if (first && [400, 401, 409].includes(r.http)) {
    // Refused on the first try: nothing was bought, so a later try gets a new price.
    changes = { status: 'payment_reported', api_payload: '', idem_key: '', api_order_id: '', note: r.error };
  } else {
    changes.status = 'review';
    changes.note = 'Result not confirmed. ' + r.error;
  }
  await updateOrder(id, changes);
  return ('Order is now: ' + changes.status + '. ' + changes.note).trim();
}

async function resetBuy(id) {
  const o = await findOrder('id', id);
  const allowed = o && o.type !== 'sell' && (o.status === 'rejected' || (o.status === 'review' && !o.api_order_id));
  if (!allowed) return 'This order cannot be reset.';
  await updateOrder(id, { status: 'payment_reported', api_payload: '', idem_key: '', api_order_id: '', note: 'Reset by admin.' }, { status: o.status });
  return 'Reset. You can send it again.';
}

async function checkStatus(id) {
  const o = await findOrder('id', id);
  if (!o || !o.api_order_id) return 'There is no API order number to check yet.';
  if (['completed', 'rejected', 'to_pay', 'paid', 'cancelled'].includes(o.status)) return 'This order is already final.';
  const paths = { stars: '/stars/order-status.php', premium: '/premium/order-status.php', sell: '/stars/sell/order-status.php' };
  const r = await sr('GET', paths[o.type], { order_id: o.api_order_id });
  if (r.error) return r.error;
  const s = statusOf(r.data);
  let next = null;
  if (s === 'completed') next = o.type === 'sell' ? 'to_pay' : 'completed';
  else if (s === 'rejected' && o.type !== 'sell') next = 'rejected';
  else if (s === 'failed' && o.type === 'sell') next = 'failed';
  if (next) await updateOrder(id, { status: next, note: '' }, { status: o.status });
  return 'Provider status: ' + (s || 'unknown');
}

/* ---------- Monnify: a bank account made for each order, paid automatically ---------- */

const monnifyOn = () => Boolean(env('MONNIFY_API_KEY') && env('MONNIFY_SECRET_KEY') && env('MONNIFY_CONTRACT_CODE'));
const monnifyBase = () => (env('MONNIFY_BASE_URL') || 'https://api.monnify.com').replace(/\/+$/, '');
let mnToken = { value: '', until: 0 };

async function mnFetch(method, path, body, auth) {
  try {
    const res = await fetch(monnifyBase() + path, {
      method,
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    let json = {};
    try { json = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok || json.requestSuccessful === false) return { http: res.status, data: json.responseBody || {}, error: json.responseMessage || ('Monnify answered ' + res.status) };
    return { http: res.status, data: json.responseBody || {}, error: '' };
  } catch (e) {
    return { http: 0, data: {}, error: 'Could not reach Monnify.' };
  }
}

async function mn(method, path, body) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (Date.now() > mnToken.until) {
      const basic = Buffer.from(env('MONNIFY_API_KEY') + ':' + env('MONNIFY_SECRET_KEY')).toString('base64');
      const login = await mnFetch('POST', '/api/v1/auth/login', null, 'Basic ' + basic);
      if (login.error || !login.data.accessToken) return { data: {}, error: login.error || 'Monnify login failed.' };
      mnToken = { value: login.data.accessToken, until: Date.now() + Math.min(Number(login.data.expiresIn || 3600), 3600) * 1000 - 120000 };
    }
    const r = await mnFetch(method, path, body, 'Bearer ' + mnToken.value);
    if (r.http !== 401) return r;
    mnToken.until = 0; // token rejected: log in again once
  }
  return { data: {}, error: 'Monnify login failed.' };
}

const toNaira = (kobo) => Number((Number(kobo) / 100).toFixed(2));

// Asks Monnify for a one-time account number for this order. If anything fails the order
// still works: the customer is shown your normal bank details and you confirm by hand.
async function attachPayment(o) {
  if (!monnifyOn() || o.type === 'sell') return;
  const reference = 'SC-' + o.id + '-' + random(4);
  const domain = env('PAYMENT_EMAIL_DOMAIN') || 'starcash.vercel.app';
  const expiresAt = Date.now() + 2 * 3600 * 1000;
  const wat = new Date(expiresAt + 3600 * 1000).toISOString().slice(0, 19).replace('T', ' '); // Nigerian time
  const r = await mn('POST', '/api/v1/invoice/create', {
    amount: toNaira(o.amount),
    invoiceReference: reference,
    description: 'StarCash order ' + o.id,
    currencyCode: 'NGN',
    contractCode: env('MONNIFY_CONTRACT_CODE'),
    customerEmail: 'order-' + o.id + '@' + domain,
    customerName: 'StarCash order ' + o.id,
    expiryDate: wat,
  });
  const d = r.data || {};
  if (r.error || !d.accountNumber) { console.error('Monnify account not created:', r.error || 'no account number'); return; }
  const info = { bankName: d.bankName || '', accountNumber: String(d.accountNumber), accountName: d.accountName || '', expiresAt };
  await updateOrder(o.id, { pay_ref: d.invoiceReference || reference, pay_info: JSON.stringify(info) });
}

// Asks Monnify whether this order was paid. Safe to call many times: only one caller can claim the order.
async function checkPayment(o) {
  if (!monnifyOn() || !o.pay_ref || o.api_order_id) return '';
  if (!['awaiting_payment', 'payment_reported', 'cancelled'].includes(o.status)) return '';
  const r = await mn('GET', '/api/v1/invoice/' + encodeURIComponent(o.pay_ref) + '/details');
  const d = r.data || {};
  if (r.error || d.invoiceStatus !== 'PAID') return '';
  const expected = toNaira(o.amount);
  const short = Number(d.amount) < expected || (d.amountPaid !== undefined && d.amountPaid !== null && Number(d.amountPaid) < expected);
  if (d.invoiceReference !== o.pay_ref || short) {
    await updateOrder(o.id, { status: 'review', note: 'Monnify payment does not match this order. Check it by hand.' }, { status: o.status });
    return '';
  }
  if (o.status === 'cancelled') {
    await updateOrder(o.id, { status: 'review', note: 'Money arrived after this order was cancelled. Send the order or refund the customer.' }, { status: 'cancelled' });
    return '';
  }
  const claimed = await updateOrder(o.id, { status: 'payment_reported', note: 'Payment confirmed automatically by Monnify.' }, { status: o.status, updated_at: o.updated_at });
  if (!claimed) return '';
  return sendBuy(o.id);
}

/* ---------- Customer wallet: adding money through Monnify ---------- */

// Asks Supabase who owns this sign-in token. The token is never trusted without this check.
async function walletUser(token) {
  token = text(token, 4000);
  if (token.length < 20) throw new UserError('Please sign in again.', 401);
  const key = env('SUPABASE_PUBLISHABLE_KEY') || env('SUPABASE_SECRET_KEY');
  let res;
  try {
    res = await fetch(env('SUPABASE_URL').replace(/\/+$/, '') + '/auth/v1/user', {
      headers: { apikey: key, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000),
    });
  } catch (e) { throw new UserError('Could not check your sign-in. Try again.', 503); }
  const u = res.ok ? await res.json().catch(() => null) : null;
  if (!u || !/^[0-9a-f-]{36}$/i.test(u.id || '')) throw new UserError('Please sign in again.', 401);
  return { id: u.id, email: u.email || '', name: (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || '' };
}

async function fundWallet(req, input) {
  if (!monnifyOn()) throw new UserError('Adding money is not available yet. Please contact support.', 503);
  const user = await walletUser(input.token);
  await limit(req, 'fund', 8, 600);
  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < MIN_DEPOSIT || amount > MAX_DEPOSIT) throw new UserError('Enter an amount from ₦' + MIN_DEPOSIT.toLocaleString('en-NG') + ' to ₦' + MAX_DEPOSIT.toLocaleString('en-NG') + '.');
  const fee = depositFee(amount);
  const reference = 'WF-' + random(8);
  const rows = await db('POST', 'wallet_transactions', {}, { user_id: user.id, direction: 'credit', amount: amount * 100, title: 'Wallet funding', status: 'pending', reference });
  const tx = rows[0];
  const expiresAt = Date.now() + 2 * 3600 * 1000;
  const wat = new Date(expiresAt + 3600 * 1000).toISOString().slice(0, 19).replace('T', ' '); // Nigerian time
  const domain = env('PAYMENT_EMAIL_DOMAIN') || 'starcash.vercel.app';
  const r = await mn('POST', '/api/v1/invoice/create', {
    amount: amount + fee, invoiceReference: reference, description: 'StarCash wallet funding', currencyCode: 'NGN',
    contractCode: env('MONNIFY_CONTRACT_CODE'),
    customerEmail: user.email || ('wallet-' + user.id.slice(0, 8) + '@' + domain),
    customerName: (user.name || 'StarCash customer').slice(0, 60), expiryDate: wat,
  });
  const d = r.data || {};
  if (r.error || !d.accountNumber) {
    console.error('Wallet account not created:', r.error || 'no account number');
    await db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id, status: 'eq.pending' }, { status: 'failed' });
    throw new UserError('We could not start the payment. Please try again in a minute.', 503);
  }
  const info = { bankName: d.bankName || '', accountNumber: String(d.accountNumber), accountName: d.accountName || '', expiresAt, fee };
  await db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id }, { pay_info: JSON.stringify(info) });
  return { ...info, reference, amount, total: amount + fee };
}

// Asks Monnify if a wallet payment arrived. Safe to run many times: only one caller can flip pending -> completed.
async function checkWalletPayment(tx) {
  if (!monnifyOn() || !['pending', 'cancelled'].includes(tx.status) || !/^WF-[a-f0-9]{16}$/.test(tx.reference || '')) return false;
  const r = await mn('GET', '/api/v1/invoice/' + encodeURIComponent(tx.reference) + '/details');
  const d = r.data || {};
  if (r.error) return false;
  if (d.invoiceStatus !== 'PAID') {
    if (tx.status === 'pending' && Date.now() - Date.parse(tx.created_at) > 4 * 3600 * 1000 && ['EXPIRED', 'CANCELLED'].includes(d.invoiceStatus)) {
      await db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id, status: 'eq.pending' }, { status: 'failed' });
    }
    return false;
  }
  let fee = 0;
  try { fee = Number(JSON.parse(tx.pay_info || '{}').fee) || 0; } catch (e) { /* old rows have no fee */ }
  const expected = Number(tx.amount) / 100 + fee;
  const short = Number(d.amount) < expected || (d.amountPaid !== undefined && d.amountPaid !== null && Number(d.amountPaid) < expected);
  if (d.invoiceReference !== tx.reference || short || tx.status === 'cancelled') {
    // Wrong amount, or money arrived after the customer cancelled: the owner checks it by hand.
    await db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id, status: 'eq.' + tx.status }, { status: 'review' });
    return false;
  }
  const done = await db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id, status: 'eq.pending' }, { status: 'completed' });
  return done.length === 1;
}

async function cancelDeposit(req, input) {
  const user = await walletUser(input.token);
  await limit(req, 'wallet_cancel', 10, 600);
  const id = Number(input.id);
  if (!Number.isInteger(id) || id < 1) throw new UserError('Deposit not found.', 404);
  const rows = await db('GET', 'wallet_transactions', { id: 'eq.' + id, user_id: 'eq.' + user.id, direction: 'eq.credit', limit: '1' });
  const tx = rows[0];
  if (!tx || !/^WF-/.test(tx.reference || '')) throw new UserError('Deposit not found.', 404);
  if (tx.status !== 'pending') return { message: tx.status === 'completed' ? 'This deposit was already paid.' : 'This deposit is already closed.' };
  if (await checkWalletPayment(tx).catch(() => false)) return { message: 'Your payment had already arrived. Your wallet is credited.' };
  const done = await db('PATCH', 'wallet_transactions', { id: 'eq.' + id, status: 'eq.pending' }, { status: 'cancelled' });
  if (done.length !== 1) return { message: 'This deposit is already closed.' };
  if (monnifyOn()) await mn('DELETE', '/api/v1/invoice/' + encodeURIComponent(tx.reference) + '/cancel').catch(() => null); // best effort
  return { message: 'Deposit cancelled. Please do not send money to that account number.' };
}

async function walletRefresh(input) {
  const user = await walletUser(input.token);
  const mine = await db('GET', 'wallet_transactions', { user_id: 'eq.' + user.id, status: 'eq.pending', order: 'id.desc', limit: '5' });
  let credited = 0;
  for (const tx of mine) { try { if (await checkWalletPayment(tx)) credited += 1; } catch (e) { console.error('Wallet check failed:', e.message); } }
  return { credited };
}

/* ---------- Customer wallet: withdraw to a bank account (paid automatically through Monnify) ---------- */

// Automatic payouts need Monnify Disbursements and the number of your Monnify disbursement wallet.
const payoutOn = () => monnifyOn() && /^\d{10}$/.test(env('MONNIFY_SOURCE_ACCOUNT'));
const parseInfo = (tx) => { try { return JSON.parse(tx.pay_info || '{}') || {}; } catch (e) { return {}; } };
const saveInfo = (tx, info) => db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id }, { pay_info: JSON.stringify(info) });

let bankCache = { list: [], until: 0 };
async function listBanks() {
  if (!monnifyOn()) throw new UserError('Bank search is not available yet.', 503);
  if (bankCache.list.length && Date.now() < bankCache.until) return { banks: bankCache.list };
  let r = await mn('GET', '/api/v1/banks');
  if (r.error || !Array.isArray(r.data)) r = await mn('GET', '/api/v1/sdk/transactions/banks');
  if (r.error || !Array.isArray(r.data)) throw new UserError('Could not load the bank list. Try again.', 503);
  const seen = new Set();
  const list = r.data.map((b) => ({ name: text(b.name, 80), code: text(String(b.code || ''), 10) }))
    .filter((b) => b.name && /^\d{3,6}$/.test(b.code) && !seen.has(b.code) && seen.add(b.code))
    .sort((a, b) => a.name.localeCompare(b.name));
  bankCache = { list, until: Date.now() + 6 * 3600 * 1000 };
  return { banks: list };
}

// Asks the bank who owns the account. The name always comes from here, never from the browser.
async function lookupAccount(bankCode, accountNumber) {
  const q = '?accountNumber=' + encodeURIComponent(accountNumber) + '&bankCode=' + encodeURIComponent(bankCode);
  let r = await mn('GET', '/api/v2/disbursements/account/validate' + q);
  if (r.error) r = await mn('GET', '/api/v1/disbursements/account/validate' + q); // older accounts
  const name = text(r.data && r.data.accountName, 100);
  if (r.error || !name) throw new UserError('We could not find that account. Check the bank and the account number.');
  return name;
}

async function resolveAccount(req, input) {
  if (input.token) await walletUser(input.token); // signed-in users get a bigger allowance; selling needs no account
  await limit(req, 'resolve', input.token ? 30 : 15, 600);
  const bankCode = text(input.bankCode, 10), accountNumber = text(input.accountNumber, 20);
  if (!/^\d{3,6}$/.test(bankCode)) throw new UserError('Choose your bank.');
  if (!/^\d{10}$/.test(accountNumber)) throw new UserError('The account number must be 10 digits.');
  return { accountName: await lookupAccount(bankCode, accountNumber) };
}

// Turns Monnify's word for a transfer into our status. Only a clear FAILED ever sends the money back.
async function applyPayoutStatus(tx, info, raw) {
  const st = String(raw || '').toUpperCase();
  if (['SUCCESS', 'COMPLETED'].includes(st)) {
    const done = await db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id, status: 'eq.pending' }, { status: 'completed' });
    return done.length === 1 ? 'completed' : 'pending';
  }
  if (['FAILED', 'REVERSED', 'CANCELLED', 'REJECTED', 'EXPIRED'].includes(st)) {
    const done = await db('PATCH', 'wallet_transactions', { id: 'eq.' + tx.id, status: 'eq.pending' }, { status: 'failed' }); // the wallet gets the money back
    return done.length === 1 ? 'failed' : 'pending';
  }
  const note = st === 'PENDING_AUTHORIZATION' ? 'Monnify is waiting for an OTP. Turn off two-factor for transfers, or authorize this transfer in Monnify.' : '';
  if (info.mnStatus !== st || (info.error || '') !== note) { info.mnStatus = st; info.error = note; await saveInfo(tx, info); }
  return 'pending';
}

// Asks Monnify what happened to a transfer we already sent. Safe to run many times.
async function checkWithdrawal(tx) {
  if (!monnifyOn() || tx.status !== 'pending') return tx.status;
  const info = parseInfo(tx);
  if (!info.payRef) return 'pending';
  const r = await mn('GET', '/api/v2/disbursements/single/summary?reference=' + encodeURIComponent(info.payRef));
  if (r.error || !r.data.status) return 'pending';
  return applyPayoutStatus(tx, info, r.data.status);
}

// Sends the money. The attempt is written down BEFORE asking Monnify, so the same withdrawal is never sent twice.
async function sendPayout(tx) {
  if (tx.status !== 'pending') return tx.status;
  const info = parseInfo(tx);
  if (info.payRef) return checkWithdrawal(tx);
  if (!payoutOn()) return 'pending';
  const attempts = Number(info.attempts) || 0;
  const payRef = attempts ? tx.reference + '-' + attempts : tx.reference;
  info.payRef = payRef; info.attempts = attempts + 1; info.error = '';
  await saveInfo(tx, info);
  const r = await mn('POST', '/api/v2/disbursements/single', {
    amount: Number(info.payout), reference: payRef, narration: 'StarCash withdrawal',
    destinationBankCode: info.bankCode, destinationAccountNumber: info.accountNumber, destinationAccountName: info.accountName,
    currency: 'NGN', sourceAccountNumber: env('MONNIFY_SOURCE_ACCOUNT'), async: false,
  });
  if (!r.error) return applyPayoutStatus(tx, info, r.data.status);
  // Refused, or we could not tell. Ask Monnify if it knows this transfer before deciding anything.
  const known = await mn('GET', '/api/v2/disbursements/single/summary?reference=' + encodeURIComponent(payRef));
  if (!known.error && known.data.status) return applyPayoutStatus(tx, info, known.data.status);
  if (r.http >= 400 && r.http < 500 && known.http >= 400 && known.http < 500) {
    info.payRef = ''; info.error = r.error; await saveInfo(tx, info); // clearly refused: nothing was sent
  } else {
    info.error = 'Waiting to confirm with Monnify.'; await saveInfo(tx, info); // unclear: keep the attempt, the scheduler checks it
  }
  return 'pending';
}

async function withdrawWallet(req, input) {
  const user = await walletUser(input.token);
  await limit(req, 'withdraw', 5, 600);
  const amount = Number(input.amount);
  if (!Number.isInteger(amount) || amount < MIN_WITHDRAW || amount > MAX_WITHDRAW) throw new UserError('Enter an amount from ₦' + MIN_WITHDRAW.toLocaleString('en-NG') + ' to ₦' + MAX_WITHDRAW.toLocaleString('en-NG') + '.');
  const bankCode = text(input.bankCode, 10), accountNumber = text(input.accountNumber, 20);
  if (!/^\d{3,6}$/.test(bankCode)) throw new UserError('Choose your bank from the list.');
  if (!/^\d{10}$/.test(accountNumber)) throw new UserError('The account number must be 10 digits.');
  const bank = (await listBanks()).banks.find((b) => b.code === bankCode);
  if (!bank) throw new UserError('Choose your bank from the list.');
  const accountName = await lookupAccount(bankCode, accountNumber);
  const fee = withdrawFee(amount);
  const payout = amount - fee; // the whole amount leaves the wallet; the bank gets it minus the charge
  const reference = 'WD-' + random(8);
  const info = { bankName: bank.name, bankCode, accountNumber, accountName, payout, fee };
  const left = await db('POST', 'rpc/request_withdrawal', {}, { p_user: user.id, p_amount: amount * 100, p_reference: reference, p_info: JSON.stringify(info) });
  if (Number(left) < 0) throw new UserError('Your wallet balance is not enough for this withdrawal.');
  const where = bank.name + ' ····' + accountNumber.slice(-4);
  let status = 'pending';
  try {
    const rows = await db('GET', 'wallet_transactions', { reference: 'eq.' + reference, limit: '1' });
    if (rows[0]) status = await sendPayout(rows[0]);
  } catch (e) { console.error('Payout did not start:', e.message); }
  const out = { reference, status, balance: Number(left) / 100 };
  if (status === 'completed') return { ...out, message: naira(payout * 100) + ' has been sent to ' + where + '.' };
  if (status === 'failed') return { ...out, balance: undefined, message: 'The bank transfer did not go through, so your money is back in your wallet. Please try again.' };
  return { ...out, message: payoutOn()
    ? 'Withdrawal on its way: ' + naira(payout * 100) + ' to ' + where + '. It usually arrives within a few minutes.'
    : 'Withdrawal requested: we will pay ' + naira(payout * 100) + ' to ' + where + ' soon.' };
}

async function adminWithdrawals() {
  const pending = await db('GET', 'wallet_transactions', { direction: 'eq.debit', status: 'eq.pending', order: 'id.desc', limit: '100' });
  const latest = await db('GET', 'wallet_transactions', { direction: 'eq.debit', status: 'neq.pending', order: 'id.desc', limit: '20' });
  const ids = [...new Set(pending.concat(latest).map((t) => t.user_id))];
  let names = {};
  if (ids.length) {
    const profiles = await db('GET', 'profiles', { id: 'in.(' + ids.join(',') + ')', select: 'id,name' }).catch(() => []);
    names = Object.fromEntries(profiles.map((p) => [p.id, p.name]));
  }
  const shape = (t) => {
    const info = parseInfo(t);
    const note = info.error || (info.payRef ? 'Monnify: ' + (info.mnStatus || 'sent') : (payoutOn() ? 'Waiting to be sent' : 'Automatic payout is off'));
    return { id: t.id, status: t.status, customer: names[t.user_id] || '', createdAt: t.created_at, bankName: info.bankName, accountNumber: info.accountNumber, accountName: info.accountName,
      amount: info.payout ? naira(Number(info.payout) * 100) : naira(Number(t.amount)), fee: info.fee ? naira(Number(info.fee) * 100) : '', note, auto: !!info.payRef, canSend: !info.payRef && payoutOn() };
  };
  return { withdrawals: pending.concat(latest).map(shape) };
}

async function adminWithdrawAct(input) {
  const id = Number(input.id);
  if (!Number.isInteger(id) || id < 1) throw new UserError('Withdrawal not found.');
  if (input.confirm !== true) return { message: 'Tick the confirmation box first.' };
  if (!['paid', 'reject', 'send', 'check'].includes(input.act)) throw new UserError('Unknown action.');
  const tx = (await db('GET', 'wallet_transactions', { id: 'eq.' + id, direction: 'eq.debit', limit: '1' }))[0];
  if (!tx) throw new UserError('Withdrawal not found.');
  if (tx.status !== 'pending') return { message: 'This withdrawal is already finished.' };
  if (input.act === 'send' || input.act === 'check') {
    if (!payoutOn()) throw new UserError('Automatic payouts are not set up. Add MONNIFY_SOURCE_ACCOUNT in Vercel.');
    const state = input.act === 'send' ? await sendPayout(tx) : await checkWithdrawal(tx);
    if (state === 'completed') return { message: 'Monnify paid it. Marked as paid.' };
    if (state === 'failed') return { message: 'Monnify says it failed. The money went back to the customer wallet.' };
    const fresh = (await db('GET', 'wallet_transactions', { id: 'eq.' + id, limit: '1' }))[0] || tx;
    return { message: 'Still waiting. ' + (parseInfo(fresh).error || 'Monnify has not given a final result yet.') };
  }
  // Paying by hand or rejecting is only allowed when Monnify has no transfer for it, so nobody is paid twice.
  if (parseInfo(tx).payRef) return { message: 'Monnify already has a transfer for this. Use "Check status" and wait for its result.' };
  const next = input.act === 'paid' ? 'completed' : 'failed';
  const rows = await db('PATCH', 'wallet_transactions', { id: 'eq.' + id, direction: 'eq.debit', status: 'eq.pending' }, { status: next });
  if (rows.length !== 1) return { message: 'This withdrawal is already finished.' };
  return { message: next === 'completed' ? 'Marked as paid.' : 'Rejected. The money went back to the customer wallet.' };
}

// Checks every recent order that is waiting for payment. Called by the webhook and by a scheduler.
async function sweepPayments() {
  if (!monnifyOn()) return 0;
  const waiting = await db('GET', 'orders', { status: 'in.(awaiting_payment,payment_reported)', pay_ref: 'neq.', created_at: 'gt.' + (Date.now() - 3 * 3600000), order: 'id.desc', limit: '30' });
  let sent = 0;
  for (const w of waiting) {
    try { if (await checkPayment(w)) sent += 1; } catch (e) { console.error('Payment check failed:', e.message); }
  }
  const wallets = await db('GET', 'wallet_transactions', { status: 'eq.pending', order: 'id.desc', limit: '30' });
  for (const w of wallets) { try { if (await checkWalletPayment(w)) sent += 1; } catch (e) { console.error('Wallet check failed:', e.message); } }
  const payouts = await db('GET', 'wallet_transactions', { direction: 'eq.debit', status: 'eq.pending', reference: 'like.WD-*', order: 'id.asc', limit: '20' });
  for (const w of payouts) {
    try {
      const info = parseInfo(w);
      if (info.payRef) { if ((await checkWithdrawal(w)) !== 'pending') sent += 1; }
      else if (payoutOn() && !info.error && Date.now() - Date.parse(w.created_at) > 60000) { if ((await sendPayout(w)) !== 'pending') sent += 1; } // never started (for example the server stopped)
    } catch (e) { console.error('Withdrawal check failed:', e.message); }
  }
  const pending = await db('GET', 'orders', { status: 'eq.pending', order: 'id.desc', limit: '10' });
  for (const p of pending) await checkStatus(p.id).catch((e) => console.error('Status check failed:', e.message));
  return sent;
}

async function checkPaymentByRef(ref) {
  if (/^WD-[a-f0-9]{16}(-\d+)?$/.test(ref)) {
    const rows = await db('GET', 'wallet_transactions', { reference: 'eq.' + ref.slice(0, 19), limit: '1' });
    return rows[0] ? checkWithdrawal(rows[0]) : '';
  }
  if (/^WF-[a-f0-9]{16}$/.test(ref)) {
    const rows = await db('GET', 'wallet_transactions', { reference: 'eq.' + ref, limit: '1' });
    return rows[0] ? checkWalletPayment(rows[0]) : '';
  }
  if (!/^SC-\d+-[a-f0-9]{8}$/.test(ref)) return '';
  const o = await findOrder('pay_ref', ref);
  return o ? checkPayment(o) : '';
}

/* ---------- Check a Telegram username before paying ---------- */

const decodeHtml = (v) => String(v).replace(/<[^>]*>/g, '').replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

// The name shown on Telegram's public page for a username. Best effort: returns an empty name if it cannot be read.
async function telegramName(username) {
  try {
    const res = await fetch('https://t.me/' + encodeURIComponent(username), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StarCash)', Accept: 'text/html' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { checked: false, name: '' };
    const html = (await res.text()).slice(0, 300000);
    let name = '';
    const t = html.match(/<div class="tgme_page_title"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/i);
    if (t) name = decodeHtml(t[1]);
    if (!name) {
      const m = html.match(/<meta property="og:title" content="([^"]*)"/i);
      if (m && !/^Telegram: (Contact|Launch)/i.test(m[1])) name = decodeHtml(m[1]);
    }
    if (/^Telegram(: (Contact|Launch).*)?$/i.test(name) || name.replace(/^@/, '').toLowerCase() === username.toLowerCase()) name = ''; // Telegram's page for a username that does not exist
    const extra = (html.match(/class="tgme_page_extra">([^<]*)</i) || [])[1] || '';
    return { checked: true, name: text(name, 80), group: /subscribers|members/i.test(extra) };
  } catch (e) {
    return { checked: false, name: '' };
  }
}

// STAR RIGHT's price answer may name the account owner. We do not know the field name, so likely ones are tried.
function pickRecipientName(d, username) {
  const clean = (v) => (typeof v === 'string' ? text(v, 80).trim() : '');
  const same = (v) => v.replace(/^@/, '').toLowerCase() === username.slice(1).toLowerCase();
  for (const k of ['recipient_name', 'display_name', 'full_name', 'telegram_name', 'user_name', 'account_name']) {
    const v = clean(d[k]); if (v && !same(v)) return v;
  }
  for (const o of [d.recipient, d.user, d.account, d.telegram, d.target, d.customer]) {
    if (!o || typeof o !== 'object') continue;
    for (const k of ['name', 'full_name', 'display_name']) { const v = clean(o[k]); if (v && !same(v)) return v; }
    const both = [clean(o.first_name), clean(o.last_name)].filter(Boolean).join(' ');
    if (both && !same(both)) return both;
  }
  const r = clean(d.recipient);
  return r && !same(r) ? r : '';
}

async function verifyUser(req, input) {
  await limit(req, 'verify_user', 20, 600);
  const username = cleanUsername(input.username);
  const notFound = { verified: false, username, message: 'We could not find that Telegram username. Check the spelling and try again.' };
  // Telegram's own page is the real source of the name, and asking it does not use up STAR RIGHT's request allowance.
  const t = await telegramName(username.slice(1));
  if (t.checked && !t.name) return notFound;
  if (t.group) return { verified: false, username, message: username + ' is a channel or group. Enter a personal username.' };
  let name = t.name;
  if (!t.checked) { // Telegram could not be read right now: ask STAR RIGHT instead
    const r = await sr('POST', '/stars/quote.php', { username, stars: 50 }, undefined, 15);
    if (!r.error) name = pickRecipientName(r.data, username);
    else if (r.http >= 400 && r.http < 500 && r.http !== 429 && !/wallet|balance|fund|insufficient|rate|too many|limit/i.test(r.error)) return notFound;
    // any other problem (busy, down, low wallet): do not turn a customer away because of it
  }
  return { verified: true, username, name };
}

async function createSell(shop, input) {
  const username = cleanUsername(input.username);
  const stars = Number(input.stars);
  if (!Number.isInteger(stars) || stars < 50 || stars > 1000000) throw new UserError('Enter between 50 and 1,000,000 Stars.');
  let bank = text(input.bankName, 60);
  const number = text(input.accountNumber, 20);
  let name = text(input.accountName, 100);
  const bankCode = text(input.bankCode, 10);
  if (bankCode) { // normal way: the bank comes from our list and the name from the bank, never from the browser
    if (!/^\d{10}$/.test(number)) throw new UserError('The account number must be 10 digits.');
    const known = (await listBanks()).banks.find((b) => b.code === bankCode);
    if (!known) throw new UserError('Choose your bank from the list.');
    bank = known.name;
    name = await lookupAccount(bankCode, number);
  }
  if (!bank || !/^\d{10}$/.test(number) || !name) throw new UserError('Enter your bank name, 10-digit account number and account name.');
  const fail = 'We cannot take this sell order right now. Please contact support.';

  const q = await sr('POST', '/stars/sell/quote.php', { stars });
  const { currency, min_payout: min } = q.data;
  const valid = !q.error && currency === 'NGN' && isNumber(min);
  const amount = valid ? priceFor(shop.pricing.sell, 'sell', kobo(min), stars) : 0;
  if (!valid || amount <= 0 || amount > kobo(min)) {
    console.error('Sell quote refused:', q.error || 'check currency, min_payout and your sell price');
    throw new UserError(fail);
  }
  const key = 'shop-sell-' + random(12);
  const o = await insertOrder({ type: 'sell', status: 'creating', username, stars, amount, bank_name: bank, account_number: number, account_name: name, idem_key: key, api_cost: kobo(min) });
  const body = { stars, currency, min_payout: String(min) };
  let r = await sr('POST', '/stars/sell/orders.php', body, key, 30);
  if (r.http === 0 || r.http === 503) r = await sr('POST', '/stars/sell/orders.php', body, key, 30); // same key: safe retry
  const apiId = orderIdOf(r.data);
  if (r.error || !apiId) {
    await updateOrder(o.id, { status: 'failed', note: r.error || 'No order number returned.' });
    throw new UserError(fail);
  }
  // The screenshots do not name the destination field, so several likely names are tried.
  const dest = {};
  for (const f of ['destination', 'telegram_destination', 'destination_username', 'destination_url', 'destination_link', 'destination_id']) {
    if (r.data[f]) dest[f] = r.data[f];
  }
  const found = Object.keys(dest).length > 0;
  await updateOrder(o.id, {
    status: 'awaiting_stars', api_order_id: apiId, destination: found ? JSON.stringify(dest) : '',
    note: found ? '' : 'No destination found. Response: ' + JSON.stringify(r.data),
  });
  return o;
}

async function verifySell(o, input) {
  const username = cleanUsername(input.username);
  const transaction = text(input.transactionId, 300);
  if (!transaction) throw new UserError('Enter the transaction ID.');
  const stuck = o.status === 'verifying' && Date.now() - Number(o.updated_at) > 200000;
  if (o.type !== 'sell' || !o.api_order_id || (!['awaiting_stars', 'failed'].includes(o.status) && !stuck)) return 'This order cannot be verified now.';
  if (!(await updateOrder(o.id, { status: 'verifying' }, { status: o.status, updated_at: o.updated_at }))) return 'Verification is already running.';

  const r = await sr('POST', '/stars/sell/verify.php', {
    order_id: /^\d+$/.test(o.api_order_id) ? Number(o.api_order_id) : o.api_order_id,
    telegram_username: username,
    transaction_id: transaction,
  }, '', 150);
  const s = statusOf(r.data);
  const done = 'Verified. Your payment will be sent to your bank account.';
  if (r.http === 200 && s === 'completed') {
    await updateOrder(o.id, { status: 'to_pay', username, note: '' }, { status: 'verifying' });
    return done;
  }
  const next = r.http === 422 || s === 'failed' ? 'failed' : 'awaiting_stars';
  await updateOrder(o.id, { status: next, note: r.error }, { status: 'verifying' });
  await checkStatus(o.id); // in case it finished although the answer was lost
  const now = await findOrder('id', o.id);
  return now.status === 'to_pay' ? done : 'Not verified yet. Check the details and try again, or contact support.';
}

// What a customer is allowed to see.
function publicView(o, shop) {
  const view = { id: o.id, type: o.type, status: o.status, username: o.username, stars: o.stars, months: o.months, amount: naira(Number(o.amount)) };
  if (o.type !== 'sell' && o.status === 'awaiting_payment') {
    const info = o.pay_info ? JSON.parse(o.pay_info) : null;
    if (info && info.expiresAt > Date.now()) view.payTo = { ...info, auto: true };
    else if (info) view.expired = true;
    else view.payTo = { bankName: shop.bankName, accountNumber: shop.accountNumber, accountName: shop.accountName };
  }
  if (o.type === 'sell' && o.api_order_id && ['awaiting_stars', 'failed', 'verifying'].includes(o.status)) {
    view.canVerify = true;
    view.destination = o.destination ? JSON.parse(o.destination) : null;
  }
  return view;
}

/* ---------- Admin ---------- */

function sameText(a, b) {
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

const sign = (expires) => crypto.createHmac('sha256', env('ADMIN_PASSWORD') + '|' + env('SUPABASE_SECRET_KEY')).update(String(expires)).digest('hex');

function requireAdmin(req) {
  const match = /(?:^|;\s*)sc_admin=(\d+)\.([a-f0-9]{64})/.exec(req.headers.cookie || '');
  if (env('ADMIN_PASSWORD').length < 10 || !match || Number(match[1]) < Date.now() || !sameText(match[2], sign(match[1]))) {
    throw new UserError('Please sign in.', 401);
  }
}

function setCookie(res, value, seconds) {
  res.setHeader('Set-Cookie', `sc_admin=${value}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=${seconds}`);
}

async function adminAction(input) {
  const id = Number(input.id);
  if (!Number.isInteger(id) || id < 1) throw new UserError('Order not found.');
  const confirmed = input.confirm === true;
  if (input.act === 'check') return checkStatus(id);
  if (!confirmed) return 'Tick the confirmation box first.';
  if (input.act === 'send') return sendBuy(id);
  if (input.act === 'reset') return resetBuy(id);
  if (input.act === 'paid') {
    return (await updateOrder(id, { status: 'paid' }, { status: 'to_pay' })) ? 'Marked as paid.' : 'Only verified sales can be marked paid.';
  }
  if (input.act === 'cancel') {
    const o = await findOrder('id', id);
    const ok = o && ['awaiting_payment', 'payment_reported'].includes(o.status) && !o.api_payload
      && (await updateOrder(id, { status: 'cancelled' }, { status: o.status, updated_at: o.updated_at }));
    return ok ? 'Cancelled.' : 'Only unsent orders can be cancelled.';
  }
  throw new UserError('Unknown action.');
}

/* ---------- Requests ---------- */

async function handle(req, res, input) {
  const action = input.action;
  if (!env('SUPABASE_URL') || !env('SUPABASE_SECRET_KEY')) throw new UserError('Setup needed: the database settings are missing in Vercel.', 503);
  if (action === 'config') return publicConfig();

  if (action === 'fund') return fundWallet(req, input);
  if (action === 'wallet_refresh') return walletRefresh(input);
  if (action === 'wallet_cancel') return cancelDeposit(req, input);
  if (action === 'withdraw') return withdrawWallet(req, input);
  if (action === 'banks') return listBanks();
  if (action === 'resolve') return resolveAccount(req, input);
  if (action === 'verify_user') return verifyUser(req, input);

  if (action === 'create') {
    const shop = await loadShop();
    if (!ready(shop)) throw new UserError('The shop is not open yet.', 503);
    await limit(req, 'order', 5, 600);
    let order;
    if (input.kind === 'sell') order = await createSell(shop, input);
    else if (input.kind === 'stars' || input.kind === 'premium') { order = await createBuy(shop, input.kind, input); await attachPayment(order); }
    else throw new UserError('Unknown order type.');
    return { token: order.token };
  }

  if (['order', 'paid', 'refresh', 'verify'].includes(action)) {
    const token = text(input.token, 40);
    const o = /^[a-f0-9]{32}$/.test(token) ? await findOrder('token', token) : null;
    if (!o) throw new UserError('Order not found.', 404);
    let message = '';
    if (o.pay_ref && ['order', 'refresh', 'paid'].includes(action)) await checkPayment(o).catch((e) => console.error('Payment check failed:', e.message));
    if (action === 'order' && o.type !== 'sell' && o.status === 'pending' && o.api_order_id) {
      await checkStatus(o.id).catch((e) => console.error('Status check failed:', e.message));
    }
    if (action !== 'order') {
      await limit(req, 'order_action', 10, 60);
      if (action === 'paid' && o.type !== 'sell' && o.pay_ref) {
        message = 'We are checking for your payment. This page updates by itself.';
      } else if (action === 'paid' && o.type !== 'sell') {
        await updateOrder(o.id, { status: 'payment_reported' }, { status: 'awaiting_payment' });
        message = 'Thank you. We will confirm your payment, then send your order.';
      } else if (action === 'refresh') {
        if (['pending', 'review', 'awaiting_stars', 'verifying', 'failed'].includes(o.status) && o.api_order_id) await checkStatus(o.id);
      } else if (action === 'verify') {
        message = await verifySell(o, input);
      }
    }
    return { message, order: publicView(await findOrder('id', o.id), await loadShop()) };
  }

  if (action === 'login') {
    if (env('ADMIN_PASSWORD').length < 10) throw new UserError('Set ADMIN_PASSWORD (at least 10 characters) in Vercel.');
    await limit(req, 'login', 5, 900);
    if (!sameText(text(input.password, 200), env('ADMIN_PASSWORD'))) throw new UserError('Wrong password.', 401);
    const expires = Date.now() + 12 * 3600 * 1000;
    setCookie(res, expires + '.' + sign(expires), 12 * 3600);
    return { message: 'Signed in.' };
  }
  if (action === 'logout') {
    setCookie(res, '', 0);
    return { message: 'Signed out.' };
  }
  if (action === 'admin_overview') {
    requireAdmin(req);
    const since = Date.now() - 30 * 86400000;
    const [orders, wallet, profiles] = await Promise.all([
      db('GET', 'orders', { select: 'id,type,status,amount,api_cost,created_at', order: 'id.desc', limit: '1000' }).catch(() => []),
      db('GET', 'wallet_transactions', { select: 'id,user_id,direction,amount,title,status,created_at,reference', order: 'id.desc', limit: '1000' }).catch(() => []),
      db('GET', 'profiles', { select: 'id,name,email,created_at', order: 'created_at.desc', limit: '1000' }).catch(() => [])
    ]);
    const completedOrders = orders.filter(o => ['completed','sent','paid','to_pay'].includes(o.status));
    const profit = orders.reduce((sum,o) => sum + (Number(o.api_cost) ? (o.type === 'sell' ? Number(o.api_cost)-Number(o.amount) : Number(o.amount)-Number(o.api_cost)) : 0), 0);
    const completedDeposits = wallet.filter(t => t.direction === 'credit' && t.status === 'completed');
    const completedWithdrawals = wallet.filter(t => t.direction === 'debit' && t.status === 'completed');
    const sum = rows => rows.reduce((n,t) => n + Number(t.amount || 0), 0);
    return { stats: { customers: profiles.length, orders: orders.length, completedOrders: completedOrders.length, profitKobo: profit,
      depositsKobo: sum(completedDeposits), withdrawalsKobo: sum(completedWithdrawals), pendingWithdrawals: wallet.filter(t=>t.direction==='debit'&&t.status==='pending').length,
      pendingOrders: orders.filter(o=>['awaiting_payment','payment_reported','review','sending','to_pay'].includes(o.status)).length,
      recentOrders: orders.filter(o=>Number(o.created_at)>=since).length }, recent: wallet.slice(0,12).map(t=>({id:t.id,userId:t.user_id,direction:t.direction,amount:naira(Number(t.amount)),title:t.title,status:t.status,createdAt:t.created_at,reference:t.reference})) };
  }
  if (action === 'admin_customers') {
    requireAdmin(req);
    const [profiles, txs] = await Promise.all([
      db('GET','profiles',{select:'id,name,email,created_at',order:'created_at.desc',limit:'500'}).catch(()=>[]),
      db('GET','wallet_transactions',{select:'user_id,direction,amount,status',order:'id.desc',limit:'2000'}).catch(()=>[])
    ]);
    const sums = {};
    for (const t of txs) { const x=sums[t.user_id] ||= {deposits:0,withdrawals:0,transactions:0}; x.transactions++; if(t.status==='completed'&&t.direction==='credit')x.deposits+=Number(t.amount||0); if(t.status==='completed'&&t.direction==='debit')x.withdrawals+=Number(t.amount||0); }
    return { customers: profiles.map(p=>({id:p.id,name:p.name||'Customer',email:p.email||'',createdAt:p.created_at||'',...(sums[p.id]||{deposits:0,withdrawals:0,transactions:0})})) };
  }
  if (action === 'admin_transactions') {
    requireAdmin(req);
    const rows = await db('GET','wallet_transactions',{select:'id,user_id,direction,amount,title,status,created_at,reference,pay_info',order:'id.desc',limit:'300'}).catch(()=>[]);
    return { transactions: rows.map(t=>({id:t.id,userId:t.user_id,direction:t.direction,amount:naira(Number(t.amount)),title:t.title||'',status:t.status,createdAt:t.created_at,reference:t.reference||''})) };
  }
  if (action === 'admin_withdrawals') { requireAdmin(req); return adminWithdrawals(); }
  if (action === 'admin_withdraw_act') { requireAdmin(req); return adminWithdrawAct(input); }
  if (action === 'admin_list') {
    requireAdmin(req);
    if (monnifyOn()) {
      const waiting = await db('GET', 'orders', { status: 'in.(awaiting_payment,payment_reported)', pay_ref: 'neq.', created_at: 'gt.' + (Date.now() - 3 * 3600000), order: 'id.desc', limit: '5' });
      for (const w of waiting) await checkPayment(w).catch((e) => console.error('Payment check failed:', e.message));
    }
    const attention = await db('GET', 'orders', { status: 'in.(payment_reported,to_pay,review,rejected,pending,sending)', order: 'id.desc', limit: '100' });
    const latest = await db('GET', 'orders', { order: 'id.desc', limit: '100' });
    const seen = new Set(attention.map((o) => o.id));
    return { orders: attention.concat(latest.filter((o) => !seen.has(o.id))).map(({ token, idem_key, api_payload, ...o }) => ({
      ...o,
      amount: naira(Number(o.amount)),
      profit: Number(o.api_cost) ? naira(o.type === 'sell' ? o.api_cost - o.amount : o.amount - o.api_cost) : '',
    })) };
  }
  if (action === 'admin_settings') {
    requireAdmin(req);
    return { settings: await loadShop(), costs: await readRow('costs') };
  }
  if (action === 'admin_save') {
    requireAdmin(req);
    const saved = await saveSettings(input.settings || {});
    return { settings: saved, costs: await readRow('costs'), message: 'Saved.' };
  }
  if (action === 'admin_prices') {
    requireAdmin(req);
    await limit(req, 'prices', 6, 60);
    const { costs, errors } = await fetchCosts(await loadShop());
    return { costs, errors };
  }
  if (action === 'admin_test') {
    requireAdmin(req);
    return { result: await sr('POST', '/stars/quote.php', { username: cleanUsername(input.username), stars: 50 }) };
  }
  if (action === 'admin_act') {
    requireAdmin(req);
    return { message: await adminAction(input) };
  }
  throw new UserError('Unknown request.', 404);
}

async function shop(req, res) {
  const send = (code, body) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  try {
    // JSON-only POST stops other websites from submitting forms here.
    if (req.method !== 'POST' || !String(req.headers['content-type'] || '').startsWith('application/json')) {
      return send(405, { error: 'Not allowed.' });
    }
    const input = req.body && typeof req.body === 'object' ? req.body : {};
    send(200, await handle(req, res, input));
  } catch (e) {
    if (e instanceof UserError) return send(e.code, { error: e.message });
    console.error(e);
    send(500, { error: 'Something went wrong. Please try again or contact support.' });
  }
}

module.exports = shop;
module.exports.checkPaymentByRef = checkPaymentByRef;
module.exports.monnifyOn = monnifyOn;
module.exports.sweepPayments = sweepPayments;
