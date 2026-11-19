// server/bookingStatus.js: the server's copy of normalizeBookingStatus()
// (src/constants/bookingStatuses.ts). Every booking status the server writes goes through this,
// so the table only ever holds the 6 canonical values (needed before the CHECK constraint in
// supabase/hardening/04_booking_status_normalize.sql, and for exact .in('status', …) filters).
export const BOOKING_STATUSES = ['pending', 'accepted', 'live', 'rejected', 'completed', 'cancelled'];

export function normalizeBookingStatus(rawStatus) {
  if (!rawStatus) return 'pending';
  const s = String(rawStatus).toLowerCase().trim();
  if (s.includes('pending') || s === 'awaiting') return 'pending';
  if (s.includes('live')) return 'live';
  if (s.includes('complete')) return 'completed';
  if (s.includes('reject') || s.includes('decline')) return 'rejected';
  if (s.includes('accept') || s.includes('confirm')) return 'accepted';
  if (s.includes('cancel')) return 'cancelled';
  return 'pending';
}
