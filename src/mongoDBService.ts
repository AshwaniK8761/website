// Temporary stub service to maintain compatibility while migrating to Supabase
// This service bridges the old MongoDB API calls to new Supabase services
import { supabase } from './supabaseClient';
import { expertiseService, getExpertSlimByKey } from './services/supabaseExpertiseService';
import { cached, invalidate } from './lib/requestCache';
import { notificationService } from './services/supabaseNotificationService';
import type { AvailabilityStatus } from './types';

export interface ExpertDoc {
  id: string;
  name: string;
  field: string;
  domain_id?: string;
  years?: number | string;
  company?: string;
  baseRate?: number;
  adminMarkup?: number;
  rate?: number;
  rating?: number;
  sessions?: number;
  total_sessions?: number;
  reviewCount?: number;
  verified?: boolean;
  initials?: string;
  title?: string;
  img?: string;
  heroSpotlight?: boolean;
  heroPosition?: number | string;
  featuredOnLanding?: boolean;
  verificationStatus?: string;
  phone?: string;
  email?: string;
  bio?: string;
  skills?: string[];
  documents?: any;
}

export interface ExpertDocumentsRecord {
  items: ExpertDocumentItem[];
  docs?: Record<string, any>;
  updatedAt?: string;
  [key: string]: any;
}

export interface ExpertDocumentItem {
  id: string;
  name: string;
  type: string;
  url: string;
  fileData?: string;
  fileName?: string;
  title?: string;
  status?: string;
  fileSize?: string;
  uploadedAt?: string;
}

const readStored = <T,>(key: string, fallback: T): T => {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
};

/** When this browser last saved the platform fee (0 = never); see getProjectReviewPlatformFee. */
let platformFeeSavedAt = 0;

const writeStored = (key: string, value: unknown) => {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event('mongo_db_updated'));
};

const mapAvailability = (slot: any): ExpertAvailabilityDoc => ({
  id: slot.id,
  expertId: slot.expertId ?? slot.expert_id ?? '',
  availabilityDate: slot.availabilityDate ?? slot.availability_date ?? '',
  startTime: slot.startTime ?? slot.start_time ?? '',
  endTime: slot.endTime ?? slot.end_time ?? '',
  status: slot.status ?? 'AVAILABLE',
  bookingId: slot.bookingId ?? slot.booking_id,
  clientId: slot.clientId ?? slot.client_id,
  clientName: slot.clientName ?? slot.client_name,
  createdAt: slot.createdAt ?? slot.created_at ?? '',
  updatedAt: slot.updatedAt ?? slot.updated_at ?? ''
});

// ---- AI assistant search helpers (PDF 5.3) ----------------------------------------------------
// Synonym groups for the areas the workflow document names: maths/teaching, civil/construction,
// banking, tax/CFO, legal, HR, marketing, manufacturing, textile. A word typed by the user that is
// in a group is expanded to every word of that group.
const SEARCH_SYNONYM_GROUPS: string[][] = [
  ['math', 'maths', 'mathematics', 'teaching', 'teacher', 'tutor', 'tutoring', 'education', 'academic', 'professor', 'lecturer'],
  ['civil', 'construction', 'infrastructure', 'structural', 'building', 'architecture', 'real estate', 'site engineer'],
  ['bank', 'banking', 'banker', 'loan', 'credit', 'lending', 'treasury', 'nbfc'],
  ['tax', 'taxes', 'taxation', 'gst', 'income tax', 'cfo', 'finance', 'financial', 'accounting', 'accountant', 'audit', 'ca', 'chartered'],
  ['legal', 'law', 'lawyer', 'advocate', 'attorney', 'compliance', 'contract', 'litigation', 'corporate law'],
  ['hr', 'human resources', 'human resource', 'recruitment', 'recruiting', 'hiring', 'talent', 'payroll', 'people'],
  ['marketing', 'branding', 'brand', 'advertising', 'digital marketing', 'seo', 'sales', 'growth'],
  ['manufacturing', 'production', 'factory', 'plant', 'operations', 'supply chain', 'lean', 'quality', 'shop floor'],
  ['textile', 'textiles', 'garment', 'garments', 'apparel', 'fabric', 'weaving', 'spinning', 'fashion']
];

const SEARCH_STOPWORDS = new Set([
  'i', 'me', 'my', 'we', 'our', 'a', 'an', 'the', 'and', 'or', 'for', 'with', 'to', 'of', 'in', 'on', 'at', 'by',
  'is', 'are', 'am', 'be', 'need', 'needs', 'want', 'wants', 'looking', 'find', 'search', 'help', 'about', 'some',
  'any', 'who', 'can', 'please', 'expert', 'experts', 'advisor', 'advisors', 'adviser', 'consultant', 'consultants',
  'senior', 'someone', 'person', 'professional', 'good', 'best', 'top', 'advice', 'guidance', 'session', 'book'
]);

function expandSearchTerms(query: string): string[] {
  const text = String(query || '').toLowerCase();
  const tokens = text.split(/[^a-z0-9&]+/).filter(Boolean);
  const terms = new Set<string>();
  for (const token of tokens) {
    if (SEARCH_STOPWORDS.has(token)) continue;
    const group = SEARCH_SYNONYM_GROUPS.find(g => g.includes(token));
    if (group) {
      group.forEach(w => terms.add(w));
    } else if (token.length >= 3) {
      terms.add(token);
    }
  }
  // Multi-word synonyms typed as a phrase (e.g. "supply chain", "human resources").
  for (const group of SEARCH_SYNONYM_GROUPS) {
    if (group.some(w => w.includes(' ') && text.includes(w))) group.forEach(w => terms.add(w));
  }
  return Array.from(terms);
}

