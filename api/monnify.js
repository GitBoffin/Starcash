// Monnify webhook (instant confirmation). Payments are also found by the scheduler and when the
// customer's order page is open, so this is a speed-up, not the only way. We never trust the
// message itself: we only use it as a hint to ask Monnify directly whether the order is paid.
const crypto = require('crypto');
const shop = require('./shop.js');

async function rawBody(req) {
  if (req.readableEnded) return JSON.stringify(req.body || {}); // already parsed by the platform
  const chunks = [];
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  return Buffer.concat(chunks).toString('utf8');
}

module.exports = async function monnifyWebhook(req, res) {
  const reply = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
  try {
    if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
    const secret = process.env.MONNIFY_SECRET_KEY || '';
    if (!secret) return reply(503, { error: 'Not set up.' });
    const raw = await rawBody(req);
    const given = String(req.headers['monnify-signature'] || '');
    const want = crypto.createHmac('sha512', secret).update(raw).digest('hex');
    const a = Buffer.from(given), b = Buffer.from(want);
    // Vercel may rewrite the message before we see it, which breaks the signature. That is safe here:
    // an unsigned message can only name an order, and we still ask Monnify whether it was paid.
    const signed = a.length === b.length && crypto.timingSafeEqual(a, b);
    const event = JSON.parse(raw);
    if (event.eventType === 'SUCCESSFUL_TRANSACTION' && event.eventData) {
      const d = event.eventData;
      const refs = [d.paymentReference, d.product && d.product.reference].filter((r) => typeof r === 'string' && r.startsWith('SC-'));
      if (refs.length) for (const r of refs.slice(0, 2)) await shop.checkPaymentByRef(r);
      else if (signed) await shop.sweepPayments(); // not sure which order it was: check all recent waiting ones
      else return reply(401, { error: 'Bad signature.' });
    } else if (!signed) return reply(401, { error: 'Bad signature.' });
    reply(200, { ok: true });
  } catch (e) {
    console.error('Webhook error:', e.message);
    reply(500, { error: 'Try again.' });
  }
};
module.exports.config = { api: { bodyParser: false } };
