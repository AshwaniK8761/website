import { getSupabase } from '../supabaseClient';
import { COLUMNS, PAGE } from '../lib/columns';
import { sendRealtimeBroadcast } from '../lib/realtimeBroadcast';
import { startVisibleInterval } from '../lib/polling';

/** B1-4: last known state of the live booking connection ('live' | 'down' | 'unknown'), for checks and support. */
export type RealtimeStatus = 'live' | 'down' | 'unknown';
let realtimeStatus: RealtimeStatus = 'unknown';
function setRealtimeStatus(next: RealtimeStatus) {
  realtimeStatus = next;
  if (typeof window !== 'undefined') {
    (window as any).__mentoraRealtime = next;
    window.dispatchEvent(new CustomEvent('mentora_realtime_status', { detail: next }));
  }
}
export function getRealtimeStatus(): RealtimeStatus { return realtimeStatus; }
import {
  BOOKING_STATUS,
  BookingStatus,
  normalizeBookingStatus
} from '../constants/bookingStatuses';

export type { BookingStatus };

/**
 * Safely parses an Indian Standard Time (IST, UTC+05:30) date and time into UTC ISO timestamptz.
 * Supports "10:00 AM", "12:00 PM", 24-hour "14:30", and ranges like "10:00 AM - 11:00 AM".
 */
export function parseIstDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  durationMinutes: number = 60
): { valid: boolean; scheduledStart?: string; scheduledEnd?: string; error?: string } {
  if (!dateStr || !timeStr) {
    return { valid: false, error: 'Both scheduled date and scheduled time are required.' };
  }

  const cleanDate = dateStr.trim().split('T')[0];
  const dateMatch = cleanDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!dateMatch) {
    return { valid: false, error: 'Invalid date format. Expected YYYY-MM-DD.' };
  }

  const [, yearStr, monthStr, dayStr] = dateMatch;
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  // If a range like "10:00 AM - 11:00 AM", extract the start time
  let cleanTime = timeStr.trim();
  if (cleanTime.includes('-')) {
    cleanTime = cleanTime.split('-')[0].trim();
  }

  let hours = 0;
  let minutes = 0;

  // 12-hour format with AM/PM
  const match12 = cleanTime.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (match12) {
    let h = parseInt(match12[1], 10);
    minutes = parseInt(match12[2], 10);
    const meridiem = match12[3].toUpperCase();
    if (meridiem === 'PM' && h < 12) h += 12;
    if (meridiem === 'AM' && h === 12) h = 0;
    hours = h;
  } else {
    // 24-hour format
    const match24 = cleanTime.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (match24) {
      hours = parseInt(match24[1], 10);
      minutes = parseInt(match24[2], 10);
    } else {
      return { valid: false, error: `Invalid time format: "${timeStr}". Expected "10:00 AM" or "14:00".` };
    }
  }

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return { valid: false, error: `Time values out of range: hours ${hours}, minutes ${minutes}.` };
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  // IST is UTC+05:30
  const istIsoStr = `${pad(year)}-${pad(month)}-${pad(day)}T${pad(hours)}:${pad(minutes)}:00+05:30`;
  const startDate = new Date(istIsoStr);

  if (isNaN(startDate.getTime())) {
    return { valid: false, error: 'Could not compute valid UTC timestamp from date and time.' };
  }

  const scheduledStart = startDate.toISOString();
  const endDate = new Date(startDate.getTime() + (durationMinutes || 60) * 60000);
  const scheduledEnd = endDate.toISOString();

  return { valid: true, scheduledStart, scheduledEnd };
}

export interface ConsultationBooking {
  payout?: number;
  expert_payout?: number;
  payout_transferred?: boolean;
  id: string;
  client_id: string;
  client_name: string;
  client_email: string;
  expert_id: string;
  expert_name: string;
  expert_email: string;
  topic: string;
  scheduled_date: string;
  scheduled_time: string;
  scheduled_start?: string;
  scheduled_end?: string;
  duration_minutes: number;
  package_type: string;
  value: number;
  price?: number;
  status: BookingStatus | string;
  meet_link?: string | null;
  meeting_link?: string | null;
  meeting_link_sent_at?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;