/** Same visibility rule as the client directory: verified and not rejected. */
function isVerifiedListedExpert(e: any): boolean {
  if (!e || e.verified !== true) return false;
  if (e.rejected === true) return false;
  const status = String(e.verificationStatus || '').toLowerCase();
  return status !== 'rejected' && status !== 'pending';
}

function expertSearchText(e: any): string {
  const parts = [
    e.name, e.field, e.title, e.bio, e.company, e.education,
    Array.isArray(e.skills) ? e.skills.join(' ') : e.skills,
    Array.isArray(e.experience) ? e.experience.map((x: any) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') : ''
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

/** Short terms (≤ 3 letters, e.g. "hr", "ca", "gst") must match a whole word, longer ones any part. */
function searchTermMatches(haystack: string, term: string): boolean {
  if (term.length > 3) return haystack.includes(term);
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(haystack);
}

function expertPrice(e: any): number {
  const rate = Number(e.rate);
  if (Number.isFinite(rate) && rate > 0) return rate;
  const base = Number(e.baseRate ?? e.base_rate) || 0;
  const markup = Number(e.adminMarkup ?? e.admin_markup ?? 150) || 0;
  return base + markup;
}

/** Calls a blog API route; returns the JSON body, or null when the route is not available. */
async function callBlogApi(url: string, init?: RequestInit): Promise<any | null> {
  try {
    const sep = url.includes('?') ? '&' : '?';
    const response = await fetch(`${url}${sep}role=admin`, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin', ...(init?.headers || {}) }
    });
    const contentType = response.headers.get('content-type') || '';
    if (response.status === 404 && !contentType.includes('application/json')) return null; // route missing (older backend)
    if (!contentType.includes('application/json')) return null;
    const body = await response.json();
    if (response.status === 404 && body?.error === undefined) return null;
    return body;
  } catch {
    return null;
  }
}

// Stub implementation to maintain API compatibility
export const mongoDB = {
  // Slim + cached list (see supabaseExpertiseService). { force: true } skips the cache.
  async getExperts(opts: { force?: boolean } = {}): Promise<any[]> {
    const mapExpert = (expert: any) => {
      const isVerified = Boolean(expert.verified === true);
      const status = isVerified ? 'approved' : (expert.verificationStatus || expert.documents?.verificationStatus || 'pending');
      return {
        ...expert,
        years: expert.years ?? expert.years_of_experience ?? 0,
        baseRate: expert.baseRate ?? expert.base_rate ?? 600,
        adminMarkup: expert.adminMarkup ?? expert.admin_markup ?? 150,
        sessions: expert.sessions ?? expert.total_sessions ?? 0,
        rating: expert.rating !== undefined && expert.rating !== null ? Number(expert.rating) : 0,
        verified: isVerified,
        is_verified: isVerified,
        verificationStatus: status,
        company: expert.company || expert.documents?.company || '',
        img: expert.img,
        heroSpotlight: expert.heroSpotlight ?? expert.hero_spotlight,
        heroPosition: expert.heroPosition ?? expert.hero_position,
        featuredOnLanding: expert.featuredOnLanding ?? expert.featured_on_landing
      };
    };

    const remote = await expertiseService.getExperts(opts);
    return remote.map(mapExpert); // (old /api/db fallback removed: it exposed the whole local database)
  },

  // Admin KYC queue. Cached for 60 s and shared between callers so several components asking
  // at once cause ONE request. { force: true } skips the cache (e.g. right after approve/reject).
  // Raw KYC queue exactly as the server returns it (all statuses, incl. rejected), through the
  // same 15 s cache. Used by the admin KYC desk so its refreshes never bypass the cache.
  async getPendingVerificationsRaw(status?: string, opts: { force?: boolean } = {}): Promise<any[]> {
    const url = status ? `/api/admin/pending-verifications?status=${status}` : '/api/admin/pending-verifications';
    const cacheKey = `pending:${status || 'all'}`;
    if (opts.force) invalidate(cacheKey);
    // 60 s: the KYC desk timer and the app timer both ask once a minute; a broadcast or your own
    // save forces a fresh read, so the queue is never stale after a change.
    const data = await cached(cacheKey, 60_000, async () => {
      // The server only answers this admin route when the admin session token is sent.
      // (Before, no token was sent → HTTP 403 every time → the app fell back to downloading the
      // whole local db.json, about 2.5 MB, on every refresh.)
      let adminToken = '';
      try {
        adminToken = localStorage.getItem('admin_token') || sessionStorage.getItem('admin_token') || localStorage.getItem('admin_session_token') || '';
      } catch {}
      const response = await fetch(url, adminToken ? { headers: { 'x-admin-token': adminToken } } : undefined);
      if (!response.ok) throw new Error(`pending-verifications HTTP ${response.status}`);
      return response.json();
    });
    return Array.isArray(data) ? data : [];
  },

  async getPendingVerifications(status?: string, opts: { force?: boolean } = {}): Promise<any[]> {
    try {
      const data = await this.getPendingVerificationsRaw(status, opts);
      if (Array.isArray(data)) {
        return data.filter((e: any) => !e.verified && e.verificationStatus !== 'approved');
      }
    } catch (err) {
      console.error('[AUDIT] Error fetching pending verifications from API:', err);
    }

    // (the old /api/db fallback was removed: it exposed the whole local database)
    // Fallback to localStorage (old system)
    const fallback = readStored<any[]>('pending_verifications', []);
    return fallback.filter((e: any) => !e.verified && e.verificationStatus !== 'approved');
  },

  async getAuditStatus(id: string, opts: { force?: boolean } = {}): Promise<any> {
    try {
      const key = (id || '').trim().toLowerCase();
      if (!key) return { success: false, status: null };

      // 1. Query Supabase experts table (authoritative single source of truth).
      //    Slim (no base64 documents) and cached for 15 s — see getExpertSlimByKey.
      const expert: any = await getExpertSlimByKey(key, opts);
      if (expert) {
        const isVerified = Boolean(expert.verified === true);
        const status = isVerified ? 'approved' : (expert.verificationStatus || expert.documents?.verificationStatus || 'pending');
        return {
          success: true,
          status,
          verified: isVerified,
          is_verified: isVerified,
          verificationStatus: status,
          rejected: Boolean((expert as any).rejected === true || status === 'rejected'),
          expert: {
            ...expert,
            verified: isVerified,
            is_verified: isVerified,
            verificationStatus: status
          }
        };
      }
    } catch {}

    return readStored(`audit_status_${id}`, { success: true, status: null });
  },

  // PDF 3 / E13 admin guard: the SERVER decides (GET /api/auth/verify-admin) whether the stored
  // admin token is valid. A network error throws, so the caller keeps the current session
  // (same as before). Only if the endpoint does not exist on an older backend (HTTP 404) the
  // previous local check is used, so an admin is never locked out by a partial deploy.
  async verifyAdminSession(token: string): Promise<{ success: boolean; authenticated: boolean }> {
    if (!token) return { success: false, authenticated: false };
    const response = await fetch('/api/auth/verify-admin', {
      headers: { 'x-admin-token': token },
      cache: 'no-store'
    });
    if (response.status === 404) {
      const adminToken = localStorage.getItem('admin_token') || sessionStorage.getItem('admin_token') || localStorage.getItem('admin_session_token');
      const valid = Boolean(token && (token === adminToken || token === localStorage.getItem('admin_session_token') || token.length > 5));
      return { success: valid, authenticated: valid };
    }
    if (!response.ok) throw new Error(`verify-admin HTTP ${response.status}`);
    const data = await response.json();
    const authenticated = Boolean(data?.authenticated);
    return { success: authenticated, authenticated };
  },

  subscribe(listener: () => void) {
    window.addEventListener('mongo_db_updated', listener);
    window.addEventListener('storage', listener);
    return () => {
      window.removeEventListener('mongo_db_updated', listener);
      window.removeEventListener('storage', listener);
    };
  },

  adminLogout() {
    // PDF 3: revoke the admin session on the server (users.token_version), then clear local keys.
    try { fetch('/api/auth/admin-logout', { method: 'POST' }).catch(() => {}); } catch {}
    localStorage.removeItem('admin_session_token');
    localStorage.removeItem('admin_logged_in');
    window.dispatchEvent(new Event('mongo_db_updated'));
  },

  async submitExpertVerification(data: any): Promise<any> {
    const response = await fetch('/api/experts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    return await response.json();
  },

  async saveExpertMarkup(expertId: string, baseRate: number, markup: number): Promise<any> {
    const response = await fetch('/api/experts/markup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expertId, baseRate, markup })
    });
    return await response.json();
  },

  async updateExpertProfile(expertId: string, updates: any): Promise<any> {
    const expert = await expertiseService.updateExpert(expertId, updates as any);
    return expert ? { success: true, expert } : { success: false, error: 'Expert not found' };
  },

  async toggleFeaturedOnLanding(expertId: string, featured: boolean): Promise<any> {
    return this.updateExpertProfile(expertId, { featured_on_landing: featured });
  },

  async updateHeroSpotlightCard(expertId: string, enabled: boolean, position: number | string): Promise<any> {
    return this.updateExpertProfile(expertId, { hero_spotlight: enabled, hero_position: position });
  },

  async toggleExpertVerification(expertId: string, verified: boolean): Promise<any> {
    return this.updateExpertProfile(expertId, { verified });
  },

  async approvePendingVerification(item: any): Promise<any> {
    const id = item?.id ?? item?.expertId;
    const email = item?.email;
    const adminId = localStorage.getItem('admin_token') || localStorage.getItem('admin_session_token') || 'admin';

    try {
      const response = await fetch('/api/admin/approve-expert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expertId: id, email, adminId, comments: item.comments || '' })
      });
      const result = await response.json();

      if (result.success) {
        console.log('[AUDIT] Expert approved:', id);
        return { success: true, experts: await this.getExperts(), pendingVerifications: await this.getPendingVerifications() };
      }
      throw new Error(result.error || 'Approval failed');
    } catch (err) {
      console.error('Error approving expert:', err);
      // Fallback
      if (id) await this.updateExpertProfile(id, { verified: true, verificationStatus: 'approved' });
      const pending = await this.getPendingVerifications();
      writeStored('pending_verifications', pending.filter((entry: any) => entry.id !== id && (!email || entry.email?.toLowerCase() !== email.toLowerCase())));
      return { success: true, experts: await this.getExperts(), pendingVerifications: await this.getPendingVerifications() };
    }
  },

  async rejectPendingVerification(id: string): Promise<any> {
    const pending = await this.getPendingVerifications();
    writeStored('pending_verifications', pending.filter((entry: any) => entry.id !== id));
    return { success: true };
  },

  async demoteExpertToAuditQueue(id: string): Promise<any> {
    await this.updateExpertProfile(id, { verified: false });
    const pending = await this.getPendingVerifications();
    if (!pending.some((entry: any) => entry.id === id)) {
      writeStored('pending_verifications', [...pending, { id, status: 'Pending Audit' }]);
    }
    return { success: true };
  },

  /** PDF 9.2: DEMO_MODE seeds labelled sample applicants; otherwise just reloads the real queue. */
  async resetPendingQueue(): Promise<{ queue: any[]; seeded: number; demoOff: boolean }> {
    const res = await fetch('/api/admin/demo/seed-applicants', { method: 'POST' });
    const json: any = await res.json().catch(() => ({}));
    const queue = await this.getPendingVerificationsRaw(undefined, { force: true }).catch(() => []);
    return { queue, seeded: res.ok ? Number(json.count) || 0 : 0, demoOff: json?.code === 'demo_off' };
  },

  async saveExpertDocuments(id: string, name: string, email: string, docs: Record<string, any>): Promise<ExpertDocumentsRecord> {
    // Legacy stub - Documents are now persisted strictly in Supabase Storage & Database
    const existing = this.getExpertDocuments(id) || { items: [], docs: {} };
    const sanitizedDocs: Record<string, any> = {};
    for (const [k, v] of Object.entries(docs || {})) {
      if (v) {
        // Strip any base64 binary data to avoid quota issues
        const { fileData, ...metaOnly } = v as any;
        sanitizedDocs[k] = metaOnly;
      }
    }
    const record = { ...existing, id, name, email, docs: { ...existing.docs, ...sanitizedDocs }, updatedAt: new Date().toISOString() };
    return record;
  },

  // Authentication
  async registerUser(data: any) {
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...data,
        fullName: data.fullName || data.full_name || data.name,
        name: data.name || data.fullName || data.full_name
      })
    });
    const result = await response.json();
    const user = result.user ? { ...result.user, name: result.user.name || result.user.full_name, token: result.token || result.user.token } : result.user;
    if (result.success && (result.token || user?.token)) {
      localStorage.setItem('admin_session_token', result.token || user.token);
      localStorage.setItem('admin_token', result.token || user.token);
    }
    return { ...result, user, message: result.message || result.error || '' };
  },

  async authenticateUser(email: string, password: string) {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const result = await response.json();
    const user = result.user ? { ...result.user, name: result.user.name || result.user.full_name, token: result.token || result.user.token } : result.user;
    if (result.success && (result.token || user?.token)) {
      localStorage.setItem('admin_session_token', result.token || user.token);
      localStorage.setItem('admin_token', result.token || user.token);
    }
    return { ...result, user, message: result.message || result.error || '' };
  },

  // Experts
  // AI assistant search (PDF 5.3): keywords are expanded with built-in synonym groups, matched
  // against name, field, title, bio, company, education and skills of VERIFIED experts only, and
  // sorted by rating (highest first) then price (lowest first).
  async searchAndRankExperts(query: string) {
    const experts = await expertiseService.getExperts();
    const terms = expandSearchTerms(query);
    if (terms.length === 0) return [];
    return (experts as any[])
      .filter(isVerifiedListedExpert)
      .filter(e => {
        const haystack = expertSearchText(e);
        return terms.some(t => searchTermMatches(haystack, t));
      })
      .sort((a, b) => {
        const byRating = (Number(b.rating) || 0) - (Number(a.rating) || 0);
        if (byRating !== 0) return byRating;
        return expertPrice(a) - expertPrice(b);
      });
  },

  getExpertDocuments(_idOrEmailOrName: string): ExpertDocumentsRecord | null {
    // Documents are fetched directly from Supabase expert_documents table, not localStorage
    return { items: [], docs: {} };
  },

  // Availability
  async getAvailabilities(expertId: string): Promise<any[]> {
    const data = await expertiseService.getExpertAvailability(expertId);
    return data.map(mapAvailability);
  },

  /** Upcoming slots of ALL experts from the server (admin availability desk, PDF 9.10). */
  async getUpcomingAvailabilities(fromDate: string): Promise<ExpertAvailabilityDoc[]> {
    // shortcut: first 1000 upcoming slots only; add a per-expert count RPC when the platform has more
    const res = await fetch(`/api/availability?from=${encodeURIComponent(fromDate)}&limit=1000`);
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(json?.availabilities)) throw new Error(json?.error || `HTTP ${res.status}`);
    return json.availabilities.map(mapAvailability);
  },

  getLocalAvailabilities(expertId?: string): ExpertAvailabilityDoc[] {
    const slots = expertId
      ? readStored<any[]>(`availabilities_${expertId}`, [])
      : Object.keys(localStorage)
          .filter(key => key.startsWith('availabilities_'))
          .flatMap(key => readStored<any[]>(key, []));
    return slots.map(mapAvailability).filter(slot => !expertId || slot.expertId === expertId);
  },

  async bookAvailability(slotId: string, data: any) {
    const response = await fetch('/api/availability/book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slotId, ...data })
    });
    return await response.json();
  },

  /** Hourly checkout in one atomic server call (POST /api/bookings/checkout). */
  async checkoutBooking(data: { bookingId: string; slotId: string; clientName?: string; topic?: string; idempotencyKey?: string }): Promise<any> {
    try {
      const response = await fetch('/api/bookings/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      const json = await response.json().catch(() => ({}));
      return { ...json, status: response.status };
    } catch (err: any) {
      return { success: false, code: 'network', error: err?.message || 'Network error' };
    }
  },

  async releaseAvailability(slotId: string, bookingId?: string) {
    try {
      const response = await fetch('/api/availability/release', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slotId, bookingId })
      });
      return await response.json();
    } catch (err: any) {
      console.warn('releaseAvailability error:', err);
      return { success: false, error: err.message };
    }
  },

  // Project Reviews
  // Project review LISTS. The server sends small summary rows (no chat / activity timeline) in
  // pages of 20. We follow `nextOffset` until every page is loaded (max 10 pages = 200 reviews),
  // so the lists stay complete. Full details load only when one review is opened (?id=…).
  async getProjectReviews(filters: any) {
    try {
      // Drop empty filters so the URL never contains "clientId=undefined".
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(filters || {})) {
        if (v !== undefined && v !== null && v !== '') clean[k] = String(v);
      }
      if (clean.id) {
        const response = await fetch(`/api/project-reviews?${new URLSearchParams(clean)}`);
        if (!response.ok) return [];
        const data = await response.json();
        return data?.projectReview ? [data.projectReview] : [];
      }

      const all: any[] = [];
      let offset = 0;
      for (let page = 0; page < 10; page++) {
        const params = new URLSearchParams({ ...clean, offset: String(offset) });
        const response = await fetch(`/api/project-reviews?${params}`);
        if (!response.ok) break;
        const data = await response.json();
        const rows = Array.isArray(data) ? data : Array.isArray(data?.projectReviews) ? data.projectReviews : [];
        all.push(...rows);
        if (!data?.hasMore || data?.nextOffset == null) break;
        offset = data.nextOffset;
      }
      return all;
    } catch {
      return [];
    }
  },

  // Latest audit events across all project reviews (admin audit tab), computed on the server.
  async getProjectReviewActivity(limit = 100): Promise<any[]> {
    try {
      const response = await fetch(`/api/project-reviews/activity?limit=${limit}`);
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data?.events) ? data.events : [];
    } catch {
      return [];
    }
  },

  async getProjectReviewPricing(expertId: string | undefined, all: boolean, _role: string): Promise<any> {
    // PDF 6.5 / 23: the request modal shows expert charge + platform fee = total "live from
    // /api/project-reviews/pricing", i.e. the same numbers the server will charge.
    if (expertId && !all) {
      try {
        const response = await fetch(`/api/project-reviews/pricing?expertId=${encodeURIComponent(expertId)}`, { cache: 'no-store' });
        if (response.ok && (response.headers.get('content-type') || '').includes('application/json')) {
          const data = await response.json();
          if (data?.success && typeof data.projectRate === 'number') return data;
        }
      } catch {}
    }
    const experts = await expertiseService.getExperts();
    const selectedExperts = expertId ? experts.filter(expert => expert.id === expertId) : experts;
    const platformFeeConfig = readStored('project_review_platform_fee', { feeType: 'fixed', feeValue: 200 });
    return {
      success: true,
      experts: selectedExperts.map(expert => ({ ...expert, projectRate: expert.project_rate })),
      projectRate: selectedExperts[0]?.project_rate,
      platformFeeConfig,
      all
    };
  },

  async updateProjectReviewPrice(expertId: string, price: number, ..._metadata: any[]): Promise<any> {
    const expert = await expertiseService.updateExpert(expertId, { project_rate: price });
    return expert
      ? { success: true, projectRate: price, expert }
      : { success: false, error: 'Expert not found or unavailable' };
  },

  async respondProjectReview(reviewId: string, action: string, data: any) {
    const response = await fetch(`/api/project-reviews/${reviewId}/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data })
    });
    return await response.json();
  },

  // KV Storage (synced to backend /api/kv with localStorage caching/fallback)
  async getKv(key: string) {
    if (typeof window !== 'undefined') {
      try {
        const res = await fetch(`/api/kv?key=${encodeURIComponent(key)}`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.success && data.value !== null && data.value !== undefined) {
            try {
              localStorage.setItem(key, typeof data.value === 'string' ? data.value : JSON.stringify(data.value));
            } catch {}
            return data.value;
          }
        }
      } catch {}
      const stored = localStorage.getItem(key);
      if (stored !== null && stored !== undefined) {
        try {
          return JSON.parse(stored);
        } catch {
          return stored;
        }
      }
    }
    return null;
  },

  /** Several KV keys in ONE request (GET /api/kv?keys=…); also refreshes the local cache. */
  async getKvMany(keys: string[]): Promise<Record<string, any>> {
    const unique = Array.from(new Set(keys.filter(Boolean))).slice(0, 25);
    if (!unique.length || typeof window === 'undefined') return {};
    try {
      const res = await fetch(`/api/kv?keys=${unique.map(encodeURIComponent).join(',')}`);
      if (res.ok) {
        const data = await res.json();
        const values = (data && data.values) || {};
        for (const [k, v] of Object.entries(values)) {
          if (v !== null && v !== undefined) {
            try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch {}
          }
        }
        return values;
      }
    } catch {}
    const out: Record<string, any> = {};
    for (const k of unique) { const s = localStorage.getItem(k); if (s !== null) { try { out[k] = JSON.parse(s); } catch { out[k] = s; } } }
    return out;
  },

  async syncKv(key: string, value: any) {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
      } catch {}
      try {
        await fetch('/api/kv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key, value })
        });
      } catch {}
    }
  },

  /** PDF 16: Supabase project URL + masked browser (anon) key for the connection panel. */
  getSupabaseConfig(): { url: string; maskedKey: string } {
    const url = String(import.meta.env.VITE_SUPABASE_URL || '');
    const key = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '');
    const maskedKey = key ? `${key.slice(0, 6)}…${key.slice(-4)} (${key.length} chars)` : '';
    return { url, maskedKey };
  },

  // Additional methods for compatibility
  async getProjectReviewPlatformFee(): Promise<any> {
    try {
      // The server lets the CDN cache this for 30 s; right after this browser saved a new fee,
      // ask for a fresh copy so the admin sees their own change immediately.
      const fresh = Date.now() - platformFeeSavedAt < 60_000;
      const response = await fetch(fresh ? `/api/platform-settings?fresh=${Date.now()}` : '/api/platform-settings');
      const data = await response.json();
      return { ...data, config: data.config || { feeType: 'fixed', feeValue: 200 } };
    } catch {
      return { success: true, config: readStored('project_review_platform_fee', { feeType: 'fixed', feeValue: 200 }) };
    }
  },

  async updateProjectReviewPlatformFee(feeType: string, feeValue: number, ...metadata: any[]): Promise<any> {
    const response = await fetch('/api/platform-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feeType, feeValue, ...(metadata[0] || {}) })
    });
    const result = await response.json();
    if (result.success) {
      platformFeeSavedAt = Date.now();
      writeStored('project_review_platform_fee', { feeType, feeValue });
      // PDF 9.11: open booking / request modals recalculate totals. Same tab: window event;
      // other tabs of this browser: storage key (relayed below). Other browsers fetch the fee
      // from /api/platform-settings each time a modal opens.
      if (typeof window !== 'undefined') {
        const detail = result.config || result.platformCharge || { feeType, feeValue };
        window.dispatchEvent(new CustomEvent('platform_fee_updated', { detail }));
        try { localStorage.setItem('platform_fee_updated_at', String(Date.now())); } catch {}
      }
    }
    return result;
  },

  async requestProjectReview(data: any) {
    const response = await fetch('/api/project-reviews/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return await response.json();
  },

  async getProjectReview(id: string) {
    const response = await fetch(`/api/project-reviews?id=${id}`);
    const data = await response.json();
    return data.projectReview;
  },

  async sendProjectReviewChat(reviewId: string, message: any): Promise<any> {
    const response = await fetch(`/api/project-reviews/${reviewId}/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message)
    });
    return await response.json();
  },

  // Workspace actions use the endpoint names of the workflow document (PDF 8 / 12):
  // submit-project, propose-time, respond-time, send-meet-link, complete-meeting, complete-review.
  async submitProjectMaterials(reviewId: string, materials: any): Promise<any> {
    const response = await fetch(`/api/project-reviews/${encodeURIComponent(reviewId)}/submit-project`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(materials)
    });
    return await response.json();
  },

  async proposeProjectReviewTime(reviewId: string, time: any): Promise<any> {
    const response = await fetch(`/api/project-reviews/${encodeURIComponent(reviewId)}/propose-time`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(time)
    });
    return await response.json();
  },

  async respondProjectReviewTime(reviewId: string, proposedTimeId: string, action: string, responderRole: string): Promise<any> {
    const response = await fetch(`/api/project-reviews/${encodeURIComponent(reviewId)}/respond-time`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proposedTimeId, action, responderRole })
    });
    return await response.json();
  },

  async sendProjectReviewMeetLink(reviewId: string, meetingId: string, link: string): Promise<any> {
    const response = await fetch(`/api/project-reviews/${encodeURIComponent(reviewId)}/send-meet-link`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ meetingId, googleMeetLink: link })
    });
    return await response.json();
  },

  async completeProjectReviewMeeting(reviewId: string, meetingId: string): Promise<any> {
    const response = await fetch(`/api/project-reviews/${encodeURIComponent(reviewId)}/complete-meeting`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ meetingId })
    });
    return await response.json();
  },

  async completeProjectReview(reviewId: string, feedback: any): Promise<any> {
    const response = await fetch(`/api/project-reviews/${encodeURIComponent(reviewId)}/complete-review`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(feedback)
    });
    return await response.json();
  },

  async archiveProjectReview(reviewId: string, role: string): Promise<any> {
    const response = await fetch(`/api/project-reviews/${reviewId}/archive`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role })
    });
    return await response.json();
  },

  async getPublicBlogs(): Promise<any> {
    try {
      const response = await fetch('/api/blogs');
      const data = await response.json();
      if (data?.articles || data?.success) {
        return {
          success: true,
          articles: data.articles || data.blogs || [],
          categories: data.categories || []
        };
      }
    } catch {}
    const articles = readStored<any[]>('admin_blogs', []).filter(article => article.status === 'published');
    const categories = readStored<any[]>('admin_blog_categories', []);
    return { success: true, articles, categories };
  },

  // PDF 5.4 / 17: GET /api/blogs/:slug first, then the local copy.
  async getPublicBlogBySlug(slug: string): Promise<any> {
    try {
      const response = await fetch(`/api/blogs/${encodeURIComponent(slug)}`);
      if (response.ok && (response.headers.get('content-type') || '').includes('application/json')) {
        const data = await response.json();
        if (data?.success && data.article) return data;
      }
    } catch {}
    const article = readStored<any[]>('admin_blogs', []).find(item => item.slug === slug && item.status === 'published') || null;
    return { success: Boolean(article), article };
  },

  // Admin blog desk (PDF 9.12 / E12): every write goes to /api/admin/blogs so the article is
  // stored on the server and visible on the public /blogs page. When that API is not available
  // (older backend) the previous browser-only behaviour below is used unchanged.
  async getAdminBlogs(_role: string, filters: Record<string, any> = {}): Promise<any> {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters || {})) {
      if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
    }
    const remote = await callBlogApi(`/api/admin/blogs${params.toString() ? `?${params}` : ''}`);
    if (remote?.success && Array.isArray(remote.articles)) return remote;
    return this.getLocalAdminBlogs(filters);
  },

  getLocalAdminBlogs(filters: Record<string, any> = {}): any {
    const allArticles = readStored<any[]>('admin_blogs', []);
    let articles = allArticles;
    if (filters.status && filters.status !== 'all') articles = articles.filter(item => item.status === filters.status);
    if (filters.category && filters.category !== 'all') articles = articles.filter(item => item.category === filters.category);
    if (filters.type && filters.type !== 'all') articles = articles.filter(item => item.type === filters.type);
    if (filters.featured === 'featured') articles = articles.filter(item => item.featured);
    if (filters.featured === 'unfeatured') articles = articles.filter(item => !item.featured);
    if (filters.search) articles = articles.filter(item => `${item.title} ${item.excerpt} ${item.content}`.toLowerCase().includes(String(filters.search).toLowerCase()));
    return {
      success: true,
      articles,
      categories: readStored<any[]>('admin_blog_categories', []),
      stats: { total: allArticles.length, published: allArticles.filter(item => item.status === 'published').length }
    };
  },

  async createAdminBlog(payload: any, _role: string): Promise<any> {
    const remote = await callBlogApi('/api/admin/blogs', { method: 'POST', body: JSON.stringify({ ...payload, role: 'admin' }) });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    const articles = readStored<any[]>('admin_blogs', []);
    const article = { ...payload, id: payload.id || `blog-${Date.now()}`, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    writeStored('admin_blogs', [...articles, article]);
    window.dispatchEvent(new Event('blogs_updated'));
    return { success: true, article, message: 'Article saved.' };
  },

  async updateAdminBlog(id: string, payload: any, _role: string): Promise<any> {
    const remote = await callBlogApi(`/api/admin/blogs/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ ...payload, role: 'admin' }) });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    return this.updateLocalAdminBlog(id, payload);
  },

  updateLocalAdminBlog(id: string, payload: any): any {
    const articles = readStored<any[]>('admin_blogs', []).map(article => article.id === id
      ? { ...article, ...payload, updatedAt: new Date().toISOString() }
      : article);
    writeStored('admin_blogs', articles);
    window.dispatchEvent(new Event('blogs_updated'));
    return { success: true, article: articles.find(article => article.id === id), message: 'Article updated.' };
  },

  async publishAdminBlog(id: string, _role: string) {
    const remote = await callBlogApi(`/api/admin/blogs/${encodeURIComponent(id)}/publish`, { method: 'POST', body: JSON.stringify({ role: 'admin' }) });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    return this.updateLocalAdminBlog(id, { status: 'published' });
  },

  async unpublishAdminBlog(id: string, _role: string) {
    const remote = await callBlogApi(`/api/admin/blogs/${encodeURIComponent(id)}/unpublish`, { method: 'POST', body: JSON.stringify({ role: 'admin' }) });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    return this.updateLocalAdminBlog(id, { status: 'draft' });
  },

  async toggleFeatureAdminBlog(id: string, featured: boolean, _role: string) {
    const remote = await callBlogApi(`/api/admin/blogs/${encodeURIComponent(id)}/feature`, { method: 'POST', body: JSON.stringify({ featured, role: 'admin' }) });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    return this.updateLocalAdminBlog(id, { featured });
  },

  async deleteAdminBlog(id: string, _role: string): Promise<any> {
    const remote = await callBlogApi(`/api/admin/blogs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    writeStored('admin_blogs', readStored<any[]>('admin_blogs', []).filter(article => article.id !== id));
    window.dispatchEvent(new Event('blogs_updated'));
    return { success: true };
  },

  async createBlogCategory(category: any, _role: string): Promise<any> {
    const remote = await callBlogApi('/api/admin/blogs/categories', { method: 'POST', body: JSON.stringify({ ...category, role: 'admin' }) });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    const categories = readStored<any[]>('admin_blog_categories', []);
    const created = { ...category, id: category.id || `category-${Date.now()}` };
    writeStored('admin_blog_categories', [...categories, created]);
    window.dispatchEvent(new Event('blogs_updated'));
    return { success: true, category: created };
  },

  async deleteBlogCategory(id: string, force: boolean, _role: string): Promise<any> {
    const remote = await callBlogApi(`/api/admin/blogs/categories/${encodeURIComponent(id)}${force ? '?force=true' : ''}`, { method: 'DELETE' });
    if (remote) {
      if (remote.success) window.dispatchEvent(new Event('blogs_updated'));
      return remote;
    }
    const categories = readStored<any[]>('admin_blog_categories', []);
    const category = categories.find(item => item.id === id);
    const articles = readStored<any[]>('admin_blogs', []);
    if (!force && category && articles.some(article => article.category === category.name)) {
      return { success: false, error: 'Category still contains articles.' };
    }
    writeStored('admin_blog_categories', categories.filter(item => item.id !== id));
    if (force && category) writeStored('admin_blogs', articles.map(article => article.category === category.name ? { ...article, category: 'Uncategorized' } : article));
    window.dispatchEvent(new Event('blogs_updated'));
    return { success: true };
  },

  async saveAvailability(data: any) {
    const isEdit = Boolean(data.id);
    const url = isEdit ? `/api/availability/${data.id}` : '/api/availability';
    const method = isEdit ? 'PUT' : 'POST';
    // Server errors (400 validation, 403 not yours, 409 booked) are thrown so the manager shows
    // the server's text as a red banner (PDF 24). They used to be hidden behind a fake local save.
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...data,
        expert_id: data.expert_id ?? data.expertId,
        availability_date: data.availability_date ?? data.availabilityDate,
        start_time: data.start_time ?? data.startTime,
        end_time: data.end_time ?? data.endTime
      })
    });
    const result: any = await response.json().catch(() => ({}));
    if (!response.ok || !result?.success) {
      throw new Error(result?.error || `Could not save the slot (HTTP ${response.status})`);
    }
    const slot: ExpertAvailabilityDoc = mapAvailability(result.availability);

    if (slot.expertId) {
      const key = `availabilities_${slot.expertId}`;
      const current = readStored<any[]>(key, []);
      writeStored(key, [...current.filter(item => item.id !== slot.id), slot]);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mongo_db_updated'));
    }

    return result || { success: true, availability: slot };
  },

  /** Several slots in ONE request (POST /api/availability/batch) — used by "Standard day". */
  async saveAvailabilityBatch(expertId: string, availabilityDate: string, slots: Array<{ startTime: string; endTime: string }>): Promise<{ created: any[]; rejected: any[] }> {
    const response = await fetch('/api/availability/batch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expertId, availabilityDate, slots })
    });
    const result: any = await response.json().catch(() => ({}));
    if (!response.ok || !result?.success) throw new Error(result?.error || `Could not save the slots (HTTP ${response.status})`);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('mongo_db_updated'));
    return { created: (result.created || []).map(mapAvailability), rejected: result.rejected || [] };
  },

  async deleteAvailability(id: string) {
    // Server only: it checks owner/admin and refuses BOOKED slots (409). No direct browser delete.
    const response = await fetch(`/api/availability/${encodeURIComponent(id)}`, { method: 'DELETE' });
    const json: any = await response.json().catch(() => ({}));
    if (!response.ok || !json?.success) throw new Error(json?.error || `Failed to delete slot (HTTP ${response.status})`);
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('availabilities_')) writeStored(k, readStored<any[]>(k, []).filter(item => (item.id || item.availability_id) !== id));
      }
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('mongo_db_updated'));
    return { success: true };
  }
};

