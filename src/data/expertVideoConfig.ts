/**
 * Centralized Configuration for Mentaura Expert Portal Background Video
 * PERF-001: both values can be set per deployment (VITE_EXPERT_VIDEO_URL / VITE_EXPERT_VIDEO_POSTER).
 */

export interface ExpertVideoConfig {
  videoUrl: string;
  posterUrl: string;
}

const env = (import.meta as any).env || {};

export const EXPERT_VIDEO_CONFIG: ExpertVideoConfig = {
  videoUrl: String(env.VITE_EXPERT_VIDEO_URL || "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260815_030633_1712fc71-4979-4e14-98f9-9f95702ab3da.mp4"),
  posterUrl: String(env.VITE_EXPERT_VIDEO_POSTER || "/expert-video-poster.jpg"),
};
