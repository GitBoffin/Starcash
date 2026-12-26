// Download app button + live prices
(function () {
  var deferred = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; });
  function msg(t) {
    var d = document.createElement('div');
    d.setAttribute('style', 'position:fixed;left:12px;right:12px;bottom:16px;max-width:420px;margin:auto;background:#0E1628;color:#fff;padding:16px;border-radius:16px;z-index:50;font:15px/1.5 system-ui;box-shadow:0 20px 50px rgba(0,0,0,.5)');
    d.innerHTML = t + '<div style="margin-top:10px"><button style="background:#F5B82E;border:0;border-radius:999px;padding:8px 16px;font-weight:700">OK</button></div>';
    d.querySelector('button').onclick = function () { d.remove(); };
    document.body.appendChild(d);
  }
  var btns = document.querySelectorAll('.dl');
  for (var i = 0; i < btns.length; i++) btns[i].addEventListener('click', function () {
    if (deferred) { deferred.prompt(); deferred.userChoice.finally(function () { deferred = null; }); return; }
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    msg(ios ? 'On iPhone: tap the Share button, then <b>Add to Home Screen</b>.' : 'Open your browser menu (the three dots) and tap <b>Install app</b> or <b>Add to Home screen</b>. If you already installed it, open it from your home screen.');
  });
  var hero = document.getElementById('hero-rows');
  if (!hero) return;
  fetch('/api/shop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'config' }) })
    .then(function (r) { return r.json(); }).then(function (c) {
      var fmt = function (n) { return '\u20A6' + Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 }); };
      var packs = (c.starPacks || []).filter(function (p) { return p.price; });
      var pick = [50, 100, 500, 1000].map(function (n) { return packs.filter(function (p) { return p.n === n; })[0]; }).filter(Boolean);
      hero.innerHTML = pick.length ? pick.map(function (p) { return '<div class="rw"><span>' + p.n.toLocaleString() + ' Stars</span><span>' + fmt(p.price) + '</span></div>'; }).join('') : '<p class="meta">Open the app for current prices.</p>';
      var ts = document.getElementById('tb-stars');
      if (ts) ts.innerHTML = packs.map(function (p) { return '<tr><td>' + p.n.toLocaleString() + ' Stars</td><td>' + fmt(p.price) + '</td></tr>'; }).join('') || '<tr><td>Open the app for current prices.</td></tr>';
      var tp = document.getElementById('tb-prem'), pr = c.prices || {};
      if (tp) tp.innerHTML = [['p3', '3 months'], ['p6', '6 months'], ['p12', '12 months']].filter(function (x) { return pr[x[0]]; }).map(function (x) { return '<tr><td>' + x[1] + '</td><td>' + fmt(pr[x[0]]) + '</td></tr>'; }).join('') || '<tr><td>Open the app for current prices.</td></tr>';
    }).catch(function () { hero.innerHTML = '<p class="meta">Open the app for current prices.</p>'; });
})();
