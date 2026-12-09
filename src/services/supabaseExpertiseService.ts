// Supabase-based Expertise Service
import { cached, invalidate, wroteRecently } from '../lib/requestCache';
import { COLUMNS } from '../lib/columns';
import { notifyServiceDown } from '../lib/serviceStatus';

// ---------------------------------------------------------------------------
// EGRESS NOTES (why this file looks the way it does)
// - Expert lists are read through the database function get_experts_list(), which returns
//   every expert WITHOUT the heavy base64 file data that used to live in experts.documents.
//   (SQL: supabase/egress-fix/01_slim_read_functions.sql)
// - If that function is not installed yet, we fall back to a plain list query WITHOUT the documents
//   column (COLUMNS.EXPERT_LIST), so nothing breaks and the response stays small.
// - Results are cached for EXPERTS_TTL_MS and concurrent callers share one request.
// - Every write calls invalidate('experts') so the next read is fresh (no stale data).
// ---------------------------------------------------------------------------
const EXPERTS_TTL_MS = 60_000;

/** True when PostgREST says the RPC function doesn't exist (SQL not run yet). */
const isMissingFunction = (error: any) =>
  !!error && (error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message || ''));

/** Logs a failed Supabase call clearly instead of hiding it. */
const logSupabaseError = (where: string, error: any) => {
  if (error) console.error(`[experts] ${where} failed:`, error.message || error, error.code ? `(code ${error.code})` : '');
};

async function loadExpertsSlim(fresh = false): Promise<Expert[] | null> {
  // 1) Preferred: our server's cached list (/api/experts/list). It is cached for 60 s on the server
  //    and by the CDN, so most page loads don't touch the database at all. Right after this browser
  //    saved something we add ?fresh=… so the user sees their own change immediately.
  try {
    // Admin portal needs every expert (pricing, spotlight, KYC context): admin-only ?all=1, never
    // CDN-cached. Everyone else gets the public list (verified experts, no phone numbers).
    const isAdminPortal = typeof window !== 'undefined' && /portal=admin/.test(window.location.search) && localStorage.getItem('admin_user_role') === 'admin';
    const base = isAdminPortal ? '/api/experts/list?all=1' : '/api/experts/list';
    const sep = base.includes('?') ? '&' : '?';
    const res = await fetch(fresh || wroteRecently() ? `${base}${sep}fresh=${Date.now()}` : base);
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) return list as Expert[];
    }
  } catch {
    /* server unreachable */
  }
  // QA ALL-003: no direct browser reads of the experts table any more (RLS blocks the anon key,
  // so they only produced 401/42501 console errors). null = "could not load" (not "empty"), so
  // the UI can show an error state instead of "no experts" (QA ALL-002).
  notifyServiceDown();
  return null;
}

async function loadExpertSlimByKey(key: string): Promise<Expert | null> {
  // The server route only (owner/admin get the full record, others the public fields). The direct
  // get_expert_by_key RPC was dropped: it exists only with the optional egress SQL, so on a database
  // without it every status check cost a failed 404 request before reaching this route anyway.
  try {
    const res = await fetch(`/api/experts/${encodeURIComponent(key)}`);
    if (!res.ok) return null;
    return (await res.json()) as Expert;
  } catch {
    return null;
  }
}

/** Cached, slim expert-by-id-or-email lookup used by status checks and login. */
export async function getExpertSlimByKey(key: string, opts: { force?: boolean } = {}): Promise<Expert | null> {
  const clean = (key || '').trim();
  if (!clean) return null;
  const cacheKey = `experts:one:${clean.toLowerCase()}`;
  if (opts.force) invalidate(cacheKey);
  return cached(cacheKey, 15_000, () => loadExpertSlimByKey(clean));
}

export interface Expert {
  id: string;
  name: string;
  field: string;
  years_of_experience?: number;
  base_rate?: number;
  admin_markup?: number;
  rate?: number;
  project_rate?: number;
  rating?: number;
  total_sessions?: number;
  verified?: boolean;
  initials?: string;
  title?: string;
  phone?: string;
  email?: string;
  bio?: string;
  skills?: string[];
  documents?: any;
  created_at?: string;
  updated_at?: string;
}

