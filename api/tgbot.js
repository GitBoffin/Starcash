// Telegram bot endpoint: your "I have paid" button presses arrive here.
// Telegram sends a secret with every call; anything without it is refused.
const shop = require('./shop.js');

async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let raw = '';
  if (typeof req.body === 'string') raw = req.body;
  else if (Buffer.isBuffer(req.body)) raw = req.body.toString('utf8');
  else { const chunks = []; for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)); raw = Buffer.concat(chunks).toString('utf8'); }
  try { return JSON.parse(raw); } catch (e) { return {}; }
}

module.exports = async function tgbot(req, res) {
  const reply = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  try {
    if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
    if (!shop.telegramSecretOk(req.headers['x-telegram-bot-api-secret-token'])) return reply(401, { error: 'Not allowed.' });
    await shop.telegramUpdate(await readJson(req), req);
    return reply(200, { ok: true });
  } catch (e) {
    console.error('Telegram bot error:', e.message);
    return reply(200, { ok: true }); // answer 200 so Telegram does not keep retrying the same press
  }
};
