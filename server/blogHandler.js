// server/blogHandler.js
// ---------------------------------------------------------------------------
// Blogs & Articles API on Supabase (PDF 5.4 / 9.12 / E12). ONE implementation used by both
// backends: server.js (production, Vercel) and vite.config.ts (npm run dev).
//
//   Public:  GET /api/blogs                    published articles + categories
//            GET /api/blogs/categories
//            GET /api/blogs/:slug               one published article + related
//   Admin:   GET|POST       /api/admin/blogs
//            GET            /api/admin/blogs/stats
//            GET|POST       /api/admin/blogs/categories
//            DELETE         /api/admin/blogs/categories/:id[?force=true]
//            POST           /api/admin/blogs/reorder        { order: [{ id, displayOrder }] }
//            PUT|PATCH|DELETE /api/admin/blogs/:id
//            POST           /api/admin/blogs/:id/publish | unpublish | feature
//
// Admin = the caller's signed session (server/session.js) resolves to role "admin". Request
// headers such as x-user-role are NOT trusted.
//
// Storage: table `blogs` (+ `blog_categories`). Columns added by
// supabase/workflow-fixes/02_blogs_cms.sql: status, featured, type, display_order,
// published_at, meta (jsonb: sections, readTime, author role/avatar, keywords, takeaways…).
// Until that SQL is run, reads still work (status falls back to is_published) and writes fall
// back to the original columns only.
// ---------------------------------------------------------------------------
import { supabase } from './supabaseClient.js';
import { resolveCaller } from './session.js';

const BLOG_COLUMNS_FULL =
  'id, title, slug, excerpt, content, author_name, author_email, cover_image_url, category, tags, is_published, views, status, featured, type, display_order, published_at, meta, created_at, updated_at';
const BLOG_COLUMNS_BASE =
  'id, title, slug, excerpt, content, author_name, author_email, cover_image_url, category, tags, is_published, views, created_at, updated_at';

let hasCmsColumns = null; // null = unknown, then true/false after the first query

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      resolve(req.body);
      return;
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { resolve({}); }
    });
  });
}

const isMissingColumn = (err) =>
  !!err && (err.code === '42703' || err.code === 'PGRST204' || /column .* does not exist|could not find the .* column/i.test(err.message || ''));
const isMissingTable = (err) =>
  !!err && (err.code === '42P01' || err.code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(err.message || ''));

const slugify = (s) => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);

function contentToSections(content) {
  return String(content || '')
    .split(/\n{2,}|\r\n\r\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text) => ({ type: 'paragraph', text }));
}