  // Soft-delete flags per portal role
  deleted_by_client?: boolean;
  deleted_by_expert?: boolean;
  deleted_by_admin?: boolean;
  deletedByClient?: boolean;
  deletedByExpert?: boolean;
  deletedByAdmin?: boolean;

  // Normalized frontend aliases for backward compatibility with existing components
  client: string;
  clientEmail: string;
  clientId: string;
  expert: string;
  expertEmail: string;
  expertId: string;
  when: string;
  date: string;
  time: string;
  duration: number;
  rate: number;
  type: string;
  meetUrl: string;
  completed: boolean;
  isLive: boolean;
  reviewed?: boolean;
  payoutTransferred?: boolean;
}

export interface CreateBookingInput {
  id?: string;
  clientId?: string;
  client_id?: string;
  clientName?: string;
  client_name?: string;
  clientEmail?: string;
  client_email?: string;
  expertId?: string;
  expert_id?: string;
  expertName?: string;
  expert_name?: string;
  expertEmail?: string;
  expert_email?: string;
  topic?: string;
  date?: string;
  scheduledDate?: string;
  scheduled_date?: string;
  time?: string;
  timeSlot?: string;
  scheduledTime?: string;
  scheduled_time?: string;
  durationMinutes?: number;
  duration_minutes?: number;
  packageType?: string;
  package_type?: string;
  value?: number;
  price?: number;
  rate?: number;
  status?: string;
  meetLink?: string;
  meet_link?: string;
  notes?: string;
  when?: string;
  [key: string]: any;
}

/**
 * Normalizes any Supabase bookings row or legacy booking object into
 * a standardized ConsultationBooking object.
 */
export function normalizeBooking(row: any): ConsultationBooking {
  const id = String(row.id || '');
  const clientId = String(row.client_id || row.clientId || '');
  const clientName = String(row.client_name || row.clientName || row.client || 'Client');
  const clientEmail = String(row.client_email || row.clientEmail || '').toLowerCase();
  
  const expertId = String(row.expert_id || row.expertId || '');
  const expertName = String(row.expert_name || row.expertName || row.expert || 'Expert');
  const expertEmail = String(row.expert_email || row.expertEmail || '').toLowerCase();

  const topic = String(row.topic || row.notes || 'Consultation');
  
  // Parse date and time from various formats
  let scheduledDate = String(row.scheduled_date || row.booking_date || row.date || '');
  let scheduledTime = String(row.scheduled_time || row.start_time || row.timeSlot || row.time || '');

  if (!scheduledDate && row.when && row.when.includes(',')) {
    const parts = row.when.split(',');
    scheduledDate = parts[0]?.trim() || '';
    if (!scheduledTime && parts[1]) {
      scheduledTime = parts[1]?.trim() || '';
    }
  }

  const durationMinutes = Number(row.duration_minutes || row.durationMinutes || row.duration || 60);
  const packageType = String(row.package_type || row.packageType || row.type || 'Hourly Consultation');
  const rawValue = Number(row.value !== undefined ? row.value : (row.price !== undefined ? row.price : (row.rate !== undefined ? row.rate : 600)));
  const value = isNaN(rawValue) ? 600 : rawValue;

  const rawStatus = String(row.status || BOOKING_STATUS.PENDING);
  const normalizedStatus = normalizeBookingStatus(rawStatus);
  const meetUrl = String(row.meet_link || row.meeting_link || row.meetUrl || '');

  // Normalized composite 'when' string e.g. "2026-10-26, 10:00 AM"
  const whenStr = (scheduledDate && scheduledTime)
    ? `${scheduledDate}, ${scheduledTime}`
    : (row.when || scheduledDate || scheduledTime || 'Scheduled Time');

  const isCompleted = normalizedStatus === BOOKING_STATUS.COMPLETED || rawStatus.toLowerCase().includes('complete') || row.completed === true;
  const isLive = !isCompleted && (rawStatus.toLowerCase().includes('live') || row.isLive === true);

  const deletedByClient = row.deleted_by_client === true || row.deletedByClient === true;
  const deletedByExpert = row.deleted_by_expert === true || row.deletedByExpert === true;
  const deletedByAdmin = row.deleted_by_admin === true || row.deletedByAdmin === true;

  return {
    id,
    client_id: clientId,
    client_name: clientName,
    client_email: clientEmail,
    expert_id: expertId,
    expert_name: expertName,
    expert_email: expertEmail,
    topic,
    scheduled_date: scheduledDate,
    scheduled_time: scheduledTime,
    scheduled_start: row.scheduled_start || undefined,
    scheduled_end: row.scheduled_end || undefined,
    duration_minutes: durationMinutes,
    package_type: packageType,
    value,
    price: value,
    status: rawStatus,
    meet_link: meetUrl || null,
    meeting_link: meetUrl || null,
    meeting_link_sent_at: row.meeting_link_sent_at || null,
    // Session Ops (PDF 6.3 / 9.6): expert payout = 85 % of the price, stored on the booking
    payout: Number(row.expert_payout ?? row.payout ?? Math.round(value * 0.85)),
    expert_payout: Number(row.expert_payout ?? row.payout ?? Math.round(value * 0.85)),
    payoutTransferred: Boolean(row.payout_transferred ?? row.payoutTransferred ?? false),
    payout_transferred: Boolean(row.payout_transferred ?? row.payoutTransferred ?? false),
    notes: row.notes || topic,
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
    deleted_by_client: deletedByClient,
    deleted_by_expert: deletedByExpert,
    deleted_by_admin: deletedByAdmin,
    deletedByClient,
    deletedByExpert,
    deletedByAdmin,

    // Aliases for component compatibility
    client: clientName,
    clientEmail,
    clientId,
    expert: expertName,
    expertEmail,
    expertId,
    when: whenStr,
    date: scheduledDate,
    time: scheduledTime,
    duration: durationMinutes,
    rate: value,
    type: packageType,
    meetUrl,
    completed: isCompleted,
    isLive,
    reviewed: row.reviewed === true
  };
}

