/**
 * Public site settings in ONE place (QA ALL-007 / FOOT-002 / LEGAL-001).
 * Override per deployment with Vite env vars; the defaults are the production values.
 * Before launch: make sure the support mailbox below really exists and is read.
 */
const env = (import.meta as any).env || {};

export const SITE_NAME = 'Mentaura';
export const SITE_URL = String(env.VITE_SITE_URL || 'https://www.mentaura.me').replace(/\/$/, '');
export const SUPPORT_EMAIL = String(env.VITE_SUPPORT_EMAIL || 'support@mentaura.me');
// The footer shows an icon only when its company profile is configured.
export const LINKEDIN_URL = String(env.VITE_LINKEDIN_URL ?? '').trim();
export const INSTAGRAM_URL = String(env.VITE_INSTAGRAM_URL ?? '').trim();
/** The newsletter form is shown only once a real subscription backend exists. */
export const NEWSLETTER_ENABLED = env.VITE_NEWSLETTER_ENABLED === 'true';

export const LEGAL_ENTITY = String(env.VITE_LEGAL_ENTITY || '');
export const REGISTERED_ADDRESS = String(env.VITE_REGISTERED_ADDRESS || '');
export const GRIEVANCE_OFFICER = String(env.VITE_GRIEVANCE_OFFICER || '');
