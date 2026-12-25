// NOWPayments webhook (IPN). NOWPayments signs the message with HMAC SHA512 over the JSON with its keys sorted, using the IPN secret.
const crypto = require('crypto');
const shop = require('./shop.js');

async function rawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body);
  if (req.readableEnded) return Buffer.from(JSON.stringify(req.body || {}));
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

function sorted(v) {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object') return Object.keys(v).sort().reduce((o, k) => { o[k] = sorted(v[k]); return o; }, {});
  return v;
}

function validSignature(body, header, secret) {
  if (!body || typeof header !== 'string' || !secret) return false;
  const expected = crypto.createHmac('sha512', secret).update(JSON.stringify(sorted(body))).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(header.trim().toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async function nowpaymentsWebhook(req, res) {
  const reply = (code, body) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
    const secret = process.env.NOWPAYMENTS_IPN_SECRET || '';
    if (!secret) return reply(503, { error: 'NOWPayments secret is not configured.' });
    const body = JSON.parse((await rawBody(req)).toString('utf8'));
    if (!validSignature(body, req.headers['x-nowpayments-sig'], secret)) return reply(401, { error: 'Invalid signature.' });
    // The payment is asked for again from NOWPayments before any value is given, so a replayed message cannot cause harm.
    const result = await shop.applyNowPayment(body);
    return reply(200, { ok: true, result });
  } catch (e) {
    console.error('NOWPayments webhook error:', e.message);
    return reply(500, { error: 'Try again.' });
  }
};
module.exports.config = { api: { bodyParser: false } };