/**
 * Role-scoped soft-delete persistence helpers.
 * Ensures soft-deleted bookings stay hidden per role across reloads and real-time events.
 */
export function isClientRoleDeleted(id: string, email?: string): boolean {
  if (!id) return false;
  try {
    const cleanEmail = (email || '').toLowerCase().trim();
    const keys = [
      cleanEmail ? `client_deleted_sessions_${cleanEmail}` : '',
      'client_deleted_sessions'
    ].filter(Boolean);
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.includes(id)) return true;
      }
    }
  } catch {}
  return false;
}

export function isExpertRoleDeleted(id: string, email?: string): boolean {
  if (!id) return false;
  try {
    const cleanEmail = (email || '').toLowerCase().trim();
    const keys = [
      cleanEmail ? `expert_deleted_sessions_${cleanEmail}` : '',
      'expert_deleted_sessions'
    ].filter(Boolean);
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.includes(id)) return true;
      }
    }
  } catch {}
  return false;
}

export function recordRoleDeleted(id: string, role: string, email?: string): void {
  if (!id) return;
  try {
    const r = (role || 'admin').toLowerCase();
    const cleanEmail = (email || '').toLowerCase().trim();
    if (r !== 'client' && r !== 'expert') return;
    let key: string;
    if (r === 'client') {
      key = cleanEmail ? `client_deleted_sessions_${cleanEmail}` : 'client_deleted_sessions';
    } else {
      key = cleanEmail ? `expert_deleted_sessions_${cleanEmail}` : 'expert_deleted_sessions';
    }
    const raw = localStorage.getItem(key);
    const existing = raw ? JSON.parse(raw) : [];
    const next = Array.from(new Set([...existing, id]));
    localStorage.setItem(key, JSON.stringify(next));
  } catch {}
}

/**
 * Fetches all bookings for a client by ID and/or email.
 */
