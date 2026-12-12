import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const CONSENT_KEY = 'mentaura_analytics_consent_v1';
const GTM_CONTAINER_ID = 'GTM-T6S6LTQK';
const PUBLIC_PATHS = new Set(['/', '/about', '/blogs']);

type ConsentChoice = 'accepted' | 'rejected' | null;

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
    gtag?: (...args: unknown[]) => void;
  }
}

function readConsent(): ConsentChoice {
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === 'accepted' || value === 'rejected' ? value : null;
  } catch {
    return null;
  }
}

function isPublicRoute(): boolean {
  const { pathname, search, hash } = window.location;
  if (!PUBLIC_PATHS.has(pathname) || search || hash) return false;

  try {
    const params = new URLSearchParams(search);
    if (params.has('portal') || params.has('page')) return false;
    const role = localStorage.getItem('current_user_role');
    const adminRole = localStorage.getItem('admin_user_role');
    const adminToken = localStorage.getItem('admin_token') || sessionStorage.getItem('admin_token') || localStorage.getItem('admin_session_token');
    return !role && !adminRole && !adminToken;
  } catch {
    return false;
  }
}

function clearAnalyticsCookies(): void {
  try {
    const names = document.cookie.split(';').map((part) => part.trim().split('=')[0]);
    for (const name of names) {
      if (/^(_ga|_gid|_gat|_gcl_)/.test(name)) {
        document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
        document.cookie = `${name}=; Max-Age=0; Path=/; Domain=.mentaura.me; SameSite=Lax`;
      }
    }
  } catch {
    // Consent controls must never interfere with the website if browser storage is restricted.
  }
}

// Google's tags only read gtag commands pushed as the original `arguments` object. The previous
// `{ event: 'gtag.command', command: args }` objects were ignored, so Tag Manager never saw
// consent 'default'/'update' and consent-gated GA4 tags never fired (GA showed "No data").
function gtag(..._args: unknown[]): void {
  window.dataLayer = window.dataLayer || [];
  // eslint-disable-next-line prefer-rest-params
  (window.dataLayer as unknown[]).push(arguments);
}