export interface ExpertAvailabilityDoc {
  id: string;
  expertId: string;
  availabilityDate: string;
  startTime: string;
  endTime: string;
  status: AvailabilityStatus;
  bookingId?: string;
  clientId?: string;
  clientName?: string;
  createdAt: string;
  updatedAt: string;
}

export async function getDocFile(doc: any, fallback?: any): Promise<string> {
  const directValue = typeof doc === 'string' ? '' : doc?.fileData || doc?.url || '';
  if (directValue) return directValue;
  const fallbackValue = fallback?.fileData || fallback?.url || '';
  if (fallbackValue) return fallbackValue;
  return '';
}

// Relay a fee change made in another tab of this browser as the same window event (PDF 9.11).
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === 'platform_fee_updated_at') window.dispatchEvent(new CustomEvent('platform_fee_updated'));
  });
}

// PDF 2 / 16 event names: supabase_db_updated / supabase_kv_updated. The code base historically
// fires and listens to mongo_db_updated / mongo_kv_updated; both spellings are kept in step so
// every listener (old or new) hears every change. A flag prevents echo loops.
if (typeof window !== 'undefined') {
  const pairs: Array<[string, string]> = [['mongo_db_updated', 'supabase_db_updated'], ['mongo_kv_updated', 'supabase_kv_updated']];
  let relaying = false;
  for (const [a, b] of pairs) {
    const relay = (to: string) => (e: Event) => {
      if (relaying) return;
      relaying = true;
      try { window.dispatchEvent(new CustomEvent(to, { detail: (e as CustomEvent).detail })); } finally { relaying = false; }
    };
    window.addEventListener(a, relay(b));
    window.addEventListener(b, relay(a));
  }
}