export async function fetchClientBookings(
  clientId: string,
  clientEmail?: string,
  _bookingIds?: string[]
): Promise<ConsultationBooking[]> {
  // ALL-002 / ALL-003: the server is the only source. No direct Supabase read and no old copy
  // from this browser; a failure throws so the page can say "could not load" instead of
  // showing an empty or stale list.
  const cleanEmail = (clientEmail || '').toLowerCase().trim();
  const cleanId = (clientId || '').trim();
  const params = new URLSearchParams();
  if (cleanId) params.append('clientId', cleanId);
  if (cleanEmail) params.append('clientEmail', cleanEmail);
  params.append('role', 'client');
  const list = await readBookingsFromApi(`/api/bookings?${params.toString()}`);
  return list.map(normalizeBooking).filter(b => !b.deletedByClient && !isClientRoleDeleted(b.id, cleanEmail));
}

/** GET /api/bookings and return the rows, or throw a readable error (network, 401, 5xx, bad body). */
export class BookingsLoadError extends Error {}
async function readBookingsFromApi(url: string): Promise<any[]> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new BookingsLoadError('Could not reach the server. Check your connection and try again.');
  }
  const json: any = await res.json().catch(() => ({}));
  const list = json?.bookings || json?.data;
  if (res.status === 401) throw new BookingsLoadError('Your session has ended. Please sign in again.');
  if (!res.ok || !json?.success || !Array.isArray(list)) {
    throw new BookingsLoadError(json?.error ? String(json.error) : `Could not load sessions (error ${res.status}).`);
  }
  return list;
}

/**
 * Fetches bookings for an expert by ID and/or email, optionally filtering by status.
 */
export async function fetchExpertBookings(
  expertId: string,
  expertEmail?: string,
  statusFilter?: 'pending' | 'accepted' | 'all',
  expertUserId?: string
): Promise<ConsultationBooking[]> {
  // ALL-002 / ALL-003: server only; failures throw (see fetchClientBookings).
  const cleanEmail = (expertEmail || '').toLowerCase().trim();
  const cleanId = (expertId || '').trim();
  const cleanUserId = (expertUserId || '').trim();
  const params = new URLSearchParams();
  if (cleanId) params.append('expertId', cleanId);
  if (cleanEmail) params.append('expertEmail', cleanEmail);
  if (cleanUserId) params.append('expertUserId', cleanUserId);
  params.append('role', 'expert');
  const list = await readBookingsFromApi(`/api/bookings?${params.toString()}`);
  const normalized = list.map(normalizeBooking).filter(b => !b.deletedByExpert && !isExpertRoleDeleted(b.id, cleanEmail));
  if (statusFilter === 'pending') {
    return normalized.filter(b => (b.status || '').toLowerCase().includes('pending'));
  }
  if (statusFilter === 'accepted') {
    return normalized.filter(b => { const st = (b.status || '').toLowerCase(); return st.includes('accept') || st.includes('confirmed'); });
  }
  return normalized;
}

/**
 * Fetches all bookings across the platform for the Admin Ops Desk.
 */
export async function fetchAllBookingsForAdmin(): Promise<ConsultationBooking[]> {
  // ALL-002 / ALL-003: server only, all pages; any failed page throws (no partial list shown as complete).
  // shortcut: loads at most 10 x 500 bookings; move Session Ops to server-side filters past that.
  const list: any[] = [];
  for (let offset = 0; offset < 5000; offset += 500) {
    const page = await readBookingsFromApi(`/api/bookings?role=admin&limit=500&offset=${offset}`);
    list.push(...page);
    if (page.length < 500) break;
  }
  return list.map(normalizeBooking).filter(b => !b.deletedByAdmin);
}

/**
 * Updates booking status (e.g. 'accepted', 'rejected', 'completed', 'live') and extra fields.
 */
