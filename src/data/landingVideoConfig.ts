/**
 * Centralized Configuration for Mentaura Landing Page Background Video
 * PERF-001: both values can be set per deployment (VITE_LANDING_VIDEO_URL / VITE_LANDING_VIDEO_POSTER),
 * so a re-encoded, smaller file and a poster frame can be swapped in without a code change.
 */

export interface LandingVideoConfig {
  videoUrl: string;
  /** Empty = no poster yet; the themed gradient is shown until the video loads. */
  posterUrl: string;
}

const env = (import.meta as any).env || {};

export const LANDING_VIDEO_CONFIG: LandingVideoConfig = {
  videoUrl: String(env.VITE_LANDING_VIDEO_URL || "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260331_045634_e1c98c76-1265-4f5c-882a-4276f2080894.mp4"),
  posterUrl: String(env.VITE_LANDING_VIDEO_POSTER || ""),
};
