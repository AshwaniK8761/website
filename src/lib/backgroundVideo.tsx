/** Should this device download a background video at all? (phones, Data Saver, slow links: no) */
export function isLightweightDevice(): boolean {
  if (typeof window === 'undefined') return true;
  const conn: any = (navigator as any).connection;
  const slow = conn && (conn.saveData === true || /(^|-)2g$|^3g$/.test(String(conn.effectiveType || '')));
  const small = window.matchMedia ? window.matchMedia('(max-width: 767px)').matches : window.innerWidth < 768;
  return Boolean(slow || small);
}
