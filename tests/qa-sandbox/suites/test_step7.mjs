import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { SITE } from './lib.mjs';

const read = path => fs.readFile(new URL('../../../' + path, import.meta.url), 'utf8');
const migration = 'supabase/migrations/20261208_12_blog_seed_bylines';
const db = new PGlite();
try {
  const baseline = await read('tests/qa-sandbox/baseline_schema.sql');
  await db.exec(baseline.match(/create table if not exists blogs \([\s\S]*?\n\);/i)[0]);
  const slug = 'what-decades-of-experience-can-teach-the-next-generation';
  const meta = { authorAvatar: 'stock', sections: [{ type: 'quote', quotee: 'Krishnan Iyer', text: 'Sandbox fixture' }] };
  await db.query("insert into blogs(title,slug,content,author_name,meta) values ('QA',$1,'QA','Krishnan Iyer',$2)", [slug, JSON.stringify(meta)]);
  const snapshot = async () => (await db.query('select author_name,meta from blogs')).rows[0];
  const original = await snapshot();
  const forward = await read(migration + '.sql');
  await db.exec(forward);
  const migrated = await snapshot();
  assert.equal(migrated.author_name, 'Mentora Editorial Team');
  assert.deepEqual(migrated.meta.sections, [{ type: 'callout', text: 'Sandbox fixture' }]);
  assert.equal(migrated.meta.authorAvatar, undefined);
  await db.exec(forward);
  assert.deepEqual(await snapshot(), migrated);
  await db.exec(await read(migration + '.rollback.sql'));
  assert.deepEqual(await snapshot(), original);
  await db.exec(forward);
  assert.deepEqual(await snapshot(), migrated);
  await db.exec("update blogs set author_name='Updated by editor'");
  await db.exec(forward);
  assert.equal((await snapshot()).author_name, 'Updated by editor');
  console.log('PASS migration 12, repeat, rollback, reapply and subsequent editorial change');
} finally {
  await db.close();
}

async function get(path, status = 200) {
  const response = await fetch(SITE + path);
  assert.equal(response.status, status, path);
  return response;
}
const metadata = JSON.parse(await read('src/seo/routeMeta.json'));
const iso = value => new Date(value + ' 00:00:00 GMT').toISOString().slice(0, 10);
for (const [file, key] of [['server/authHandler.js','TERMS_VERSION'], ['src/components/LegalPage.tsx','UPDATED']]) {
  const value = (await read(file)).match(new RegExp(key + ' = ["\']([^"\']+)'))[1];
  assert.equal(iso(value), metadata.legalUpdated);
}
const sitemap = await (await get('/sitemap.xml')).text();
const blogData = await (await get('/api/blogs')).json();
assert.equal(blogData.success, true);
// The site is pre-rendered from the blogs that exist at BUILD time (the same as on Vercel). After
// `run.sh fresh` the build ran on an empty blogs table, so the published articles have no pages yet.
// Say so plainly instead of failing on a date later.
{
  const published = (blogData.data || blogData.blogs || blogData.articles || []).length;
  const inSitemap = (sitemap.match(/\/blogs\/[^<]+<\/loc>/g) || []).length;
  if (published > 0 && inSitemap === 0) {
    console.error('PRECONDITION: the API has ' + published + ' published articles but the build had none. Rebuild first: sh tests/qa-sandbox/run.sh');
    process.exit(2);
  }
}
const articleDates = new Map(blogData.articles.map(article => [article.slug, String(article.updatedAt || article.publishedAt || '').slice(0,10)]));
const titles = new Set(), descriptions = new Set();
for (const [,block] of sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
  const url = block.match(/<loc>([^<]+)<\/loc>/)[1];
  const path = new URL(url).pathname;
  const html = await (await get(path)).text();
  assert.ok(html.includes('rel="canonical" href="' + url + '"'), path);
  assert.ok(html.includes('property="og:url" content="' + url + '"'), path);
  for (const [re, set, tag] of [[/<title>([^<]+)<\/title>/, titles, 'title'], [/<meta name="description" content="([^"]+)"/, descriptions, 'description']]) {
    const value = html.match(re)?.[1];
    assert.ok(value && !set.has(value), path + ' ' + tag);
    set.add(value);
    assert.ok(html.includes('property="og:' + tag + '" content="' + value + '"'), path);
  }
  const type = path === '/' ? 'Organization' : path.startsWith('/blogs/') ? 'Article' : 'BreadcrumbList';
  const schemas = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)].flatMap(m => {const obj = JSON.parse(m[1]); return obj['@graph'] || [obj];});
  assert.ok(schemas.some(s => s['@type'] === type), path);
  if (['/', '/about', '/contact'].includes(path)) assert.ok(!block.includes('<lastmod>'), path);
  const lastmod = block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
  if (path.startsWith('/blogs/')) assert.equal(lastmod, articleDates.get(decodeURIComponent(path.slice(7))) || undefined, path);
  if (Object.values(metadata.pages).some(page => page.path === path && page.legal)) assert.equal(lastmod, metadata.legalUpdated, path);
  if (path === '/blogs') assert.equal(lastmod, [...articleDates.values()].filter(Boolean).sort().at(-1), path);
  if (path === '/privacy') assert.match(html, /subscription status/);
  if (path === '/terms') assert.match(html, /Code of conduct/i);
  if (path === '/') assert.doesNotMatch(html, /<link[^>]*modulepreload[^>]*vendor-supabase/);
}
assert.ok(titles.size >= 7);
for (const page of Object.values(metadata.pages).filter(page => page.noindex)) {
  const html = await (await get(page.path, page.path === '/404' ? 404 : 200)).text();
  assert.match(html, /name="robots" content="noindex/);
  assert.doesNotMatch(html, /rel="canonical"/);
}
const jpeg = Buffer.from(await (await get('/og-default.jpg')).arrayBuffer());
assert.equal(jpeg.readUInt16BE(0), 0xffd8);
let offset = 2;
while (![0xffc0, 0xffc1, 0xffc2].includes(jpeg.readUInt16BE(offset))) offset += 2 + jpeg.readUInt16BE(offset + 2);
assert.equal(jpeg.readUInt16BE(offset + 5), 630);
assert.equal(jpeg.readUInt16BE(offset + 7), 1200);
console.log('PASS raw metadata on', titles.size, 'public URLs, robots, legal dates and social image');

const sandboxPath = process.env.SANDBOX_DIR || (await import('node:path')).join(process.env.TEMP || '/tmp', 'mentora-qa-sandbox');
const assets = (await import('node:path')).join(sandboxPath, 'app', 'dist', 'assets');
const names = await fs.readdir(assets);
assert.ok(names.some(name => /^AdminCharts-.*\.js$/.test(name)), 'Separate admin charts chunk');
for (const name of names.filter(name => name.endsWith('.js'))) {
  const contents = await fs.readFile((await import('node:path')).join(assets, name), 'utf8');
  assert.doesNotMatch(contents, /Krishnan Iyer|Sunita Rao|photo-1534528741775/, name);
  if (name.startsWith('AdminGovernancePortal-')) assert.doesNotMatch(contents, /recharts-wrapper|recharts-cartesian-axis/);
}
console.log('PASS built bundle bylines and admin chart split');