/** Database row → the article shape the blog pages and the admin desk use. */
function toArticle(row) {
  if (!row) return row;
  const meta = row.meta && typeof row.meta === 'object' ? row.meta : {};
  const status = row.status || (row.is_published ? 'published' : 'draft');
  const publishedAt = row.published_at || (status === 'published' ? row.updated_at || row.created_at : null);
  const authorName = row.author_name || meta.authorName || 'Mentaura Editorial Team';
  return {
    ...meta,
    id: row.id,
    type: row.type || meta.type || 'article',
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt || meta.summary || '',
    summary: meta.summary || row.excerpt || '',
    content: row.content || '',
    sections: Array.isArray(meta.sections) && meta.sections.length ? meta.sections : contentToSections(row.content),
    category: row.category || 'Uncategorized',
    author: { name: authorName, role: meta.authorRole || 'Mentaura Editorial Team', avatar: meta.authorAvatar || '' },
    authorName,
    authorRole: meta.authorRole || '',
    coverImage: row.cover_image_url || meta.coverImage || '',
    image: row.cover_image_url || meta.coverImage || '',
    readTime: meta.readTime || '5 min read',
    status,
    featured: Boolean(row.featured),
    displayOrder: typeof row.display_order === 'number' ? row.display_order : (meta.displayOrder ?? 0),
    publishedAt,
    date: meta.date || (publishedAt ? new Date(publishedAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : ''),
    tags: row.tags || [],
    keywords: meta.keywords || row.tags || [],
    views: row.views || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/** Admin payload → database row (full CMS columns + the original ones). */
function toRow(p, existing = null) {
  const status = p.status || (existing ? existing.status : 'draft');
  const meta = {
    ...(existing?.meta || {}),
    ...(p.sections !== undefined ? { sections: p.sections } : {}),
    ...(p.summary !== undefined ? { summary: p.summary } : {}),
    ...(p.readTime !== undefined ? { readTime: p.readTime } : {}),
    ...(p.date !== undefined ? { date: p.date } : {}),
    ...(p.keyTakeaways !== undefined ? { keyTakeaways: p.keyTakeaways } : {}),
    ...(p.keywords !== undefined ? { keywords: p.keywords } : {}),
    ...((p.authorRole || p.author?.role) ? { authorRole: p.authorRole || p.author.role } : {}),
    ...(p.author?.avatar ? { authorAvatar: p.author.avatar } : {})
  };
  const row = {};
  if (p.title !== undefined) row.title = String(p.title).trim();
  if (p.slug !== undefined) row.slug = slugify(p.slug);
  if (p.excerpt !== undefined || p.summary !== undefined) row.excerpt = String(p.excerpt ?? p.summary ?? '');
  if (p.content !== undefined) row.content = String(p.content || '');
  if (p.category !== undefined) row.category = String(p.category || '').trim();
  if (p.coverImage !== undefined || p.image !== undefined) row.cover_image_url = p.coverImage || p.image || null;
  if (p.authorName !== undefined || p.author?.name) row.author_name = p.authorName || p.author?.name || null;
  if (Array.isArray(p.keywords)) row.tags = p.keywords.map(String);
  if (p.status !== undefined) {
    row.status = status;
    row.is_published = status === 'published';
    if (status === 'published' && !existing?.published_at) row.published_at = new Date().toISOString();
  }
  if (p.featured !== undefined) row.featured = Boolean(p.featured);
  if (p.type !== undefined) row.type = p.type === 'blog' ? 'blog' : 'article';
  if (p.displayOrder !== undefined && Number.isFinite(Number(p.displayOrder))) row.display_order = Number(p.displayOrder);
  row.meta = meta;
  row.updated_at = new Date().toISOString();
  return row;
}

const BASE_WRITE_KEYS = ['title', 'slug', 'excerpt', 'content', 'category', 'cover_image_url', 'author_name', 'tags', 'is_published', 'updated_at'];
const baseOnly = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => BASE_WRITE_KEYS.includes(k)));

async function selectBlogs(build) {
  if (hasCmsColumns !== false) {
    const { data, error } = await build(supabase.from('blogs').select(BLOG_COLUMNS_FULL));
    if (!error) { hasCmsColumns = true; return data || []; }
    if (!isMissingColumn(error)) throw error;
    hasCmsColumns = false;
  }
  const { data, error } = await build(supabase.from('blogs').select(BLOG_COLUMNS_BASE));
  if (error) throw error;
  return data || [];
}

/** insert / update with automatic fallback to the original columns if the CMS SQL is not run. */
async function writeBlog(kind, row, id) {
  const run = (r) => {
    const q = kind === 'insert'
      ? supabase.from('blogs').insert(r)
      : supabase.from('blogs').update(r).eq('id', id);
    return q.select(hasCmsColumns === false ? BLOG_COLUMNS_BASE : BLOG_COLUMNS_FULL).single();
  };
  let { data, error } = await run(hasCmsColumns === false ? baseOnly(row) : row);
  if (error && isMissingColumn(error)) {
    hasCmsColumns = false;
    ({ data, error } = await run(baseOnly(row)));
  }
  if (error) throw error;
  return data;
}

const sortArticles = (list) =>
  [...list].sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    if (a.displayOrder !== b.displayOrder) return (a.displayOrder || 0) - (b.displayOrder || 0);
    return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
  });

async function listCategories(articles) {
  const { data, error } = await supabase.from('blog_categories').select('id, name, slug, description, created_at').order('name');
  if (!error && Array.isArray(data) && data.length) return data;
  if (error && !isMissingTable(error)) throw error;
  // No categories table yet → derive from the articles.
  const names = Array.from(new Set((articles || []).map((a) => a.category).filter(Boolean))).sort();
  return names.map((name) => ({ id: slugify(name), name, slug: slugify(name), description: '' }));
}

