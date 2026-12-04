// Paystack webhook for restricted API keys + webhook signing secrets.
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

function validSignature(raw, header, secret, now = Math.floor(Date.now() / 1000)) {
  if (!Buffer.isBuffer(raw) || typeof header !== 'string' || !secret) return false;
  let timestamp = null;
  const signatures = [];
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === 't') {
      if (timestamp !== null || !/^\d+$/.test(value)) return false;
      timestamp = Number(value);
    } else if (key === 'v1') {
      const j = value.indexOf(':');
      if (j >= 0) signatures.push(value.slice(j + 1));
    }
  }
  if (timestamp === null || !signatures.length || Math.abs(now - timestamp) > 300) return false;
  const expected = crypto.createHmac('sha512', secret).update(String(timestamp) + '.').update(raw).digest();
  return signatures.some((hex) => {
    if (!/^[0-9a-f]{128}$/i.test(hex)) return false;
    const actual = Buffer.from(hex, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(expected, actual);
  });
}

module.exports = async function paystackWebhook(req, res) {
  const reply = (code, body) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
    const secret = process.env.PAYSTACK_WEBHOOK_SECRET || '';
    if (!secret) return reply(503, { error: 'Webhook signing secret is not configured.' });
    const raw = await rawBody(req);
    if (!validSignature(raw, req.headers['paystack-signature'], secret)) return reply(401, { error: 'Invalid signature.' });
    const event = JSON.parse(raw.toString('utf8'));
    // Acknowledge valid events we do not use too, so Paystack does not retry them forever.
    if (event.event === 'charge.success' && event.data && typeof event.data.reference === 'string') {
      if (event.data.authorization && event.data.authorization.channel === 'dedicated_nuban') {
        await shop.creditPaystackDvaDeposit(event.data);
      } else {
        await shop.checkPaymentByRef(event.data.reference);
      }
    } else if (['dedicatedaccount.assign.success', 'dedicatedaccount.assign.failed', 'assigndedicatedaccount.success', 'assigndedicatedaccount.failed', 'customeridentification.failed'].includes(event.event)) {
      await shop.applyDvaAssignmentEvent(event);
    } else if (['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(event.event)) {
      await shop.applyTransferEvent(event);
    }
    return reply(200, { ok: true });
  } catch (e) {
    console.error('Paystack webhook error:', e.message);
    return reply(500, { error: 'Try again.' });
  }
};
module.exports.config = { api: { bodyParser: false } };
