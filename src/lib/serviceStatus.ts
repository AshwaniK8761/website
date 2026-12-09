/**
 * Site-wide "service status" (QA ALL-002).
 *
 * Any call to our own API that answers 5xx (or cannot connect) marks the service as down; the
 * next successful call marks it up again. ServiceStatusBanner listens to these events and shows
 * "Some features are temporarily unavailable" so empty lists are never mistaken for "no data".
 * Reuses the events the Supabase fetch guard already sends (src/lib/supabaseFetch.ts).
 */
import { useEffect, useState } from 'react';
import { SUPABASE_AVAILABLE_EVENT, SUPABASE_UNAVAILABLE_EVENT } from './supabaseFetch';

let down = false;

export function notifyServiceDown(reason = 'api'): void {
  if (typeof window === 'undefined') return;
  down = true;
  window.dispatchEvent(new CustomEvent(SUPABASE_UNAVAILABLE_EVENT, { detail: { status: 503, reason } }));
}

export function notifyServiceUp(): void {
  if (typeof window === 'undefined' || !down) return;
  down = false;
  window.dispatchEvent(new Event(SUPABASE_AVAILABLE_EVENT));
}

export function isServiceDown(): boolean {
  return down;
}


/** React hook: true while our API is answering 5xx / unreachable (see notifyServiceDown). */
export function useServiceDown(): boolean {
  const [isDown, setIsDown] = useState(down);
  useEffect(() => {
    const onDown = () => setIsDown(true);
    const onUp = () => setIsDown(false);
    window.addEventListener(SUPABASE_UNAVAILABLE_EVENT, onDown);
    window.addEventListener(SUPABASE_AVAILABLE_EVENT, onUp);
    setIsDown(down);
    return () => {
      window.removeEventListener(SUPABASE_UNAVAILABLE_EVENT, onDown);
      window.removeEventListener(SUPABASE_AVAILABLE_EVENT, onUp);
    };
  }, []);
  return isDown;
}
