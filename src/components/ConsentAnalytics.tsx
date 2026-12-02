import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const CONSENT_KEY = 'mentaura_analytics_consent_v1';
const GA_SCRIPT_ID = 'mentaura-consented-ga4';
const PUBLIC_PATHS = new Set(['/', '/about', '/blogs']);
const DENIED_CONSENT = {
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied'
} as const;

type ConsentChoice = 'accepted' | 'rejected' | null;

declare global {
  interface Window {
    dataLayer?: IArguments[];
    gtag?: (...args: unknown[]) => void;
  }
  interface WindowEventMap {
    'mentaura:routechange': Event;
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
    const role = localStorage.getItem('current_user_role');
    const adminRole = localStorage.getItem('admin_user_role');
    const adminToken = localStorage.getItem('admin_token') ||
      sessionStorage.getItem('admin_token') ||
      localStorage.getItem('admin_session_token');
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
    // Fail closed without interfering with the rest of the site.
  }
}

function ensureGtagQueue(): void {
  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function gtag(): void {
      window.dataLayer?.push(arguments);
    };
  }
}

function updateAnalyticsConsent(granted: boolean): void {
  if (!window.gtag) return;
  window.gtag('consent', 'update', granted ? {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  } : DENIED_CONSENT);
}

function loadGoogleTag(measurementId: string): void {
  ensureGtagQueue();
  const alreadyLoaded = document.getElementById(GA_SCRIPT_ID);
  if (alreadyLoaded) {
    updateAnalyticsConsent(true);
    return;
  }

  // Both the tag request and its configuration are delayed until explicit opt-in.
  window.gtag!('consent', 'default', {
    ...DENIED_CONSENT,
    functionality_storage: 'granted',
    security_storage: 'granted'
  });
  updateAnalyticsConsent(true);
  window.gtag!('js', new Date());
  window.gtag!('config', measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false
  });

  const script = document.createElement('script');
  script.id = GA_SCRIPT_ID;
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  script.onerror = () => script.remove();
  document.head.appendChild(script);
}

function sendPublicPageView(measurementId: string): void {
  if (!isPublicRoute() || readConsent() !== 'accepted' || !window.gtag) return;

  const path = window.location.pathname;
  const pageTitle = path === '/' ? 'Mentaura' : path === '/about' ? 'About Mentaura' : 'Mentaura Blogs';
  let referrerOrigin = '';
  try {
    referrerOrigin = document.referrer ? new URL(document.referrer).origin : '';
  } catch {
    // Do not forward malformed referrer data.
  }

  // Only an allowlisted pathname and fixed title are sent. Query strings, hashes,
  // user identifiers, form values, and full referrer paths are never included.
  window.gtag('event', 'page_view', {
    send_to: measurementId,
    page_path: path,
    page_location: `${window.location.origin}${path}`,
    page_title: pageTitle,
    page_referrer: referrerOrigin
  });
}

export default function ConsentAnalytics(): React.ReactElement | null {
  const [consent, setConsent] = useState<ConsentChoice>(null);
  const [ready, setReady] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [footerTarget, setFooterTarget] = useState<HTMLElement | null>(null);
  const lastPageRef = useRef('');

  useEffect(() => {
    const current = readConsent();
    setConsent(current);
    setAnalyticsEnabled(current === 'accepted');
    setReady(true);
  }, []);

  useEffect(() => {
    const findFooter = () => {
      const target = document.querySelector<HTMLElement>('footer[aria-label="Mentora Footer"]');
      if (target) setFooterTarget(target);
    };
    findFooter();
    const observer = new MutationObserver(findFooter);
    observer.observe(document.getElementById('root') || document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const persistChoice = useCallback((choice: Exclude<ConsentChoice, null>) => {
    let savedChoice = choice;
    try {
      window.localStorage.setItem(CONSENT_KEY, choice);
    } catch {
      // Do not activate optional analytics if consent cannot be persisted.
      savedChoice = 'rejected';
    }

    setConsent(savedChoice);
    setAnalyticsEnabled(savedChoice === 'accepted');
    setManageOpen(false);

    if (savedChoice === 'rejected') {
      updateAnalyticsConsent(false);
      clearAnalyticsCookies();
      lastPageRef.current = '';
    }
  }, []);

  useEffect(() => {
    if (!ready || !analyticsEnabled || !isPublicRoute()) return;
    const measurementId = import.meta.env.VITE_GA4_MEASUREMENT_ID;
    if (!measurementId || !/^G-[A-Z0-9]+$/.test(measurementId)) return;

    loadGoogleTag(measurementId);
    const pushPageView = () => {
      if (!isPublicRoute()) {
        lastPageRef.current = '';
        return;
      }
      const path = window.location.pathname;
      if (lastPageRef.current === path) return;
      lastPageRef.current = path;
      sendPublicPageView(measurementId);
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
      <section role="dialog" aria-modal={manageOpen || undefined} aria-labelledby="mentaura-cookie-title"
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