export interface ExpertAvailability {
  id: string;
  expert_id: string;
  availability_date: string;
  start_time: string;
  end_time: string;
  status: 'AVAILABLE' | 'BOOKED' | 'DISABLED';
  booking_id?: string;
  client_id?: string;
  client_name?: string;
  created_at?: string;
  updated_at?: string;
}

const EXPERTISE_STORAGE_KEY = 'mentora_expertise_data';

export const expertiseService = {
  // Helper to fetch from local API if Supabase table is unavailable
  async getLocalExperts(): Promise<Expert[]> {
    try {
      const response = await fetch('/api/experts');
      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data) && data.length > 0) return data;
      }
    } catch {}
    return this.loadFromLocalStorage();
  },


  // Get all experts
  // Slim + cached. Pass { force: true } right after a save to skip the cache.
  async getExperts(opts: { force?: boolean } = {}): Promise<Expert[]> {
    try {
      if (opts.force) invalidate('experts:list');
      const data = await cached('experts:list', EXPERTS_TTL_MS, async () => {
        const rows = await loadExpertsSlim(opts.force === true);
        // Don't cache a failure — throw so the next call retries.
        if (rows === null) throw new Error('experts list unavailable');
        return rows;
      });
      if (Array.isArray(data) && data.length > 0) return data;
      return await this.getLocalExperts();
    } catch {
      return await this.getLocalExperts();
    }
  },

  // Get single expert
  async getExpert(id: string): Promise<Expert | null> {
    try {
      const data = await getExpertSlimByKey(id);
      if (data) return data;
    } catch {}

    try {
      const list = await this.getLocalExperts();
      return list.find(e => e.id === id || (e as any)._id === id) || null;
    } catch {
      return null;
    }
  },

  // ALL-003: slots are read through the server only (it decides which columns a caller may see).
  // A failure throws, so the page shows an error instead of an empty or stale calendar.
  async getExpertAvailability(expertId: string, date?: string): Promise<ExpertAvailability[]> {
    const url = `/api/availability?expertId=${encodeURIComponent(expertId)}${date ? `&date=${encodeURIComponent(date)}` : ''}`;
    const res = await fetch(url, { cache: 'no-store' }); // the response allows stale-while-revalidate; a booking window needs the live state
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(json?.availabilities)) throw new Error(json?.error || `Could not load the schedule (HTTP ${res.status}).`);
    return json.availabilities;
  },


  // Create expert
  async createExpert(expert: Partial<Expert>): Promise<Expert | null> {
    // ALL-003: server only (it checks the session and the allowed fields); no direct browser insert.
    try {
      const res = await fetch('/api/experts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(expert)
      });
      if (res.ok) {
        const json = await res.json();
        invalidate('experts');
        return json.expert || json;
      }
    } catch {}
    return null;
  },

  // Update expert
  async updateExpert(id: string, updates: Partial<Expert>): Promise<Expert | null> {
    // Writes go ONLY through the server, which checks the signed session (owner or admin) and the
    // allowed fields. The old direct browser → Supabase update bypassed those checks.
    try {
      const res = await fetch('/api/experts/markup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...updates })
      });
      if (res.ok) {
        invalidate('experts');
        const json = await res.json();
        return json.expert || json;
      }
      console.error('[experts] updateExpert via server API failed: HTTP', res.status);
    } catch (err) {
      console.error('[experts] updateExpert via server API failed:', err);
    }
    return null;
  },

  // Save to local storage (for offline support)
  saveToLocalStorage(experts: Expert[]): void {
    try {
      localStorage.setItem(EXPERTISE_STORAGE_KEY, JSON.stringify(experts));
    } catch (err) {
      console.error('Error saving to localStorage:', err);
    }
  },

  // Load from local storage
  loadFromLocalStorage(): Expert[] {
    try {
      const data = localStorage.getItem(EXPERTISE_STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch (err) {
      console.error('Error loading from localStorage:', err);
      return [];
    }
  }
};
