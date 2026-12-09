// PERF-001 / A11Y-03: shared rules for the decorative background videos.
// - The video files come from src/data/*VideoConfig.ts (overridable with VITE_* env).
// - Visitors can pause the moving background (WCAG 2.2.2); the choice is remembered in this browser.
// - Phones, Data Saver, slow links and "reduce motion" never download the video (unchanged rule).
import React, { useEffect, useState } from 'react';

const PAUSE_KEY = 'mentora_bg_video_paused';
const PAUSE_EVENT = 'mentora_bg_video_pause_changed';

/** Should this device download a background video at all? (phones, Data Saver, slow links: no) */
export function isLightweightDevice(): boolean {
  if (typeof window === 'undefined') return true;
  const conn: any = (navigator as any).connection;
  const slow = conn && (conn.saveData === true || /(^|-)2g$|^3g$/.test(String(conn.effectiveType || '')));
  const small = window.matchMedia ? window.matchMedia('(max-width: 767px)').matches : window.innerWidth < 768;
  return Boolean(slow || small);
}

/** The visitor's "pause background video" choice, shared by every video on the page. */
export function useBackgroundVideoPaused(): [boolean, (v: boolean) => void] {
  const [paused, setPausedState] = useState<boolean>(() => {
    try { return localStorage.getItem(PAUSE_KEY) === '1'; } catch { return false; }
  });
  useEffect(() => {
    const sync = () => { try { setPausedState(localStorage.getItem(PAUSE_KEY) === '1'); } catch { /* ignore */ } };
    window.addEventListener(PAUSE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(PAUSE_EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const setPaused = (v: boolean) => {
    try { localStorage.setItem(PAUSE_KEY, v ? '1' : '0'); } catch { /* private mode: still works for this page */ }
    setPausedState(v);
    window.dispatchEvent(new Event(PAUSE_EVENT));
  };
  return [paused, setPaused];
}

/** Small, keyboard-reachable control to pause or play the moving background. */
export const BackgroundVideoToggle: React.FC<{ paused: boolean; onChange: (v: boolean) => void; isLight?: boolean }> = ({ paused, onChange, isLight }) => (
  <button
    type="button"
    onClick={() => onChange(!paused)}
    aria-pressed={paused}
    aria-label={paused ? 'Play background video' : 'Pause background video'}
    title={paused ? 'Play background video' : 'Pause background video'}
    className={`relative z-10 ml-auto mr-4 mt-2 min-h-11 flex items-center gap-1.5 px-3 py-2 rounded-full text-[11px] font-bold border shadow-md backdrop-blur focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
      isLight ? 'bg-white/85 text-slate-700 border-slate-300 hover:bg-white' : 'bg-black/55 text-slate-200 border-white/20 hover:bg-black/70'
    }`}
  >
    <span aria-hidden="true">{paused ? '▶' : '❚❚'}</span>
    <span>{paused ? 'Play background' : 'Pause background'}</span>
  </button>
);