function statsFor(articles, categories) {
  return {
    total: articles.length,
    published: articles.filter((a) => a.status === 'published').length,
    drafts: articles.filter((a) => a.status !== 'published').length,
    featured: articles.filter((a) => a.featured).length,
    categories: categories.length
  };
}

async function requireAdmin(req, res) {
  let caller = null;
  try { caller = await resolveCaller(req); } catch { caller = null; }
  if (!caller || caller.role !== 'admin') {
    sendJson(res, 403, { success: false, error: 'Unauthorized: Admin access required' });
    return null;
  }
  return caller;
}

async function loadOne(id) {
  const rows = await selectBlogs((q) => q.eq('id', id).limit(1));
  return rows[0] || null;
}

/**
 * B2-7 (BLOG-001): article pages are pre-rendered at build time, so a published/changed/removed article
 * needs a new build. When VERCEL_DEPLOY_HOOK_URL is set (Vercel → Project → Settings → Git → Deploy
 * Hooks), every successful admin blog write asks Vercel for a new production build. The reply waits
 * for the hook (at most 3 s) because a serverless function may be frozen once it has answered.
 * Without the setting nothing happens (redeploy by hand after publishing).
 */
export async function triggerSiteRebuild(reason = 'blog') {
  const hook = String(process.env.VERCEL_DEPLOY_HOOK_URL || '').trim();
  if (!/^https:\/\/[^\s/]+\/\S+$/.test(hook) && !/^http:\/\/127\.0\.0\.1:\d+\/\S*$/.test(hook)) return 'not_configured'; // (http only for local tests)
  try {
    const r = await fetch(hook, { method: 'POST', signal: AbortSignal.timeout(3000) });
    if (!r.ok) { console.warn(`[blog] rebuild hook answered ${r.status} (${reason})`); return 'failed'; }
    return 'queued';
  } catch (err) {
    console.warn(`[blog] rebuild hook failed (${reason}):`, err?.message || err);
    return 'failed';
  }
}

function holdReplyForRebuild(res) {
  const end = res.end.bind(res);
  let done = false;
  res.end = (...args) => {
    if (done) return end(...args);
    done = true;
    if (res.statusCode >= 300) return end(...args);
    triggerSiteRebuild('admin blog write').then((state) => {
      try { if (!res.headersSent) res.setHeader('X-Site-Rebuild', state); } catch {}
      end(...args);
    });
    return res;
  };
}

