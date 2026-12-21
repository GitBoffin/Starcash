// Korapay webhook. Korapay signs only the "data" part of the message with the secret key (HMAC SHA256, hex).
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

function validSignature(data, header, secret) {
  if (!data || typeof header !== 'string' || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(data)).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(header.trim().toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async function korapayWebhook(req, res) {
  const reply = (code, body) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
    const secret = process.env.KORAPAY_SECRET_KEY || '';
    if (!secret) return reply(503, { error: 'Korapay key is not configured.' });
    const event = JSON.parse((await rawBody(req)).toString('utf8'));
    if (!validSignature(event.data, req.headers['x-korapay-signature'], secret)) return reply(401, { error: 'Invalid signature.' });
    // The payment is always checked again with Korapay before any value is given, so a replayed message cannot cause harm.
    if (event.event === 'charge.success' && event.data && typeof event.data.reference === 'string') await shop.checkPaymentByRef(event.data.reference);
    if (/^transfer\./.test(String(event.event || '')) && event.data && typeof event.data.reference === 'string') await shop.applyTransferEvent({ event: event.event, data: event.data });
    return reply(200, { ok: true });
  } catch (e) {
    console.error('Korapay webhook error:', e.message);
    return reply(500, { error: 'Try again.' });
  }
};
module.exports.config = { api: { bodyParser: false } };