export async function updateBookingStatus(
  bookingId: string,
  status: BookingStatus | string,
  extraFields: Record<string, any> = {},
  callerInfo: { userId?: string; userEmail?: string; userRole?: string } = {}
): Promise<{ success: boolean; error?: string; booking?: ConsultationBooking }> {
  try {
    const canonicalStatus = normalizeBookingStatus(status);
    
    // Whitelist and map only valid columns in Supabase bookings table schema
    const payload: Record<string, any> = {
      status: canonicalStatus,
      updated_at: new Date().toISOString()
    };

    const meet = extraFields.meet_link ?? extraFields.meeting_link ?? extraFields.meetUrl ?? extraFields.meetLink;
    if (meet !== undefined) {
      payload.meet_link = meet;
      payload.meeting_link = meet;
    }
    const sentAt = extraFields.meeting_link_sent_at ?? extraFields.meetingLinkSentAt;
    if (sentAt !== undefined) {
      payload.meeting_link_sent_at = sentAt;
    } else if (meet !== undefined && meet) {
      payload.meeting_link_sent_at = new Date().toISOString();
    }
    if (extraFields.notes !== undefined) payload.notes = extraFields.notes;
    if (extraFields.scheduled_date !== undefined) payload.scheduled_date = extraFields.scheduled_date;
    if (extraFields.scheduled_time !== undefined) payload.scheduled_time = extraFields.scheduled_time;
    if (extraFields.scheduled_start !== undefined) payload.scheduled_start = extraFields.scheduled_start;
    if (extraFields.scheduled_end !== undefined) payload.scheduled_end = extraFields.scheduled_end;
    if (extraFields.duration_minutes !== undefined) payload.duration_minutes = extraFields.duration_minutes;
    if (extraFields.deleted_by_client !== undefined) payload.deleted_by_client = extraFields.deleted_by_client;
    if (extraFields.deleted_by_expert !== undefined) payload.deleted_by_expert = extraFields.deleted_by_expert;
    if (extraFields.deleted_by_admin !== undefined) payload.deleted_by_admin = extraFields.deleted_by_admin;

    console.log('🔄 [BOOKINGS UPDATE] Updating booking status:', { bookingId, status: canonicalStatus, payload });

    // DATA-02 / ALL-003: the server is the only write path. The old direct Supabase fallback was
    // blocked by RLS ("0 rows, no error") and then reported success, so accept / decline / Meet
    // link could show "saved" when nothing was saved.
    let res: Response;
    try {
      res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {
      return { success: false, error: 'Could not reach the server. Nothing was changed; please try again.' };
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success || !json?.booking) {
      return { success: false, error: json?.error || `The change was not saved (error ${res.status}).` };
    }
    const updatedBookingData = json.booking;

    // Broadcast update across cross-portal channels
    try {
      broadcastBookingUpdate(normalizeBooking(updatedBookingData));
    } catch (bcErr) {
      console.warn('[BOOKINGS UPDATE] Broadcast note:', bcErr);
    }

    return { success: true, booking: normalizeBooking(updatedBookingData) };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Soft-deletes a booking for the caller's role (client, expert, or admin).
 * NEVER hard-deletes the row or touches other portals' visibility.
 */
export async function deleteBooking(
  bookingId: string,
  callerInfo: { userId?: string; userEmail?: string; userRole?: string } = {}
): Promise<{ success: boolean; error?: string }> {
  try {
    const role = (callerInfo.userRole || 'admin').toLowerCase().trim();
    console.log(`🗑️ [BOOKINGS SOFT-DELETE] Soft-deleting booking ${bookingId} for role: ${role}`);

    const updateField = role === 'admin'
      ? { deleted_by_admin: true, updated_at: new Date().toISOString() }
      : role === 'expert'
        ? { deleted_by_expert: true, updated_at: new Date().toISOString() }
        : { deleted_by_client: true, updated_at: new Date().toISOString() };

    // ALL-003: server only; the row is hidden only after the server confirms the save.
    let res: Response;
    try {
      res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role })
      });
    } catch {
      return { success: false, error: 'Could not reach the server. Nothing was removed; please try again.' };
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `The booking could not be removed (error ${res.status}).` };
    }

    // (was: success reported even when nothing was saved; the row is hidden only after a real save)
    recordRoleDeleted(bookingId, role, callerInfo.userEmail);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Listens for "booking changed" broadcast signals and re-reads that booking from the server (RT-01).
 * Re-reads are debounced per booking id; nothing from the message itself is applied.
 */
