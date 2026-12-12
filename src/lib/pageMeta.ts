/**
 * Per-page <title>, meta description, canonical URL and Open Graph / Twitter tags (QA BLOG-001).
 * index.html carries the site-wide defaults for crawlers that do not run JavaScript; this keeps
 * them correct for each page once the app is running (Google renders JS and reads these).
 */
import { SITE_NAME, SITE_URL } from '../config/site';

export const DEFAULT_DESCRIPTION =
  'Mentaura connects veteran senior executives, board leaders and industry experts with ambitious enterprises for advisory sessions and project reviews.';
// QA SEO-003: a real 1200×630 share image (public/og-default.jpg, 74 KB) instead of the 512 px favicon.
export const DEFAULT_IMAGE = `${SITE_URL}/og-default.jpg`;
const DEFAULT_IMAGE_ALT = `${SITE_NAME} — senior executives advising growing enterprises`;

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

/** QA SEO-002: the canonical URL comes from the page (opts.path), never from the address bar, so
 *  /about/, /home, /index.html and ?page=about all point at one canonical URL. */
export function setPageMeta(opts: { title?: string; description?: string; path: string; image?: string; noindex?: boolean; type?: string; jsonLd?: object | object[] | null }) {
  if (typeof document === 'undefined') return;
  const title = opts.title ? `${opts.title} | ${SITE_NAME}` : `${SITE_NAME} — Empowering Future Leaders`;
  const description = (opts.description || DEFAULT_DESCRIPTION).replace(/\s+/g, ' ').trim().slice(0, 300);
  const url = `${SITE_URL}${opts.path}`;
  document.title = title;
  upsertMeta('name', 'description', description);
  upsertMeta('name', 'robots', opts.noindex ? 'noindex, nofollow' : 'index, follow');
  upsertMeta('property', 'og:site_name', SITE_NAME);
  upsertMeta('property', 'og:type', opts.type || 'website');
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:url', url);
  upsertMeta('property', 'og:image', opts.image || DEFAULT_IMAGE);
  if (!opts.image) {
    upsertMeta('property', 'og:image:width', '1200');
    upsertMeta('property', 'og:image:height', '630');
  } else {
    document.head.querySelectorAll('meta[property="og:image:width"], meta[property="og:image:height"]').forEach((el) => el.remove());
  }
  upsertMeta('property', 'og:image:alt', opts.image ? title : DEFAULT_IMAGE_ALT);
  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);
  upsertMeta('name', 'twitter:image', opts.image || DEFAULT_IMAGE);
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'canonical';
    document.head.appendChild(link);
  }
  link.href = url;
  // QA SEO-004: structured data for this page (replaces the previous page's)
  document.head.querySelectorAll('script[data-page-jsonld]').forEach((el) => el.remove());
  const blocks = opts.noindex || !opts.jsonLd ? [] : (Array.isArray(opts.jsonLd) ? opts.jsonLd : [opts.jsonLd]);
  for (const b of blocks) {
    const el = document.createElement('script');
    el.type = 'application/ld+json';
    el.setAttribute('data-page-jsonld', '');
    el.textContent = JSON.stringify(b).replace(/</g, '\\u003c');
    document.head.appendChild(el);
  }
}
