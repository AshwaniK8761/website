// PDF 1 / 2 name for the browser data layer: the object 'supabaseDB' in src/supabaseService.ts.
// It is the same object as mongoDB (src/mongoDBService.ts, historical file name); all data goes to Supabase via /api.
export { mongoDB as supabaseDB } from './mongoDBService';
export * from './mongoDBService';
