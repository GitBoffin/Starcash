// Builds the blog pages into public/blog and adds them to the sitemap. Run: node blog/build.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import posts from './posts.js';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'blog');
fs.mkdirSync(out, { recursive: true });
const SITE = 'https://www.sellmystar.online';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const fmt = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const WIDGETS = {
  stars: `<div class="live" id="live"><h2>Live Stars prices</h2><p class="meta">Loading current prices...</p></div><script>(function(){var el=document.getElementById('live');fetch('/api/shop',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'config'})}).then(function(r){return r.json()}).then(function(c){var h='<h2>Live Stars prices</h2><table><tr><th>Stars</th><th>Price (NGN)</th></tr>';(c.starPacks||[]).forEach(function(p){if(p.price)h+='<tr><td>'+p.n.toLocaleString()+'</td><td>&#8358;'+p.price.toLocaleString(undefined,{maximumFractionDigits:2})+'</td></tr>'});h+='</table><p class="meta">Prices change with the market. Open the app to see your own currency before you order.</p>';el.innerHTML=h}).catch(function(){el.innerHTML='<h2>Live Stars prices</h2><p>Open the app to see the current price.</p>'})})();</script>`,
  premium: `<div class="live" id="live"><h2>Live Premium prices</h2><p class="meta">Loading current prices...</p></div><script>(function(){var el=document.getElementById('live');fetch('/api/shop',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'config'})}).then(function(r){return r.json()}).then(function(c){var p=c.prices||{};var h='<h2>Live Premium prices</h2><table><tr><th>Plan</th><th>Price (NGN)</th></tr>';[['p3','3 months'],['p6','6 months'],['p12','12 months']].forEach(function(x){if(p[x[0]])h+='<tr><td>'+x[1]+'</td><td>&#8358;'+Number(p[x[0]]).toLocaleString(undefined,{maximumFractionDigits:2})+'</td></tr>'});h+='</table><p class="meta">Prices change with the market. Open the app to see your own currency before you order.</p>';el.innerHTML=h}).catch(function(){el.innerHTML='<h2>Live Premium prices</h2><p>Open the app to see the current price.</p>'})})();</script>`,
};
const sorted = [...posts].sort((a, b) => b.date.localeCompare(a.date));

