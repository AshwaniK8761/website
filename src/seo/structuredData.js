// QA SEO-004: schema.org JSON-LD, built the same way in the browser (src/lib/pageMeta.ts) and in the
// build-time pre-render (scripts/build-seo.mjs). Plain JS so both can import it.

/** @param {string} site absolute site URL without trailing slash */
export function organizationLd(site, name) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': `${site}/#organization`, name, url: `${site}/`, logo: { '@type': 'ImageObject', url: `${site}/favicon-512x512.png`, width: 512, height: 512 } },
      { '@type': 'WebSite', '@id': `${site}/#website`, name, url: `${site}/`, publisher: { '@id': `${site}/#organization` }, inLanguage: 'en-IN' }
    ]
  };
}

/** Breadcrumb from Home to the page. crumbs: [{ name, path }] (Home is added). */
export function breadcrumbLd(site, crumbs) {
  const items = [{ name: 'Home', path: '/' }, ...crumbs];
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${site}${c.path}` }))
  };
}

const isoDate = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };

/** Article + breadcrumb for one blog post. Only real fields are used; missing ones are left out. */
export function articleLd(site, siteName, a) {
  const url = `${site}/blogs/${encodeURIComponent(a.slug)}`;
  const img = [a.coverImage, a.image].find((x) => typeof x === 'string' && /^https:\/\//.test(x));
  const author = String(a.authorName || (typeof a.author === 'string' ? a.author : a.author?.name) || '').trim();
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: String(a.title || '').slice(0, 110),
    description: String(a.excerpt || a.summary || '').slice(0, 300) || undefined,
    mainEntityOfPage: url,
    url,
    image: img || `${site}/og-default.jpg`,
    datePublished: isoDate(a.publishedAt || a.published_at || a.date || a.createdAt),
    dateModified: isoDate(a.updatedAt || a.updated_at || a.publishedAt || a.published_at),
    author: author ? { '@type': (author === 'Mentaura Editorial Team' || author === 'Mentora Editorial Team') ? 'Organization' : 'Person', name: author } : { '@type': 'Organization', name: siteName },
    publisher: { '@id': `${site}/#organization`, '@type': 'Organization', name: siteName, logo: { '@type': 'ImageObject', url: `${site}/favicon-512x512.png` } }
  };
  return [article, breadcrumbLd(site, [{ name: 'Insights', path: '/blogs' }, { name: String(a.title || '').slice(0, 80), path: `/blogs/${encodeURIComponent(a.slug)}` }])];
}
