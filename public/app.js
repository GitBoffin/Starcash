// Shared by all pages. Text is added with textContent, never as HTML.
async function api(action, data) {
  const res = await fetch('/api/shop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, action })
  });
  let json;
  try { json = await res.json(); } catch (e) { throw new Error('The server did not answer correctly. Try again.'); }
  if (!res.ok) { const err = new Error(json.error || 'Request failed.'); err.code = res.status; throw err; }
  return json;
}
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props || {});
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
const money = (n) => window.__scDisplayMoney ? window.__scDisplayMoney(n) : '₦' + Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function say(message, isError) {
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
