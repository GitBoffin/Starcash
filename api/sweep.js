// Called every minute by a scheduler (for example cron-job.org) so paid orders are sent
// even when nobody has the site open. Protected by the CRON_SECRET password.
const crypto = require('crypto');
const shop = require('./shop.js');

module.exports = async function sweep(req, res) {
  const reply = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  try {
    const secret = process.env.CRON_SECRET || '';
    const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
    if (secret.length < 16 || !crypto.timingSafeEqual(h(req.headers.authorization || ''), h('Bearer ' + secret))) return reply(401, { error: 'Not allowed.' });
    reply(200, { sent: await shop.sweepPayments() });
  } catch (e) {
    console.error('Sweep error:', e.message);
    reply(500, { error: 'Try again.' });
  }
};