export function subscribeToBookingsRealtime({
  channelName = 'bookings-realtime-channel',
  filter,
  onInsert,
  onUpdate,
  onDelete,
  onLiveDown,
  liveDownRefreshMs = 30_000
}: {
  channelName?: string;
  /**
   * B1-4: called every `liveDownRefreshMs` (only while the tab is visible) when the live
   * connection is NOT working (blocked, timed out, closed, or Realtime is off in Supabase), so the
   * other portal's changes still show up within about 30 s instead of the 5-minute safety refresh.
   * It never runs while the live connection is healthy, so it adds no traffic in normal use.
   */
  onLiveDown?: () => void;
  liveDownRefreshMs?: number;
  /**
   * Row filter, e.g. "client_email=eq.ana@x.com". Without it, EVERY booking change in the whole
   * table is pushed to this browser (other users' data too). Only the admin should omit it.
   * Note: Supabase cannot filter DELETE events, so filtered listeners don't get deletes — the
   * 60 s refresh picks those up (bookings are normally soft-deleted, i.e. updated, anyway).
   */
  filter?: string;
  onInsert?: (booking: ConsultationBooking) => void;
  onUpdate?: (booking: ConsultationBooking) => void;
  onDelete?: (deletedId: string) => void;
}): () => void {
  // RT-01: the anon key cannot receive postgres_changes on bookings (RLS), so that listener never
  // fired and is gone. Broadcast messages can be sent by anyone who has the public anon key, so
  // their payload is NEVER applied (it could carry a fake status or a fake Meet link). A message
  // only means "booking X may have changed": we re-read X from the server, which returns it only
  // if this signed-in user may see it.
  void filter; void onInsert; void onDelete;
  const pending = new Set<string>();
  const reread = (rawId: unknown) => {
    const id = String(rawId || '');
    if (!id || !onUpdate || pending.has(id) || !/^[\w.@-]{1,100}$/.test(id)) return;
    pending.add(id);
    setTimeout(async () => {
      try {
        const rows = await readBookingsFromApi(`/api/bookings?id=${encodeURIComponent(id)}&limit=1`);
        if (rows[0]) onUpdate(normalizeBooking(rows[0]));
      } catch { /* not ours, or the server is down: the regular refresh will catch up */ }
      finally { pending.delete(id); }
    }, 250);
  };

  let stopped = false;
  let cleanup: (() => void) | null = null;
  let live = false;
  let liveSeenBefore = false;
  const stopFallback = onLiveDown
    ? startVisibleInterval(() => { if (!live && !stopped) onLiveDown(); }, liveDownRefreshMs)
    : () => {};
  getSupabase().then((supabase) => {
    if (stopped) return;
    const channel = supabase.channel(channelName)
      .on('broadcast', { event: 'booking_decision_updated' }, (e: any) => reread(e?.payload?.bookingId || e?.payload?.id))
      .on('broadcast', { event: 'booking_updated' }, (e: any) => reread(e?.payload?.id || e?.payload?.bookingId))
      .subscribe((status: string) => {
        const wasLive = live;
        live = status === 'SUBSCRIBED';
        // Coming back after an outage: catch up once on anything missed while disconnected.
        if (live && !wasLive && liveSeenBefore && onLiveDown) onLiveDown();
        if (live) liveSeenBefore = true;
        setRealtimeStatus(live ? 'live' : 'down');
      });
    cleanup = () => { supabase.removeChannel(channel); };
  }).catch(() => { live = false; setRealtimeStatus('down'); /* the live-down refresh covers this */ });

  return () => {
    stopped = true;
    stopFallback();
    cleanup?.();
  };
}

// Module-level persistent BroadcastChannel singletons to prevent premature closure on postMessage
let bcUpdatesChannel: BroadcastChannel | null = null;
let bcDecisionsChannel: BroadcastChannel | null = null;

function getBcUpdatesChannel(): BroadcastChannel | null {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    if (!bcUpdatesChannel) {
      try { bcUpdatesChannel = new BroadcastChannel('mentora_booking_updates'); } catch {}
    }
    return bcUpdatesChannel;
  }
  return null;
}

function getBcDecisionsChannel(): BroadcastChannel | null {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    if (!bcDecisionsChannel) {
      try { bcDecisionsChannel = new BroadcastChannel('mentora_booking_decisions'); } catch {}
    }
    return bcDecisionsChannel;
  }
  return null;
}

/**
 * Emits a real-time booking update event across Supabase channels,
 * BroadcastChannel, and window events for instantaneous cross-tab/cross-portal sync.
 */
