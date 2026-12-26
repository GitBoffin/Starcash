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

const head = (title, desc, url, extra = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}"><meta name="robots" content="index, follow, max-image-preview:large">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta property="og:type" content="article"><meta property="og:site_name" content="SellMyStar Blog"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/og-sellmystar.jpg">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@SellMyStarNG">
<link rel="alternate" type="application/rss+xml" title="SellMyStar Blog" href="/blog/feed.xml">
<link rel="stylesheet" href="/blog/blog.css">${extra}</head><body>
<header class="bh"><div class="w"><a class="brand" href="/blog"><img src="/icons/icon-192.png" alt="SellMyStar" width="32" height="32"><span>SellMyStar <b>Blog</b></span></a><nav><a href="/blog">Articles</a><a class="go" href="/">Open app</a></nav></div></header>`;
const foot = `<footer class="bf"><div class="w"><p>SellMyStar is an independent service and is not affiliated with Telegram. Telegram and Telegram Stars belong to their respective owners.</p><p><a href="/">Home</a> · <a href="/about">About</a> · <a href="/contact">Contact</a> · <a href="/privacy">Privacy</a> · <a href="https://x.com/SellMyStarNG" rel="noopener">X</a> · <a href="https://t.me/Sellmystar_bot" rel="noopener">Telegram bot</a></p><p>&copy; 2026 SellMyStar</p></div></footer></body></html>`;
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

// Blog home
const cards = sorted.map((p) => `<article class="card"><p class="tag">${esc(p.cat)}</p><h2><a href="/blog/${p.slug}">${esc(p.title)}</a></h2><p>${esc(p.desc)}</p><p class="meta">${fmt(p.date)} · ${p.read} min read</p></article>`).join('');
const homeLd = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Blog', name: 'SellMyStar Blog', url: SITE + '/blog', publisher: org, blogPost: sorted.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE}/blog/${p.slug}`, datePublished: p.date })) })}</script>`;
fs.writeFileSync(path.join(out, 'index.html'), head('SellMyStar Blog: Telegram Stars Guides for Nigeria and Africa', 'Guides, safety tips and updates about buying and selling Telegram Stars and Premium in Nigeria, Ghana, Kenya, South Africa and more.', SITE + '/blog', homeLd) +
`<main class="w"><section class="hero"><h1>SellMyStar Blog</h1><p>Guides, safety tips and updates about Telegram Stars and Premium in Africa.</p></section><div class="list">${cards}</div></main>` + foot);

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