const LOGO = '<span class="lg"><img src="/blog/logo.webp" alt="SellMyStar logo" width="52" height="38"></span>';
const NAV = '<a href="/blog#prices">Prices</a><a href="/blog#countries">Countries</a><a href="/blog#guides">Guides</a><a href="/blog#faq">FAQ</a>';
const head = (title, desc, url, extra = '', type = 'article') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}"><meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#070B16">
<link rel="icon" type="image/webp" href="/blog/logo.webp">
<meta property="og:type" content="${type}"><meta property="og:site_name" content="SellMyStar"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/og-sellmystar.jpg">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@SellMyStarNG">
<link rel="alternate" type="application/rss+xml" title="SellMyStar Blog" href="/blog/feed.xml">
<link rel="stylesheet" href="/blog/blog.css">${extra}</head><body>
<header class="bh"><div class="w"><a class="brand" href="/blog">${LOGO}<span class="wm">SellMy<b>Star</b></span></a><nav class="nv">${NAV}</nav><div class="acts"><a class="b2" href="/" >Open app</a><button class="b1 dl" type="button">Download app</button></div></div></header>`;
const foot = `<section class="band"><div class="w"><h2>Get SellMyStar on your phone</h2><p>Buy and sell Telegram Stars in your own currency. Install it like an app, free.</p><div class="row"><button class="b1 dl" type="button">Download app</button><a class="b2 lt" href="/">Open the app</a><a class="b2 lt" href="https://t.me/Sellmystar_bot" rel="noopener">Telegram bot</a></div></div></section>
<footer class="bf"><div class="w"><div class="fg"><div><a class="brand" href="/blog">${LOGO}<span class="wm">SellMy<b>Star</b></span></a><p>Buy and sell Telegram Stars and Premium in Nigeria, Africa and 20 countries. Pay and get paid in your own currency.</p></div>
<div><h3>Services</h3><a href="/buy-telegram-stars-nigeria">Buy Stars</a><a href="/sell-telegram-stars-nigeria">Sell Stars</a><a href="/buy-telegram-premium-nigeria">Telegram Premium</a><a href="/telegram-stars-price-nigeria">Stars price</a></div>
<div><h3>Learn</h3><a href="/blog">Blog</a><a href="/blog/sellmystar-works-in-20-countries">20 countries</a><a href="/blog/how-to-spot-telegram-stars-scams">Scam warning signs</a><a href="/is-sellmystar-legit">Is SellMyStar safe?</a></div>
<div><h3>Company</h3><a href="/about">About</a><a href="/contact">Contact</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="https://x.com/SellMyStarNG" rel="noopener">X (@SellMyStarNG)</a></div></div>
<p class="dis">SellMyStar is an independent service and is not affiliated with Telegram. Telegram and Telegram Stars belong to their respective owners.</p><p class="dis">&copy; 2026 SellMyStar. All rights reserved.</p></div></footer><script src="/blog/blog.js" defer></script></body></html>`;
const org = { '@type': 'Organization', name: 'SellMyStar', url: SITE + '/', logo: { '@type': 'ImageObject', url: SITE + '/icons/icon-512.png' } };

// Article pages
for (const p of sorted) {
  const url = `${SITE}/blog/${p.slug}`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.desc, datePublished: p.date, dateModified: p.date, mainEntityOfPage: url, image: SITE + '/og-sellmystar.jpg', author: org, publisher: org },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'SellMyStar', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE + '/blog' }, { '@type': 'ListItem', position: 3, name: p.title, item: url }] },
  ].concat(p.faq ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f[0], acceptedAnswer: { '@type': 'Answer', text: f[1] } })) }] : []).map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('');
  const more = sorted.filter((x) => x.slug !== p.slug).slice(0, 3).map((x) => `<a class="mini" href="/blog/${x.slug}"><b>${esc(x.title)}</b><span>${x.read} min read</span></a>`).join('');
  fs.writeFileSync(path.join(out, p.slug + '.html'), head(p.title + ' | SellMyStar Blog', p.desc, url, ld) +
`<main class="w art"><p class="crumb"><a href="/blog">Blog</a> / ${esc(p.cat)}</p><h1>${esc(p.title)}</h1><p class="by">By SellMyStar Team · ${fmt(p.date)} · ${p.read} min read</p>
<div class="body">${p.body}${p.widget ? WIDGETS[p.widget] : ''}${p.faq ? '<h2>Frequently asked questions</h2>' + p.faq.map((f) => `<div class="q"><h3>${esc(f[0])}</h3><p>${esc(f[1])}</p></div>`).join('') : ''}</div>
<aside class="cta"><h2>Buy or sell Stars in your currency</h2><p>See your price before you order.</p><p><a class="btn" href="/buy-telegram-stars-nigeria">Buy Stars</a> <a class="btn alt" href="/sell-telegram-stars-nigeria">Sell Stars</a></p></aside>
<section class="more"><h2>Keep reading</h2><div class="grid">${more}</div></section></main>` + foot);
}

// Blog home = landing page
const COUNTRIES = [['🇳🇬','Nigeria','NGN'],['🇬🇭','Ghana','GHS'],['🇰🇪','Kenya','KES'],['🇿🇦','South Africa','ZAR'],['🇹🇿','Tanzania','TZS'],['🇨🇮','Côte d’Ivoire','XOF'],['🇸🇳','Senegal','XOF'],['🇨🇲','Cameroon','XAF'],['🇪🇬','Egypt','EGP'],['🇮🇳','India','INR'],['🇧🇷','Brazil','BRL'],['🇮🇩','Indonesia','IDR'],['🇻🇳','Vietnam','VND'],['🇵🇰','Pakistan','PKR'],['🇵🇭','Philippines','PHP'],['🇲🇾','Malaysia','MYR'],['🇹🇷','Turkey','TRY'],['🇦🇪','UAE','AED'],['🇸🇦','Saudi Arabia','SAR'],['🇦🇷','Argentina','ARS'],['🇹🇭','Thailand','THB']];
const FAQ = [
 ['What is SellMyStar?', 'SellMyStar is an independent marketplace where you can buy and sell Telegram Stars, get Telegram Premium, gift Stars and send Stars in bulk, in your own currency.'],
 ['Which countries does SellMyStar work in?', 'SellMyStar works in 20 countries, including Nigeria, Ghana, Kenya, South Africa, Tanzania, Senegal, Cote d\'Ivoire, Cameroon, Egypt, India, Brazil, Indonesia, Vietnam, Pakistan, the Philippines, Malaysia, Turkey, the United Arab Emirates, Saudi Arabia, Argentina and Thailand.'],
 ['Can I pay with Naira?', 'Yes. Nigerians can pay in Naira by card or bank transfer. Crypto is also accepted: Solana, Gram (TON), Bitcoin, Ethereum and USDT.'],
 ['How do I get paid when I sell Stars?', 'Nigerians receive Naira in their bank account. In other countries, payouts go to your local bank or mobile money where available, or you can be paid in crypto (Solana). The app shows your options before you order.'],
 ['Can I download SellMyStar as an app?', 'Yes. Open sellmystar.online in your phone browser and tap Download app or Install app. It then opens like a normal app from your home screen.'],
 ['Is SellMyStar affiliated with Telegram?', 'No. SellMyStar is an independent service and is not affiliated with Telegram.'],
];
const guideCards = sorted.map((p) => `<article class="gc"><p class="tag">${esc(p.cat)}</p><h3><a href="/blog/${p.slug}">${esc(p.title)}</a></h3><p>${esc(p.desc)}</p><p class="meta">${fmt(p.date)} · ${p.read} min read</p></article>`).join('');
const ldHome = [
 { '@context': 'https://schema.org', '@type': 'Blog', name: 'SellMyStar Blog', url: SITE + '/blog', publisher: org, blogPost: sorted.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE}/blog/${p.slug}`, datePublished: p.date })) },
 { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f[0], acceptedAnswer: { '@type': 'Answer', text: f[1] } })) },
].map((o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`).join('');
const homeHtml = head('SellMyStar: Buy and Sell Telegram Stars in Nigeria and 20 Countries | Prices, Guides, Blog', 'Buy and sell Telegram Stars and Premium in Naira, Cedis, Shillings and your own currency. Pay with card, bank or crypto. Live prices, payouts, guides and safety tips for 20 countries.', SITE + '/blog', ldHome, 'website') +
`<section class="hero"><div class="w hg"><div class="ht"><p class="kick">Telegram Stars marketplace for Africa and beyond</p><h1>Buy and sell Telegram Stars in <em>your own currency</em></h1><p class="lead">Pay in Naira or crypto. Get paid in Naira, Cedis, Shillings or your local currency. Works in 20 countries.</p>
<div class="row"><a class="b1 big" href="/">Open the app</a><button class="b2 lt big dl" type="button">Download app</button></div>
<ul class="chips"><li>20 countries</li><li>Naira and local currency</li><li>Crypto accepted</li><li>Bank and mobile money payouts</li></ul></div>
<div class="hc"><div class="pc" id="live-hero"><p class="pk">Live Star prices</p><div id="hero-rows" class="pr"><p class="meta">Loading...</p></div><a class="b1 wide" href="/buy-telegram-stars-nigeria">Buy Stars</a></div></div></div></section>
<main>
<section class="sec" id="how"><div class="w"><h2>How SellMyStar works</h2><p class="sub">Three simple steps. See your price before you pay.</p>
<div class="g3"><div class="st"><b>1</b><h3>Choose your country</h3><p>Pick your country when you sign up. Prices show in your own currency.</p></div><div class="st"><b>2</b><h3>Buy or sell Stars</h3><p>Enter the amount and a Telegram username, or the Stars you want to sell.</p></div><div class="st"><b>3</b><h3>Pay or get paid</h3><p>Pay by card, bank transfer, wallet or crypto. Sellers are paid to bank, mobile money or crypto.</p></div></div></div></section>
<section class="sec alt" id="prices"><div class="w"><h2>Telegram Stars and Premium price list</h2><p class="sub">Live prices from SellMyStar. They change with the market and exchange rates, so check the app for your own currency.</p>
<div class="g2"><div class="tb"><h3>Telegram Stars (NGN)</h3><table id="tb-stars"><tr><td>Loading...</td></tr></table></div><div class="tb"><h3>Telegram Premium (NGN)</h3><table id="tb-prem"><tr><td>Loading...</td></tr></table></div></div>
<p class="cen"><a class="b1" href="/buy-telegram-stars-nigeria">Buy Stars</a> <a class="b2" href="/buy-telegram-premium-nigeria">Buy Premium</a> <a class="b2" href="/telegram-stars-price-nigeria">Full price page</a></p></div></section>
<section class="sec" id="compare"><div class="w"><h2>What you can do on SellMyStar</h2><p class="sub">One account for buying, selling, gifting and sending Stars.</p>
<div class="tw"><table class="cmp"><tr><th></th><th>Buy Stars</th><th>Sell Stars</th><th>Premium</th><th>Bulk send</th></tr>
<tr><td>What it is</td><td>Get Stars sent to a Telegram username</td><td>Turn your Stars into money</td><td>3, 6 or 12 months for a username</td><td>Send Stars to many usernames</td></tr>
<tr><td>You pay</td><td>Card, bank, wallet or crypto</td><td>Nothing, you send Stars</td><td>Card, bank, wallet or crypto</td><td>Wallet or crypto</td></tr>
<tr><td>You receive</td><td>Stars on Telegram</td><td>Bank, mobile money or Solana</td><td>Premium on Telegram</td><td>Stars for each person</td></tr>
<tr><td>Minimum</td><td>50 Stars</td><td>Shown in the app</td><td>3 months</td><td>Shown in the app</td></tr></table></div></div></section>
<section class="sec alt" id="countries"><div class="w"><h2>Telegram Stars in 20 countries</h2><p class="sub">Choose your country when you sign up and see prices in your currency. In some countries, paying and getting paid is by crypto for now. The app shows what is open for you.</p>
<div class="cg">${COUNTRIES.map((c) => `<div class="cc"><span>${c[0]}</span><b>${c[1]}</b><small>${c[2]}</small></div>`).join('')}</div>
<p class="cen"><a class="b2" href="/blog/sellmystar-works-in-20-countries">Read: SellMyStar in 20 countries</a></p></div></section>
<section class="sec" id="pay"><div class="w"><h2>Payments and payouts</h2><div class="g3">
<div class="st"><h3>Pay in Naira</h3><p>Nigerians pay by card or bank transfer. No dollar card needed.</p></div>
<div class="st"><h3>Pay with crypto</h3><p>Solana, Gram (TON), Bitcoin, Ethereum and USDT.</p></div>
<div class="st"><h3>Get paid locally</h3><p>Naira and Rand to bank. Mobile money or bank in other countries, where available. Or Solana.</p></div></div>
<p class="cen"><a class="b2" href="/blog/pay-with-crypto-buy-telegram-stars">Pay with crypto</a> <a class="b2" href="/blog/get-paid-in-your-local-currency-selling-telegram-stars">How payouts work</a></p></div></section>
<section class="sec alt" id="safety"><div class="w"><h2>Stay safe from Telegram Stars scams</h2><p class="sub">We never ask for your Telegram password, login code or two-step password. Nobody honest does.</p>
<p class="cen"><a class="b1" href="/blog/how-to-spot-telegram-stars-scams">7 warning signs of a scam</a> <a class="b2" href="/is-sellmystar-legit">Is SellMyStar safe?</a></p></div></section>
<section class="sec" id="guides"><div class="w"><h2>Guides and articles</h2><p class="sub">Everything about buying, selling and staying safe with Telegram Stars.</p><div class="gg">${guideCards}</div></div></section>
<section class="sec alt" id="faq"><div class="w nar"><h2>Frequently asked questions</h2>${FAQ.map((f) => `<details><summary>${esc(f[0])}</summary><p>${esc(f[1])}</p></details>`).join('')}</div></section>
</main>` + foot;
fs.writeFileSync(path.join(out, 'index.html'), homeHtml);

// RSS
const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>SellMyStar Blog</title><link>${SITE}/blog</link><description>Telegram Stars guides for Africa</description>${sorted.map((p) => `<item><title>${esc(p.title)}</title><link>${SITE}/blog/${p.slug}</link><guid>${SITE}/blog/${p.slug}</guid><pubDate>${new Date(p.date + 'T12:00:00Z').toUTCString()}</pubDate><description>${esc(p.desc)}</description></item>`).join('')}</channel></rss>`;
fs.writeFileSync(path.join(out, 'feed.xml'), rss);

// Sitemap: replace old blog lines, then add current ones
const sp = path.join(root, 'public', 'sitemap.xml');
let sm = fs.readFileSync(sp, 'utf8').replace(/\s*<ns0:url>\s*<ns0:loc>[^<]*\/blog[^<]*<\/ns0:loc>[\s\S]*?<\/ns0:url>/g, '');
const add = [['/blog', sorted[0].date, '0.8'], ...sorted.map((p) => ['/blog/' + p.slug, p.date, '0.7'])].map(([u, d, pr]) => `\n  <ns0:url>\n    <ns0:loc>${SITE}${u}</ns0:loc>\n    <ns0:lastmod>${d}</ns0:lastmod>\n    <ns0:priority>${pr}</ns0:priority>\n  </ns0:url>`).join('');
sm = sm.replace('</ns0:urlset>', add + '\n</ns0:urlset>');
fs.writeFileSync(sp, sm);
console.log('Built', sorted.length, 'articles');
