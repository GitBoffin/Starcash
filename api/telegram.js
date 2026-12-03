// Checks that a Telegram username exists and returns the name shown on Telegram.
// Separate from shop.js on purpose: it touches no money, orders or keys.
const seen = new Map(); // simple per-visitor limit (best effort)

function clean(value) {
  const u = String(value || '').trim().slice(0, 40).replace(/^@+/, '');
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u) ? '@' + u : '';
}

module.exports = async function telegram(req, res) {
  const reply = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  try {
    if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x';
    const now = Date.now(), hits = (seen.get(ip) || []).filter((t) => now - t < 300000);
    if (hits.length >= 40) return reply(429, { error: 'Too many checks. Wait a few minutes and try again.' });
    hits.push(now); seen.set(ip, hits);
    if (seen.size > 5000) seen.clear();

    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
    if (!body || typeof body !== 'object') {
      const chunks = []; for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { body = {}; }
    }
    const username = clean(body.username);
    if (!username) return reply(400, { error: 'Enter a correct Telegram username, for example @yourname.' });

    let html = '';
    try {
      const r = await fetch('https://t.me/' + encodeURIComponent(username.slice(1)), { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StarCash)' } });
      if (!r.ok) return reply(200, { verified: true, username, name: '' }); // cannot check right now: the order is still checked later
      html = (await r.text()).slice(0, 200000);
    } catch (e) { return reply(200, { verified: true, username, name: '' }); }

    const og = (html.match(/<meta property="og:title" content="([^"]*)"/i) || [])[1] || '';
    const name = og.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
    const extra = (html.match(/class="tgme_page_extra">([^<]*)</i) || [])[1] || '';
    if (!name || /^Telegram: Contact/i.test(name) || /^Telegram$/i.test(name)) return reply(200, { verified: false, username, message: 'We could not find ' + username + ' on Telegram. Check the spelling.' });
    if (/subscribers|members/i.test(extra)) return reply(200, { verified: false, username, message: username + ' is a channel or group. Enter a personal username.' });
    reply(200, { verified: true, username, name: name.slice(0, 60) });
  } catch (e) {
    console.error('Telegram check error:', e.message);
    reply(200, { verified: true, username: '', name: '' }); // never block a customer because of this check
  }
};