export async function handleBlogApiMiddleware(req, res, next) {
  const parsed = new URL(req.originalUrl || req.url || '/', 'http://localhost');
  const pathname = parsed.pathname.replace(/\/+$/, '');
  if (!pathname.startsWith('/api/blogs') && !pathname.startsWith('/api/admin/blogs')) {
    if (next) next();
    return;
  }
  const method = req.method;
  if (pathname.startsWith('/api/admin/blogs') && method !== 'GET' && method !== 'HEAD') holdReplyForRebuild(res);

  try {
    // ---------------- public ----------------
    if (pathname === '/api/blogs' && method === 'GET') {
      const rows = await selectBlogs((q) => q.eq('is_published', true));
      const articles = sortArticles(rows.map(toArticle).filter((a) => a.status === 'published'));
      const categories = await listCategories(articles);
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
      sendJson(res, 200, { success: true, articles, categories });
      return;
    }
    if (pathname === '/api/blogs/categories' && method === 'GET') {
      const rows = await selectBlogs((q) => q.eq('is_published', true));
      sendJson(res, 200, { success: true, categories: await listCategories(rows.map(toArticle)) });
      return;
    }
    if (pathname.startsWith('/api/blogs/') && method === 'GET') {
      const slug = decodeURIComponent(pathname.slice('/api/blogs/'.length));
      const rows = await selectBlogs((q) => q.eq('slug', slug).eq('is_published', true).limit(1));
      if (!rows[0]) { sendJson(res, 404, { success: false, error: 'Article not found' }); return; }
      const article = toArticle(rows[0]);
      const sameCat = await selectBlogs((q) => q.eq('is_published', true).eq('category', article.category).neq('slug', slug).limit(3));
      sendJson(res, 200, { success: true, article, relatedArticles: sameCat.map(toArticle) });
      return;
    }

    // ---------------- admin ----------------
    if (!pathname.startsWith('/api/admin/blogs')) { sendJson(res, 404, { success: false, error: 'Not found' }); return; }
    if (!(await requireAdmin(req, res))) return;

    if (pathname === '/api/admin/blogs' && method === 'GET') {
      let articles = (await selectBlogs((q) => q)).map(toArticle);
      const categories = await listCategories(articles);
      const stats = statsFor(articles, categories);
      const p = parsed.searchParams;
      const status = p.get('status'); const category = p.get('category'); const type = p.get('type');
      const featured = p.get('featured'); const search = (p.get('search') || '').toLowerCase().trim();
      if (status && status !== 'all') articles = articles.filter((a) => a.status === status);
      if (category && category.toLowerCase() !== 'all') articles = articles.filter((a) => (a.category || '').toLowerCase() === category.toLowerCase());
      if (type === 'blog' || type === 'article') articles = articles.filter((a) => (a.type || 'article') === type);
      if (featured === 'true') articles = articles.filter((a) => a.featured);
      else if (featured === 'false') articles = articles.filter((a) => !a.featured);
      if (search) articles = articles.filter((a) => [a.title, a.excerpt, a.authorName, a.slug, a.category].some((x) => String(x || '').toLowerCase().includes(search)));
      sendJson(res, 200, { success: true, articles: sortArticles(articles), stats, categories });
      return;
    }
    if (pathname === '/api/admin/blogs/stats' && method === 'GET') {
      const articles = (await selectBlogs((q) => q)).map(toArticle);
      sendJson(res, 200, { success: true, stats: statsFor(articles, await listCategories(articles)) });
      return;
    }
    if (pathname === '/api/admin/blogs/categories' && method === 'GET') {
      const articles = (await selectBlogs((q) => q)).map(toArticle);
      sendJson(res, 200, { success: true, categories: await listCategories(articles) });
      return;
    }
    if (pathname === '/api/admin/blogs/categories' && method === 'POST') {
      const p = await readBody(req);
      const name = String(p.name || '').trim();
      if (!name) { sendJson(res, 400, { success: false, error: 'Category name is required' }); return; }
      const { data, error } = await supabase.from('blog_categories')
        .insert({ name, slug: slugify(name), description: String(p.description || '') })
        .select('id, name, slug, description, created_at').single();
      if (error) {
        if (isMissingTable(error)) { sendJson(res, 503, { success: false, error: 'Categories table missing: run supabase/workflow-fixes/02_blogs_cms.sql' }); return; }
        if (error.code === '23505') { sendJson(res, 400, { success: false, error: 'Category with this name already exists' }); return; }
        throw error;
      }
      sendJson(res, 200, { success: true, category: data, message: 'Category created successfully.' });
      return;
    }
    if (pathname.startsWith('/api/admin/blogs/categories/') && method === 'DELETE') {
      const key = decodeURIComponent(pathname.slice('/api/admin/blogs/categories/'.length));
      const { data: cat, error: cErr } = await supabase.from('blog_categories').select('id, name').or(`id.eq.${/^[0-9a-f-]{36}$/i.test(key) ? key : '00000000-0000-0000-0000-000000000000'},slug.eq.${slugify(key)}`).maybeSingle();
      if (cErr && !isMissingTable(cErr)) throw cErr;
      if (!cat) { sendJson(res, 404, { success: false, error: 'Category not found' }); return; }
      const inUse = await selectBlogs((q) => q.eq('category', cat.name));
      if (inUse.length > 0 && parsed.searchParams.get('force') !== 'true') {
        sendJson(res, 400, { success: false, error: `Category "${cat.name}" is used by ${inUse.length} article(s).`, inUseCount: inUse.length });
        return;
      }
      if (inUse.length > 0) await supabase.from('blogs').update({ category: 'Uncategorized', updated_at: new Date().toISOString() }).eq('category', cat.name);
      const { error } = await supabase.from('blog_categories').delete().eq('id', cat.id);
      if (error) throw error;
      sendJson(res, 200, { success: true, message: 'Category deleted successfully.' });
      return;
    }
    if (pathname === '/api/admin/blogs/reorder' && method === 'POST') {
      const { order } = await readBody(req);
      if (!Array.isArray(order)) { sendJson(res, 400, { success: false, error: 'order must be an array' }); return; }
      for (const item of order) {
        if (!item?.id) continue;
        await writeBlog('update', { display_order: Number(item.displayOrder) || 0, updated_at: new Date().toISOString() }, item.id);
      }
      sendJson(res, 200, { success: true, message: 'Article order updated successfully.' });
      return;
    }
    if (pathname === '/api/admin/blogs' && method === 'POST') {
      const p = await readBody(req);
      if (!String(p.title || '').trim()) { sendJson(res, 400, { success: false, error: 'Title is required.' }); return; }
      const row = toRow({ ...p, slug: p.slug || p.title, status: p.status || 'draft' });
      if (!row.slug) { sendJson(res, 400, { success: false, error: 'Slug is required.' }); return; }
      const dup = await selectBlogs((q) => q.eq('slug', row.slug).limit(1));
      if (dup[0]) { sendJson(res, 400, { success: false, error: 'Slug already exists. Please choose a unique slug.' }); return; }
      if (!row.content) row.content = row.excerpt || ' ';
      const saved = await writeBlog('insert', row);
      sendJson(res, 200, { success: true, article: toArticle(saved), message: 'Article saved.' });
      return;
    }

    const m = pathname.match(/^\/api\/admin\/blogs\/([^/]+)(?:\/(publish|unpublish|feature))?$/);
    if (!m) { sendJson(res, 404, { success: false, error: 'Unknown blog endpoint' }); return; }
    const id = decodeURIComponent(m[1]);
    const action = m[2];
    const existingRow = await loadOne(id);
    if (!existingRow) { sendJson(res, 404, { success: false, error: 'Article not found' }); return; }
    const existing = toArticle(existingRow);
    existing.meta = existingRow.meta; existing.published_at = existingRow.published_at;

    if (method === 'DELETE' && !action) {
      const { error } = await supabase.from('blogs').delete().eq('id', id);
      if (error) throw error;
      sendJson(res, 200, { success: true, message: 'Article deleted successfully.' });
      return;
    }
    if (method === 'POST' && (action === 'publish' || action === 'unpublish')) {
      const saved = await writeBlog('update', toRow({ status: action === 'publish' ? 'published' : 'draft' }, existing), id);
      sendJson(res, 200, { success: true, article: toArticle(saved), message: `Article ${action}ed successfully.` });
      return;
    }
    if (method === 'POST' && action === 'feature') {
      const p = await readBody(req);
      const target = p.featured !== undefined ? Boolean(p.featured) : !existing.featured;
      if (target && hasCmsColumns !== false) await supabase.from('blogs').update({ featured: false }).neq('id', id).eq('featured', true);
      const saved = await writeBlog('update', toRow({ featured: target }, existing), id);
      sendJson(res, 200, { success: true, article: toArticle(saved), message: target ? 'Article featured.' : 'Article unfeatured.' });
      return;
    }
    if ((method === 'PUT' || method === 'PATCH') && !action) {
      const p = await readBody(req);
      const row = toRow(p, existing);
      if (row.slug && row.slug !== existing.slug) {
        const dup = await selectBlogs((q) => q.eq('slug', row.slug).neq('id', id).limit(1));
        if (dup[0]) { sendJson(res, 400, { success: false, error: 'Slug already exists. Please choose a unique slug.' }); return; }
      }
      const saved = await writeBlog('update', row, id);
      sendJson(res, 200, { success: true, article: toArticle(saved), message: 'Article updated successfully.' });
      return;
    }
    sendJson(res, 405, { success: false, error: 'Method not allowed' });
  } catch (err) {
    console.error('[blogs] request failed:', err?.message || err);
    sendJson(res, 500, { success: false, error: err?.message || 'Blog API error' });
  }
}
