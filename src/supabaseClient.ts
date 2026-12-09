// Supabase Client for Frontend (React)
// ---------------------------------------------------------------------------
// This is the ONE shared Supabase client for the whole browser app.
// Every file must import { supabase } from here.
// Creating several clients wastes memory, duplicates auth token refreshes and causes
// "Multiple GoTrueClient instances" warnings.
//
// `global.fetch` routes every request through supabaseFetch, which de-duplicates identical
// requests, stops retry storms when the project is restricted (HTTP 402) or paused, and in
// development logs the size of every response (run `__supabaseStats()` in the console).
// ---------------------------------------------------------------------------
// QA PERF-002: supabase-js (~200 KB) is no longer in the first download. It is loaded the first
// time something really needs it: Supabase sign-in fallback, an existing Supabase session, or a
// live-update channel inside a signed-in portal. Call `await getSupabase()`.
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseFetch } from './lib/supabaseFetch';

// The anon key is a PUBLIC key (it is meant to be shipped to browsers). Real protection comes
// from Row Level Security policies in the database. Prefer setting both values in `.env`.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://oitxwcspkelduxbuczux.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9pdHh3Y3Nwa2VsZHV4YnVjenV4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIzOTY1NjQsImV4cCI6MjEwNzk3MjU2NH0.XecRrbZOG6enELdWxk3xptZca7D5bKeO7Gb51b3x6FY';

let clientPromise: Promise<SupabaseClient> | null = null;

export function getSupabase(): Promise<SupabaseClient> {
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) => createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true
      },
      global: {
        fetch: supabaseFetch
      }
    }));
    clientPromise.catch(() => { clientPromise = null; }); // a failed chunk load can be retried
  }
  return clientPromise;
}

/** True when this browser holds a stored Supabase Auth session (key sb-<project>-auth-token). */
export function hasStoredSupabaseSession(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      if (/^sb-.+-auth-token$/.test(localStorage.key(i) || '')) return true;
    }
  } catch { /* storage blocked */ }
  return false;
}

// A Supabase e-mail / OAuth link lands with tokens in the URL: start the client at once so it can
// read them (detectSessionInUrl), exactly as the eagerly created client did before.
if (typeof window !== 'undefined' && /(access_token|refresh_token|error_description)=/.test(window.location.hash + window.location.search)) {
  void getSupabase();
}
