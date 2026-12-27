// Shared by all pages. Text is added with textContent, never as HTML.
async function api(action, data) {
  const res = await fetch('/api/shop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, action })
  });
  let json;
  try { json = await res.json(); } catch (e) { throw new Error('The server did not answer correctly. Try again.'); }
  if (!res.ok) {
    // Messages from the server quote Naira. Show those amounts in the currency the person is using.
    let msg = json.error || 'Request failed.';
    try { if (typeof SMC !== 'undefined' && SMC.shown() !== 'NGN') msg = msg.replace(/\u20A6\s?(\d[\d,]*(?:\.\d+)?)/g, (m, n) => SMC.fmt(Number(n.replace(/,/g, '')), { round: true })); } catch (e) { /* keep the original text */ }
    const err = new Error(msg); err.code = res.status; throw err;
  }
  return json;
}
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props || {});
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
const money = (n) => '₦' + Number(n).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function say(message, isError) {
  // The server words its messages in Naira: show those amounts in the currency the person has chosen.
  if (typeof SMC !== "undefined") message = String(message).replace(/\u20A6\s?(\d[\d,]*(\.\d+)?)/g, (m, n) => SMC.fmt(parseFloat(n.replace(/,/g, '')), { round: false }));
  const box = document.getElementById('message');
  box.textContent = message || '';
  box.className = isError ? 'alert' : 'notice';
  box.hidden = !message;
  if (message) box.scrollIntoView({ block: 'center' });
}
// Disables a button while its request runs, so it cannot be pressed twice.
async function busy(button, work) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Please wait...';
  try { await work(); } catch (e) { say(e.message, true); }
  button.disabled = false;
  button.textContent = label;
}
async function shopConfig() {
  const c = await api('config');
  document.querySelectorAll('[data-site]').forEach((n) => { n.textContent = c.siteName; });
  const support = String(c.supportTelegram || '').replace(/^@/, '') || 'razaphiel';
  const link = document.getElementById('support');
  if (support && link) { link.href = 'https://t.me/' + encodeURIComponent(support); link.hidden = false; }
  return c;
}

// ---------- Display currency ----------
// Money is always held and charged in Naira (NGN). This only changes how prices and balances are SHOWN.
// Anything shown through SMC.set(...) or SMC.fmt(...) follows the customer's chosen currency everywhere, and
// SMC.onChange(fn) lets a screen repaint itself the moment the currency or the exchange rates change.
const SMC = (() => {
  const symbols = { NGN: '₦', KES: 'KSh', EGP: 'E£', GHS: 'GH₵', TZS: 'TSh', XAF: 'FCFA', XOF: 'CFA', ZAR: 'R', USD: '$', INR: '₹', BRL: 'R$', IDR: 'Rp', VND: '₫', PKR: '₨', PHP: '₱', MYR: 'RM', TRY: '₺', AED: 'د.إ', SAR: '﷼', ARS: '$', THB: '฿' };
  const noDecimals = { TZS: 1, XAF: 1, XOF: 1, VND: 1, IDR: 1 }, spaced = { KES: 1, TZS: 1, XAF: 1, XOF: 1 };
  const RATES_KEY = 'sc_ngn_exchange_rates_v2', CHOICE_KEY = 'sc_display_currency';
  let code = 'NGN', rates = { NGN: 1 }, asOf = 0, savedAt = 0;
  const subs = [];
  try { code = localStorage.getItem(CHOICE_KEY) || 'NGN'; } catch (_) {}
  if (!symbols[code]) code = 'NGN';
  try {
    const c = JSON.parse(localStorage.getItem(RATES_KEY) || 'null');
    if (c && c.rates && c.rates.USD > 0 && c.updatedAt) { rates = Object.assign({ NGN: 1 }, c.rates); asOf = c.updatedAt; savedAt = c.savedAt || 0; }
  } catch (_) {}
  // The choice is remembered, but a currency is only SHOWN once we hold a real rate for it, so a foreign symbol
  // never sits in front of a Naira number.
  const shown = () => (code === 'NGN' || Number(rates[code]) > 0 ? code : 'NGN');
  const conv = (n) => Number(n || 0) * (shown() === 'NGN' ? 1 : Number(rates[code]));
  const fmt = (n, o) => {
    const c = shown(), d = noDecimals[c] || (o && o.round) ? 0 : 2;
    return symbols[c] + (spaced[c] ? '\u00A0' : '') + conv(n).toLocaleString('en-NG', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  // Shows an amount (in Naira) in the chosen currency, remembers the Naira value on the element, and, when the
  // chosen currency is not Naira, adds one small line under a price box saying what is really charged in Naira.
  function set(el, ngn, o) {
    if (!el) return;
    el.dataset.ngn = String(ngn);
    el.textContent = fmt(ngn, o);
    const box = el.closest('.total');
    if (!box) return;
    const stale = box.nextElementSibling; if (stale && stale.classList.contains('cur-note')) stale.hidden = true;
    return;
    let note = box.nextElementSibling;
    if (!note || !note.classList.contains('cur-note')) {
      note = document.createElement('small'); note.className = 'cur-note';
      note.style.cssText = 'display:block;margin:-4px 2px 10px;font-size:12px;opacity:.75';
      box.insertAdjacentElement('afterend', note);
    }
    const sell = el.id === 'sell-total';
    note.hidden = shown() === 'NGN';
    note.textContent = shown() === 'NGN' ? '' : (sell ? 'You are paid in Naira: ' : 'Price in Naira: ') + money(ngn) + (sell ? '' : ' · you pay in ' + shown());
  }
  const tell = () => subs.slice().forEach((f) => { try { f(); } catch (_) {} });
  return {
    symbols, fmt, set, conv,
    get code() { return code; },
    shown,
    // The currency a person pays and deposits in (their country's), as a formatter, a rate and Naira converters.
    fmtPay: (n) => { const c = Object.prototype.hasOwnProperty.call(symbols, shown()) ? shown() : 'NGN', r = c === 'NGN' ? 1 : Number(rates[c]), d = noDecimals[c] ? 0 : 2; return symbols[c] + (spaced[c] ? '\u00A0' : '') + (Number(n || 0) * r).toLocaleString('en-NG', { minimumFractionDigits: d, maximumFractionDigits: d }); },
    payRate: () => { const c = Object.prototype.hasOwnProperty.call(symbols, shown()) ? shown() : 'NGN'; return c === 'NGN' ? 1 : Number(rates[c]) || 1; },
    hasRate: (c) => c === 'NGN' || Number(rates[c]) > 0,
    rateOf: (c) => (c === 'NGN' ? 1 : Number(rates[c]) || 0),
    payCode: () => (Object.prototype.hasOwnProperty.call(symbols, shown()) ? shown() : 'NGN'),
    asOf: () => asOf, savedAt: () => savedAt,
    onChange: (f) => { subs.push(f); },
    setCode(c) { if (!symbols[c]) return; code = c; try { localStorage.setItem(CHOICE_KEY, c); } catch (_) {} tell(); },
    setRates(r, when) {
      rates = Object.assign({ NGN: 1 }, r); asOf = when || Date.now(); savedAt = Date.now();
      try { localStorage.setItem(RATES_KEY, JSON.stringify({ rates, updatedAt: asOf, savedAt })); } catch (_) {}
      tell();
    }
  };
})();
