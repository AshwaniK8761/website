/**
 * Google Analytics 4. Loads gtag.js only when VITE_GA4_MEASUREMENT_ID is set at BUILD time
 * (Vite bakes VITE_* values into the bundle: after adding or changing it in Vercel, redeploy).
 * Page changes inside the app are counted by GA4's "Enhanced measurement → Page changes based
 * on browser history events" (on by default), so no per-route code is needed.
 */
export function installAnalytics(): void {
  const id = String(import.meta.env.VITE_GA4_MEASUREMENT_ID || '').trim();
  if (typeof window === 'undefined' || !/^G-[A-Z0-9]+$/.test(id) || (window as any).gtag) return;
  const w = window as any;
  w.dataLayer = w.dataLayer || [];
  w.gtag = function gtag() { w.dataLayer.push(arguments); };
  w.gtag('js', new Date());
  w.gtag('config', id);
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(s);
}
