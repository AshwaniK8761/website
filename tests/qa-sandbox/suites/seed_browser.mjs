// Seeds a verified expert with open slots and a funded client for manual/browser checks (sandbox only).
import { j, auth, register, adminToken, uniq, sql } from './lib.mjs';
import fs from 'node:fs/promises';
const articles = JSON.parse(await fs.readFile(new URL('../../../src/data/seedBlogs.json', import.meta.url), 'utf8')).articles;
const literal = value => "'" + String(value).replaceAll("'", "''") + "'";
for (const article of articles) {
  const values = [article.slug, article.title, article.content, article.excerpt, article.authorName,
    article.category, article.publishedAt, article.updatedAt || article.publishedAt, JSON.stringify(article)].map(literal);
  await sql(`insert into blogs(slug,title,content,excerpt,author_name,category,published_at,updated_at,meta,is_published,status)
    values (${values.join(',')}, true, 'published') on conflict (slug) do nothing`);
}
const adm = await adminToken();
const ex = await register('expert', { name: 'Priya Raman' });
const cl = await register('client', { name: 'Arjun Mehta' });
await sql(`update experts set verified = true, status = 'approved' where id = '${ex.id}'`).catch(async () => sql(`update experts set verified = true where id = '${ex.id}'`));
const days = [2, 3].map((d) => new Date(Date.now() + d * 86400e3).toISOString().slice(0, 10));
for (const day of days) for (const t of ['10:00 AM', '02:00 PM']) {
  await j('POST', '/api/availability', { expertId: ex.id, availabilityDate: day, startTime: t, endTime: t.replace(/^(\d\d)/, (m) => String(Number(m) + 1).padStart(2, '0')) }, auth(ex.token));
}
await j('POST', '/api/wallet/deposit', { userEmail: cl.email, userId: cl.id, amount: 20000, idempotencyKey: 'seed-' + uniq() }, auth(adm));
console.log(JSON.stringify({ expert: { email: ex.email, id: ex.id }, client: { email: cl.email, id: cl.id }, password: 'GoodPass#2026', days }));