export function broadcastBookingUpdate(payload: Partial<ConsultationBooking> & { id: string; meetUrl?: string; meet_link?: string | null; meeting_link_sent_at?: string | null }) {
  console.log('📢 [BROADCAST BOOKING UPDATE]:', payload);
  const meet = payload.meetUrl || payload.meet_link || payload.meeting_link || '';
  const detail = {
    ...payload,
    bookingId: payload.id,
    meetUrl: meet,
    meet_link: meet || null,
    meeting_link: meet || null,
    meeting_link_sent_at: payload.meeting_link_sent_at || (meet ? new Date().toISOString() : null),
    timestamp: new Date().toISOString()
  };

  // Tell other browsers (one short message, no new channel left open — see realtimeBroadcast.ts).
  void sendRealtimeBroadcast('bookings-realtime-channel', 'booking_updated', detail as Record<string, unknown>);

  // Native Web API BroadcastChannel for instant cross-tab / cross-window sync (do NOT close channel immediately)
  try {
    const bc1 = getBcUpdatesChannel();
    if (bc1) bc1.postMessage(detail);

    const bc2 = getBcDecisionsChannel();
    if (bc2) bc2.postMessage(detail);
  } catch (err) {
    console.warn('[BROADCAST CHANNEL ERROR]:', err);
  }

  // Cross-tab storage event trigger via localStorage
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('mentora_last_booking_update', JSON.stringify({ ...detail, _ts: Date.now() }));
    }
  } catch {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('booking_updated', { detail }));
    window.dispatchEvent(new CustomEvent('booking_decision_updated', { detail }));
    window.dispatchEvent(new CustomEvent('mongo_kv_updated', { detail: { key: 'client_upcoming' } }));
    window.dispatchEvent(new CustomEvent('mongo_kv_updated', { detail: { key: 'app_platform_sessions' } }));
    window.dispatchEvent(new CustomEvent('app_platform_sessions_updated', { detail }));
    window.dispatchEvent(new Event('storage'));
  }
}

/**
 * Emits a real-time booking decision event across Supabase channels and window events.
 * Dispatched AFTER existing accept/reject action succeeds.
 */
export function broadcastBookingDecision(payload: {
  bookingId: string;
  decision: 'accepted' | 'rejected';
  expertName: string;
  clientEmail?: string;
  topic?: string;
}) {
  console.log('📢 [BROADCAST BOOKING DECISION]:', payload);
  const detail = {
    bookingId: payload.bookingId,
    id: payload.bookingId,
    status: payload.decision,
    decision: payload.decision,
    expertName: payload.expertName,
    clientEmail: payload.clientEmail,
    topic: payload.topic,
    timestamp: new Date().toISOString()
  };

  // Tell other browsers (one short message, no new channel left open — see realtimeBroadcast.ts).
  void sendRealtimeBroadcast('bookings-realtime-channel', 'booking_decision_updated', detail as Record<string, unknown>);

  // Native Web API BroadcastChannel for instant cross-tab / cross-window sync (do NOT close channel immediately)
  try {
    const bcDec = getBcDecisionsChannel();
    if (bcDec) bcDec.postMessage(detail);

    const bcUpd = getBcUpdatesChannel();
    if (bcUpd) bcUpd.postMessage(detail);
  } catch (err) {
    console.warn('[BROADCAST CHANNEL ERROR]:', err);
  }

  // Cross-tab storage event trigger via localStorage
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('mentora_last_booking_decision', JSON.stringify({ ...detail, _ts: Date.now() }));
      localStorage.setItem('mentora_last_booking_update', JSON.stringify({ ...detail, _ts: Date.now() }));
    }
  } catch {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('booking_decision_updated', { detail }));
    window.dispatchEvent(new CustomEvent('booking_updated', { detail }));
    window.dispatchEvent(new CustomEvent('mongo_kv_updated', { detail: { key: 'client_upcoming' } }));
    window.dispatchEvent(new CustomEvent('mongo_kv_updated', { detail: { key: 'app_platform_sessions' } }));
    window.dispatchEvent(new CustomEvent('app_platform_sessions_updated', { detail }));
    window.dispatchEvent(new Event('storage'));
  }
}