function loadContainer(measurementId: string): void {
  if (document.getElementById('mentaura-consented-gtm')) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = gtag;
  gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted'
  });
  gtag('consent', 'update', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });

  window.dataLayer.push({
    event: 'mentaura_consent_granted',
    mentaura_ga4_measurement_id: measurementId,
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });

  const script = document.createElement('script');
  script.id = 'mentaura-consented-gtm';
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`;
  script.onerror = () => script.remove();
  document.head.appendChild(script);
}

function sendPublicPageView(path: string): void {
  if (!isPublicRoute() || readConsent() !== 'accepted') return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: 'mentaura_public_page_view',
    page_path: path,
    page_title: path === '/' ? 'Mentaura' : path === '/about' ? 'About Mentaura' : 'Mentaura Blogs'
  });
}

export default function ConsentAnalytics(): React.ReactElement | null {
  const [consent, setConsent] = useState<ConsentChoice>(null);
  const [ready, setReady] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [footerTarget, setFooterTarget] = useState<HTMLElement | null>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const dialog = panel.current;
    if (!dialog) return;
    const previous = document.activeElement;
    dialog.focus();
    function onKey(event: KeyboardEvent) {
      if (!manageOpen || !dialog) return;
      if (event.key === 'Escape') { event.preventDefault(); setManageOpen(false); return; }
      if (event.key !== 'Tab') return;
      const buttons = Array.from(dialog.querySelectorAll<HTMLElement>('button,input'));
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    }
    dialog.addEventListener('keydown', onKey);
    return () => {
      dialog.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [ready, consent, manageOpen]);
  const lastPageRef = useRef('');

  useEffect(() => {
    const current = readConsent();
    setConsent(current);
    setAnalyticsEnabled(current === 'accepted');
    setReady(true);
  }, []);

  useEffect(() => {
    const footer = document.querySelector<HTMLElement>('footer[aria-label="Mentaura Footer"]');
    if (footer) setFooterTarget(footer);
    const observer = new MutationObserver(() => {
      const target = document.querySelector<HTMLElement>('footer[aria-label="Mentaura Footer"]');
      if (target) setFooterTarget(target);
    });
    observer.observe(document.getElementById('root') || document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const persistChoice = useCallback((choice: Exclude<ConsentChoice, null>) => {
    try {
      window.localStorage.setItem(CONSENT_KEY, choice);
    } catch {
      // Fail closed: without persistent consent, do not activate optional analytics.
      choice = 'rejected';
    }

    setConsent(choice);
    setAnalyticsEnabled(choice === 'accepted');
    setManageOpen(false);

    if (choice === 'rejected') {
      if (window.dataLayer) {
        window.gtag?.('consent', 'update', {
          analytics_storage: 'denied',
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied'
        });
        window.dataLayer.push({ event: 'mentaura_consent_withdrawn' });
      }
      document.getElementById('mentaura-consented-gtm')?.remove();
      clearAnalyticsCookies();
      lastPageRef.current = '';
    }
  }, []);

  useEffect(() => {
    if (!ready || !analyticsEnabled) return;
    // The container is deliberately dormant until the matching GA4 web stream ID is supplied
    // and validated in Vercel. This is a public identifier, not a secret.
    const measurementId = import.meta.env.VITE_GA4_MEASUREMENT_ID;
    if (!measurementId || !/^G-[A-Z0-9]+$/.test(measurementId)) return;

    loadContainer(measurementId);
    const pushPageView = () => {
      const path = window.location.pathname;
      if (!isPublicRoute() || lastPageRef.current === path) return;
      lastPageRef.current = path;
      sendPublicPageView(path);
    };

    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;
    const patchedPushState: History['pushState'] = function (...args) {
      originalPushState.apply(this, args);
      window.dispatchEvent(new Event('mentaura:routechange'));
    };
    const patchedReplaceState: History['replaceState'] = function (...args) {
      originalReplaceState.apply(this, args);
      window.dispatchEvent(new Event('mentaura:routechange'));
    };
    history.pushState = patchedPushState;
    history.replaceState = patchedReplaceState;
    window.addEventListener('popstate', pushPageView);
    window.addEventListener('mentaura:routechange', pushPageView);
    pushPageView();

    return () => {
      history.pushState = originalPushState;
      history.replaceState = originalReplaceState;
      window.removeEventListener('popstate', pushPageView);
      window.removeEventListener('mentaura:routechange', pushPageView);
    };
  }, [analyticsEnabled, ready]);

  if (!ready) return null;

  const isLight = document.documentElement.classList.contains('theme-light');
  const panelClass = isLight
    ? 'border-slate-200 bg-white text-slate-900 shadow-slate-900/15'
    : 'border-white/10 bg-[#0B111A] text-white shadow-black/50';
  const secondaryClass = isLight
    ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
    : 'border-white/20 bg-white/5 text-slate-100 hover:bg-white/10';
  const footerControl = footerTarget ? createPortal(
    <div className={`mx-auto flex max-w-7xl justify-end px-4 pb-4 sm:px-6 lg:px-8 ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
      <button type="button" onClick={() => setManageOpen(true)} className="text-xs underline underline-offset-4 hover:text-amber-500">
        Cookie Preferences
      </button>
    </div>,
    footerTarget
  ) : null;

  return <>
    {footerControl}
    {(consent === null || manageOpen) && (
      <section ref={panel} tabIndex={-1} role="dialog" aria-modal={manageOpen || undefined} aria-labelledby="mentaura-cookie-title"
        className={`fixed inset-x-3 bottom-3 z-[100] mx-auto max-w-3xl rounded-2xl border p-4 shadow-2xl sm:inset-x-6 sm:bottom-6 sm:p-6 ${panelClass}`}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-xl">
            <h2 id="mentaura-cookie-title" className="text-base font-bold">Your privacy choices</h2>
            <p className={`mt-1 text-sm leading-relaxed ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
              Analytics is optional and stays off unless you opt in. If enabled, we measure only approved public pages; private portals and URL query data are excluded. Advertising cookies and personalization remain disabled.
            </p>
            {manageOpen && <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={analyticsEnabled} onChange={(event) => setAnalyticsEnabled(event.target.checked)} />
              Allow privacy-limited analytics on public pages
            </label>}
          </div>
          <div className="flex flex-wrap gap-2 sm:max-w-[330px] sm:justify-end">
            {manageOpen ? <>
              <button type="button" onClick={() => persistChoice('rejected')} className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${secondaryClass}`}>Reject Analytics</button>
              <button type="button" onClick={() => persistChoice(analyticsEnabled ? 'accepted' : 'rejected')} className="min-h-11 rounded-xl border border-amber-500 bg-amber-500 px-4 text-sm font-bold text-slate-950 hover:bg-amber-400">Save Preferences</button>
            </> : <>
              <button type="button" onClick={() => persistChoice('rejected')} className={`min-h-11 flex-1 rounded-xl border px-4 text-sm font-semibold ${secondaryClass}`}>Reject Analytics</button>
              <button type="button" onClick={() => setManageOpen(true)} className={`min-h-11 flex-1 rounded-xl border px-4 text-sm font-semibold ${secondaryClass}`}>Manage Preferences</button>
              <button type="button" onClick={() => persistChoice('accepted')} className="min-h-11 flex-1 rounded-xl border border-amber-500 bg-amber-500 px-4 text-sm font-bold text-slate-950 hover:bg-amber-400">Accept Analytics</button>
            </>}
          </div>
        </div>
      </section>
    )}
  </>;
}
