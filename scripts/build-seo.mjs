// SEO build steps (QA SEO-001 / BLOG-001).
//   node scripts/build-seo.mjs sitemap   → writes public/sitemap.xml (before `vite build`)
//   node scripts/build-seo.mjs prerender → per-page HTML (<head> + main text) for public pages, articles and 404 (after the build)
// Only currently published CMS articles receive static routes.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = (process.env.VITE_SITE_URL || 'https://www.mentaura.me').replace(/\/$/, '');
const step = process.argv[2];

const routeMeta = JSON.parse(fs.readFileSync(path.join(root, 'src/seo/routeMeta.json'), 'utf8'));
const { organizationLd, breadcrumbLd, articleLd } = await import(new URL('../src/seo/structuredData.js', import.meta.url));
const SITE_NAME = 'Mentaura';
const OG_IMAGE = `${SITE}/og-default.jpg`;

/** Read published CMS rows using the public read key. */
async function articles() {
  const bySlug = new Map();
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  let live = 0;
  if (url && key) {
    try {
      const r = await fetch(`${url}/rest/v1/blogs?select=slug,title,excerpt,content,author_name,cover_image_url,published_at,updated_at,meta&is_published=eq.true&limit=500`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        for (const x of await r.json()) {
          if (typeof x?.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(x.slug)) continue;
          const m = x.meta && typeof x.meta === 'object' ? x.meta : {};
          bySlug.set(x.slug, { slug: x.slug, title: x.title, excerpt: x.excerpt || m.summary, content: x.content, sections: m.sections, authorName: x.author_name || m.authorName, coverImage: x.cover_image_url, publishedAt: x.published_at, updatedAt: x.updated_at, source: 'live' });
          live++;
        }
      } else console.warn(`[seo] blogs fetch ${r.status}: omitting unverified article routes`);
    } catch (e) { console.warn('[seo] blogs fetch failed, omitting unverified article routes:', e.message); }
  }
  return { list: [...bySlug.values()], live };
}
const day = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : ''; };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ld = (o) => `<script type="application/ld+json" data-page-jsonld>${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

/** index.html with this page's <head> tags (title, description, canonical, robots, OG/Twitter, JSON-LD)
 *  and a plain-HTML version of the page's main text inside #root (React replaces it on start). */
function pageHtml(template, p) {
  const title = p.title ? `${p.title} | ${SITE_NAME}` : `${SITE_NAME} — Empowering Future Leaders`;
  const desc = String(p.description || routeMeta.pages.landing.description).replace(/\s+/g, ' ').trim().slice(0, 300);
  const url = `${SITE}${p.path}`;
  const img = p.image || OG_IMAGE;
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}" />`,
    `<meta name="robots" content="${p.noindex ? 'noindex, nofollow' : 'index, follow'}" />`,
    p.noindex ? '' : `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="${p.type || 'website'}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(img)}" />`,
    p.image ? '' : `<meta property="og:image:width" content="1200" />\n    <meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(p.image ? title : `${SITE_NAME} — senior executives advising growing enterprises`)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${esc(img)}" />`,
    ...(p.noindex ? [] : (p.jsonLd || []).map(ld))
  ].filter(Boolean).join('\n    ');
  let html = template
    .replace(/\s*<title>[\s\S]*?<\/title>/, '')
    .replace(/\s*<meta\s+name="(description|robots|twitter:[a-z:]+)"[^>]*>/g, '')
    .replace(/\s*<meta\s+property="og:[a-z:_]+"[^>]*>/g, '')
    .replace(/\s*<link\s+rel="canonical"[^>]*>/g, '')
    .replace(/\s*<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/g, '');
  html = html.replace(/(<meta name="viewport"[^>]*>)/, `$1\n    ${head}`);
  if (p.body) html = html.replace('<div id="root"></div>', `<div id="root">${p.body}</div>`);
  return html;
}
const shell = (inner) => `<main style="max-width:760px;margin:0 auto;padding:96px 20px 48px;font-family:Inter,system-ui,sans-serif;line-height:1.6;color:#E2E8F0">${inner}</main>`;
const nav = `<p style="font-size:14px"><a href="/" style="color:#FBBF24">Mentaura</a> · <a href="/about" style="color:#FBBF24">About</a> · <a href="/blogs" style="color:#FBBF24">Insights</a> · <a href="/contact" style="color:#FBBF24">Contact</a></p>`;
function articleBody(a) {
  const parts = [];
  for (const s of Array.isArray(a.sections) ? a.sections : []) {
    if (s.type === 'heading' && s.text) parts.push(`<h2>${esc(s.text)}</h2>`);
    else if (s.type === 'list' && Array.isArray(s.items)) parts.push(`<ul>${s.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`);
    else if (s.text) parts.push(`<p>${esc(s.text)}</p>`);
  }
  if (!parts.length && a.content) for (const para of String(a.content).split(/\n{2,}/)) if (para.trim()) parts.push(`<p>${esc(para.trim())}</p>`);
  return parts.join('');
}
function writePage(dist, routePath, html) {
  const dir = routePath === '/' ? dist : path.join(dist, ...routePath.split('/').filter(Boolean).map((x) => decodeURIComponent(x)));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

if (step === 'sitemap') {
  // QA SEO-005: lastmod only where a real date is known (article dates, the legal pages' "Last
  // updated" date). Pages without one have no lastmod instead of "today" on every build.
  const { list } = await articles();
  const P = routeMeta.pages;
  const pages = [
    { loc: '/', priority: '1.0', freq: 'weekly' },
    { loc: P.about.path, priority: '0.8', freq: 'monthly' },
    { loc: P.blogs.path, priority: '0.8', freq: 'weekly', lastmod: list.map((x) => day(x.updatedAt || x.publishedAt)).filter(Boolean).sort().pop() || '' },
    ...['privacy', 'terms', 'refund-policy'].map((k) => ({ loc: P[k].path, priority: '0.3', freq: 'yearly', lastmod: routeMeta.legalUpdated })),
    { loc: P.contact.path, priority: '0.5', freq: 'yearly' },
    ...list.map((b) => ({ loc: `/blogs/${encodeURIComponent(b.slug)}`, priority: '0.6', freq: 'monthly', lastmod: day(b.updatedAt || b.publishedAt) }))
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    pages.map((p) => `  <url><loc>${SITE}${p.loc}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}<changefreq>${p.freq}</changefreq><priority>${p.priority}</priority></url>`).join('\n') +
    `\n</urlset>\n`;
  fs.writeFileSync(path.join(root, 'public/sitemap.xml'), xml);
  console.log(`[seo] sitemap.xml: ${pages.length} URLs`);
} else if (step === 'prerender') {
  // QA BLOG-001 / PERF-002: one HTML file per public page and per article, with that page's own
  // <head> and its main text as plain HTML, so link previews (WhatsApp, LinkedIn) and crawlers that
  // do not run JavaScript see the right page. Files are <route>/index.html; vercel.json's rewrites
  // still send any other path to the app.
  const dist = path.join(root, 'dist');
  const template = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const P = routeMeta.pages;
  const { list, live } = await articles();
  let n = 0;
  const crumb = (k) => [breadcrumbLd(SITE, [{ name: P[k].title, path: P[k].path }])];
  const simple = (k, extra = '') => shell(`${nav}<h1>${esc(P[k].title || SITE_NAME)}</h1><p>${esc(P[k].description || '')}</p>${extra}`);
  writePage(dist, '/', pageHtml(template, { ...P.landing, jsonLd: [organizationLd(SITE, SITE_NAME)],
    body: shell(`${nav}<h1>Mentaura — Empowering Future Leaders</h1><p>${esc(P.landing.description)}</p><p><a href="/about" style="color:#FBBF24">How Mentaura works</a> · <a href="/blogs" style="color:#FBBF24">Read our insights</a></p>`) })); n++;
  writePage(dist, P.about.path, pageHtml(template, { ...P.about, jsonLd: crumb('about'), body: simple('about') }));
  n++;
  const [{ createServer }, { createElement }, { renderToStaticMarkup }] = await Promise.all([
    import('vite'), import('react'), import('react-dom/server')
  ]);
  const renderer = await createServer({ root, configFile: false, appType: 'custom', server: { middlewareMode: true, hmr: false } });
  try {
    const { default: LegalPage } = await renderer.ssrLoadModule('/src/components/LegalPage.tsx');
    for (const k of ['privacy', 'terms', 'refund-policy', 'contact']) {
      const body = renderToStaticMarkup(createElement(LegalPage, { doc: k, onHome() {} }));
      writePage(dist, P[k].path, pageHtml(template, { ...P[k], jsonLd: crumb(k), body }));
      n++;
    }
  } finally { await renderer.close(); }
  // LEGAL-001: never invented here; the owner sets them. Warn loudly so a launch build without them is noticed.
  const viteEnv = (await import('vite')).loadEnv('production', root, 'VITE_');
  const legalMissing = ['VITE_LEGAL_ENTITY', 'VITE_REGISTERED_ADDRESS', 'VITE_GRIEVANCE_OFFICER'].filter((k) => !String(viteEnv[k] || '').trim());
  if (legalMissing.length) console.warn(`WARNING (LEGAL-001): ${legalMissing.join(', ')} not set; /contact shows "awaiting publication". Set them before public launch.`);
  const listHtml = `<ul>${list.map((a) => `<li><a href="/blogs/${encodeURIComponent(a.slug)}" style="color:#FBBF24">${esc(a.title)}</a>${a.excerpt ? ` — ${esc(a.excerpt)}` : ''}</li>`).join('')}</ul>`;
  writePage(dist, P.blogs.path, pageHtml(template, { ...P.blogs, jsonLd: crumb('blogs'), body: simple('blogs', listHtml) })); n++;
  for (const a of list) {
    const img = [a.coverImage, a.image].find((x) => typeof x === 'string' && /^https:\/\//.test(x));
    const byline = [a.authorName || (typeof a.author === 'string' ? a.author : a.author?.name), day(a.publishedAt)].filter(Boolean).map(esc).join(' · ');
    writePage(dist, `/blogs/${encodeURIComponent(a.slug)}`, pageHtml(template, {
      path: `/blogs/${encodeURIComponent(a.slug)}`, title: a.title, description: a.excerpt || a.summary, image: img, type: 'article',
      jsonLd: articleLd(SITE, SITE_NAME, a),
      body: shell(`${nav}<article><h1>${esc(a.title)}</h1>${byline ? `<p style="font-size:14px;color:#94A3B8">${byline}</p>` : ''}${articleBody(a)}</article>`)
    }));
    n++;
  }
  for (const key of ['client', 'login', 'expert', 'owner']) {
    writePage(dist, P[key].path, pageHtml(template, P[key]));
  }
  for (const [alias, key] of [['/auth','login'], ['/reset-password','login'], ['/owner','owner'], ['/expert-portal','expert'], ['/expertportal','expert']]) {
    writePage(dist, alias, pageHtml(template, P[key]));
  }
  // 404: same app, but noindex and no canonical (QA SEO-001)
  fs.writeFileSync(path.join(dist, '404.html'), pageHtml(template, { ...P['not-found'], noindex: true, path: '/404' }));
  console.log(`[seo] pre-rendered ${n} pages (${list.length} articles, ${live} from Supabase) + 404.html`);
} else {
  console.error('usage: node scripts/build-seo.mjs sitemap|prerender');
  process.exit(1);
}
