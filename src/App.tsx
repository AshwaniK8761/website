import { ModalSurface } from './components/ModalSurface';
import React, { useState, useRef, useEffect, useMemo, Suspense, lazy } from "react";
import { ExpertAvailability } from "./types";
import {
  Search, SlidersHorizontal, Star, ShieldCheck, Wallet, Bell, ChevronRight, ChevronLeft,
  Check, Clock, TrendingUp, Users, Briefcase, GraduationCap, ArrowUpRight,
  IndianRupee, X, Menu, UserCheck, CalendarDays, MessageSquare, Award, Building2,
  Sparkles, ChevronDown, Video, Mic, MicOff, VideoOff, Monitor, Send, PlayCircle, Plus,
  Share2, Copy, LogOut, Lock, Mail, User, Layers, Info, ExternalLink, Download, FileText,
  Edit3, Save, Phone, MapPin, Upload, FileCheck, Eye, EyeOff, DollarSign, Calculator, AlertCircle,
  Database, Bot, Zap, Filter, ArrowDown, UserX, Trash2, Sun, Moon, CheckCircle2, RefreshCw
} from "lucide-react";
// canvas-confetti loads on the first celebration only (not part of the first download)
const confetti = (o: Record<string, unknown>) => { import("canvas-confetti").then((m) => m.default(o)).catch(() => {}); };

import { getSupabase, hasStoredSupabaseSession } from "./supabaseClient";
import ROUTE_META from "./seo/routeMeta.json";
import { organizationLd, breadcrumbLd } from "./seo/structuredData.js";
import { sendRealtimeBroadcast } from "./lib/realtimeBroadcast";
import { clearSessionToken } from "./lib/apiAuth";
import { useServiceDown, isServiceDown } from "./lib/serviceStatus";
import { setPageMeta } from "./lib/pageMeta";
import { SITE_URL, SITE_NAME } from "./config/site";
import { mongoDB, ExpertDoc, ExpertDocumentsRecord, ExpertDocumentItem, getDocFile, sortSlots } from "./mongoDBService";
import type { DocumentViewerItem } from "./components/DocumentViewerModal";
import {
  ExpertDocType,
  ExpertDocumentItem as SupabaseExpertDoc,
  REQUIRED_DOC_TYPES,
  DOC_TYPE_META,
  validateDocumentFile,
  formatDocumentSize,
  cleanupLegacyExpertDocsLocalStorage,
  uploadSingleExpertDocument,
  fetchExpertDocuments,
  deleteExpertDocument,
  getDocumentSignedUrl
} from "./services/expertDocumentsService";
import { MetalButton } from "./components/ui/metal-button";
import { NotificationCenter } from "./components/NotificationCenter";
import { PasswordResetPanel, ChangePasswordForm } from "./components/PasswordResetPanel";
import { LampScene } from "./components/LampScene";
import { SnowGlobeToggle } from "./components/SnowGlobeToggle";
import { notificationService, NOTIFICATION_EVENT_NAME } from "./services/notificationService";
import { notificationEngine } from "./services/notificationEngine";
import { useDomains } from "./context/DomainsContext";


import { ProjectReviewRecord, ProjectReviewStatus } from "./types";


// Loaded only when the page is opened (smaller first download for every visitor).
// Portal-only pieces: own chunks, loaded when first shown (P19).
const TrendBars = lazy(() => import("./components/TrendBars"));
const lazyNamed = (load: () => Promise<any>, k: string) => {
  const C = lazy(() => load().then((m) => ({ default: m[k] as React.ComponentType<any> })));
  return (props: any) => (<Suspense fallback={null}><C {...props} /></Suspense>);
};
const DocumentViewerModal = lazyNamed(() => import("./components/DocumentViewerModal"), "DocumentViewerModal");
const ExpertAvailabilityManager = lazyNamed(() => import("./components/ExpertAvailabilityManager"), "ExpertAvailabilityManager");
const ProjectReviewRequestModal = lazyNamed(() => import("./components/ProjectReviewRequestModal"), "ProjectReviewRequestModal");
const ProjectReviewWorkspace = lazyNamed(() => import("./components/ProjectReviewWorkspace"), "ProjectReviewWorkspace");
const LegalPage = lazy(() => import("./components/LegalPage"));
type LegalDoc = "privacy" | "terms" | "refund-policy" | "contact" | "not-found";
const AdminGovernancePortal = lazy(() => import("./components/AdminGovernancePortal").then((m) => ({ default: m.AdminGovernancePortal })));
const MentoraAboutPage = lazy(() => import("./components/MentoraAboutPage").then((m) => ({ default: m.MentoraAboutPage })));
const FeatureAccordionShowcase = lazyNamed(() => import("./components/FeatureAccordionShowcase"), "FeatureAccordionShowcase");
const MentoraBlogsPage = lazy(() => import("./components/MentoraBlogsPage").then((m) => ({ default: m.MentoraBlogsPage })));
const PageLoading = () => (
  <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">Loading…</div>
);
import { LandingBackgroundVideo } from "./components/LandingBackgroundVideo";
const Footer = lazyNamed(() => import("./components/Footer"), "Footer"); // below the fold: own chunk
import { PremiumNavigationDock } from "./components/PremiumNavigationDock";
import { fetchExpertDynamicStats } from "./services/reviewService";
import { FlowWallpaper } from "./components/FlowWallpaper";
import { ExpertBackgroundVideo } from "./components/ExpertBackgroundVideo";
import { m as motion } from "framer-motion"; // B2-10: light `m` component; features via LazyMotion
import { initialsAvatar } from "./lib/avatar";
import { GlobalButtonMagnification } from "./components/GlobalButtonMagnification";
import {
  fetchClientBookings,
  fetchExpertBookings,
  fetchAllBookingsForAdmin,
  updateBookingStatus,
  deleteBooking,
  subscribeToBookingsRealtime,
  normalizeBooking,
  broadcastBookingDecision,
  broadcastBookingUpdate,
  ConsultationBooking,
  isClientRoleDeleted,
  isExpertRoleDeleted,
  recordRoleDeleted
} from "./services/consultationBookingService";
import {
  fetchWalletBalance,
  depositWallet,
  deductWallet,
  recordWalletTransaction
} from "./services/walletService";

import mentauraLogoLight from "./assets/mentaura-logo-light.webp";
import mentauraLogoDark from "./assets/mentaura-logo-dark.webp";
import mentauraIconLight from "./assets/mentaura-icon-light.webp";
import mentauraIconDark from "./assets/mentaura-icon-dark.webp";
// Egress-safe polling helpers (skip ticks in hidden tabs, collapse event bursts)
import { startVisibleInterval, debounce } from "./lib/polling";
import { getExpertSlimByKey } from "./services/supabaseExpertiseService";
import { uploadAvatarImage } from "./lib/imageUpload";


/* ---------------------------------------------------------------
   Neo-Executive Cyber-Obsidian & Quantum Gold Design Tokens
---------------------------------------------------------------- */
const T = {
  // Deep Space & Obsidian Canvas
  void: "#05080E",
  surface: "#0B111A",
  surfaceElevated: "#111A27",
  surfaceGlass: "rgba(17, 26, 39, 0.75)",
  cardGlass: "rgba(13, 20, 32, 0.85)",
  cardGlassBorder: "rgba(255, 255, 255, 0.08)",
  
  // Quantum Cyber Gold & Luminescent Accents
  gold: "#F59E0B",
  goldLight: "#FCD34D",
  goldGlow: "rgba(245, 158, 11, 0.25)",
  cyan: "#06B6D4",
  cyanGlow: "rgba(6, 182, 212, 0.25)",
  emerald: "#10B981",
  emeraldLight: "#34D399",
  emeraldGlow: "rgba(16, 185, 129, 0.25)",
  rose: "#EF4444",

  // High-Contrast Modern Typography
  textPrimary: "#FFFFFF",
  textSecondary: "#94A3B8",
  textMuted: "#64748B",

  // High-fidelity Backward Compatibility mappings for seamless rendering
  ink: "#0B111A",
  ink2: "#05080E",
  paper: "#06090E",
  parchment: "#0F1724",
  parchment2: "#141F30",
  brass: "#F59E0B",
  brassLight: "#FCD34D",
  moss: "#10B981",
  mossLight: "#34D399",
  rust: "#EF4444",
  cream: "#FFFFFF",
  line: "rgba(255, 255, 255, 0.08)",
  lineInk: "rgba(255, 255, 255, 0.12)",
  
  // Gradient Presets
  gradientGold: "linear-gradient(135deg, #F59E0B 0%, #D97706 50%, #B45309 100%)",
  gradientGlass: "linear-gradient(180deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0.02) 100%)",
  gradientCard: "linear-gradient(145deg, rgba(17, 26, 39, 0.9) 0%, rgba(11, 17, 26, 0.95) 100%)",
};

export const display = { fontFamily: "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', 'Inter Variable', 'Inter', system-ui, -apple-system, sans-serif", fontWeight: 700 };
export const body = { fontFamily: "'Inter Variable', 'Inter', system-ui, -apple-system, sans-serif" };

// AUTH-003: no stock photo of a stranger for an expert without a photo; an initials badge instead.
function getExpertPhoto(exp: any): string {
  if (exp?.img && typeof exp.img === "string" && exp.img.trim().length > 10) return exp.img.trim();
  return initialsAvatar(exp?.name);
}

function handleImgError(e: React.SyntheticEvent<HTMLImageElement, Event>) {
  e.currentTarget.onerror = null;
  e.currentTarget.src = initialsAvatar(e.currentTarget.alt);
}

export function sanitizeBookings(items: any[]): any[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((b) => 
      b && 
      b.id !== "sess-1" && 
      b.id !== "sess-2" && 
      b.id !== "book-101" && 
      b.id !== "book-102" &&
      b.topic !== "GST filing review" && 
      b.topic !== "Q3 marketing plan"
    )
    .map(b => {
      // Eliminate any legacy/test fallback link so client never retains mock links
      if (b && typeof b.meetUrl === "string" && b.meetUrl.includes("test-live-sync")) {
        const { meetUrl, meet_link, meeting_link, meetCode, ...clean } = b;
        return clean;
      }
      return b;
    });
}

const INITIAL_UPCOMING_CLIENT: any[] = [];

/* ---------------------------------------------------------------
   Shared Visual Components
---------------------------------------------------------------- */
export function Logo({
  ink,
  theme = "dark",
  variant = "horizontal",
  className = "",
  size = "md",
}: {
  ink?: boolean;
  theme?: "dark" | "light";
  variant?: "horizontal" | "stacked" | "symbol";
  className?: string;
  size?: "sm" | "md" | "lg" | "xl";
}) {
  const isLight = ink || theme === "light";
  const isSymbol = variant === "symbol";
  const src = isSymbol
    ? (isLight ? mentauraIconLight : mentauraIconDark)
    : (isLight ? mentauraLogoLight : mentauraLogoDark);

  const heightClass = isSymbol
    ? (size === "sm" ? "h-8 sm:h-9" : size === "xl" ? "h-12 sm:h-14" : size === "lg" ? "h-11 sm:h-12" : "h-9 sm:h-10")
    : (size === "sm"
        ? "h-10 sm:h-11"
        : size === "xl"
        ? "h-20 sm:h-24 md:h-[104px]"
        : size === "lg"
        ? "h-14 sm:h-16"
        : "h-12");

  const marginClass = isSymbol
    ? ""
    : (size === "xl"
        ? "-my-3 sm:-my-4"
        : size === "lg"
        ? "-my-1.5 sm:-my-2"
        : size === "md"
        ? "-my-2"
        : "");

  const filterStyle = isLight
    ? (size === "xl"
        ? "drop-shadow(0 2px 6px rgba(15,23,42,0.12)) brightness(1.08) contrast(1.08) saturate(1.12)"
        : size === "sm"
        ? "drop-shadow(0 1px 2px rgba(0,0,0,0.08)) contrast(1.09) brightness(0.98)"
        : "drop-shadow(0 1px 2px rgba(0,0,0,0.06)) contrast(1.05) brightness(1.01)")
    : (size === "xl"
        ? "drop-shadow(0 0 14px rgba(34,211,238,0.34)) brightness(1.14) contrast(1.08) saturate(1.12)"
        : size === "lg"
        ? "drop-shadow(0 2px 10px rgba(34,211,238,0.22)) contrast(1.06) brightness(1.06)"
        : "drop-shadow(0 2px 6px rgba(0,0,0,0.5)) contrast(1.05) brightness(1.04)");

  return (
    <div className={`inline-flex items-center group select-none ${marginClass} ${className}`}>
      <img width={isSymbol ? 1024 : (isLight ? 1166 : 1183)} height={isSymbol ? 1024 : 1196}
        src={src}
        alt="Mentaura — Empowering Future Leaders"
        className={`${heightClass} w-auto object-contain transition-transform duration-200 group-hover:scale-[1.02]`}
        style={{ filter: filterStyle }}
        loading="eager"
        onError={(e) => {
          e.currentTarget.onerror = null;
          e.currentTarget.src = isSymbol
            ? (isLight ? "/mentaura-icon-light.png" : "/mentaura-icon-dark.png")
            : (isLight ? "/mentaura-logo-light.png" : "/mentaura-logo-dark.png");
        }}
      />
    </div>
  );
}

export function ThemeToggle({ theme = "dark", onToggle, className = "" }: { theme?: "dark" | "light"; onToggle?: () => void; className?: string }) {
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all duration-300 border select-none ${
        isDark
          ? "bg-[#111A27] text-slate-200 border-white/15 hover:border-amber-400/50 shadow-[0_0_12px_rgba(245,158,11,0.15)]"
          : "bg-white text-slate-700 border-slate-300 hover:border-amber-500 shadow-sm"
      } ${className}`}
      title={isDark ? "Switch to Light Mode ☀️" : "Switch to Dark Mode 🌙"}
      aria-label="Toggle Theme Mode"
    >
      {isDark ? (
        <>
          <Moon size={13} className="text-cyan-400 fill-cyan-400/30" />
          <span className="text-[11px] font-medium tracking-wide">Dark</span>
        </>
      ) : (
        <>
          <Sun size={13} className="text-amber-500 fill-amber-500/30" />
          <span className="text-[11px] font-medium tracking-wide">Light</span>
        </>
      )}
    </button>
  );
}

export function Pill({ children, tone = "brass" }: { children: React.ReactNode; tone?: "brass" | "moss" | "rust" | "cyan" }) {
  const configs = {
    brass: { bg: "rgba(245, 158, 11, 0.12)", text: "#FCD34D", border: "rgba(245, 158, 11, 0.35)", dot: "#F59E0B" },
    moss: { bg: "rgba(16, 185, 129, 0.12)", text: "#6EE7B7", border: "rgba(16, 185, 129, 0.35)", dot: "#10B981" },
    rust: { bg: "rgba(239, 68, 68, 0.12)", text: "#FCA5A5", border: "rgba(239, 68, 68, 0.35)", dot: "#EF4444" },
    cyan: { bg: "rgba(6, 182, 212, 0.12)", text: "#67E8F9", border: "rgba(6, 182, 212, 0.35)", dot: "#06B6D4" },
  };
  const c = configs[tone] || configs.brass;
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full font-semibold backdrop-blur-md transition-all shadow-sm"
      style={{ ...body, background: c.bg, color: c.text, border: `1px solid ${c.border}` }}
    >
      <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: c.dot, boxShadow: `0 0 6px ${c.dot}` }}></span>
      {children}
    </span>
  );
}

export function Stars({ n, size = 12 }: { n: number; size?: number }) {
  const safeRating = Math.max(0, Math.min(5, Number(n) || 0));
  const isZero = safeRating === 0;

  return (
    <span className="inline-flex items-center gap-0.5" title={`${safeRating.toFixed(1)} / 5.0`}>
      {Array.from({ length: 5 }).map((_, i) => {
        if (isZero) {
          return (
            <Star
              key={i}
              size={size}
              fill="none"
              stroke="#64748B"
              strokeWidth={1.5}
              className="text-slate-500 opacity-60"
            />
          );
        }

        const fillAmount = Math.max(0, Math.min(1, safeRating - i));

        if (fillAmount >= 0.85) {
          return (
            <Star
              key={i}
              size={size}
              fill="#F59E0B"
              stroke="#F59E0B"
              strokeWidth={1.5}
              className="drop-shadow-[0_0_4px_rgba(245,158,11,0.4)] text-amber-500"
            />
          );
        } else if (fillAmount <= 0.15) {
          return (
            <Star
              key={i}
              size={size}
              fill="none"
              stroke="#64748B"
              strokeWidth={1.5}
              className="text-slate-500 opacity-60"
            />
          );
        } else {
          const fillPercent = Math.round(fillAmount * 100);
          return (
            <span key={i} className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
              <Star
                size={size}
                fill="none"
                stroke="#64748B"
                strokeWidth={1.5}
                className="text-slate-500 opacity-60 absolute inset-0"
              />
              <span
                className="absolute inset-y-0 left-0 overflow-hidden"
                style={{ width: `${fillPercent}%` }}
              >
                <Star
                  size={size}
                  fill="#F59E0B"
                  stroke="#F59E0B"
                  strokeWidth={1.5}
                  className="drop-shadow-[0_0_4px_rgba(245,158,11,0.4)] text-amber-500"
                />
              </span>
            </span>
          );
        }
      })}
    </span>
  );
}

export function Button3D({ 
  children, 
  onClick, 
  type = "button", 
  variant = "brass", 
  size = "md", 
  full = false, 
  className = "", 
  disabled = false 
}: { 
  children: React.ReactNode; 
  onClick?: () => void; 
  type?: "button" | "submit" | "reset"; 
  variant?: "brass" | "ink" | "moss" | "ghost" | "ghostDark" | "rust"; 
  size?: "sm" | "md" | "lg"; 
  full?: boolean; 
  className?: string; 
  disabled?: boolean;
}) {
  const [pressed, setPressed] = useState(false);
  const [hover, setHover] = useState(false);

  const palette = {
    brass: {
      bg: "linear-gradient(135deg, #F59E0B 0%, #D97706 100%)",
      text: "#05080E",
      border: "1px solid rgba(254, 240, 138, 0.4)",
      glow: "0 0 20px rgba(245, 158, 11, 0.45)",
    },
    ink: {
      bg: "linear-gradient(135deg, #162232 0%, #0D1623 100%)",
      text: "#FFFFFF",
      border: "1px solid rgba(255, 255, 255, 0.15)",
      glow: "0 4px 20px rgba(0, 0, 0, 0.6)",
    },
    moss: {
      bg: "linear-gradient(135deg, #10B981 0%, #059669 100%)",
      text: "#FFFFFF",
      border: "1px solid rgba(110, 231, 183, 0.4)",
      glow: "0 0 18px rgba(16, 185, 129, 0.4)",
    },
    rust: {
      bg: "linear-gradient(135deg, #EF4444 0%, #DC2626 100%)",
      text: "#FFFFFF",
      border: "1px solid rgba(252, 165, 165, 0.4)",
      glow: "0 0 18px rgba(239, 68, 68, 0.4)",
    },
    ghost: {
      bg: "var(--btn-ghost-bg, rgba(255, 255, 255, 0.05))",
      text: "var(--btn-ghost-text, #F1F5F9)",
      border: "1px solid var(--btn-ghost-border, rgba(255, 255, 255, 0.14))",
      glow: "none",
    },
    ghostDark: {
      bg: "var(--btn-ghostdark-bg, rgba(245, 158, 11, 0.08))",
      text: "var(--btn-ghostdark-text, #FCD34D)",
      border: "1px solid var(--btn-ghostdark-border, rgba(245, 158, 11, 0.35))",
      glow: "0 0 15px rgba(245, 158, 11, 0.15)",
    },
  };
  const p = palette[variant] || palette.brass;
  const pad = size === "sm" ? "px-3 py-1.5 text-xs font-semibold" : size === "lg" ? "px-7 py-3.5 text-sm font-bold tracking-wide" : "px-5 py-2.5 text-sm font-semibold";

  return (
    <motion.button
      type={type}
      disabled={disabled}
      onClick={onClick}
      whileHover={!disabled ? { scale: size === "lg" ? 1.04 : size === "sm" ? 1.08 : 1.06, y: -1.5 } : undefined}
      whileTap={!disabled ? { scale: 0.97, y: 0 } : undefined}
      transition={{ type: "spring", mass: 0.1, stiffness: 150, damping: 12 }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => { setHover(false); setPressed(false); }}
      className={`relative inline-flex items-center justify-center gap-2 rounded-xl select-none transition-colors duration-200 cursor-pointer ${pad} ${full ? "w-full" : ""} ${disabled ? "opacity-50 cursor-not-allowed" : ""} ${className}`}
      style={{
        background: p.bg,
        color: p.text,
        border: p.border,
        boxShadow: hover && !disabled ? p.glow : "none",
        transformOrigin: "center center",
      }}
      data-dock-animated="true"
    >
      {children}
    </motion.button>
  );
}

/* three.js graphics: separate chunk, loaded on first render (src/components/ThreeGraphics.tsx) */
const loadThree = () => import("./components/ThreeGraphics");
const lazyThree = <K extends "NetworkGraphic" | "ParticleField" | "GlobeGraphic" | "TrophyGraphic" | "VaultGraphic">(k: K) => {
  const C = lazy(() => loadThree().then((m) => ({ default: m[k] as React.ComponentType<any> })));
  return ({ animationEnabled, ...props }: any) => {
    // QA PERF-002: three.js (~527 KB) is decoration only. Load it after the page is idle, and never
    // on phones, with Data Saver / slow links, or when the visitor prefers reduced motion.
    const [ready, setReady] = useState(false);
    useEffect(() => {
      if (!(animationEnabled ?? threeAllowed())) return;
      const w: any = window;
      const id = w.requestIdleCallback ? w.requestIdleCallback(() => setReady(true), { timeout: 2500 }) : window.setTimeout(() => setReady(true), 1200);
      return () => { if (w.cancelIdleCallback && w.requestIdleCallback) w.cancelIdleCallback(id); else window.clearTimeout(id); };
    }, [animationEnabled]);
    const blank = <div style={{ width: "100%", height: "100%" }} />;
    if (!ready || animationEnabled === false) return blank;
    return (
      <Suspense fallback={blank}>
        <C {...props} />
      </Suspense>
    );
  };
};
function threeAllowed(): boolean {
  try {
    const conn: any = (navigator as any).connection;
    if (conn && (conn.saveData === true || /(^|-)2g$|^3g$/.test(String(conn.effectiveType || "")))) return false;
    if (window.matchMedia("(max-width: 767px)").matches) return false;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    return true;
  } catch { return false; }
}
const NetworkGraphic = lazyThree("NetworkGraphic");
const ParticleField = lazyThree("ParticleField");
export const GlobeGraphic = lazyThree("GlobeGraphic");
export const TrophyGraphic = lazyThree("TrophyGraphic");
const VaultGraphic = lazyThree("VaultGraphic");

/* ---------------------------------------------------------------
   Scroll reveal wrapper
---------------------------------------------------------------- */
function Reveal({ children, delay = 0, className = "", style = {} }: { children: React.ReactNode; delay?: number; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        ...style,
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(26px)",
        transition: `opacity 0.7s ease ${delay}s, transform 0.7s cubic-bezier(0.16,1,0.3,1) ${delay}s`,
      }}
    >
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------
   Prototype Bar with MongoDB Connection Status
---------------------------------------------------------------- */
function ProtoBar({ page, setPage, userRole, recipientId, onOpenMongoModal, theme = "dark", onToggleTheme, isAdminPortal, onLogout }: any) {
  const isLight = theme === "light";
  return (
    <div
      className={`mentora-topbar w-full flex items-center justify-end h-16 pl-2 pr-4 md:pr-6 sticky top-0 z-50 backdrop-blur-xl border-b shadow-2xl transition-colors duration-300 ${
        isLight ? "bg-white/90 border-slate-200" : "bg-[#05080E]/85 border-white/10"
      }`}
      style={{ ...body }}
    >
      {["client", "expert", "owner"].includes(page) && <div className="absolute left-4 hidden min-[1500px]:flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
          </span>
          <span className="text-xs font-bold tracking-wide" style={{ color: isLight ? "#B45309" : "#FCD34D" }}>
            Mentaura <span className="hidden lg:inline opacity-60 text-[11px] uppercase tracking-widest font-mono">Advisory Engine</span>
          </span>
        </div>

        {isAdminPortal ? (
          <span
            className="text-[11px] px-2.5 py-0.5 rounded-full font-medium hidden xl:flex items-center gap-1.5"
            style={{
              background: isLight ? "rgba(245, 158, 11, 0.12)" : "rgba(245, 158, 11, 0.15)",
              color: isLight ? "#B45309" : "#FCD34D",
              border: isLight ? "1px solid rgba(245, 158, 11, 0.3)" : "1px solid rgba(245, 158, 11, 0.35)"
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
            Active: <strong className="capitalize text-amber-500">
              {userRole === "expert" ? "Expert (Admin Portal)" : (userRole === "client" ? "Client (Admin Portal)" : "Admin Governance")}
            </strong>
          </span>
        ) : (userRole && userRole !== "admin" && (
          <span
            className="text-[11px] px-2.5 py-0.5 rounded-full font-medium hidden xl:flex items-center gap-1.5"
            style={{
              background: isLight ? "rgba(0, 0, 0, 0.05)" : "rgba(255, 255, 255, 0.06)",
              color: isLight ? "#0F172A" : "#FFFFFF",
              border: isLight ? "1px solid rgba(0, 0, 0, 0.1)" : "1px solid rgba(255, 255, 255, 0.12)"
            }}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400"></span>
            Active: <strong className="capitalize text-amber-500">{userRole}</strong>
          </span>
        ))}


      </div>}

      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        <PremiumNavigationDock
          activeTab={page}
          onSelectTab={setPage}
          isLight={isLight}
        />

          <div className={`ml-0.5 pl-1.5 sm:ml-1 sm:pl-2 border-l ${isLight ? "border-slate-300" : "border-white/15"}`}>
            <NotificationCenter key={`${userRole}:${recipientId}`} role={userRole || "landing"} recipientId={userRole ? recipientId : undefined} darkTheme={!isLight} onNavigate={setPage} />
          </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------
   CHATGPT-STYLE INTELLIGENT AI ASSISTANT CHATBOT
   Ranked Strictly by: Highest Rating DESC & Lowest Price ASC
---------------------------------------------------------------- */
function AIChatbotWidget({ 
  userRole, 
  onBookExpert, 
  onViewDossier, 
  onRequireAuth,
  theme = "dark"
}: { 
  userRole: string | null; 
  onBookExpert: (exp: ExpertDoc) => void; 
  onViewDossier: (exp: ExpertDoc) => void;
  onRequireAuth: () => void;
  theme?: "dark" | "light";
}) {
  const isLight = theme === "light";
  const [isOpen, setIsOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<{ sender: "ai" | "user"; text: string; experts?: ExpertDoc[] }[]>([
    {
      sender: "ai",
      text: "Hello! I am your AI Advisory Assistant. Ask me any question (e.g. 'Need a tax expert for GST audit' or 'Looking for HR POSH compliance leader'). I search our verified expert directory and rank experts strictly by Highest Rating ⭐ and Lowest Price 💰!"
    }
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, isOpen]);

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!prompt.trim() || loading) return;

    const userText = prompt;
    setPrompt("");
    setMessages(prev => [...prev, { sender: "user", text: userText }]);
    setLoading(true);

    setTimeout(async () => {
      // Query MongoDB Service with strict ranking: Highest Rating + Lowest Price
      const rankedExperts = await mongoDB.searchAndRankExperts(userText);
      setLoading(false);

      if (rankedExperts.length === 0 && isServiceDown()) {
        setMessages(prev => [...prev, { sender: "ai", text: "I can't reach the expert directory right now. Please try again in a few minutes.", experts: [] }]);
      } else if (rankedExperts.length === 0) {
        setMessages(prev => [
          ...prev,
          {
            sender: "ai",
            text: `No verified expert in our directory matches "${userText}" yet. Would you like our Admin Governance Desk to onboard a senior professional in this field?`,
            experts: []
          }
        ]);
      } else {
        setMessages(prev => [
          ...prev,
          {
            sender: "ai",
            text: `I searched our live expert directory for "${userText}". Found ${rankedExperts.length} expert(s), ranked by Highest Rating ⭐ and Most Affordable Price 💰:`,
            experts: rankedExperts
          }
        ]);
      }
    }, 600);
  };

  const handleBook = (exp: ExpertDoc) => {
    if (!userRole) {
      alert("Registration Required: Please sign in or register your account first before booking an expert.");
      onRequireAuth();
    } else {
      onBookExpert(exp);
    }
  };

  return (
    <>
      {/* Floating Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="mentora-assistant fixed bottom-6 right-6 z-50 px-4 py-3 rounded-full shadow-[0_0_25px_rgba(245,158,11,0.45)] flex items-center gap-2 font-bold cursor-pointer transition-all hover:scale-105 bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 border border-amber-300/40"
      >
        <Bot size={20} />
        <span className="text-xs uppercase tracking-wider font-extrabold hidden sm:inline">AI Expert Assistant</span>
      </button>

      {/* Chatbot Drawer Panel */}
      {isOpen && (
        <div
          className={`mentora-assistant fixed bottom-20 right-6 z-50 w-full max-w-md h-[550px] rounded-2xl overflow-hidden flex flex-col shadow-2xl border transition-all ${
            isLight ? "bg-white border-slate-200 text-slate-900 shadow-2xl" : "border-white/15 bg-[#0B111A] text-white"
          }`}
          style={{ ...body }}
        >
          {/* Header */}
          <div className={`p-4 flex justify-between items-center border-b ${isLight ? "bg-slate-50 border-slate-100" : "border-white/10 bg-[#070C15]"}`}>
            <div className="flex items-center gap-2">
              <Sparkles size={18} className="text-amber-500" />
              <div>
                <p style={{ ...display }} className={`text-base font-bold ${isLight ? "text-slate-900" : "text-white"}`}>Mentaura AI Assistant</p>
                <p className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>Ranked by Highest Rating ⭐ & Lowest Price 💰</p>
              </div>
            </div>
            <button aria-label="Close" 
              onClick={() => setIsOpen(false)} 
              className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                isLight ? "bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200" : "bg-white/10 text-slate-400 hover:text-white"
              }`}
            >
              <X size={16} />
            </button>
          </div>

          {/* Messages Body */}
          <div className={`flex-1 p-4 overflow-y-auto space-y-4 text-xs ${isLight ? "bg-slate-50/40" : "bg-[#0B111A]"}`}>
            {messages.map((m, idx) => (
              <div key={idx} className={`flex flex-col ${m.sender === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[88%] p-3.5 rounded-2xl leading-relaxed text-xs ${
                    m.sender === "user"
                      ? "bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-medium shadow-md"
                      : (isLight ? "bg-white text-slate-800 border border-slate-200 shadow-sm" : "bg-[#111A27] text-slate-200 border border-white/10")
                  }`}
                >
                  <p>{m.text}</p>
                </div>

                {/* Ranked Expert Response Cards */}
                {m.experts && m.experts.length > 0 && (
                  <div className="w-full mt-3 space-y-3">
                    <p className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                      <Filter size={11} className="text-amber-500" /> Ranked Results (Highest Rating → Lowest Price)
                    </p>
                    {m.experts.map((exp, rankIdx) => (
                      <div key={exp.id} className={`p-3.5 rounded-xl border shadow-sm space-y-2.5 ${
                        isLight ? "bg-white border-slate-200 text-slate-900" : "bg-[#070C15] border-white/10 text-white"
                      }`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[11px] ${
                              isLight ? "bg-amber-100 text-amber-800 border border-amber-300" : "bg-amber-500/20 text-amber-400 border border-amber-500/40"
                            }`}>
                              #{rankIdx + 1}
                            </span>
                            <span className={`font-bold text-sm ${isLight ? "text-slate-900" : "text-white"}`}>{exp.name}</span>
                            {exp.verified && <ShieldCheck size={14} className={isLight ? "text-emerald-600" : "text-emerald-400"} />}
                          </div>
                          <span className={`font-bold text-xs font-mono ${isLight ? "text-amber-700" : "text-amber-400"}`}>₹{exp.rate}/hr</span>
                        </div>

                        <p className={`text-[11px] ${isLight ? "text-slate-600" : "text-slate-400"}`}>{exp.title || exp.field} · {exp.years} Yrs Exp</p>

                        <div className="flex items-center justify-between text-[11px]">
                          <div className={`flex items-center gap-1 ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                            <Stars n={exp.rating} />
                            <span className={`font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{exp.rating}</span>
                          </div>
                          <span className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>({exp.sessions} sessions)</span>
                        </div>

                        <div className="flex gap-1.5 pt-1">
                          <Button3D 
                            size="sm" 
                            variant="ghost" 
                            className={`flex-1 ${isLight ? "border-slate-200 text-slate-700 hover:bg-slate-100" : ""}`} 
                            onClick={() => onViewDossier(exp)}
                          >
                            Profile
                          </Button3D>
                          <Button3D size="sm" variant="brass" className="flex-1" onClick={() => handleBook(exp)}>
                            Book Session (₹{exp.rate})
                          </Button3D>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className={`flex items-center gap-2 font-medium italic text-xs ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                <div className="w-4 h-4 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                <span>Searching the expert directory and ranking experts...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Prompt Suggestions */}
          <div className={`px-3 py-2 border-t border-b flex gap-1.5 overflow-x-auto text-[11px] ${
            isLight ? "bg-slate-50 border-slate-200" : "bg-[#070C15] border-white/10"
          }`}>
            <button 
              onClick={() => setPrompt("Need GST tax audit expert")} 
              className={`px-2.5 py-1 rounded-lg cursor-pointer shrink-0 transition-colors border ${
                isLight 
                  ? "bg-white text-slate-700 border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 shadow-sm" 
                  : "bg-white/[0.04] text-slate-300 border-white/10 hover:bg-amber-500/20 hover:text-amber-300"
              }`}
            >
              💡 "GST Tax Expert"
            </button>
            <button 
              onClick={() => setPrompt("POSH compliance HR leader")} 
              className={`px-2.5 py-1 rounded-lg cursor-pointer shrink-0 transition-colors border ${
                isLight 
                  ? "bg-white text-slate-700 border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 shadow-sm" 
                  : "bg-white/[0.04] text-slate-300 border-white/10 hover:bg-amber-500/20 hover:text-amber-300"
              }`}
            >
              💡 "POSH HR Leader"
            </button>
            <button 
              onClick={() => setPrompt("School Maths teacher")} 
              className={`px-2.5 py-1 rounded-lg cursor-pointer shrink-0 transition-colors border ${
                isLight 
                  ? "bg-white text-slate-700 border-slate-200 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 shadow-sm" 
                  : "bg-white/[0.04] text-slate-300 border-white/10 hover:bg-amber-500/20 hover:text-amber-300"
              }`}
            >
              💡 "Maths Teacher"
            </button>
          </div>

          {/* Input Bar */}
          <form onSubmit={handleSend} className={`p-3 flex gap-2 border-t ${isLight ? "bg-slate-50 border-slate-200" : "bg-[#070C15] border-white/10"}`}>
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              aria-label="Ask a question about finding an expert"
              placeholder="Ask anything (e.g. Need finance expert for audit)..."
              className={`flex-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-white border-slate-300 text-slate-900 placeholder-slate-400 focus:border-amber-500 shadow-sm" 
                  : "bg-[#111A27] border-white/10 text-white placeholder-slate-500 focus:border-amber-500/60"
              }`}
            />
            <Button3D type="submit" size="sm" variant="brass">
              <Send size={14} />
            </Button3D>
          </form>
        </div>
      )}
    </>
  );
}

/* ---------------------------------------------------------------
   MONGODB STATUS & ATLAS CONNECTION SETUP MODAL
---------------------------------------------------------------- */
// PDF 16 / 9.8: Supabase connection panel — project URL with masked key, live connection test,
// status. (Read-only by design: the URL and keys are server environment variables; letting a
// browser change them would be a security hole. See .env.example / SETUP_CHECKLIST.md.)
function SupabaseSetupModal({ onClose }: { onClose: () => void }) {
  const cfg = mongoDB.getSupabaseConfig();
  const [status, setStatus] = useState<{ state: 'idle' | 'testing' | 'ok' | 'fail'; detail?: string }>({ state: 'idle' });
  const testConnection = async () => {
    setStatus({ state: 'testing' });
    const t0 = performance.now();
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      const ms = Math.round(performance.now() - t0);
      setStatus(res.ok && json?.database === 'connected' ? { state: 'ok', detail: `API + database reachable (${ms} ms)` } : { state: 'fail', detail: json?.error || `HTTP ${res.status}` });
    } catch (e: any) {
      setStatus({ state: 'fail', detail: e?.message || 'Network error' });
    }
  };
  useEffect(() => { testConnection(); }, []);
  return (
    <ModalSurface onDismiss={onClose} aria-label="Connection settings" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
      <div className="w-full max-w-xl p-6 rounded-2xl shadow-2xl space-y-5 border border-white/15 backdrop-blur-2xl bg-[#0B111A] text-white" style={{ ...body }}>
        <div className="flex justify-between items-center pb-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Database size={20} className="text-amber-400" />
            <span style={{ ...display }} className="text-xl font-bold text-white">Database Connection</span>
          </div>
          <button aria-label="Close" onClick={onClose} className="p-1.5 rounded-full bg-white/10 text-slate-400 hover:text-white cursor-pointer"><X size={16} /></button>
        </div>
        <div className={`p-3.5 rounded-xl text-xs flex items-center justify-between border ${status.state === 'ok' ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300' : status.state === 'fail' ? 'bg-red-950/40 border-red-500/30 text-red-300' : 'bg-white/5 border-white/10 text-slate-300'}`}>
          <span className="font-semibold flex items-center gap-1.5">
            {status.state === 'ok' ? <Check size={16} className="text-emerald-400" /> : <Database size={16} />}
            {status.state === 'testing' ? 'Testing connection…' : status.state === 'ok' ? 'Connected' : status.state === 'fail' ? 'Not connected' : 'Status unknown'}
          </span>
          <span className="font-mono text-[11px] text-slate-300">{status.detail || ''}</span>
        </div>
        <div className="space-y-2 text-xs">
          <div><span className="text-slate-400">Project URL: </span><span className="font-mono text-amber-300 break-all">{cfg.url || '(not set)'}</span></div>
          <div><span className="text-slate-400">Browser key (anon): </span><span className="font-mono text-slate-200">{cfg.maskedKey || '(not set)'}</span></div>
          <div className="text-[11px] text-slate-500">The service-role key is server-only and is never sent to the browser. Change these values in the server environment (Vercel → Settings → Environment Variables), then redeploy.</div>
        </div>
        <Button3D full type="button" variant="brass" onClick={testConnection}>
          <RefreshCw size={14} /> Test Connection
        </Button3D>
      </div>
    </ModalSurface>
  );
}

/* ---------------------------------------------------------------
   ADMIN DOCUMENT INSPECTION MODAL (Document Audit Desk)
---------------------------------------------------------------- */
function AdminDocInspectionModal({ item, onClose, onApprove }: { item: any; onClose: () => void; onApprove: (id: string) => void }) {
  const [viewerDoc, setViewerDoc] = useState<DocumentViewerItem | null>(null);

  if (!item) return null;

  const expertDocsRecord = mongoDB.getExpertDocuments(item.id) ||
    (item.email ? mongoDB.getExpertDocuments(item.email) : null) ||
    (item.name ? mongoDB.getExpertDocuments(item.name) : null);
  const pendingItems = (item.documents as any)?.items;

  const findDirectBinary = (fn?: string, slot?: string) => {
    if (typeof window === "undefined") return undefined;
    try {
      if (fn) {
        const cleanFn = fn.toLowerCase().trim();
        const b = localStorage.getItem(`doc_bin_${cleanFn}`) || sessionStorage.getItem(`doc_bin_${cleanFn}`);
        if (b && (b.startsWith("data:") || b.startsWith("/uploaded_docs/"))) return b;
        return undefined;
      }
      if (slot && item?.id) {
        const b = localStorage.getItem(`doc_bin_${item.id}_${slot}`) || sessionStorage.getItem(`doc_bin_${item.id}_${slot}`);
        if (b && (b.startsWith("data:") || b.startsWith("/uploaded_docs/"))) return b;
      }
      if (slot && item?.name) {
        const cleanName = item.name.toLowerCase().trim();
        const b = localStorage.getItem(`doc_bin_${cleanName}_${slot}`) || sessionStorage.getItem(`doc_bin_${cleanName}_${slot}`);
        if (b && (b.startsWith("data:") || b.startsWith("/uploaded_docs/"))) return b;
      }
      if (slot && item?.email) {
        const cleanEmail = item.email.toLowerCase().trim();
        const b = localStorage.getItem(`doc_bin_${cleanEmail}_${slot}`) || sessionStorage.getItem(`doc_bin_${cleanEmail}_${slot}`);
        if (b && (b.startsWith("data:") || b.startsWith("/uploaded_docs/"))) return b;
      }
    } catch {}
    return undefined;
  };

  const expCertItem = expertDocsRecord?.docs?.expCert || pendingItems?.expCert;
  const offerLetterItem = expertDocsRecord?.docs?.offerLetter || pendingItems?.offerLetter;
  const resumeItem = expertDocsRecord?.docs?.resume || pendingItems?.resume;

  const docs = {
    expCert: expCertItem?.fileName || item.documents?.expCert || "Experience_Certificate.pdf",
    offerLetter: offerLetterItem?.fileName || item.documents?.offerLetter || "Company_Offer_Relieving_Letter.pdf",
    resume: resumeItem?.fileName || item.documents?.resume || "Executive_Bio_CV.pdf"
  };

  const handleOpenDoc = async (type: "expCert" | "offerLetter" | "resume", title: string, fileName: string) => {
    const docSlot = type === "expCert" ? expCertItem : (type === "offerLetter" ? offerLetterItem : resumeItem);
    const docId = docSlot?.id || `doc-${item.id}-${type}`;
    let fileData = docSlot?.fileData || findDirectBinary(fileName, type);

    // Files moved to Supabase Storage keep only a path in the row (filePath / file_path).
    // Ask the server for a short-lived signed URL first; when we get one, skip the static and
    // legacy lookups below (on Vercel a HEAD to /uploaded_docs/<missing> returns the SPA page
    // with 200, which would otherwise replace the good URL).
    let hasSignedUrl = false;
    const storedPath = (docSlot as any)?.filePath || (docSlot as any)?.file_path;
    if (storedPath && (!fileData || !(fileData.startsWith("data:") || fileData.startsWith("blob:")))) {
      try {
        const sRes = await fetch(`/api/documents/signed-url?filePath=${encodeURIComponent(storedPath)}`);
        if (sRes.ok) {
          const sData = await sRes.json();
          if (sData?.signedUrl) {
            fileData = sData.signedUrl;
            hasSignedUrl = true;
          }
        }
      } catch {}
    }

    // Direct static server check (authoritative file reference matching Expert Portal)
    if (!hasSignedUrl && fileName && (!fileData || !fileData.startsWith("data:"))) {
      try {
        const staticUrl = `/uploaded_docs/${encodeURIComponent(fileName)}`;
        const chk = await fetch(staticUrl, { method: "HEAD" });
        if (chk.ok) {
          fileData = staticUrl;
        }
      } catch {}
    }

    if (!fileData || (!fileData.startsWith("data:") && !fileData.startsWith("/") && !fileData.startsWith("http") && !fileData.startsWith("blob:"))) {
      fileData = (await getDocFile(docId, {
        id: docId,
        type,
        title,
        fileName,
        expertId: docSlot?.expertId || item.id,
        expertName: item.name,
        expertEmail: item.email,
        status: "Pending Audit"
      })) || undefined;
    }
    setViewerDoc({
      id: docId,
      title,
      fileName,
      fileSize: docSlot?.fileSize || "1.8 MB",
      fileData,
      uploadedAt: docSlot?.uploadedAt || item.applied,
      status: "Pending Audit",
      expertName: item.name,
      expertEmail: item.email,
      expertField: item.field
    });
  };

  return (
    <>
      <ModalSurface onDismiss={onClose} aria-label="Document inspection" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
        <div className="w-full max-w-xl p-6 rounded-2xl shadow-2xl space-y-5 border border-white/15 backdrop-blur-2xl bg-[#0B111A] text-white" style={{ ...body }}>
          <div className="flex justify-between items-center pb-3 border-b border-white/10">
            <div>
              <span style={{ ...display }} className="text-xl font-bold text-white block">Document Verification Audit</span>
              <span className="text-xs text-slate-400">Applicant: {item.name} ({item.field} · {item.years} Years Experience)</span>
            </div>
            <button aria-label="Close" onClick={onClose} className="p-1.5 rounded-full bg-white/10 text-slate-400 hover:text-white cursor-pointer"><X size={16} /></button>
          </div>

          <div className="space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">Uploaded Verification Proof PDF Documents</p>
            
            <div className="p-3.5 bg-[#111A27] border border-white/10 rounded-xl flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileText size={18} className="text-amber-400" />
                <div>
                  <p className="text-xs font-bold text-white">Work Experience & Tenure Certificate</p>
                  <p className="text-[11px] font-mono text-slate-400">{docs.expCert}</p>
                </div>
              </div>
              <button 
                onClick={() => handleOpenDoc("expCert", "Work Experience & Tenure Certificate", docs.expCert)} 
                className="text-xs font-bold text-amber-400 flex items-center gap-1 hover:text-amber-300 cursor-pointer"
                title="View Document"
              >
                <Eye size={13} /> View Document
              </button>
            </div>

            <div className="p-3.5 bg-[#111A27] border border-white/10 rounded-xl flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileCheck size={18} className="text-emerald-400" />
                <div>
                  <p className="text-xs font-bold text-white">Company Offer Letter / Relieving Certificate</p>
                  <p className="text-[11px] font-mono text-slate-400">{docs.offerLetter}</p>
                </div>
              </div>
              <button 
                onClick={() => handleOpenDoc("offerLetter", "Company Offer Letter / Relieving Certificate", docs.offerLetter)} 
                className="text-xs font-bold text-amber-400 flex items-center gap-1 hover:text-amber-300 cursor-pointer"
                title="View Document"
              >
                <Eye size={13} /> View Document
              </button>
            </div>

            <div className="p-3.5 bg-[#111A27] border border-white/10 rounded-xl flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <FileText size={18} className="text-cyan-400" />
                <div>
                  <p className="text-xs font-bold text-white">Detailed Resume & Executive Dossier Bio</p>
                  <p className="text-[11px] font-mono text-slate-400">{docs.resume}</p>
                </div>
              </div>
              <button 
                onClick={() => handleOpenDoc("resume", "Detailed Resume & Executive Dossier Bio", docs.resume)} 
                className="text-xs font-bold text-amber-400 flex items-center gap-1 hover:text-amber-300 cursor-pointer"
                title="View Document"
              >
                <Eye size={13} /> View Document
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl text-xs space-y-1 bg-[#070C15] border border-white/10">
            <p className="font-semibold text-white">Audit Summary & Validity Check:</p>
            <p className="text-slate-400">Verified company tenure at {item.company || "Corporate Firm"} for {item.years} years. Verified valid for platform listing.</p>
          </div>

          <div className="flex gap-2 pt-2 border-t border-white/10">
            <Button3D full variant="moss" onClick={() => { onApprove(item.id); onClose(); }}>
              <Check size={14} /> Approve Documents & Grant Verified Badge
            </Button3D>
          </div>
        </div>
      </ModalSurface>

      {viewerDoc && (
        <DocumentViewerModal
          document={viewerDoc}
          onClose={() => setViewerDoc(null)}
          theme="dark"
        />
      )}
    </>
  );
}

/* ---------------------------------------------------------------
   EDIT PROFILE MODALS
---------------------------------------------------------------- */

export function EditClientProfileModal({ profile, onClose, onSave, theme = "dark" }: { profile: any; onClose: () => void; onSave: (p: any) => void; theme?: "dark" | "light" }) {
  const isLight = theme === "light";
  const [name, setName] = useState(profile?.name || "");
  const [company, setCompany] = useState(profile?.company || "");
  const [email, setEmail] = useState(profile?.email || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [field, setField] = useState(profile?.field || "");
  const [bio, setBio] = useState(profile?.bio || "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = {
      ...profile,
      name,
      company,
      email,
      phone,
      field,
      bio,
      initials: name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2)
    };
    onSave(updated);
    confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } });
    onClose();
  };

  return (
    <ModalSurface onDismiss={onClose} aria-label="Edit client profile" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
      <div 
        className={`w-full max-w-md p-6 rounded-2xl shadow-2xl space-y-4 border backdrop-blur-2xl transition-all ${
          isLight ? "bg-white border-slate-200 text-slate-900 shadow-2xl" : "bg-[#0B111A] border-white/15 text-white"
        }`} 
        style={{ ...body }}
      >
        <div className={`flex justify-between items-center pb-3 border-b ${isLight ? "border-slate-100" : "border-white/10"}`}>
          <div className="flex items-center gap-2">
            <Edit3 size={18} className="text-amber-500" />
            <span style={{ ...display }} className={`text-xl font-bold ${isLight ? "text-slate-900" : "text-white"}`}>Edit Client Profile Details</span>
          </div>
          <button aria-label="Close" 
            onClick={onClose} 
            className={`p-1.5 rounded-full cursor-pointer transition-colors ${
              isLight ? "bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200" : "bg-white/10 text-slate-400 hover:text-white"
            }`}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="app-f1" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Full Name</label>
            <input id="app-f1"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <div>
            <label htmlFor="app-f2" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Organization / Business Name</label>
            <input id="app-f2"
              type="text"
              required
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="app-f3" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Email Address</label>
              <input id="app-f3"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                  isLight 
                    ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                    : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
                }`}
              />
            </div>
            <div>
              <label htmlFor="app-f4" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Phone Number</label>
              <input id="app-f4"
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                  isLight 
                    ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                    : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
                }`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="app-f5" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Industry Domain</label>
            <input id="app-f5"
              type="text"
              value={field}
              onChange={(e) => setField(e.target.value)}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <div>
            <label htmlFor="app-f6" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Organization Bio / Advisory Requirement</label>
            <textarea id="app-f6"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <Button3D full type="submit" variant="brass" className="mt-2">
            <Save size={14} /> Save Profile Changes
          </Button3D>
        </form>
        <ChangePasswordForm />
      </div>
    </ModalSurface>
  );
}

export function EditExpertProfileModal({ profile, onClose, onSave, theme = "dark" }: { profile: any; onClose: () => void; onSave: (p: any) => void; theme?: "dark" | "light" }) {
  const isLight = theme === "light";
  const { domains, getDomainName } = useDomains();
  const availableFields = useMemo(() => domains.filter(d => d.is_active !== false).map(d => d.name), [domains]);
  const [name, setName] = useState(profile?.name || "");
  const [title, setTitle] = useState(profile?.title || "");
  const [field, setField] = useState(profile?.field ? getDomainName(profile.field) : (availableFields[0] || "Finance & Taxation"));
  const [years, setYears] = useState(profile?.years || 0);

  useEffect(() => {
    if (availableFields.length > 0 && !availableFields.includes(field)) {
      setField(availableFields[0]);
    }
  }, [availableFields, field]);
  const [baseRate, setBaseRate] = useState(profile?.baseRate || 600);
  const [projectRate, setProjectRate] = useState(typeof profile?.projectRate === "number" ? profile.projectRate : 1000);
  const [email, setEmail] = useState(profile?.email || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [bio, setBio] = useState(profile?.bio || "");
  const [img, setImg] = useState(profile?.img || "");
  const [isUploadingImg, setIsUploadingImg] = useState(false);
  const [imgUploadError, setImgUploadError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Don't save while the photo is still uploading (the preview URL is only temporary).
    if (isUploadingImg) {
      alert("Please wait — your photo is still uploading.");
      return;
    }
    const updated = {
      ...profile,
      name,
      title,
      field,
      years,
      baseRate,
      projectRate: Math.max(0, Math.min(2000, Number(projectRate) || 0)),
      rate: baseRate + (profile?.adminMarkup || 150),
      email,
      phone,
      bio,
      img,
      initials: name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2)
    };
    onSave(updated);
    confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } });
    onClose();
  };

  return (
    <ModalSurface onDismiss={onClose} aria-label="Edit expert profile" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
      <div 
        className={`w-full max-w-lg p-6 rounded-2xl shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto border backdrop-blur-2xl transition-all ${
          isLight ? "bg-white border-slate-200 text-slate-900 shadow-2xl" : "bg-[#0B111A] border-white/15 text-white"
        }`} 
        style={{ ...body }}
      >
        <div className={`flex justify-between items-center pb-3 border-b ${isLight ? "border-slate-100" : "border-white/10"}`}>
          <div className="flex items-center gap-2">
            <Edit3 size={18} className="text-amber-500" />
            <span style={{ ...display }} className={`text-xl font-bold ${isLight ? "text-slate-900" : "text-white"}`}>Edit Senior Professional Profile</span>
          </div>
          <button aria-label="Close" 
            onClick={onClose} 
            className={`p-1.5 rounded-full cursor-pointer transition-colors ${
              isLight ? "bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200" : "bg-white/10 text-slate-400 hover:text-white"
            }`}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {/* Profile Photo Upload Field */}
          <div>
            <label className={`text-[11px] font-bold uppercase tracking-wider block ${isLight ? "text-slate-600" : "text-slate-400"}`}>Executive Profile Photo (Upload or Paste Image URL)</label>
            <div className="flex items-center gap-3 mt-1.5">
              {img ? (
                <img width={48} height={48} loading="lazy" decoding="async" src={img || initialsAvatar(name)} alt={name} className="w-12 h-12 rounded-xl object-cover border-2 border-amber-400/80 shadow-md shrink-0" />
              ) : (
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 border ${
                  isLight ? "bg-slate-100 text-amber-700 border-slate-200" : "bg-slate-800 text-amber-300 border-white/10"
                }`}>
                  {(name || "SR").slice(0, 2)}
                </div>
              )}
              <div className="flex-1 flex gap-2">
                <input
                  type="text"
                  value={img}
                  onChange={(e) => setImg(e.target.value)}
                  placeholder="Paste image URL (https://...)"
                  className={`flex-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                    isLight 
                      ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                      : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
                  }`}
                />
                <label className={`px-3 py-2 text-xs rounded-xl font-semibold border cursor-pointer flex items-center gap-1 shrink-0 transition-colors ${
                  isLight 
                    ? "border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-800" 
                    : "border-white/15 bg-white/10 hover:bg-white/15 text-white"
                }`}>
                  <Upload size={13} />
                  <span>Browse</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={isUploadingImg}
                    onChange={async (e) => {
                      // EGRESS FIX: the photo used to be saved as a full-size base64 string inside
                      // the experts table. Now it is resized to WebP in the browser, uploaded to
                      // Supabase Storage, and only the short URL is saved.
                      const file = e.target.files?.[0];
                      e.target.value = ""; // allow choosing the same file again
                      if (!file) return;
                      const previous = img;
                      const preview = URL.createObjectURL(file);
                      setImg(preview); // instant preview while uploading
                      setIsUploadingImg(true);
                      setImgUploadError(null);
                      try {
                        const url = await uploadAvatarImage(file, profile?.id || profile?.email || email || "expert");
                        setImg(url);
                      } catch (err: any) {
                        setImg(previous);
                        setImgUploadError(err?.message || "Photo upload failed. Please try again.");
                      } finally {
                        URL.revokeObjectURL(preview);
                        setIsUploadingImg(false);
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            <p className={`text-[11px] mt-1 ${isLight ? "text-slate-500" : "text-slate-500"}`}>Upload your professional headshot image to showcase on the Mentaura landing page.</p>
            {isUploadingImg && <p className="text-[11px] mt-1 text-amber-500">Optimising and uploading photo…</p>}
            {imgUploadError && <p role="alert" className="text-[11px] mt-1 text-red-500">❌ {imgUploadError}</p>}
          </div>

          <div>
            <label htmlFor="app-f7" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Full Name</label>
            <input id="app-f7"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <div>
            <label htmlFor="app-f8" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Professional Executive Title</label>
            <input id="app-f8"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Former Chief Financial Officer (Ex-CFO)"
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="app-f9" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Expertise Domain Field</label>
              <select id="app-f9"
                value={field}
                onChange={(e) => setField(e.target.value)}
                className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border cursor-pointer transition-colors ${
                  isLight 
                    ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                    : "bg-[#111A27] border-white/10 text-white"
                }`}
              >
                {availableFields.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="app-f10" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Demanded Expert Base Rate (₹/hr)</label>
              <input id="app-f10"
                type="number"
                min={0}
                max={1000}
                required
                value={baseRate}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "") {
                    setBaseRate(0);
                    return;
                  }
                  const num = Number(raw);
                  if (num > 1000) setBaseRate(1000);
                  else if (num < 0) setBaseRate(0);
                  else setBaseRate(num);
                }}
                className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border font-bold font-mono transition-colors ${
                  isLight 
                    ? "bg-slate-50 border-slate-200 text-amber-700 focus:bg-white focus:border-amber-500" 
                    : "bg-[#111A27] border-white/10 text-amber-400 focus:border-amber-500/60"
                }`}
              />
            </div>
          </div>


          <div>
            <label className={`text-[11px] font-bold uppercase tracking-wider block ${isLight ? "text-slate-600" : "text-slate-400"}`}>
              Project Review Rate (₹0 to ₹2,000)
            </label>
            <input
              type="number"
              min={0}
              max={2000}
              required
              value={projectRate}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw === "") {
                  setProjectRate(0);
                  return;
                }
                const num = Number(raw);
                if (num > 2000) setProjectRate(2000);
                else if (num < 0) setProjectRate(0);
                else setProjectRate(num);
              }}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border font-bold font-mono transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-cyan-700 focus:bg-white focus:border-cyan-500" 
                  : "bg-[#111A27] border-white/10 text-cyan-400 focus:border-cyan-500/60"
              }`}
            />
            <p className="text-[11px] mt-0.5 text-slate-400">Authoritative Project Review price synchronized across Client, Expert & Admin.</p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="app-f11" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Years Experience</label>
              <input id="app-f11"
                type="number"
                required
                value={years}
                onChange={(e) => setYears(Number(e.target.value))}
                className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                  isLight 
                    ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                    : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
                }`}
              />
            </div>

            <div>
              <label htmlFor="app-f12" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Phone Number</label>
              <input id="app-f12"
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                  isLight 
                    ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                    : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
                }`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="app-f13" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Email Address</label>
            <input id="app-f13"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <div>
            <label htmlFor="app-f14" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Executive Dossier Overview / Bio</label>
            <textarea id="app-f14"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className={`w-full mt-1 px-3 py-2 text-xs rounded-xl outline-none border transition-colors ${
                isLight 
                  ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                  : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
              }`}
            />
          </div>

          <Button3D full type="submit" variant="brass" className="mt-2">
            <Save size={14} /> Save Profile Changes
          </Button3D>
        </form>
        <ChangePasswordForm />
      </div>
    </ModalSurface>
  );
}

/* ---------------------------------------------------------------
   EXPERT FULL PROFILE MODAL (Detailed Executive Dossier)
---------------------------------------------------------------- */
export function ExpertProfileModal({ expert, onClose, onBook, theme = "dark" }: { expert: any; onClose: () => void; onBook: (e: any) => void; theme?: "dark" | "light" }) {
  if (!expert) return null;
  const isLight = theme === "light";
  const { getDomainName } = useDomains();
  const domainName = getDomainName(expert);

  const [liveStats, setLiveStats] = useState<{
    avgRating: number;
    reviewCount: number;
    completedConsultations: number;
  }>({
    avgRating: Number(expert.rating) || 0.0,
    reviewCount: Number(expert.reviewCount) || 0,
    completedConsultations: Number(expert.sessions ?? expert.total_sessions ?? expert.completedSessions) || 0
  });

  useEffect(() => {
    let isMounted = true;
    const loadStats = async () => {
      try {
        const stats = await fetchExpertDynamicStats(expert);
        if (isMounted) {
          setLiveStats(stats);
        }
      } catch {}
    };

    loadStats();

    const handleUpdate = () => {
      loadStats();
    };

    window.addEventListener("app_platform_reviews_updated", handleUpdate);
    window.addEventListener("mongo_kv_updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);

    return () => {
      isMounted = false;
      window.removeEventListener("app_platform_reviews_updated", handleUpdate);
      window.removeEventListener("mongo_kv_updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
    };
  }, [expert.id, expert.email, expert.name]);

  return (
    <ModalSurface onDismiss={onClose} aria-label="Expert dossier" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
      <div 
        className={`w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl space-y-6 p-7 border transition-all ${
          isLight ? "bg-white border-slate-200 text-slate-900 shadow-2xl" : "bg-[#0B111A] border-white/15 text-white"
        }`} 
        style={{ ...body }}
      >
        
        {/* Header */}
        <div className={`flex items-start justify-between pb-5 border-b ${isLight ? "border-slate-100" : "border-white/10"}`}>
          <div className="flex gap-4 items-center">
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-black shrink-0 bg-gradient-to-tr from-amber-500 to-amber-700 text-slate-950 shadow-md">
              {expert.initials || expert.name?.slice(0, 2).toUpperCase() || "EX"}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 style={{ ...display }} className={`text-2xl font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{expert.name}</h2>
                {expert.verified ? (
                  <span title="Verified Professional History" className="flex items-center gap-1 text-emerald-500">
                    <ShieldCheck size={18} />
                    <span className="text-[11px] font-bold">Verified Pro</span>
                  </span>
                ) : (
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                    isLight ? "bg-amber-100 text-amber-800 border-amber-300" : "bg-amber-500/20 text-amber-400 border-amber-500/30"
                  }`} title="Profile verification pending Admin Governance audit">
                    <Clock size={11} /> Verification Pending
                  </span>
                )}
              </div>
              <p className={`text-xs font-bold mt-0.5 ${isLight ? "text-amber-700" : "text-amber-400"}`}>{expert.title || domainName || "Executive Advisor"}</p>
              <p className={`text-xs mt-0.5 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                {expert.years && Number(expert.years) > 0 
                  ? `${expert.years} Years Executive Experience` 
                  : "Executive experience: Not provided yet"} · {domainName || "Advisory"}
              </p>
            </div>
          </div>

          <button 
            onClick={onClose} 
            aria-label="Close Dossier"
            title="Close Dossier"
            className={`p-1.5 rounded-full cursor-pointer transition-colors ${
              isLight ? "bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200" : "bg-white/10 text-slate-400 hover:text-white"
            }`}
          >
            <X size={18} />
          </button>
        </div>

        {/* Bio & Ratings */}
        <div className="space-y-3">
          <div className={`flex items-center justify-between text-xs p-3.5 rounded-xl border ${
            isLight ? "bg-slate-50 border-slate-200 text-slate-800" : "bg-[#111A27] border-white/10 text-slate-300"
          }`}>
            <div className="flex flex-wrap items-center gap-2">
              <Stars n={liveStats.avgRating} size={14} />
              <span className={`font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
                {liveStats.avgRating.toFixed(1)} / 5.0 Rating
              </span>

              {liveStats.reviewCount === 0 ? (
                <>
                  <span className={isLight ? "text-slate-500" : "text-slate-400"}>
                    ({liveStats.completedConsultations} Consultations Completed)
                  </span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full font-medium border ${
                    isLight ? "bg-slate-200/70 text-slate-600 border-slate-300" : "bg-slate-800/80 text-slate-400 border-slate-700/60"
                  }`}>
                    New Expert – No reviews yet
                  </span>
                </>
              ) : (
                <span className={isLight ? "text-slate-500" : "text-slate-400"}>
                  ({liveStats.reviewCount} {liveStats.reviewCount === 1 ? "Review" : "Reviews"}, {liveStats.completedConsultations} Consultation{liveStats.completedConsultations === 1 ? "" : "s"} Completed)
                </span>
              )}
            </div>
            <div className={`font-bold text-base font-mono shrink-0 ${isLight ? "text-amber-700" : "text-amber-400"}`}>
              ₹{expert.rate || expert.baseRate || 0} <span className={`text-xs font-normal ${isLight ? "text-slate-500" : "text-slate-400"}`}>/ hr</span>
            </div>
          </div>

          <p className={`text-sm leading-relaxed ${isLight ? "text-slate-700" : "text-slate-300"}`}>
            {(() => {
              const bioText = (expert.bio || '').trim();
              if (!bioText || bioText.toLowerCase() === 'decades of executive expertise.' || bioText.toLowerCase() === 'executive expertise.') {
                return <span className={`italic ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>Executive bio not provided yet.</span>;
              }
              return bioText;
            })()}
          </p>
        </div>

        {/* Core Expertise Skills */}
        <div className="space-y-2.5">
          <p className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Specialized Competencies</p>
          <div className="flex flex-wrap gap-2">
            {expert.skills && expert.skills.length > 0 ? expert.skills.map((s: string, idx: number) => (
              <span key={idx} className={`text-xs px-3 py-1 rounded-full font-medium border ${
                isLight ? "bg-slate-100 text-slate-700 border-slate-200" : "bg-white/[0.04] text-slate-300 border-white/10"
              }`}>
                {s}
              </span>
            )) : (
              <div className="flex items-center gap-2">
                <span className={`text-xs px-3 py-1 rounded-full font-medium border ${
                  isLight ? "bg-slate-100 text-slate-700 border-slate-200" : "bg-white/[0.04] text-slate-300 border-white/10"
                }`}>{domainName || "Advisory"}</span>
                <span className={`text-xs italic ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  (Additional competencies not provided yet)
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Executive Work History */}
        <div className="space-y-3">
          <p className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Executive Work History & Leadership</p>
          <div className="space-y-2">
            {expert.experience && expert.experience.length > 0 ? expert.experience.map((exp: any, idx: number) => (
              <div key={idx} className={`p-3.5 rounded-xl border flex justify-between items-center ${
                isLight ? "bg-slate-50 border-slate-200 text-slate-800" : "bg-[#111A27] border-white/10 text-white"
              }`}>
                <div>
                  <p className={`text-xs font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{exp.role}</p>
                  <p className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>{exp.company}</p>
                </div>
                <span className={`text-xs font-mono font-bold ${isLight ? "text-amber-700" : "text-amber-400"}`}>{exp.period}</span>
              </div>
            )) : (
              <div className={`p-3.5 rounded-xl border text-xs ${
                isLight ? "bg-slate-50 border-slate-200 text-slate-500" : "bg-[#111A27] border-white/10 text-slate-400"
              }`}>
                <p className="italic">Work history and leadership background not provided yet.</p>
              </div>
            )}
          </div>
        </div>

        {/* Action CTAs */}
        <div className={`pt-4 border-t flex items-center justify-between gap-3 ${isLight ? "border-slate-100" : "border-white/10"}`}>
          <button
            onClick={() => {
              const view = window.open('', '_blank');
              if (!view) { alert('Allow the print window to open and try again.'); return; }
              view.opener = null;
              view.document.title = `${expert.name || 'Expert'} — Mentaura dossier`;
              const heading = view.document.createElement('h1');
              heading.textContent = expert.name || 'Expert profile';
              view.document.body.append(heading);
              for (const [label, value] of Object.entries({
                Title: expert.title, Domain: expert.field, Company: expert.company,
                Experience: expert.years == null ? null : `${expert.years} years`, Biography: expert.bio,
                Verification: expert.verified ? 'Verified' : 'Pending'
              })) {
                if (value == null || value === '') continue;
                const row = view.document.createElement('p');
                row.textContent = `${label}: ${value}`;
                view.document.body.append(row);
              }
              view.focus();
              view.print();
            }}
            className={`text-xs px-4 py-2.5 rounded-xl border font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
              isLight ? "border-slate-200 text-slate-700 hover:bg-slate-100" : "border-white/15 text-slate-300 hover:text-white hover:bg-white/10"
            }`}
          >
            <Download size={14} /> Print or save dossier as PDF
          </button>

          <div className="flex gap-2">
            <Button3D 
              variant="ghost" 
              size="sm" 
              onClick={onClose}
              className={isLight ? "text-slate-600 hover:text-slate-900 hover:bg-slate-100" : ""}
            >
              Close Dossier
            </Button3D>
            <Button3D variant="brass" size="sm" onClick={() => { onClose(); onBook(expert); }}>
              Book Advisory Call (₹{expert.rate || expert.baseRate || 0}/hr)
            </Button3D>
          </div>
        </div>

      </div>
    </ModalSurface>
  );
}

/* ---------------------------------------------------------------
   ADMIN MEETING & SESSION OPS REAL-TIME SYNCHRONIZER
---------------------------------------------------------------- */

export const syncSessionToAdminOps = (sessionItem: {
  id: string;
  client?: string;
  clientEmail?: string;
  expert?: string;
  expertEmail?: string;
  topic?: string;
  when?: string;
  type?: string;
  rate?: number;
  payout?: number;
  status?: string;
  isLive?: boolean;
  completed?: boolean;
  completedAt?: string;
  meetUrl?: string;
  meet_link?: string;
  meeting_link?: string;
  meeting_link_sent_at?: string;
  meetCode?: string;
  reviewed?: boolean;
  payoutTransferred?: boolean;
}) => {
  try {
    const raw = localStorage.getItem("app_platform_sessions");
    const list: any[] = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) {
      const idx = list.findIndex((s: any) => s && s.id === sessionItem.id);
      let updated: any[];
      if (idx >= 0) {
        const existing = list[idx];
        const merged = {
          ...existing,
          ...sessionItem,
          client: sessionItem.client || existing.client || "",
          clientEmail: sessionItem.clientEmail || existing.clientEmail || "",
          expert: sessionItem.expert || existing.expert || "",
          expertEmail: sessionItem.expertEmail || existing.expertEmail || "",
          meetUrl: sessionItem.meetUrl !== undefined ? sessionItem.meetUrl : (existing.meetUrl || ""),
          meetCode: sessionItem.meetCode !== undefined ? sessionItem.meetCode : (existing.meetCode || "")
        };
        updated = [...list];
        updated[idx] = merged;
      } else {
        const newItem = {
          id: sessionItem.id,
          client: sessionItem.client || "",
          clientEmail: sessionItem.clientEmail || "",
          expert: sessionItem.expert || "",
          expertEmail: sessionItem.expertEmail || "",
          topic: sessionItem.topic || "",
          when: sessionItem.when || "",
          type: sessionItem.type || "Hourly Consultation",
          rate: sessionItem.rate || 600,
          payout: sessionItem.payout || Math.round((sessionItem.rate || 600) * 0.85),
          status: sessionItem.status || "Pending Expert Acceptance",
          isLive: sessionItem.isLive || false,
          completed: sessionItem.completed || false,
          completedAt: sessionItem.completedAt || "",
          meetUrl: sessionItem.meetUrl || "",
          meetCode: sessionItem.meetCode || "",
          reviewed: sessionItem.reviewed || false,
          payoutTransferred: sessionItem.payoutTransferred || false
        };
        updated = [newItem, ...list];
      }
      localStorage.setItem("app_platform_sessions", JSON.stringify(updated));
      mongoDB.syncKv("app_platform_sessions", updated);

      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("app_platform_sessions_updated", { detail: updated }));
        window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: "app_platform_sessions" } }));
        window.dispatchEvent(new CustomEvent("mongo_db_updated"));
        window.dispatchEvent(new Event("storage"));
      }
    }
  } catch (err) {
    console.error("Failed to sync session to Admin OPS:", err);
  }
};

/* ---------------------------------------------------------------
   MODALS: Booking, Teleconsult Video, SilverMatch AI, Wallet Top-up
---------------------------------------------------------------- */

export function BookingModal({ expert, onClose, onBookSuccess, walletBalance, theme = "dark", clientProfile, onSwitchToProjectReview }: any) {
  const isLight = theme === "light";
  const [serviceType, setServiceType] = useState<"hourly" | "project">("hourly");
  const todayStr = (() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  })();

  const [expertAvailabilities, setExpertAvailabilities] = useState<ExpertAvailability[]>([]);
  const [isLoadingAvailabilities, setIsLoadingAvailabilities] = useState(true);
  const [availabilityError, setAvailabilityError] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedSlotId, setSelectedSlotId] = useState<string>("");
  const [topic, setTopic] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);

  // Load expert's explicit availability
  const loadAvailabilities = async () => {
    if (!expert) return;
    setIsLoadingAvailabilities(true);
    setAvailabilityError('');
    try {
      const data = await mongoDB.getAvailabilities(expert.id);
      setExpertAvailabilities(data);
    } catch (err: any) {
      // ALL-002 / ALL-003: say so instead of showing an old copy from this browser.
      setExpertAvailabilities([]);
      setAvailabilityError(err?.message || 'Could not load the schedule.');
    } finally {
      setIsLoadingAvailabilities(false);
    }
  };

  useEffect(() => {
    loadAvailabilities();
  }, [expert?.id]);

  // Expert list rows carry the price as "project_rate" (snake_case, may arrive as a string);
  // before, only "projectRate" was read, so the 3 × hourly-rate fallback was shown instead.
  const rawExpertProjectRate = expert?.projectRate ?? expert?.project_rate;
  const localProjectRate = rawExpertProjectRate !== undefined && rawExpertProjectRate !== null && rawExpertProjectRate !== "" && Number.isFinite(Number(rawExpertProjectRate))
    ? Math.min(2000, Math.max(0, Number(rawExpertProjectRate)))
    : (expert?.rate ? Math.min(2000, expert.rate * 3) : 1500);
  // PDF 6.5: show the same price the server will charge (GET /api/project-reviews/pricing,
  // the source the Project Review request modal uses).
  const [livePricing, setLivePricing] = useState<{ projectRate: number; platformFee: number } | null>(null);
  useEffect(() => {
    if (!expert?.id) return;
    let cancelled = false;
    const loadPricing = async () => {
      try {
        const res = await mongoDB.getProjectReviewPricing(expert.id, false, "client");
        if (!cancelled && res?.success && typeof res.projectRate === "number" && typeof res.platformFee === "number") {
          setLivePricing({ projectRate: res.projectRate, platformFee: res.platformFee });
        }
      } catch {}
    };
    loadPricing();
    window.addEventListener("platform_fee_updated", loadPricing);
    return () => {
      cancelled = true;
      window.removeEventListener("platform_fee_updated", loadPricing);
    };
  }, [expert?.id]);
  const dynamicProjectRate = livePricing ? livePricing.projectRate : localProjectRate;
  const [dynamicPlatformFee, setDynamicPlatformFee] = useState<number>(() => {
    try {
      const c = typeof window !== "undefined" ? (localStorage.getItem("mongo_platform_charge") || localStorage.getItem("mongo_project_review_config")) : null;
      if (c) {
        const p = JSON.parse(c);
        if (typeof p.feeValue === "number") {
          return p.feeType === "percentage" ? Math.round(dynamicProjectRate * (p.feeValue / 100)) : p.feeValue;
        }
      }
    } catch {}
    return 200;
  });

  useEffect(() => {
    const syncFee = () => {
      try {
        const c = typeof window !== "undefined" ? (localStorage.getItem("mongo_platform_charge") || localStorage.getItem("mongo_project_review_config")) : null;
        if (c) {
          const p = JSON.parse(c);
          if (typeof p.feeValue === "number") {
            setDynamicPlatformFee(p.feeType === "percentage" ? Math.round(dynamicProjectRate * (p.feeValue / 100)) : p.feeValue);
          }
        }
      } catch {}
    };
    window.addEventListener("platform_fee_updated", syncFee);
    window.addEventListener("storage", syncFee);
    return () => {
      window.removeEventListener("platform_fee_updated", syncFee);
      window.removeEventListener("storage", syncFee);
    };
  }, [dynamicProjectRate]);

  const dynamicProjectTotal = dynamicProjectRate + (livePricing ? livePricing.platformFee : dynamicPlatformFee);
  const price = expert ? (serviceType === "hourly" ? expert.rate : dynamicProjectTotal) : 0;

  // Check if a time slot has already passed for today
  const isSlotInPast = (slotDateStr: string, slotStr: string): boolean => {
    if (!slotDateStr || !slotStr) return false;
    try {
      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = String(now.getMonth() + 1).padStart(2, "0");
      const currentDay = String(now.getDate()).padStart(2, "0");
      const currentToday = `${currentYear}-${currentMonth}-${currentDay}`;

      if (slotDateStr < currentToday) return true;
      if (slotDateStr > currentToday) return false;

      // Date is today: check if start time of slot has already elapsed
      const startTimePart = slotStr.split(" - ")[0].trim();
      const match = startTimePart.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
      if (!match) return false;

      let hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10);
      const ampm = match[3].toUpperCase();

      if (ampm === "PM" && hours < 12) hours += 12;
      if (ampm === "AM" && hours === 12) hours = 0;

      const slotStartMinutes = hours * 60 + minutes;
      const currentMinutes = now.getHours() * 60 + now.getMinutes();

      return slotStartMinutes <= currentMinutes;
    } catch {
      return false;
    }
  };

  // 1. Valid upcoming slots configured for this expert (exclude disabled)
  const upcomingSlots = useMemo(() => {
    return expertAvailabilities.filter(s => s.availabilityDate >= todayStr && s.status !== "DISABLED");
  }, [expertAvailabilities, todayStr]);

  // 2. Only show dates where expert has explicit availability configured
  const availableDates = useMemo(() => {
    const dates = Array.from(new Set(upcomingSlots.map(s => s.availabilityDate))).sort();
    return dates;
  }, [upcomingSlots]);

  // Keep selectedDate valid
  useEffect(() => {
    if (availableDates.length > 0) {
      if (!selectedDate || !availableDates.includes(selectedDate)) {
        setSelectedDate(availableDates[0]);
      }
    } else {
      setSelectedDate("");
    }
  }, [availableDates, selectedDate]);

  // 3. Configured slots for current selectedDate
  const slotsOnDate = useMemo(() => {
    if (!selectedDate) return [];
    // clock-time order; the old text sort put "02:00 PM" before "10:00 AM"
    return sortSlots(upcomingSlots.filter(s => s.availabilityDate === selectedDate));
  }, [upcomingSlots, selectedDate]);

  // Available (unbooked, active, non-past) slots
  const bookableSlotsOnDate = useMemo(() => {
    return slotsOnDate.filter(s => {
      if (s.status !== "AVAILABLE") return false;
      if (isSlotInPast(selectedDate, `${s.startTime} - ${s.endTime}`)) return false;
      return true;
    });
  }, [slotsOnDate, selectedDate]);

  // Auto-select first available slot when date or slots change
  useEffect(() => {
    const current = slotsOnDate.find(s => s.id === selectedSlotId);
    if (current && current.status === "AVAILABLE" && !isSlotInPast(selectedDate, `${current.startTime} - ${current.endTime}`)) {
      return;
    }
    if (bookableSlotsOnDate.length > 0) {
      setSelectedSlotId(bookableSlotsOnDate[0].id);
    } else {
      setSelectedSlotId("");
    }
  }, [slotsOnDate, bookableSlotsOnDate, selectedDate, selectedSlotId]);

  const chosenSlot = slotsOnDate.find(s => s.id === selectedSlotId);

  const handleConfirm = async () => {
    if (isSubmitting) return;
    setConflictError(null);

    if (availableDates.length === 0) {
      alert("⚠️ No Availability: This expert has not configured any upcoming available dates.");
      return;
    }

    if (!selectedDate) {
      alert("⚠️ Please select an available date.");
      return;
    }

    if (!chosenSlot || chosenSlot.status !== "AVAILABLE") {
      alert("⚠️ Please select an available time slot.");
      return;
    }

    if (isSlotInPast(selectedDate, `${chosenSlot.startTime} - ${chosenSlot.endTime}`)) {
      alert("⚠️ Invalid Time Slot: The selected time slot has already passed for today.");
      return;
    }

    if (walletBalance < price) {
      alert(`Insufficient Wallet Balance (Required: ₹${price}, Available: ₹${walletBalance}). Please top up your wallet.`);
      return;
    }

    setIsSubmitting(true);
    const bookingId = `book-${Date.now()}`;
    // AUTH-003: no placeholder name; the server uses the signed-in account's name when this is empty.
    const clientName = clientProfile?.name || "";

    try {
      // One atomic server call: slot lock + authoritative price + wallet debit + booking row
      // (POST /api/bookings/checkout → book_slot_and_pay). Retrying the same bookingId is safe.
      const checkout = await mongoDB.checkoutBooking({
        bookingId,
        slotId: chosenSlot.id,
        clientName,
        topic: topic || `${expert.field || 'Expert'} Consultation`
      });
      let paidOnServer: { balance: number; booking: any } | null = null;
      if (checkout.success) {
        paidOnServer = { balance: Number(checkout.balance), booking: checkout.booking };
      } else if (checkout.code === 'insufficient_funds') {
        setIsSubmitting(false);
        alert(`Insufficient Wallet Balance (Required: ₹${checkout.required ?? price}, Available: ₹${checkout.balance ?? walletBalance}). Please top up your wallet.`);
        return;
      } else {
        // Checkout is atomic: when it fails nothing was locked or charged, so there is nothing to undo.
        // There is no second "lock without paying" path any more (DATA-01 / SEC-13).
        setIsSubmitting(false);
        const status = Number(checkout.status || 0);
        setConflictError(
          checkout.code === 'network' ? "We could not reach the server. Nothing was booked and no money was taken. Please check your connection and try again."
          : checkout.code === 'migration_missing' || status >= 500 ? (checkout.error || "Booking is not available right now. Nothing was booked and no money was taken. Please try again later.")
          : status === 401 ? "Please sign in again to book this session."
          : (checkout.error || "This slot was just booked by another client. Please select another slot.")
        );
        await loadAvailabilities();
        return;
      }

      const slotStr = `${chosenSlot.startTime} - ${chosenSlot.endTime}`;
      const newBooking = {
        id: bookingId,
        client: clientName,
        clientEmail: clientProfile?.email || "",
        expert: expert.name,
        expertEmail: expert.email,
        expertId: expert.id,
        topic: topic || `${expert.field || 'Expert'} Consultation`,
        when: `${selectedDate}, ${chosenSlot.startTime}`,
        timeSlot: slotStr,
        date: selectedDate,
        type: serviceType === "hourly" ? "Hourly" : "Project",
        status: "Pending Expert Acceptance",
        rate: price,
        meetUrl: "",
        completed: false,
        availabilitySlotId: chosenSlot.id
      };

      // The booking is now saved and paid on the server. onBookSuccess only updates this page
      // (lists, notifications); it must never undo or re-create the booking (DATA-01).
      const paidPrice = Number(paidOnServer?.booking?.price ?? price);
      try {
        await onBookSuccess({ ...newBooking, rate: paidPrice }, paidPrice, paidOnServer);
      } catch (uiErr) {
        console.warn('[booking] saved on the server, but the page could not refresh:', uiErr);
        alert("Your session is booked and paid. The page could not refresh its lists; please reload to see it.");
      }

      setIsSubmitting(false);
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
      onClose();
    } catch (err: any) {
      // Only reached before or during the checkout call itself, so nothing was booked or charged.
      setIsSubmitting(false);
      setConflictError(err?.message ? `Booking failed: ${err.message}. Nothing was booked and no money was taken.` : "Booking failed. Nothing was booked and no money was taken.");
      await loadAvailabilities();
    }
  };

  if (!expert) return null;

  return (
    <ModalSurface onDismiss={onClose} aria-label="Book a session" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl overflow-y-auto">
      <div 
        className={`w-full max-w-lg p-7 rounded-2xl space-y-5 shadow-2xl border transition-all max-h-[90vh] overflow-y-auto my-auto ${
          isLight ? "bg-white border-slate-200 text-slate-900 shadow-2xl" : "bg-[#0B111A] border-white/15 text-white"
        }`} 
        style={{ ...body }}
      >
        <div className={`flex justify-between items-center pb-3 border-b ${isLight ? "border-slate-100" : "border-white/10"}`}>
          <div>
            <span style={{ ...display }} className={`text-xl font-bold block ${isLight ? "text-slate-900" : "text-white"}`}>Schedule Consultation</span>
            <span className={`text-xs ${isLight ? "text-amber-700 font-semibold" : "text-amber-400"}`}>with {expert.name} ({expert.field})</span>
          </div>
          <button 
            onClick={onClose} 
            aria-label="Close Booking Modal"
            title="Close Booking Modal"
            className={`p-1.5 rounded-full cursor-pointer transition-colors ${
              isLight ? "bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200" : "bg-white/10 text-slate-400 hover:text-white"
            }`}
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-2.5">
          <label className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>1. Select Service Package</label>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setServiceType("hourly")}
              className={`p-3.5 text-left rounded-xl border transition-all cursor-pointer ${
                serviceType === "hourly"
                  ? (isLight ? "border-amber-500 bg-amber-50/90 shadow-sm ring-1 ring-amber-500/30" : "border-amber-500/80 bg-amber-500/10 shadow-[0_0_15px_rgba(245,158,11,0.15)]")
                  : (isLight ? "border-slate-200 bg-slate-50 hover:bg-slate-100" : "border-white/10 bg-[#111A27] hover:bg-white/[0.04]")
              }`}
            >
              <div className="flex justify-between font-bold text-xs">
                <span className={isLight ? "text-slate-900" : "text-white"}>1-Hour Call</span>
                <span className={`font-mono ${isLight ? "text-amber-700" : "text-amber-400"}`}>₹{expert.rate}</span>
              </div>
              <p className={`text-[11px] mt-1 ${isLight ? "text-slate-500" : "text-slate-400"}`}>60-min Google Meet session</p>
            </button>

            <button
              onClick={() => {
                if (onSwitchToProjectReview) {
                  onClose();
                  onSwitchToProjectReview(expert);
                } else {
                  setServiceType("project");
                }
              }}
              className={`p-3.5 text-left rounded-xl border transition-all cursor-pointer ${
                serviceType === "project"
                  ? (isLight ? "border-cyan-500 bg-cyan-50/90 shadow-sm ring-1 ring-cyan-500/30" : "border-cyan-500/80 bg-cyan-500/10 shadow-[0_0_15px_rgba(6,182,212,0.2)]")
                  : (isLight ? "border-slate-200 bg-slate-50 hover:bg-slate-100" : "border-white/10 bg-[#111A27] hover:bg-white/[0.04]")
              }`}
            >
              <div className="flex justify-between font-bold text-xs">
                <span className={isLight ? "text-slate-900" : "text-white"}>Project Review</span>
                <span className={`font-mono ${isLight ? "text-amber-700" : "text-amber-400"}`}>₹{dynamicProjectTotal}</span>
              </div>
              <p className={`text-[11px] mt-1 ${isLight ? "text-slate-500" : "text-slate-400"}`}>Document audit + 2 calls</p>
              <p className={`text-[11px] mt-0.5 font-semibold ${isLight ? "text-cyan-700" : "text-cyan-400"}`}>→ Opens Dedicated Review Request</p>
            </button>
          </div>
        </div>

        {/* 2. Interactive Date Selection Strip */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>
              2. Select Consultation Date
            </label>
            {availableDates.length > 0 && (
              <span className="text-[11px] text-slate-400 font-mono">
                {availableDates.length} date{availableDates.length > 1 ? 's' : ''} with published schedules
              </span>
            )}
          </div>

          {isLoadingAvailabilities ? (
            <div className="p-4 rounded-xl border border-white/10 text-center text-xs text-slate-400">
              Loading available schedule...
            </div>
          ) : availableDates.length === 0 ? (
            <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/10 text-center text-xs text-amber-300">
              No dates configured by expert
            </div>
          ) : (
            <div className="flex gap-2 overflow-x-auto pb-1.5 pt-0.5 scrollbar-thin">
              {availableDates.map((d) => {
                const daySlots = upcomingSlots.filter((s) => s.availabilityDate === d);
                const openCount = daySlots.filter((s) => s.status === "AVAILABLE" && !isSlotInPast(d, `${s.startTime} - ${s.endTime}`)).length;
                const isSelected = selectedDate === d;
                const isFull = openCount === 0;

                let weekday = "";
                let monthDay = "";
                try {
                  const [y, m, dayNum] = d.split('-');
                  const dt = new Date(Number(y), Number(m) - 1, Number(dayNum));
                  weekday = dt.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
                  monthDay = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                } catch {
                  weekday = "DATE";
                  monthDay = d;
                }

                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setSelectedDate(d);
                      setConflictError(null);
                    }}
                    className={`shrink-0 px-3.5 py-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center min-w-[85px] ${
                      isSelected
                        ? "bg-gradient-to-b from-amber-400 to-amber-500 text-slate-950 font-black shadow-lg shadow-amber-500/25 border-amber-400 scale-[1.03]"
                        : isFull
                        ? (isLight ? "bg-slate-100 border-slate-200 opacity-60 text-slate-400" : "bg-[#0E1724] border-white/5 opacity-50 text-slate-500")
                        : (isLight ? "bg-slate-50 hover:bg-amber-50/60 border-slate-200 text-slate-800" : "bg-[#111A27] hover:bg-white/10 border-white/10 text-white")
                    }`}
                  >
                    <span className={`text-[11px] font-black tracking-widest ${isSelected ? "text-slate-950" : "text-amber-500"}`}>
                      {weekday}
                    </span>
                    <span className="text-xs font-black mt-0.5 whitespace-nowrap">
                      {monthDay}
                    </span>
                    <span className={`text-[11px] font-mono mt-1 px-1.5 py-0.2 rounded-full font-bold ${
                      isSelected
                        ? "bg-slate-950/20 text-slate-950"
                        : isFull
                        ? "bg-slate-500/20 text-slate-400"
                        : "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                    }`}>
                      {isFull ? "Full" : `${openCount} slot${openCount > 1 ? 's' : ''}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. Interactive Time Slot Matrix */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>
              3. Select Consultation Time Window
            </label>
            {selectedDate && slotsOnDate.length > 0 && (
              <span className="text-[11px] text-slate-400 font-mono">
                {bookableSlotsOnDate.length} of {slotsOnDate.length} available
              </span>
            )}
          </div>

          {isLoadingAvailabilities ? (
            <div className="p-4 rounded-xl border border-white/10 text-center text-xs text-slate-400">
              Loading available time slots...
            </div>
          ) : slotsOnDate.length === 0 ? (
            <div className={`p-4 rounded-xl border text-center text-xs ${
              isLight ? "bg-slate-50 border-slate-200 text-slate-500" : "bg-[#111A27] border-white/10 text-slate-400"
            }`}>
              No time slots configured for {selectedDate || 'this date'}.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1 scrollbar-thin">
              {slotsOnDate.map((s) => {
                const isPast = isSlotInPast(selectedDate, `${s.startTime} - ${s.endTime}`);
                const isBooked = s.status === "BOOKED";
                const isDisabled = s.status === "DISABLED";
                const isAvailable = s.status === "AVAILABLE" && !isPast;
                const isSelected = selectedSlotId === s.id;

                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!isAvailable}
                    onClick={() => {
                      setSelectedSlotId(s.id);
                      setConflictError(null);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all relative ${
                      !isAvailable
                        ? (isLight ? "bg-slate-100 border-slate-200 opacity-50 cursor-not-allowed text-slate-400" : "bg-[#070C15] border-white/5 opacity-40 cursor-not-allowed text-slate-500")
                        : isSelected
                        ? "bg-amber-500/15 border-amber-500 text-white font-extrabold shadow-md ring-2 ring-amber-500/40"
                        : (isLight ? "bg-white hover:border-amber-400 border-slate-200 text-slate-800" : "bg-[#111A27] hover:border-amber-500/40 border-white/10 text-white")
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <Clock size={12} className={isSelected ? "text-amber-400" : isAvailable ? "text-emerald-400" : "text-slate-500"} />
                        <span className="text-xs font-bold font-mono">
                          {s.startTime}
                        </span>
                      </div>
                      {isSelected && (
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-1 text-[11px]">
                      <span className="text-slate-400 font-mono">to {s.endTime}</span>
                      <span className={`px-1.5 py-0.2 rounded font-mono font-bold ${
                        isSelected
                          ? "bg-amber-500 text-slate-950"
                          : isBooked
                          ? "bg-amber-500/15 text-amber-400"
                          : isPast
                          ? "bg-slate-500/20 text-slate-400"
                          : "bg-emerald-500/15 text-emerald-400"
                      }`}>
                        {isBooked ? "Booked" : isPast ? "Passed" : isDisabled ? "Off" : "Open"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Real-Time Conflict Alert Banner */}
        {conflictError && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold flex items-start gap-2">
            <AlertCircle size={16} className="text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">❌ Double-Booking Prevented</p>
              <p className="text-[11px] mt-0.5 text-rose-200 leading-relaxed">
                {conflictError}
              </p>
            </div>
          </div>
        )}
        {availabilityError && !isLoadingAvailabilities && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-start gap-2">
            <AlertCircle size={16} className="text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold">The schedule could not be loaded</p>
              <p className={`text-[11px] mt-0.5 leading-relaxed ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>{availabilityError} Nothing was booked.</p>
            </div>
            <button type="button" onClick={() => loadAvailabilities()} className="px-2.5 py-1 rounded-lg border border-rose-400/40 text-[11px] font-bold hover:bg-rose-500/10">Retry</button>
          </div>
        )}

        {/* No Availability Notice Banner */}
        {availableDates.length === 0 && !isLoadingAvailabilities && !availabilityError && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-start gap-2">
            <AlertCircle size={16} className="text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">No Availability Configured</p>
              <p className="text-[11px] mt-0.5 text-slate-300 leading-relaxed">
                Expert <strong>{expert.name}</strong> has not published any upcoming availability slots. Unavailable dates cannot be selected.
              </p>
            </div>
          </div>
        )}

        {/* Date Fully Reserved Notice Banner */}
        {availableDates.length > 0 && bookableSlotsOnDate.length === 0 && !isLoadingAvailabilities && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-start gap-2">
            <AlertCircle size={16} className="text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">All Slots Reserved for {selectedDate}</p>
              <p className="text-[11px] mt-0.5 text-slate-300 leading-relaxed">
                All configured time slots for this date have either concluded or are already booked. Please select another date.
              </p>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="app-f15" className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>Session Note / Agenda</label>
          <input id="app-f15"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Reviewing GST audit exposure and compliance timeline..."
            className={`w-full mt-1.5 px-3.5 py-2 text-xs rounded-xl outline-none border transition-colors ${
              isLight ? "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-amber-500" : "border-white/10 bg-[#111A27] text-white placeholder-slate-500"
            }`}
          />
        </div>

        {/* Google Meet Video Consultation Callout */}
        <div className={`p-3 rounded-xl border flex items-center justify-between ${
          isLight ? "bg-emerald-50/70 border-emerald-200 text-emerald-900 shadow-sm" : "bg-[#070C15] border-white/10 text-slate-200 shadow-inner"
        }`}>
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isLight ? "bg-emerald-100 text-emerald-700" : "bg-white/10 text-emerald-400"}`}>
              <Video size={16} />
            </div>
            <div>
              <p className={`text-xs font-bold flex items-center gap-1.5 ${isLight ? "text-slate-900" : "text-white"}`}>
                Google Meet Video Consultation
              </p>
              <p className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>Direct Google Meet URL will be auto-generated for session</p>
            </div>
          </div>
          <span className={`text-[11px] px-2 py-0.5 rounded font-mono font-bold border ${
            isLight ? "bg-emerald-100 text-emerald-800 border-emerald-300" : "bg-emerald-950/80 text-emerald-300 border-emerald-500/40"
          }`}>
            Meet Ready
          </span>
        </div>

        <div className={`p-3.5 rounded-xl space-y-1.5 text-xs border ${
          isLight ? "bg-slate-50 border-slate-200" : "bg-[#111A27] border-white/10"
        }`}>
          <div className={`flex justify-between ${isLight ? "text-slate-600" : "text-slate-400"}`}>
            <span>Expert Base Pay:</span>
            <span className={isLight ? "text-slate-900 font-semibold" : ""}>₹{expert.baseRate || expert.rate - 150}</span>
          </div>
          <div className={`flex justify-between text-[11px] ${isLight ? "text-slate-600" : "text-slate-400"}`}>
            <span>Admin Platform Profit:</span>
            <span className={`font-bold ${isLight ? "text-amber-700" : "text-amber-400"}`}>+₹{expert.adminMarkup || 150}</span>
          </div>
          <div className={`flex justify-between pt-1.5 border-t font-bold text-sm ${isLight ? "border-slate-200 text-slate-900" : "border-white/10 text-white"}`}>
            <span>Total Payable:</span>
            <span className={`font-mono text-base ${isLight ? "text-amber-700" : "text-amber-400"}`}>₹{price}</span>
          </div>
        </div>

        <Button3D
          full
          variant={bookableSlotsOnDate.length === 0 || !chosenSlot ? "ghost" : "brass"}
          onClick={handleConfirm}
          disabled={isSubmitting || isLoadingAvailabilities || bookableSlotsOnDate.length === 0 || !chosenSlot}
        >
          <Check size={14} />{" "}
          {isSubmitting
            ? "Securing Atomic Booking..."
            : bookableSlotsOnDate.length === 0
            ? "❌ No Slots Available"
            : `Confirm & Pay ₹${price} via Smart Wallet`}
        </Button3D>
      </div>
    </ModalSurface>
  );
}

export function UPIPaymentGatewayModal({ 
  amount, 
  app, 
  upiId, 
  onClose, 
  onSuccess 
}: { 
  amount: number; 
  app: { id: string; name: string; color: string; bg: string; logo: string }; 
  upiId?: string; 
  onClose: () => void; 
  onSuccess: () => void; 
}) {
  const [status, setStatus] = useState<"processing" | "success">("processing");
  const creditedRef = useRef(false);

  const triggerSuccess = () => {
    if (!creditedRef.current) {
      creditedRef.current = true;
      onSuccess();
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setStatus("success");
      triggerSuccess();
      confetti({ particleCount: 80, spread: 70, origin: { y: 0.5 } });
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  const handleDone = () => {
    triggerSuccess();
    onClose();
  };

  return (
    <ModalSurface onDismiss={onClose} aria-label="Booking confirmed" className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(10,15,22,0.85)", backdropFilter: "blur(8px)" }}>
      <div className="w-full max-w-sm p-6 rounded-sm space-y-5 shadow-2xl text-center relative bg-white border" style={{ borderColor: T.line, ...body }}>
        
        <div className="flex justify-between items-center pb-2 border-b" style={{ borderColor: T.line }}>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[11px] font-bold" style={{ background: app.color }}>
              {app.logo.slice(0, 2)}
            </div>
            <span className="text-xs font-bold text-slate-800">{app.name} Instant UPI</span>
          </div>
          <button aria-label="Close" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X size={16} /></button>
        </div>

        {status === "processing" ? (
          <div className="py-6 space-y-4">
            <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center animate-pulse" style={{ background: app.bg }}>
              <div className="w-12 h-12 rounded-full border-4 border-t-transparent animate-spin" style={{ borderColor: app.color, borderTopColor: "transparent" }} />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">Authorizing ₹{amount.toLocaleString("en-IN")}</p>
              <p className="text-xs text-slate-500 mt-1">Connecting to {app.name} UPI Gateway...</p>
              {upiId && <p className="text-[11px] font-mono mt-1 text-slate-600">VPA: {upiId}</p>}
            </div>
            <div className="p-3 rounded bg-slate-50 border text-[11px] text-slate-600 space-y-1">
              <p className="font-semibold text-slate-800">Demo payment: no real money moves</p>
              <p className="text-[11px]">Reference: UPI/{Date.now().toString().slice(-8)}</p>
            </div>
          </div>
        ) : (
          <div className="py-6 space-y-4">
            <div className="w-16 h-16 bg-emerald-100 rounded-full mx-auto flex items-center justify-center text-emerald-600 animate-bounce">
              <Check size={32} />
            </div>
            <div>
              <p className="text-base font-extrabold text-emerald-800">Payment Successful!</p>
              <p className="text-xs text-slate-600 mt-1">Added <strong className="text-slate-900 font-bold">₹{amount.toLocaleString("en-IN")}</strong> to your Client Wallet via {app.name}.</p>
            </div>
            <Button3D full variant="brass" onClick={handleDone}>
              Continue & Book Consultation
            </Button3D>
          </div>
        )}
      </div>
    </ModalSurface>
  );
}


/* ---------------------------------------------------------------
   LANDING PAGE (Rich 3D Graphics, Executive Avatars & Interactive Motion)
---------------------------------------------------------------- */
function Landing({ setPage, onOpenAuth, experts, theme = "dark", onToggleTheme, userRole, onLogout, onViewDossier }: { setPage: (p: string) => void; onOpenAuth: (mode: "signup" | "login", role?: string) => void; experts?: ExpertDoc[]; theme?: "dark" | "light"; onToggleTheme?: () => void; userRole?: string | null; onLogout?: () => void; onViewDossier?: (expert: any) => void }) {
  const [graphicsEnabled, setGraphicsEnabled] = useState(false);
  // Featured reviews come from Supabase (admin "Feature on landing" in the reviews desk); they used
  // to be read from this browser's localStorage, so visitors never saw them.
  const [featuredFromServer, setFeaturedFromServer] = useState<any[]>([]);
  useEffect(() => {
    fetch("/api/reviews?featured=1").then((r) => r.json()).then((d) => setFeaturedFromServer(Array.isArray(d?.reviews) ? d.reviews : [])).catch(() => {});
  }, []);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const { domains, selectedDomain: activeCategory, setSelectedDomain: setActiveCategory, getDomainName, refreshDomains } = useDomains();
  const expertiseFields = useMemo(() => domains.filter(d => d.is_active !== false).map(d => d.name), [domains]);
  const isLight = theme === "light";
  const categoryScrollRef = useRef<HTMLDivElement>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const scrollCategories = (direction: 'left' | 'right') => {
    if (categoryScrollRef.current) {
      categoryScrollRef.current.scrollBy({
        left: direction === 'left' ? -260 : 260,
        behavior: 'smooth'
      });
    }
  };

  const [landingAnnouncements, setLandingAnnouncements] = useState<any[]>(() => 
    notificationService.getForUser('landing').filter(n => !n.read)
  );

  useEffect(() => {
    notificationService.syncWithBackend('landing');
    const handleUpdate = () => {
      setLandingAnnouncements(notificationService.getForUser('landing').filter(n => !n.read));
    };
    window.addEventListener(NOTIFICATION_EVENT_NAME, handleUpdate);
    return () => {
      window.removeEventListener(NOTIFICATION_EVENT_NAME, handleUpdate);
    };
  }, []);

  const handleTilt = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setTilt({
      x: (e.clientX - rect.left) / rect.width - 0.5,
      y: (e.clientY - rect.top) / rect.height - 0.5,
    });
  };

  const apiDown = useServiceDown();
  // QA LAND-001: average of REAL ratings only (experts that have been rated); none → no number.
  const avgRating = (() => {
    const rated = (experts || []).filter((e: any) => e?.verified && Number(e.rating) > 0);
    return rated.length ? rated.reduce((sum: number, e: any) => sum + Number(e.rating), 0) / rated.length : 0;
  })();
  const FEATURED_ADVISORS: (ExpertDoc | { id: string; name: string; title: string; field: string; years: number; rate: number; rating: number; sessions: number; img: string; company?: string })[] = (experts && experts.length > 0)
    ? experts.filter(e => 
        e.verified === true && 
        e.verificationStatus !== "pending" && 
        e.verificationStatus !== "rejected" && 
        !(e as any).rejected
      )
    : [];

  const filteredAdvisors = activeCategory === "All" 
    ? FEATURED_ADVISORS 
    : FEATURED_ADVISORS.filter(a => {
        const dName = getDomainName(a);
        return dName && (
          dName.toLowerCase() === activeCategory.toLowerCase() ||
          dName.toLowerCase().includes(activeCategory.toLowerCase()) ||
          activeCategory.toLowerCase().includes(dName.toLowerCase())
        );
      });

  return (
    <div 
      className="relative overflow-clip transition-colors duration-300 min-h-screen"
      style={{ 
        background: isLight ? "#F8FAFC" : "#05080E", 
        color: isLight ? "#0F172A" : "#F8FAFC", 
        ...body 
      }}
    >
      {/* Mentaura Landing Page Background Video & Theme Overlays (Layer 1 + Layer 2) */}
      <LandingBackgroundVideo theme={theme} onGraphicsEnabledChange={setGraphicsEnabled} />

      {/* High-Precision Architectural Geometric Matrix */}
      <div 
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: isLight
            ? "linear-gradient(to right, rgba(148, 163, 184, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.08) 1px, transparent 1px)"
            : "linear-gradient(to right, rgba(245, 158, 11, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(245, 158, 11, 0.06) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
          maskImage: "radial-gradient(ellipse at 50% 30%, black 40%, transparent 85%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 30%, black 40%, transparent 85%)",
          zIndex: 0,
        }}
      />

      {/* Ambient Quantum Gold & Cyan Executive Spotlight Blooms */}
      <div 
        className="absolute top-[-80px] left-1/4 w-[750px] h-[550px] rounded-full blur-[140px] pointer-events-none transition-colors duration-500"
        style={{
          background: isLight ? "rgba(245, 158, 11, 0.10)" : "rgba(245, 158, 11, 0.16)",
          zIndex: 0,
        }}
      />
      <div 
        className="absolute top-[340px] right-[-120px] w-[650px] h-[650px] rounded-full blur-[160px] pointer-events-none transition-colors duration-500"
        style={{
          background: isLight ? "rgba(6, 182, 212, 0.08)" : "rgba(6, 182, 212, 0.14)",
          zIndex: 0,
        }}
      />

      {/* Sticky Navigation Header */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between gap-3 px-4 sm:px-8 md:px-14 py-4.5 border-b backdrop-blur-xl transition-all shadow-lg"
        style={{
          borderColor: isLight ? "rgba(0, 0, 0, 0.08)" : "rgba(255, 255, 255, 0.08)",
          background: isLight ? "rgba(255, 255, 255, 0.92)" : "rgba(5, 8, 14, 0.85)"
        }}
      >
        <button onClick={() => setPage("landing")} aria-label="Mentaura home" className="inline-flex items-center bg-transparent border-0 p-0 cursor-pointer hover:opacity-95 transition-opacity">
          <Logo theme={theme} size="xl" />
        </button>
        <nav className={`hidden lg:flex items-center gap-6 xl:gap-8 text-sm font-semibold whitespace-nowrap ${isLight ? "text-slate-700" : "text-slate-300"}`}>
          <a
            href="#how"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById("how")?.scrollIntoView({ behavior: "smooth" });
            }}
            className="hover:text-amber-500 transition-colors"
          >
            How it works
          </a>
          <a
            href="#stories"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById("stories")?.scrollIntoView({ behavior: "smooth" });
            }}
            className="hover:text-amber-500 transition-colors"
          >
            Stories
          </a>
          <button
            onClick={() => setPage("about")}
            className="hover:text-amber-500 transition-colors cursor-pointer"
          >
            About
          </button>
          <button
            onClick={() => setPage("blogs")}
            className="hover:text-amber-500 transition-colors cursor-pointer"
          >
            Blogs & Articles
          </button>
        </nav>
        <div className="flex items-center gap-3">
          {onToggleTheme && (
            <SnowGlobeToggle theme={theme} onToggle={onToggleTheme} />
          )}
          {/* QA LAND-002: one bell only — signed-out visitors already have the dock's bell. */}
          {userRole && <NotificationCenter role="landing" recipientId={undefined} darkTheme={!isLight} onNavigate={setPage} />}
          {userRole ? (
            <div className="flex items-center gap-2">
              <Button3D variant="ghost" onClick={() => setPage(userRole === "client" ? "client" : (userRole === "expert" ? "expert" : "owner"))}>
                Go to {userRole === "client" ? "Client Portal" : (userRole === "expert" ? "Expert Portal" : "Admin Desk")} →
              </Button3D>
              <button
                onClick={() => {
                  if (window.confirm("Sign out of active account?")) {
                    if (onLogout) onLogout();
                  }
                }}
                className={`flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                  isLight 
                    ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 shadow-sm" 
                    : "bg-rose-950/40 text-rose-300 border-rose-800/60 hover:bg-rose-900/50"
                }`}
                title="Sign out of current account"
              >
                <LogOut size={14} />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2 whitespace-nowrap">
              <Button3D variant="ghost" onClick={() => onOpenAuth("login")}>Sign in</Button3D>
              <Button3D variant="brass" onClick={() => onOpenAuth("signup", "expert")}>Register as expert</Button3D>
            </div>
          )}

          {/* Mobile Menu Button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-expanded={mobileMenuOpen}
            className={`lg:hidden p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              isLight ? "bg-slate-100 border-slate-300 text-slate-700" : "bg-white/5 border-white/10 text-white"
            }`}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </header>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div
          className={`lg:hidden sticky top-[72px] z-30 w-full px-6 py-4 border-b space-y-3 backdrop-blur-xl transition-all ${
            isLight ? "bg-white/95 border-slate-200" : "bg-[#05080E]/95 border-white/10"
          }`}
        >
          <div className="flex flex-col space-y-2 text-sm font-semibold">
            <a
              href="#how"
              onClick={(e) => {
                e.preventDefault();
                setMobileMenuOpen(false);
                document.getElementById("how")?.scrollIntoView({ behavior: "smooth" });
              }}
              className="py-2 text-left cursor-pointer hover:text-amber-500 transition-colors"
            >
              How it works
            </a>
            <a
              href="#stories"
              onClick={(e) => {
                e.preventDefault();
                setMobileMenuOpen(false);
                document.getElementById("stories")?.scrollIntoView({ behavior: "smooth" });
              }}
              className="py-2 text-left cursor-pointer hover:text-amber-500 transition-colors"
            >
              Stories
            </a>
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                setPage("about");
              }}
              className="py-2 text-left cursor-pointer hover:text-amber-500 transition-colors font-bold text-amber-500"
            >
              About
            </button>
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                setPage("blogs");
              }}
              className="py-2 text-left cursor-pointer hover:text-amber-500 transition-colors font-bold text-amber-500"
            >
              Blogs & Articles
            </button>
          </div>
          <div className="pt-3 border-t flex flex-col gap-2" style={{ borderColor: isLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)" }}>
            {userRole ? (
              <Button3D full variant="ghost" onClick={() => { setMobileMenuOpen(false); setPage(userRole === "client" ? "client" : (userRole === "expert" ? "expert" : "owner")); }}>
                Go to {userRole === "client" ? "Client Portal" : (userRole === "expert" ? "Expert Portal" : "Admin Desk")} →
              </Button3D>
            ) : (
              <>
                <Button3D full variant="ghost" onClick={() => { setMobileMenuOpen(false); onOpenAuth("login"); }}>Sign in</Button3D>
                <Button3D full variant="brass" onClick={() => { setMobileMenuOpen(false); onOpenAuth("signup", "expert"); }}>Register as expert</Button3D>
              </>
            )}
          </div>
        </div>
      )}

      {/* Active Public Notification & Platform Announcement Banner */}
      {landingAnnouncements.length > 0 && (
        <div className={`px-8 md:px-14 py-2.5 border-b flex items-center justify-between gap-4 transition-all ${
          isLight 
            ? "bg-amber-500/10 border-amber-500/30 text-amber-950" 
            : "bg-amber-500/15 border-amber-500/30 text-amber-200"
        }`}>
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <span className="p-1 rounded-lg bg-amber-500/20 text-amber-400 shrink-0">
              <Sparkles size={14} className="animate-pulse" />
            </span>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 flex-1 min-w-0">
              <span className="text-xs font-black uppercase tracking-wider text-amber-400 shrink-0">
                {landingAnnouncements[0].title}
              </span>
              <span className={`text-xs font-medium truncate ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                {landingAnnouncements[0].message}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button 
              onClick={() => {
                notificationService.markAsRead(landingAnnouncements[0].id);
                setLandingAnnouncements(prev => prev.filter(n => n.id !== landingAnnouncements[0].id));
              }}
              className="text-[11px] font-bold text-slate-400 hover:text-white px-2 py-0.5 rounded cursor-pointer transition-colors"
              title="Dismiss announcement"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Hero Section with Interactive 3D Canvas & Floating Executive Cards */}
      <section className="grid md:grid-cols-2 gap-10 lg:gap-14 px-8 md:px-14 pt-16 pb-20 items-center relative overflow-hidden">
        {/* Particle Canvas */}
        <div className="absolute inset-0 opacity-50 pointer-events-none">
          <ParticleField count={110} colorA={isLight ? "#D97706" : "#F59E0B"} colorB={isLight ? "#0284C7" : "#06B6D4"} />
        </div>

        {/* Ambient Backing Plate for Text Readability & Contrast */}
        <div 
          className="absolute -left-10 top-0 w-full md:w-[65%] h-full pointer-events-none -z-10 transition-opacity duration-500"
          style={{
            background: isLight 
              ? "radial-gradient(ellipse at 25% 45%, rgba(255, 255, 255, 0.95) 0%, rgba(248, 250, 252, 0.82) 50%, rgba(248, 250, 252, 0) 100%)" 
              : "radial-gradient(ellipse at 25% 45%, rgba(8, 13, 22, 0.92) 0%, rgba(8, 13, 22, 0.70) 50%, rgba(8, 13, 22, 0) 100%)"
          }}
        />

        {/* Left Column: Hero Content & Call to Actions */}
        <div className="relative z-10 space-y-6 max-w-2xl">
          {/* Eyebrow Platform Badge */}
          <div 
            className="inline-flex items-center gap-2.5 text-xs px-4 py-2 rounded-full uppercase tracking-wider font-extrabold backdrop-blur-xl border shadow-sm transition-all duration-300"
            style={{ 
              background: isLight 
                ? "linear-gradient(135deg, rgba(254, 243, 199, 0.9) 0%, rgba(255, 251, 235, 0.95) 100%)" 
                : "linear-gradient(135deg, rgba(245, 158, 11, 0.16) 0%, rgba(245, 158, 11, 0.08) 100%)", 
              color: isLight ? "#92400E" : "#FBBF24", 
              borderColor: isLight ? "rgba(245, 158, 11, 0.45)" : "rgba(245, 158, 11, 0.35)", 
              boxShadow: isLight ? "0 2px 10px rgba(245, 158, 11, 0.15)" : "0 0 20px rgba(245, 158, 11, 0.2)"
            }}
          >
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
            </span>
            <Sparkles size={13} className={isLight ? "text-amber-700" : "text-amber-400"} />
            <span className="tracking-widest text-[11px] font-black">The Silver Workforce Platform</span>
            <span 
              className="ml-1 px-2 py-0.5 rounded-full text-[11px] font-black tracking-normal uppercase"
              style={{
                backgroundColor: isLight ? "rgba(217, 119, 6, 0.15)" : "rgba(245, 158, 11, 0.25)",
                color: isLight ? "#92400E" : "#FDE68A"
              }}
            >
              Elite Network
            </span>
          </div>

          {/* Primary High-Impact Executive Headline */}
          <h1 style={{ ...display }} className="text-4xl sm:text-5xl lg:text-[3.65rem] font-black leading-[1.08] tracking-tight">
            <span className="block" style={{ color: isLight ? "#0F172A" : "#FFFFFF" }}>
              Forty Years of Mastery.
            </span>
            <span 
              className="block mt-2"
              style={{
                color: isLight ? "#B45309" : "#FBBF24",
                backgroundImage: isLight 
                  ? "linear-gradient(135deg, #B45309 0%, #D97706 40%, #0369A1 100%)" 
                  : "linear-gradient(135deg, #FDE68A 0%, #FBBF24 45%, #38BDF8 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                display: "inline-block",
                filter: isLight ? "drop-shadow(0 2px 8px rgba(217, 119, 6, 0.12))" : "drop-shadow(0 2px 18px rgba(245, 158, 11, 0.35))"
              }}
            >
              Supercharged for Modern Enterprise.
            </span>
          </h1>

          {/* Enhanced Value Proposition Paragraph */}
          <p 
            className="text-base sm:text-lg leading-relaxed max-w-xl font-normal transition-colors"
            style={{ color: isLight ? "#334155" : "#CBD5E1" }}
          >
            India has over <strong style={{ color: isLight ? "#0F172A" : "#FFFFFF" }} className="font-bold">120 million senior professionals</strong> sitting outside the formal workforce. Mentaura connects their veteran strategic foresight directly with modern enterprises and ambitious founders — at <strong style={{ color: isLight ? "#B45309" : "#FBBF24" }} className="font-bold">transparent, escrow-verified rates</strong>.
          </p>

          {/* Call to Action Buttons */}
          <div className="flex flex-wrap items-center gap-4 pt-2">
            <button
              onClick={() => onOpenAuth("signup", "client")}
              className="group relative inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl font-bold text-sm tracking-wide text-slate-950 transition-all duration-300 cursor-pointer hover:scale-[1.02] active:scale-[0.98] shadow-lg"
              style={{
                background: "linear-gradient(135deg, #FBBF24 0%, #F59E0B 50%, #D97706 100%)",
                border: "1px solid rgba(254, 240, 138, 0.6)",
                boxShadow: isLight 
                  ? "0 10px 25px -5px rgba(245, 158, 11, 0.4), 0 0 15px rgba(245, 158, 11, 0.2)" 
                  : "0 12px 28px -5px rgba(245, 158, 11, 0.5), 0 0 20px rgba(245, 158, 11, 0.3)"
              }}
            >
              <span>Find an Expert</span>
              <ArrowUpRight size={18} className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </button>

            <button
              onClick={() => onOpenAuth("signup", "expert")}
              className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-bold text-sm tracking-wide transition-all duration-300 cursor-pointer hover:scale-[1.02] active:scale-[0.98] border shadow-xs"
              style={{
                backgroundColor: isLight ? "#FFFFFF" : "rgba(15, 23, 42, 0.75)",
                borderColor: isLight ? "#CBD5E1" : "rgba(255, 255, 255, 0.16)",
                color: isLight ? "#0F172A" : "#F8FAFC",
                boxShadow: isLight ? "0 4px 14px rgba(0, 0, 0, 0.06)" : "0 4px 20px rgba(0, 0, 0, 0.4)"
              }}
            >
              <span>Register as Expert</span>
            </button>
          </div>

          {/* Quick Trust Badges */}
          <div className="flex flex-wrap items-center gap-3 pt-3">
            <div 
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border text-xs font-bold backdrop-blur-md shadow-xs transition-colors"
              style={{
                backgroundColor: isLight ? "rgba(255, 255, 255, 0.88)" : "rgba(15, 23, 42, 0.6)",
                borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.1)",
                color: isLight ? "#1E293B" : "#E2E8F0"
              }}
            >
              <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
              <span>Verified Backgrounds</span>
            </div>
            <div 
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border text-xs font-bold backdrop-blur-md shadow-xs transition-colors"
              style={{
                backgroundColor: isLight ? "rgba(255, 255, 255, 0.88)" : "rgba(15, 23, 42, 0.6)",
                borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.1)",
                color: isLight ? "#1E293B" : "#E2E8F0"
              }}
            >
              <Award size={14} className="text-amber-500 shrink-0" />
              <span>25+ Yrs Leadership</span>
            </div>
            <div 
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border text-xs font-bold backdrop-blur-md shadow-xs transition-colors"
              style={{
                backgroundColor: isLight ? "rgba(255, 255, 255, 0.88)" : "rgba(15, 23, 42, 0.6)",
                borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.1)",
                color: isLight ? "#1E293B" : "#E2E8F0"
              }}
            >
              <Lock size={14} className="text-sky-500 shrink-0" />
              <span>Escrow Protected</span>
            </div>
          </div>
        </div>

        {/* 3D Interactive Parallax Canvas with Floating Executive Cards */}
        <div
          className="relative h-[430px] md:h-[480px] rounded-3xl overflow-hidden backdrop-blur-md transition-all duration-300 border"
          style={{
            backgroundColor: isLight ? "rgba(255, 255, 255, 0.75)" : "rgba(8, 13, 22, 0.6)",
            borderColor: isLight ? "rgba(226, 232, 240, 0.9)" : "rgba(255, 255, 255, 0.12)",
            boxShadow: isLight 
              ? "0 25px 50px -12px rgba(15, 23, 42, 0.08), 0 0 0 1px rgba(255, 255, 255, 0.8) inset" 
              : "0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.06) inset"
          }}
          onMouseMove={handleTilt}
          onMouseLeave={() => setTilt({ x: 0, y: 0 })}
        >
          {/* Live Interactive Three.js 3D Network Scene */}
          <div className="absolute inset-0">
            <NetworkGraphic animationEnabled={graphicsEnabled} />
          </div>
          
          {/* Floating Executive Card 1 (Admin Top Hero Spotlight) */}
          {(() => {
            const card1 = experts?.find(e => e.verified && e.heroSpotlight && e.heroPosition === "top") 
              || experts?.find(e => e.verified && e.id === "exp-6")
              || [...(experts || [])].filter(e => e.verified).sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0))[0];
            // QA LAND-001: no made-up person with a made-up rating — no verified expert, no card.
            if (!card1) return null;

            return (
              <div
                className="absolute right-4 top-6 w-72 p-4 rounded-2xl backdrop-blur-xl shadow-2xl transition-all border"
                style={{
                  background: isLight ? "rgba(255, 255, 255, 0.98)" : "rgba(11, 17, 26, 0.92)",
                  borderColor: isLight ? "rgba(245, 158, 11, 0.4)" : "rgba(255, 255, 255, 0.15)",
                  boxShadow: isLight 
                    ? "0 20px 40px -10px rgba(0,0,0,0.12), 0 0 20px rgba(245,158,11,0.15)" 
                    : "0 15px 35px rgba(0,0,0,0.7), 0 0 20px rgba(245,158,11,0.15)",
                  transform: `rotate(2deg) translate3d(${tilt.x * 18}px, ${tilt.y * 18}px, 0)`,
                  transition: "transform 0.2s ease-out",
                }}
              >
                <div className="flex items-center gap-3">
                  <img width={48} height={48} loading="lazy" decoding="async"
                    src={getExpertPhoto(card1)}
                    onError={handleImgError}
                    alt={card1.name}
                    className="w-12 h-12 rounded-full object-cover border-2 shrink-0 shadow-md border-amber-500/80"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p style={{ ...display, color: isLight ? "#0F172A" : "#FFFFFF" }} className="text-base font-bold">{card1.name}</p>
                      <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
                    </div>
                    <p className={`text-[11px] font-medium ${isLight ? "text-slate-600" : "text-slate-400"}`}>{card1.field} · {card1.years} yrs</p>
                  </div>
                </div>

                <div className={`mt-3 pt-2.5 border-t ${isLight ? "border-slate-100" : "border-white/10"} flex items-center justify-between text-xs`}>
                  <div className="flex items-center gap-1.5">
                    {Number(card1.rating) > 0 ? (<>
                    <Stars n={Number(card1.rating)} />
                    <span className="font-bold text-xs" style={{ color: isLight ? "#0F172A" : "#FFFFFF" }}>{Number(card1.rating).toFixed(1)}</span>
                    </>) : (
                    <span className="font-bold text-[11px] uppercase tracking-wider" style={{ color: isLight ? "#047857" : "#34D399" }}>New advisor</span>
                    )}
                  </div>
                  <span className="font-bold font-mono text-sm" style={{ color: isLight ? "#B45309" : "#FBBF24" }}>₹{card1.rate}/hr</span>
                </div>
              </div>
            );
          })()}

          {/* Floating Executive Card 2 (Admin Bottom Hero Spotlight) */}
          {(() => {
            const card2 = experts?.find(e => e.verified && e.heroSpotlight && e.heroPosition === "bottom") 
              || experts?.find(e => e.verified && e.id === "exp-5")
              || [...(experts || [])].filter(e => e.verified).sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0))[1];
            if (!card2) return null;

            return (
              <div
                className="absolute left-4 bottom-5 w-72 p-4 rounded-2xl backdrop-blur-xl shadow-2xl transition-all border"
                style={{
                  background: isLight ? "rgba(255, 255, 255, 0.98)" : "rgba(11, 17, 26, 0.92)",
                  borderColor: isLight ? "rgba(6, 182, 212, 0.4)" : "rgba(255, 255, 255, 0.15)",
                  boxShadow: isLight 
                    ? "0 20px 40px -10px rgba(0,0,0,0.12), 0 0 20px rgba(6,182,212,0.15)" 
                    : "0 15px 35px rgba(0,0,0,0.7), 0 0 20px rgba(6,182,212,0.15)",
                  transform: `rotate(-3deg) translate3d(${tilt.x * -20}px, ${tilt.y * -20}px, 0)`,
                  transition: "transform 0.2s ease-out",
                }}
              >
                <div className="flex items-center gap-3">
                  <img width={48} height={48} loading="lazy" decoding="async"
                    src={getExpertPhoto(card2)}
                    onError={handleImgError}
                    alt={card2.name}
                    className="w-12 h-12 rounded-full object-cover border-2 shrink-0 shadow-md border-cyan-500/80"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p style={{ ...display, color: isLight ? "#0F172A" : "#FFFFFF" }} className="text-base font-bold">{card2.name}</p>
                      <ShieldCheck size={14} className="text-emerald-500 shrink-0" />
                    </div>
                    <p className={`text-[11px] font-medium ${isLight ? "text-slate-600" : "text-slate-400"}`}>{card2.field} · {card2.years} yrs</p>
                  </div>
                </div>

                <div className={`mt-3 pt-2.5 border-t ${isLight ? "border-slate-100" : "border-white/10"} flex items-center justify-between text-xs`}>
                  <div className="flex items-center gap-1.5">
                    {Number(card2.rating) > 0 ? (<>
                    <Stars n={Number(card2.rating)} />
                    <span className="font-bold text-xs" style={{ color: isLight ? "#0F172A" : "#FFFFFF" }}>{Number(card2.rating).toFixed(1)}</span>
                    </>) : (
                    <span className="font-bold text-[11px] uppercase tracking-wider" style={{ color: isLight ? "#047857" : "#34D399" }}>New advisor</span>
                    )}
                  </div>
                  <span className="font-bold font-mono text-sm" style={{ color: isLight ? "#0284C7" : "#38BDF8" }}>₹{card2.rate}/hr</span>
                </div>
              </div>
            );
          })()}
        </div>
      </section>

      {/* Featured Mentaura Senior Advisors Spotlight Section */}
      <section id="featured-advisors" className={`px-4 sm:px-8 md:px-14 py-16 border-y relative transition-colors duration-300 ${isLight ? "border-slate-200" : "border-white/10"}`} style={{ background: isLight ? "#F8FAFC" : "#080D16" }}>
        {/* Header Title Row */}
        <div className="mb-6">
          <div>
            <span 
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-black tracking-widest uppercase mb-2.5 transition-all duration-300 border shadow-xs"
              style={{
                backgroundColor: isLight ? "rgba(245, 158, 11, 0.12)" : "rgba(245, 158, 11, 0.18)",
                borderColor: isLight ? "#FCD34D" : "rgba(245, 158, 11, 0.4)",
                color: isLight ? "#B45309" : "#FBBF24"
              }}
            >
              <span 
                className="w-2 h-2 rounded-full animate-pulse"
                style={{
                  backgroundColor: isLight ? "#D97706" : "#F59E0B",
                  boxShadow: isLight ? "0 0 8px rgba(217, 119, 6, 0.6)" : "0 0 10px #FBBF24"
                }}
              />
              Verified Executive Talent
            </span>
            <h2 style={{ ...display }} className="text-3xl sm:text-4xl lg:text-[2.65rem] font-black tracking-tight leading-tight">
              <span style={{ color: isLight ? "#0F172A" : "#FFFFFF" }}>
                Featured Senior{" "}
              </span>
              <span 
                style={{
                  color: isLight ? "#D97706" : "#FBBF24",
                  backgroundImage: isLight 
                    ? "linear-gradient(135deg, #D97706 0%, #EA580C 50%, #B45309 100%)" 
                    : "linear-gradient(135deg, #FDE68A 0%, #FBBF24 50%, #F59E0B 100%)",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                  display: "inline-block",
                  filter: isLight ? "drop-shadow(0 1px 1px rgba(0,0,0,0.05))" : "drop-shadow(0 2px 14px rgba(245, 158, 11, 0.35))"
                }}
              >
                Executive Advisors
              </span>
            </h2>
          </div>
        </div>

        {/* Category Filter Pills - Full-Width Row with Mouse Wheel & Arrow Button Scrolling */}
        <div className="relative mb-8 group/scroll">
          {/* Left Arrow Button */}
          <button
            onClick={() => scrollCategories('left')}
            className="hidden md:flex absolute -left-3 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full items-center justify-center transition-all duration-200 cursor-pointer shadow-md hover:scale-105 active:scale-95 border"
            style={{
              backgroundColor: isLight ? "#FFFFFF" : "#0F172A",
              borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.15)",
              color: isLight ? "#0F172A" : "#F8FAFC"
            }}
            aria-label="Scroll categories left"
          >
            <ChevronLeft size={16} />
          </button>

          {/* Scrollable Pills Container */}
          <div 
            ref={categoryScrollRef}
            onWheel={(e) => {
              if (e.deltaY === 0) return;
              if (e.currentTarget.scrollWidth > e.currentTarget.clientWidth) {
                e.currentTarget.scrollLeft += e.deltaY * 1.2;
              }
            }}
            className="flex items-center gap-2.5 overflow-x-auto pb-2 text-xs no-scrollbar md:px-6"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            <style>{`
              .no-scrollbar::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
              .no-scrollbar { -ms-overflow-style: none !important; scrollbar-width: none !important; }
            `}</style>
            {["All", ...expertiseFields].map((cat) => {
              const active = activeCategory === cat;
              // Distinct domain color code configuration for each category
              const catColorMap: Record<string, { light: string; dark: string; dot: string; bgLight: string; bgDark: string; borderLight: string; borderDark: string }> = {
                "All": {
                  light: "#D97706",
                  dark: "#FBBF24",
                  dot: "#F59E0B",
                  bgLight: "#FEF3C7",
                  bgDark: "rgba(245, 158, 11, 0.18)",
                  borderLight: "#FCD34D",
                  borderDark: "rgba(245, 158, 11, 0.4)"
                },
                "Finance & Taxation": {
                  light: "#047857",
                  dark: "#34D399",
                  dot: "#10B981",
                  bgLight: "#ECFDF5",
                  bgDark: "rgba(16, 185, 129, 0.16)",
                  borderLight: "#A7F3D0",
                  borderDark: "rgba(16, 185, 129, 0.35)"
                },
                "HR & Talent": {
                  light: "#7C3AED",
                  dark: "#C084FC",
                  dot: "#8B5CF6",
                  bgLight: "#F5F3FF",
                  bgDark: "rgba(139, 92, 246, 0.16)",
                  borderLight: "#DDD6FE",
                  borderDark: "rgba(139, 92, 246, 0.35)"
                },
                "Tech & Digital": {
                  light: "#0284C7",
                  dark: "#38BDF8",
                  dot: "#0EA5E9",
                  bgLight: "#F0F9FF",
                  bgDark: "rgba(14, 165, 233, 0.16)",
                  borderLight: "#BAE6FD",
                  borderDark: "rgba(14, 165, 233, 0.35)"
                },
                "Legal & Compliance": {
                  light: "#B45309",
                  dark: "#FBBF24",
                  dot: "#F59E0B",
                  bgLight: "#FFFBEB",
                  bgDark: "rgba(245, 158, 11, 0.16)",
                  borderLight: "#FDE68A",
                  borderDark: "rgba(245, 158, 11, 0.35)"
                },
                "Marketing Strategy": {
                  light: "#E11D48",
                  dark: "#FB7185",
                  dot: "#F43F5E",
                  bgLight: "#FFF1F2",
                  bgDark: "rgba(244, 63, 94, 0.16)",
                  borderLight: "#FECDD3",
                  borderDark: "rgba(244, 63, 94, 0.35)"
                },
                "Operations & Logistics": {
                  light: "#0D9488",
                  dark: "#2DD4BF",
                  dot: "#14B8A6",
                  bgLight: "#F0FDFA",
                  bgDark: "rgba(20, 184, 166, 0.16)",
                  borderLight: "#99F6E4",
                  borderDark: "rgba(20, 184, 166, 0.35)"
                },
                "School Mathematics": {
                  light: "#4338CA",
                  dark: "#818CF8",
                  dot: "#6366F1",
                  bgLight: "#EEF2FF",
                  bgDark: "rgba(99, 102, 241, 0.16)",
                  borderLight: "#C7D2FE",
                  borderDark: "rgba(99, 102, 241, 0.35)"
                },
                "Teaching & Academia": {
                  light: "#1D4ED8",
                  dark: "#60A5FA",
                  dot: "#3B82F6",
                  bgLight: "#EFF6FF",
                  bgDark: "rgba(59, 130, 246, 0.16)",
                  borderLight: "#BFDBFE",
                  borderDark: "rgba(59, 130, 246, 0.35)"
                },
                "Manufacturing Ops": {
                  light: "#C2410C",
                  dark: "#FB923C",
                  dot: "#F97316",
                  bgLight: "#FFF7ED",
                  bgDark: "rgba(249, 115, 22, 0.16)",
                  borderLight: "#FED7AA",
                  borderDark: "rgba(249, 115, 22, 0.35)"
                },
                "Healthcare & Biotech": {
                  light: "#DC2626",
                  dark: "#F87171",
                  dot: "#EF4444",
                  bgLight: "#FEF2F2",
                  bgDark: "rgba(239, 68, 68, 0.16)",
                  borderLight: "#FECACA",
                  borderDark: "rgba(239, 68, 68, 0.35)"
                }
              };
              const colorConfig = catColorMap[cat] || {
                light: "#0284C7",
                dark: "#38BDF8",
                dot: "#0EA5E9",
                bgLight: "#F0F9FF",
                bgDark: "rgba(14, 165, 233, 0.16)",
                borderLight: "#BAE6FD",
                borderDark: "rgba(14, 165, 233, 0.35)"
              };
              const catTextColor = isLight ? colorConfig.light : colorConfig.dark;

              return (
                <button
                  key={cat}
                  onClick={(e) => {
                    setActiveCategory(cat);
                    e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                  }}
                  className="group/btn px-4 py-2 rounded-full font-bold transition-all duration-200 cursor-pointer border shrink-0 tracking-tight flex items-center gap-2"
                  style={{
                    backgroundColor: active 
                      ? "#F59E0B"
                      : (isLight ? "#FFFFFF" : "rgba(15, 23, 42, 0.85)"),
                    borderColor: active
                      ? (isLight ? "#D97706" : "#FCD34D")
                      : (isLight ? colorConfig.borderLight : colorConfig.borderDark),
                    color: active
                      ? "#0F172A"
                      : catTextColor,
                    boxShadow: active
                      ? (isLight ? "0 4px 14px rgba(245, 158, 11, 0.35)" : "0 0 20px rgba(245, 158, 11, 0.45)")
                      : (isLight ? "0 1px 3px rgba(0, 0, 0, 0.05)" : "none"),
                    transform: active ? "scale(1.03)" : "scale(1)"
                  }}
                >
                  <span 
                    className="w-2 h-2 rounded-full inline-block shrink-0 transition-transform duration-200 group-hover/btn:scale-125"
                    style={{ 
                      backgroundColor: active ? "#0F172A" : colorConfig.dot,
                      boxShadow: `0 0 8px ${colorConfig.dot}66`
                    }}
                  />
                  <span>{cat}</span>
                </button>
              );
            })}
          </div>

          {/* Right Arrow Button */}
          <button
            onClick={() => scrollCategories('right')}
            className="hidden md:flex absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full items-center justify-center transition-all duration-200 cursor-pointer shadow-md hover:scale-105 active:scale-95 border"
            style={{
              backgroundColor: isLight ? "#FFFFFF" : "#0F172A",
              borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.15)",
              color: isLight ? "#0F172A" : "#F8FAFC"
            }}
            aria-label="Scroll categories right"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Advisors Grid */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch">
          {filteredAdvisors.map((adv, idx) => (
            <div
              key={idx}
              className={`p-5 rounded-2xl border transition-all duration-300 flex flex-col justify-between group hover:-translate-y-1.5 ${
                isLight 
                  ? "hover:border-amber-400/70 hover:shadow-xl hover:shadow-amber-500/10" 
                  : "hover:border-amber-400/60 hover:shadow-[0_16px_40px_rgba(245,158,11,0.18)]"
              }`}
              style={{
                background: isLight 
                  ? "linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)" 
                  : "linear-gradient(180deg, rgba(17, 24, 39, 0.95) 0%, rgba(11, 17, 28, 0.98) 100%)",
                borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.12)",
                boxShadow: isLight 
                  ? "0 10px 25px -5px rgba(0, 0, 0, 0.04), 0 8px 10px -6px rgba(0, 0, 0, 0.02)" 
                  : "0 14px 35px -5px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.05)",
                backdropFilter: "blur(16px)",
              }}
            >
              <div className="space-y-3.5 flex-1 flex flex-col">
                <div className={`relative overflow-hidden rounded-xl h-48 border ${isLight ? "border-slate-200/80" : "border-white/15"}`}>
                  <img width={1200} height={675} decoding="async"
                    src={getExpertPhoto(adv)}
                    onError={handleImgError}
                    alt={adv.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    loading="lazy"
                  />
                  <div className={`absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[11px] backdrop-blur-md flex items-center gap-1.5 font-bold border shadow-xs ${
                    isLight 
                      ? "bg-white/95 text-emerald-800 border-emerald-300/80" 
                      : "bg-emerald-950/90 text-emerald-300 border-emerald-400/50 shadow-[0_0_14px_rgba(16,185,129,0.35)]"
                  }`}>
                    <ShieldCheck size={12} className={isLight ? "text-emerald-600" : "text-emerald-400"} /> Verified
                  </div>
                </div>

                <div className="flex-1 flex flex-col justify-between min-h-[76px]">
                  <div>
                    <h3 style={{ ...display, color: isLight ? "#0F172A" : "#FFFFFF" }} className={`text-[19px] font-black tracking-tight transition-colors ${isLight ? "group-hover:text-amber-600" : "group-hover:text-amber-300"}`}>
                      {adv.name}
                    </h3>
                    <p className={`text-xs font-bold mt-1 line-clamp-2 leading-snug ${isLight ? "text-amber-700" : "text-amber-400"}`}>
                      {adv.title}
                    </p>
                  </div>
                  <div className={`flex items-center gap-1.5 text-[11.5px] mt-2 font-medium ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                    <span className={`font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{adv.years} Years Exp</span>
                    <span className={isLight ? "text-slate-400" : "text-slate-600"}>·</span>
                    <span className={`truncate ${isLight ? "text-slate-600" : "text-slate-300"}`}>{adv.company ? `Ex-${adv.company}` : "Senior Executive"}</span>
                  </div>

                  {onViewDossier && (
                    <button 
                      onClick={() => onViewDossier(adv)} 
                      className={`text-xs mt-2 font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                        isLight ? "text-amber-600 hover:text-amber-700" : "text-amber-400 hover:text-amber-300"
                      }`}
                    >
                      <FileText size={12} /> View Complete Dossier →
                    </button>
                  )}
                </div>
              </div>

              <div className={`pt-3.5 mt-4 border-t space-y-3 ${isLight ? "border-slate-100" : "border-white/10"}`}>
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5">
                    {Number(adv.rating) > 0 ? (<>
                    <Stars n={Number(adv.rating)} />
                    <span className={`font-bold text-xs ${isLight ? "text-slate-800" : "text-white"}`}>
                      {Number(adv.rating).toFixed(1)}
                    </span>
                    </>) : (
                    <span className={`font-bold text-[11px] uppercase tracking-wider ${isLight ? "text-emerald-700" : "text-emerald-400"}`}>New advisor</span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-0.5 font-mono">
                    <span className={`text-xs font-bold ${isLight ? "text-amber-600" : "text-amber-400"}`}>₹</span>
                    <span className={`font-mono font-black text-base tracking-tight ${isLight ? "text-slate-950" : "text-white"}`}>{adv.rate}</span>
                    <span className={`text-xs font-medium ${isLight ? "text-slate-500" : "text-slate-400"}`}>/hr</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {onViewDossier && (
                    <Button3D size="sm" variant="ghost" onClick={() => onViewDossier(adv)}>
                      Dossier
                    </Button3D>
                  )}
                  <Button3D size="sm" variant="brass" className="flex-1" onClick={() => onOpenAuth("signup", "client")}>
                    Book
                  </Button3D>
                  <button
                    type="button"
                    onClick={() => onOpenAuth("signup", "client")}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer border ${
                      isLight
                        ? "bg-cyan-50 text-cyan-800 border-cyan-300 hover:bg-cyan-100"
                        : "bg-cyan-500/15 text-cyan-300 border-cyan-500/40 hover:bg-cyan-500/25 hover:border-cyan-400"
                    }`}
                    title="Request Dedicated Project Review (Audit, Written Report & 2 Meetings)"
                  >
                    <Briefcase size={11} className={isLight ? "text-cyan-700" : "text-cyan-400"} /> Review
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
        {/* QA ALL-002: never a silent blank grid — error, loading or empty, each with its own text. */}
        {filteredAdvisors.length === 0 && (
          <div role={apiDown ? "alert" : "status"} className={`mt-2 p-6 rounded-2xl border text-center text-sm ${isLight ? "border-slate-200 text-slate-600" : "border-white/10 text-slate-300"}`}>
            {apiDown ? (
              <>
                <p className="font-semibold">We can't load experts right now.</p>
                <p className="text-xs mt-1 opacity-80">Please try again in a few minutes.</p>
                <button type="button" onClick={() => window.location.reload()} className="mt-3 px-4 py-1.5 rounded-lg text-xs font-bold bg-amber-500 text-black">Retry</button>
              </>
            ) : experts === undefined ? (
              <p>Loading experts…</p>
            ) : (
              <p>{activeCategory === "All" ? "Our verified experts will appear here soon." : `No experts in ${activeCategory} yet.`}</p>
            )}
          </div>
        )}
      </section>

      {/* Statistics Section with Embedded 3D Spinning Globe Graphic */}
      <Reveal>
        <section id="organizations" className={`px-4 sm:px-8 md:px-14 py-16 grid md:grid-cols-3 gap-6 lg:gap-8 items-stretch border-b transition-colors duration-300 ${isLight ? "border-slate-200" : "border-white/10"}`}>
          {/* Card 1: 120M+ Scale Metric */}
          <div className={`group flex flex-col items-center text-center justify-between p-6 sm:p-8 rounded-2xl border backdrop-blur-md transition-all duration-300 hover:-translate-y-1.5 ${
            isLight 
              ? "bg-white/95 border-slate-200/90 shadow-xl shadow-amber-500/5 hover:border-amber-400/70 hover:shadow-amber-500/10" 
              : "bg-slate-900/60 border-white/10 shadow-2xl shadow-black/40 hover:border-amber-500/40"
          }`}>
            {/* Top: Eyebrow badge */}
            <div className="w-full flex justify-center">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase ${
                isLight ? "bg-amber-100 text-amber-900 border border-amber-300/80 shadow-xs" : "bg-amber-500/15 text-amber-300 border border-amber-400/30"
              }`}>
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shadow-[0_0_8px_#F59E0B]"></span>
                Senior Workforce
              </span>
            </div>

            {/* Center: Visual centerpiece + Headline */}
            <div className="flex flex-col items-center justify-center my-5 min-h-[140px]">
              <div 
                className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3 transition-transform duration-300 group-hover:scale-110"
                style={{
                  background: isLight ? 'rgba(245, 158, 11, 0.12)' : 'rgba(245, 158, 11, 0.18)',
                  border: isLight ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid rgba(245, 158, 11, 0.4)',
                  boxShadow: isLight ? '0 2px 10px rgba(245, 158, 11, 0.12)' : '0 0 16px rgba(245, 158, 11, 0.25)',
                }}
              >
                <Users size={28} className={isLight ? "text-amber-600" : "text-amber-400"} />
              </div>
              <p style={{ ...display }} className={`text-4xl sm:text-5xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r ${
                isLight ? "from-amber-600 via-amber-700 to-orange-700" : "from-amber-300 via-amber-400 to-amber-500"
              } drop-shadow-xs`}>
                120M+
              </p>
            </div>

            {/* Bottom: Description */}
            <div className="w-full">
              <p className={`text-[13.5px] leading-relaxed font-medium ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                retired professionals in India — many with decades of sharp, senior-level intuition that the job market currently overlooks.
              </p>
            </div>
          </div>

          {/* Card 2: Underused Potential with 3D Globe */}
          <div className={`group flex flex-col items-center text-center justify-between p-6 sm:p-8 rounded-2xl border backdrop-blur-md transition-all duration-300 hover:-translate-y-1.5 ${
            isLight 
              ? "bg-white/95 border-slate-200/90 shadow-xl shadow-cyan-500/5 hover:border-cyan-400/70 hover:shadow-cyan-500/10" 
              : "bg-slate-900/70 border-white/10 shadow-2xl shadow-black/40 hover:border-cyan-500/40"
          }`}>
            {/* Top: Eyebrow badge */}
            <div className="w-full flex justify-center">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase ${
                isLight ? "bg-slate-100 text-slate-800 border border-slate-300/80 shadow-xs" : "bg-white/10 text-white border border-white/20"
              }`}>
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#06B6D4]"></span>
                Opportunity Gap
              </span>
            </div>

            {/* Center: Visual centerpiece (3D Globe) + Headline */}
            <div className="flex flex-col items-center justify-center my-5 min-h-[140px]">
              <div className="h-20 w-full flex items-center justify-center mb-1">
                <GlobeGraphic />
              </div>
              <p style={{ ...display, color: isLight ? "#0F172A" : "#FFFFFF" }} className="text-2xl sm:text-3xl font-black tracking-tight">
                Underused Potential
              </p>
            </div>

            {/* Bottom: Description */}
            <div className="w-full">
              <p className={`text-[13.5px] leading-relaxed font-medium ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                Most are either sitting idle or entirely outside the digital economy, despite desiring active advisory roles.
              </p>
            </div>
          </div>

          {/* Card 3: In Demand */}
          <div className={`group flex flex-col items-center text-center justify-between p-6 sm:p-8 rounded-2xl border backdrop-blur-md transition-all duration-300 hover:-translate-y-1.5 ${
            isLight 
              ? "bg-white/95 border-slate-200/90 shadow-xl shadow-teal-500/5 hover:border-teal-400/70 hover:shadow-teal-500/10" 
              : "bg-slate-900/60 border-white/10 shadow-2xl shadow-black/40 hover:border-teal-500/40"
          }`}>
            {/* Top: Eyebrow badge */}
            <div className="w-full flex justify-center">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-wider uppercase ${
                isLight ? "bg-cyan-100 text-cyan-900 border border-cyan-300/80 shadow-xs" : "bg-cyan-500/15 text-cyan-300 border border-cyan-400/30"
              }`}>
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 shadow-[0_0_8px_#06B6D4]"></span>
                Market Demand
              </span>
            </div>

            {/* Center: Visual centerpiece + Headline */}
            <div className="flex flex-col items-center justify-center my-5 min-h-[140px]">
              <div 
                className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3 transition-transform duration-300 group-hover:scale-110"
                style={{
                  background: isLight ? 'rgba(6, 182, 212, 0.12)' : 'rgba(6, 182, 212, 0.18)',
                  border: isLight ? '1px solid rgba(6, 182, 212, 0.3)' : '1px solid rgba(6, 182, 212, 0.4)',
                  boxShadow: isLight ? '0 2px 10px rgba(6, 182, 212, 0.12)' : '0 0 16px rgba(6, 182, 212, 0.25)',
                }}
              >
                <TrendingUp size={28} className={isLight ? "text-teal-600" : "text-teal-400"} />
              </div>
              <p style={{ ...display }} className={`text-4xl sm:text-5xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r ${
                isLight ? "from-cyan-600 via-teal-600 to-emerald-700" : "from-cyan-300 via-teal-300 to-emerald-400"
              } drop-shadow-xs`}>
                In Demand
              </p>
            </div>

            {/* Bottom: Description */}
            <div className="w-full">
              <p className={`text-[13.5px] leading-relaxed font-medium ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                Founders, enterprise teams, and students seek veteran mentors and cost-effective strategic advisors daily.
              </p>
            </div>
          </div>
        </section>
      </Reveal>

      {/* How It Works Section — Premium Horizontal Accordion Feature Showcase */}
      <section id="how" className="px-4 md:px-8 lg:px-14 py-20 relative">
        <Reveal>
          <FeatureAccordionShowcase
            isLight={isLight}
            trophyGraphic={<TrophyGraphic animationEnabled={graphicsEnabled} />}
            vaultGraphic={<VaultGraphic animationEnabled={graphicsEnabled} />}
          />
        </Reveal>
      </section>

      {/* Stories / Testimonials Section */}
      <section id="stories" className={`px-4 sm:px-8 md:px-14 py-20 border-t relative z-10 transition-colors duration-300 ${isLight ? "border-slate-200" : "border-white/10"}`} style={{ background: isLight ? "linear-gradient(180deg, #F8FAFC 0%, #F1F5F9 100%)" : "linear-gradient(180deg, #080D16 0%, #05080E 100%)" }}>
        {/* Section Header */}
        <div className="mb-12 text-center max-w-2xl mx-auto space-y-3">
          <span 
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-black tracking-widest uppercase transition-all duration-300 border shadow-xs"
            style={{
              backgroundColor: isLight ? "rgba(245, 158, 11, 0.12)" : "rgba(245, 158, 11, 0.18)",
              borderColor: isLight ? "#FCD34D" : "rgba(245, 158, 11, 0.4)",
              color: isLight ? "#B45309" : "#FBBF24"
            }}
          >
            <span 
              className="w-2 h-2 rounded-full animate-pulse"
              style={{
                backgroundColor: isLight ? "#D97706" : "#F59E0B",
                boxShadow: isLight ? "0 0 8px rgba(217, 119, 6, 0.6)" : "0 0 10px #FBBF24"
              }}
            />
            Real Executive Impact
          </span>
          <h2 style={{ ...display }} className="text-3xl sm:text-4xl lg:text-[2.65rem] font-black tracking-tight leading-tight">
            <span style={{ color: isLight ? "#0F172A" : "#FFFFFF" }}>Stories from </span>
            <span 
              style={{
                color: isLight ? "#D97706" : "#FBBF24",
                backgroundImage: isLight 
                  ? "linear-gradient(135deg, #D97706 0%, #EA580C 50%, #B45309 100%)" 
                  : "linear-gradient(135deg, #FDE68A 0%, #FBBF24 50%, #F59E0B 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                display: "inline-block",
                filter: isLight ? "drop-shadow(0 1px 2px rgba(217, 119, 6, 0.12))" : "drop-shadow(0 2px 14px rgba(245, 158, 11, 0.35))"
              }}
            >
              Mentaura
            </span>
          </h2>
          <p className="text-sm sm:text-base font-normal max-w-xl mx-auto leading-relaxed" style={{ color: isLight ? "#475569" : "#94A3B8" }}>
            Unvarnished accounts of veteran strategic foresight delivering high-stakes governance, tax audits, and operational breakthroughs.
          </p>

          {/* Quick Metrics Badges */}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <div 
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border backdrop-blur-md shadow-xs"
              style={{
                backgroundColor: isLight ? "#FFFFFF" : "rgba(15, 23, 42, 0.8)",
                borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.12)",
                color: isLight ? "#0F172A" : "#F8FAFC"
              }}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.6)]"></span>
              <span>{avgRating ? `${avgRating.toFixed(1)} / 5.0 average rating` : "Ratings appear after the first sessions"}</span>
            </div>
            <div 
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border backdrop-blur-md shadow-xs"
              style={{
                backgroundColor: isLight ? "#FFFFFF" : "rgba(15, 23, 42, 0.8)",
                borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.12)",
                color: isLight ? "#0F172A" : "#F8FAFC"
              }}
            >
              <span className="w-2 h-2 rounded-full bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.6)]"></span>
              <span>Every advisor document-verified</span>
            </div>
            <div 
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border backdrop-blur-md shadow-xs"
              style={{
                backgroundColor: isLight ? "#FFFFFF" : "rgba(15, 23, 42, 0.8)",
                borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.12)",
                color: isLight ? "#0F172A" : "#F8FAFC"
              }}
            >
              <span className="w-2 h-2 rounded-full bg-sky-500 shadow-[0_0_6px_rgba(14,165,233,0.6)]"></span>
              <span>Direct Board Level Results</span>
            </div>
          </div>
        </div>

        {(() => {
          const featuredReviews: any[] = featuredFromServer;
          // No invented testimonials: until an admin features a real review, say so.
          if (featuredReviews.length === 0) {
            return (
              <p className={`text-center text-sm ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                Reviews from verified clients will appear here once sessions are rated.
              </p>
            );
          }

          // Dynamic grid layout based on number of cards to guarantee symmetry
          const gridLayoutClass = featuredReviews.length === 1
            ? "max-w-xl mx-auto"
            : featuredReviews.length === 2
            ? "grid md:grid-cols-2 gap-6 max-w-4xl mx-auto"
            : "grid sm:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto items-stretch";

          return (
            <div className={gridLayoutClass}>
              {featuredReviews.map((rev: any, idx: number) => (
                <div 
                  key={rev.id || idx} 
                  className="p-6 rounded-2xl border transition-all duration-300 flex flex-col justify-between group hover:-translate-y-1.5"
                  style={{
                    background: isLight 
                      ? "linear-gradient(180deg, #FFFFFF 0%, #F8FAFC 100%)" 
                      : "linear-gradient(180deg, rgba(17, 24, 39, 0.95) 0%, rgba(11, 17, 28, 0.98) 100%)",
                    borderColor: isLight ? "#E2E8F0" : "rgba(255, 255, 255, 0.12)",
                    boxShadow: isLight 
                      ? "0 10px 25px -5px rgba(0, 0, 0, 0.04), 0 8px 10px -6px rgba(0, 0, 0, 0.02)" 
                      : "0 14px 35px -5px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(255, 255, 255, 0.05)",
                    backdropFilter: "blur(16px)"
                  }}
                >
                  <div className="space-y-4 flex-1 flex flex-col">
                    {/* Top Row: Stars + Rating Score + Verified Badge */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Stars n={rev.rating || rev.stars || 5} />
                        <span className="font-mono font-bold text-xs" style={{ color: isLight ? "#0F172A" : "#FFFFFF" }}>
                          {(rev.rating || rev.stars || 5).toFixed(1)}
                        </span>
                      </div>
                      <span 
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider border shadow-xs"
                        style={{
                          backgroundColor: isLight ? "rgba(16, 185, 129, 0.08)" : "rgba(16, 185, 129, 0.15)",
                          borderColor: isLight ? "#A7F3D0" : "rgba(52, 211, 153, 0.3)",
                          color: isLight ? "#047857" : "#34D399"
                        }}
                      >
                        <ShieldCheck size={11} className="shrink-0" />
                        Verified Advisory
                      </span>
                    </div>

                    {/* Testimonial Quote */}
                    <div className="flex-1 flex flex-col justify-center min-h-[72px] my-1">
                      <p 
                        className="text-sm leading-relaxed font-medium transition-colors"
                        style={{ color: isLight ? "#1E293B" : "#E2E8F0" }}
                      >
                        "{rev.comment || rev.note}"
                      </p>
                    </div>
                  </div>

                  {/* Author Attribution Footer */}
                  <div 
                    className="flex items-center gap-3 pt-3.5 mt-4 border-t transition-colors"
                    style={{ borderColor: isLight ? "#F1F5F9" : "rgba(255, 255, 255, 0.1)" }}
                  >
                    <img width={40} height={40} loading="lazy" decoding="async" 
                      src={rev.clientAvatar || rev.avatar || initialsAvatar(rev.clientName || rev.from)} 
                      className="w-10 h-10 rounded-full object-cover border-2 shadow-xs shrink-0" 
                      style={{ borderColor: isLight ? "#FCD34D" : "rgba(245, 158, 11, 0.5)" }}
                      alt={rev.clientName || rev.from} 
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate" style={{ color: isLight ? "#0F172A" : "#FFFFFF" }}>
                        {rev.clientName || rev.from}
                      </p>
                      <p className="text-[11px] font-semibold truncate flex items-center gap-1 mt-0.5" style={{ color: isLight ? "#B45309" : "#FBBF24" }}>
                        <span>Advisory Client for</span>
                        <span className="font-bold underline decoration-amber-500/40 underline-offset-2">
                          {rev.expertName || '—'}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
      </section>

      {/* Footer */}
      <Footer
        theme={theme}
        setPage={setPage}
        onOpenAuth={onOpenAuth}
        userRole={userRole}
      />
    </div>
  );
}

/* ---------------------------------------------------------------
   AUTHENTICATION MODAL / PAGE (Strict MongoDB Registration First Flow)
---------------------------------------------------------------- */
/** QA AUTH-005: turn raw server / Supabase error text into plain, non-technical sentences. */
function friendlyAuthError(raw?: string | null): string {
  const m = String(raw || "").trim();
  if (!m) return "Please try again.";
  if (/invalid (login )?credentials|wrong password|incorrect password/i.test(m)) return "The email or password is incorrect.";
  if (/must register first|not found|no account/i.test(m)) return "No account exists for this email. Please register first.";
  if (/already (registered|exists)|duplicate/i.test(m)) return "An account with this email already exists. Please sign in instead.";
  if (/too many|rate limit|429/i.test(m)) return "Too many attempts. Please wait a few minutes and try again.";
  if (/failed to fetch|network|503|500|unavailable|timeout/i.test(m)) return "The service is temporarily unavailable. Please try again in a few minutes.";
  if (/[{}<>]|supabase|postgres|sql|stack|exception/i.test(m)) return "Please try again.";
  return m.length > 160 ? "Please try again." : m;
}

function normalizeRole(r?: string | null): "client" | "expert" | "admin" {
  if (!r) return "client";
  const clean = String(r).trim().toLowerCase();
  if (clean === "expert" || clean === "senior_expert" || clean === "senior expert" || clean === "professional") {
    return "expert";
  }
  if (clean === "admin") return "admin";
  return "client";
}

function AuthRouteSurface({ children, className }: React.ComponentProps<typeof ModalSurface>) {
  return <main aria-label="Account access" className={className}>{children}</main>;
}

function AuthPage({ 
  standalone = false,
  onClose, 
  onSuccessLogin, 
  initialMode = "signup", 
  initialRole = "client",
  theme = "dark" 
}: { 
  standalone?: boolean;
  onClose: () => void; 
  onSuccessLogin: (role: string, user: any) => void;
  initialMode?: "signup" | "login";
  initialRole?: string;
  theme?: "dark" | "light";
}) {
  const isLight = theme === "light";
  const [mode, setMode] = useState<"signup" | "login">(initialMode || "signup");
  const [role, setRole] = useState<string>(initialRole || "client");

  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // PDF 4.5 / 27-C1: forgot-password screen; opened directly by the e-mailed /reset-password?token=… link
  const resetToken = typeof window !== "undefined" && window.location.pathname === "/reset-password" ? new URLSearchParams(window.location.search).get("token") || undefined : undefined;
  const [showReset, setShowReset] = useState(Boolean(resetToken));
  // M9: Escape closes the sign-in / register dialog (keyboard users)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const { domains } = useDomains();
  const availableFields = useMemo(() => domains.filter(d => d.is_active !== false).map(d => d.name), [domains]);
  const [field, setField] = useState(availableFields[0] || "Finance & Taxation");
  const [title, setTitle] = useState("");
  const [years, setYears] = useState(25);
  const [baseRate, setBaseRate] = useState(600);
  const [bio, setBio] = useState("");

  useEffect(() => {
    if (availableFields.length > 0 && !availableFields.includes(field)) {
      setField(availableFields[0]);
    }
  }, [availableFields, field]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      alert("Please enter your email address and password.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      alert("Please enter a valid email address.");
      return;
    }

    try {
      if (mode === "signup") {
        const cleanRole = normalizeRole(role);
        // QA AUTH-001 / AUTH-003 / AUTH-004: validate before anything is sent.
        const cleanName = name.trim();
        if (cleanName.length < 2 || cleanName.length > 80) { alert("Please enter your full name (2–80 characters)."); return; }
        if (password.length < 8) { alert("Password must be at least 8 characters."); return; }
        if (password.length > 128) { alert("Password must be at most 128 characters."); return; }
        if (password !== confirmPassword) { alert("The two passwords do not match."); return; }
        const phoneDigits = phone.replace(/\D/g, "");
        if (!phoneDigits) { alert("Please enter your phone number."); return; }
        if (!/^(?:91)?[6-9]\d{9}$/.test(phoneDigits)) { alert("Please enter a valid 10-digit Indian mobile number (optionally with +91)."); return; }
        if (cleanRole === "expert") {
          if (title.trim().length < 2) { alert("Please enter your executive title."); return; }
          if (!Number.isFinite(years) || years < 0 || years > 60) { alert("Experience must be between 0 and 60 years."); return; }
          if (!Number.isFinite(baseRate) || baseRate < 0 || baseRate > 1000) {
            alert("Base hourly rate must be between ₹0 and ₹1,000.");
            return;
          }
        }
        if (!acceptTerms) { alert("Please accept the Terms of Service and Privacy Policy to create an account."); return; }
        const safeBaseRate = Math.max(0, Math.min(1000, Number(baseRate) || 0));

        // 1. REGISTER FLOW IN MONGODB / BACKEND
        const res = await mongoDB.registerUser({
          role: cleanRole as any,
          email: email.trim().toLowerCase(),
          password,
          name: cleanName,
          phone: phone.trim(),
          company: company.trim(),
          title: cleanRole === "expert" ? title.trim() : "",
          field,
          years,
          baseRate: safeBaseRate,
          bio: bio.trim(),
          acceptedTermsAt: new Date().toISOString()
        });

        if (!res.success) {
          const errMsg = res.message || res.error || 'Unable to register';
          console.error("Registration error:", errMsg, res);
          alert(`Could not create your account: ${friendlyAuthError(errMsg)}`);
          return;
        }

        // Establish Supabase session in browser if available
        try {
          await (await getSupabase()).auth.signInWithPassword({
            email: email.trim().toLowerCase(),
            password
          });
        } catch (supaErr) {
          console.warn("Supabase session note after signup:", supaErr);
        }

        alert((res as any).alreadyRegistered ? "Welcome back! You are signed in." : "Your account has been created.");
        confetti({ particleCount: 60, spread: 60, origin: { y: 0.5 } });
        
        const assignedRole = normalizeRole(res.user?.role || cleanRole);
        // Notification engine events (PDF 10): client_registered / expert_registered on sign-up.
        // Skipped when the server only logged an existing account in.
        if (!(res as any).alreadyRegistered && (assignedRole === "client" || assignedRole === "expert")) {
          const regEmail = email.trim().toLowerCase();
          const regName = res.user?.name || name || regEmail;
          notificationEngine.trigger(assignedRole === "expert" ? "expert_registered" : "client_registered", {
            recipientId: regEmail,
            recipientName: regName,
            recipientType: assignedRole,
            clientName: assignedRole === "client" ? regName : undefined,
            expertName: assignedRole === "expert" ? regName : undefined,
            actionLink: assignedRole
          }).catch(() => {});
        }
        if (assignedRole === "admin") {
          const token = res.token || (res.user as any)?.token;
          if (token) {
            try {
              localStorage.setItem("admin_token", token);
              sessionStorage.setItem("admin_token", token);
            } catch {}
          }
        }
        onSuccessLogin(assignedRole, res.user || { email: email.trim().toLowerCase(), role: assignedRole, name });
      } else {
        // 2. SIGN IN FLOW VIA SUPABASE AUTH (WITH BACKEND ADMIN FALLBACK)
        const cleanEmail = email.trim().toLowerCase();
        // PDF 4.4: the admin role is decided by the SERVER (ADMIN_EMAILS env), never by an e-mail
        // list in the browser. See the server-side check before assigning the role below.

        let data: any = null;
        let error: any = null;
        let userProfile: any = null;

        // M16: the app's own sign-in first (every account has a public.users row); Supabase Auth only
        // as a fallback for accounts that exist only there. Before, every app-only sign-in first
        // made a failing Supabase Auth call (HTTP 400 in the console and logs).
        let serverMessage: string | null = null;
        try {
          const authRes = await mongoDB.authenticateUser(cleanEmail, password);
          if (authRes && authRes.success) {
            userProfile = authRes.user;
          } else if (authRes && (authRes.message || authRes.error)) {
            // PDF 4.3 / E2: keep the server's answer ("MUST REGISTER FIRST", "Invalid credentials").
            serverMessage = authRes.message || authRes.error;
          }
        } catch (mErr) {
          console.warn("Backend auth error:", mErr);
        }

        if (!userProfile) {
          try {
            const supaRes = await (await getSupabase()).auth.signInWithPassword({
              email: cleanEmail,
              password
            });
            data = supaRes.data;
            error = supaRes.error;
          } catch (err: any) {
            error = err;
          }
          if (error && serverMessage) error = { message: serverMessage };
        }

        if (error) {
          const errMsg = error.message || 'Invalid login credentials';
          console.error("Sign-In failed:", error);
          // Refused sign-in: one generic message that never says which field was wrong (no
          // "register first" / "user not found" / "wrong password"). Only rate limits and outages
          // keep their own wording.
          alert(/too many|rate limit|429|locked|failed to fetch|network|503|500|unavailable|timeout/i.test(errMsg)
            ? `Sign-in failed: ${friendlyAuthError(errMsg)}`
            : "Invalid email or password.");
          return;
        }

        // Profile from the server for the signed-in Supabase Auth user (never the raw users table,
        // never password_hash). GET /api/auth/me also returns a signed API session token.
        if (!userProfile) {
          try {
            const meRes = await fetch('/api/auth/me', data?.session?.access_token ? { headers: { Authorization: `Bearer ${data.session.access_token}` } } : undefined);
            // The server refused this Supabase Auth login (e.g. the admin address, which may only
            // sign in with the server's ADMIN_EMAIL / ADMIN_PASSWORD): end it, open nothing.
            if (meRes.status === 401 && data?.session?.access_token) {
              try { await (await getSupabase()).auth.signOut(); } catch {}
              alert("Invalid email or password.");
              return;
            }
            if (meRes.ok) {
              const me = await meRes.json();
              if (me?.user) userProfile = me.user;
            }
          } catch (meErr) {
            console.warn("Profile lookup error:", meErr);
          }
        }

        // (Removed: a lookup in the 'expert_profiles' table. That table does not exist in the
        //  database, so the request failed with 404 on every login and never found anything.)

        if (!userProfile) {
          try {
            // Slim lookup (no base64 documents), cached 15 s — see supabaseExpertiseService.
            const supaExp: any = await getExpertSlimByKey(cleanEmail);
            if (supaExp) userProfile = { ...supaExp, role: 'expert' };
          } catch {}
        }

        // Determine saved role from user profile or Supabase user_metadata first (Point 5)
        const savedUserRole = userProfile?.role || data?.user?.user_metadata?.role || (data?.user?.app_metadata as any)?.role;
        const normalizedSavedRole = savedUserRole ? normalizeRole(savedUserRole) : null;
        const fallbackRole = normalizeRole(role || "client");
        // Admin only when the server says so: the backend login returned role "admin" with its
        // signed token, or the server confirms this Supabase Auth token belongs to an allow-listed
        // admin (GET /api/auth/verify-admin). A role stored in the browser or in user metadata is
        // not enough.
        let isUserAdmin = normalizeRole(userProfile?.role || "") === "admin" && Boolean(userProfile?.token);
        if (!isUserAdmin && data?.session?.access_token) {
          try {
            isUserAdmin = (await mongoDB.verifyAdminSession(data.session.access_token)).authenticated;
          } catch {
            isUserAdmin = false;
          }
        }

        const assignedRole = isUserAdmin
          ? "admin"
          : ((normalizedSavedRole && normalizedSavedRole !== "admin" ? normalizedSavedRole : null) || (fallbackRole === "admin" ? "client" : fallbackRole));

        // Create profile object if it doesn't exist
        if (!userProfile) {
          userProfile = {
            id: data?.user?.id || `usr-${Date.now()}`,
            email: cleanEmail,
            // QA AUTH-003: only what the account really has; never a placeholder identity.
            name: data?.user?.user_metadata?.full_name || data?.user?.user_metadata?.name || "",
            full_name: data?.user?.user_metadata?.full_name || data?.user?.user_metadata?.name || "",
            role: assignedRole,
            phone: data?.user?.user_metadata?.phone || "",
            company: data?.user?.user_metadata?.company || "",
            title: data?.user?.user_metadata?.title || "",
            field: data?.user?.user_metadata?.field || "",
            bio: data?.user?.user_metadata?.bio || ""
          };

          // (no browser-side users insert: accounts are created only by the server, POST /api/auth/register)
        }

        if (assignedRole === "admin") {
          // QA ALL-008: never invent a token. No server token = the admin sign-in failed.
          const token = userProfile?.token || (data?.session as any)?.access_token || (data?.user as any)?.token || "";
          if (!token) {
            alert("Sign-in failed: the server did not return an admin session. Please try again.");
            return;
          }
          {
            try {
              localStorage.setItem("admin_token", token);
              sessionStorage.setItem("admin_token", token);
              localStorage.setItem("admin_user_role", "admin");
              localStorage.setItem("current_user_role", "admin");
              localStorage.setItem("current_admin_page", "owner");
            } catch {}
          }
        }
        if (assignedRole === "expert" || userProfile?.role === "expert") {
          try {
            // Slim lookup (no base64 documents), cached 15 s — see supabaseExpertiseService.
            const supaExp: any = await getExpertSlimByKey(cleanEmail);
            if (supaExp) {
              const isVerified = Boolean(supaExp.verified === true);
              const status = isVerified ? 'approved' : (supaExp.verificationStatus || supaExp.documents?.verificationStatus || 'pending');
              userProfile = {
                ...userProfile,
                ...supaExp,
                role: 'expert',
                verified: isVerified,
                is_verified: isVerified,
                verificationStatus: status
              };
            }
          } catch {}
        }
        alert("Welcome back! You are signed in.");
        confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } });
        onSuccessLogin(assignedRole, { ...userProfile, role: assignedRole });
      }
    } catch (err: any) {
      console.error("Auth submit error:", err);
      alert("Something went wrong. Please try again in a few minutes.");
    }
  };

  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    cardRef.current?.scrollTo({ top: 0 });
  }, [mode, showReset]);

  const Surface = standalone ? AuthRouteSurface : ModalSurface;
  const isResetRoute = typeof window !== "undefined" && /^\/reset-password\/*$/i.test(window.location.pathname);
  const enteredAsLamp = useRef(
    initialMode === "login" || (initialMode === "signup" && normalizeRole(initialRole) === "expert")
  );
  const showLampScene = !isResetRoute && enteredAsLamp.current;
  const lampVariant: "signin" | "register" = mode === "signup" ? "register" : "signin";
  const isRegisterLamp = showLampScene && lampVariant === "register";
  const openRegistration = () => setMode("signup");
  const openSignIn = () => setMode("login");
  const card = (
      <div ref={cardRef} className={`w-full max-w-lg rounded-2xl overflow-hidden relative max-h-[92vh] overflow-y-auto border ${showLampScene ? "lamp-scene__card" : `shadow-2xl ${isLight ? "border-slate-200" : "border-white/15"}`}`} style={{ background: showLampScene ? "var(--lamp-card)" : isLight ? "#FFFFFF" : "#0B111A", ...body }}>
        
        <div className={`relative h-28 p-6 flex flex-col justify-between overflow-hidden border-b ${isLight ? "border-slate-200" : "border-white/10"}`} style={{ background: showLampScene ? "var(--lamp-card-header)" : isLight ? "linear-gradient(180deg, #F8FAFC 0%, #FFFFFF 100%)" : "linear-gradient(180deg, #111A27 0%, #0B111A 100%)" }}>
          <div className="absolute inset-0 opacity-40">
            <ParticleField
              count={60}
              colorA={isRegisterLamp ? (isLight ? "#0D9488" : "#14B8A6") : (isLight ? "#D97706" : "#F59E0B")}
              colorB={isRegisterLamp ? (isLight ? "#2DD4BF" : "#5EEAD4") : (isLight ? "#0284C7" : "#06B6D4")}
            />
          </div>
          <div className="relative z-10 flex justify-between items-center">
            <Logo theme={theme} size="md" />
            <button type="button" onClick={onClose} aria-label="Close" title="Close" className={`inline-flex items-center justify-center p-1.5 rounded-full transition-all cursor-pointer ${isLight ? "bg-slate-100 text-slate-500 hover:text-slate-800 hover:bg-slate-200" : "bg-white/10 text-slate-300 hover:text-white hover:bg-white/20"}`}><X size={16} /></button>
          </div>
          <p className="relative z-10 text-xs font-semibold flex items-center gap-1.5" style={{ color: isRegisterLamp ? (isLight ? "#0F766E" : "#5EEAD4") : (isLight ? "#B45309" : "#FCD34D") }}>
            <span className={`w-2 h-2 rounded-full animate-pulse ${isRegisterLamp ? (isLight ? "bg-teal-600" : "bg-teal-400") : (isLight ? "bg-amber-500" : "bg-amber-400")}`}></span>
            {mode === "signup" ? "Create your account" : "Sign in to your account"}
          </p>
        </div>

        <div className="p-6 space-y-5">
          {/* Navigation Tabs enforcing Registration First (hidden on the reset-password screen, L1) */}
          {!showReset && (<>
          <div className="flex gap-1.5 p-1 rounded-xl bg-white/[0.04] border border-white/10">
            <button
              onClick={openRegistration}
              className={`flex-1 text-xs py-2.5 rounded-lg transition-all font-bold cursor-pointer ${
                mode === "signup"
                  ? (isRegisterLamp
                      ? "bg-gradient-to-r from-teal-400 to-emerald-500 text-slate-950 shadow-[0_0_15px_rgba(20,184,166,0.4)]"
                      : "bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.4)]")
                  : "text-slate-400 hover:text-white"
              }`}
            >
              1. Register New Account
            </button>
            <button
              onClick={openSignIn}
              className={`flex-1 text-xs py-2.5 rounded-lg transition-all font-bold cursor-pointer ${
                mode === "login"
                  ? (isRegisterLamp
                      ? "bg-gradient-to-r from-teal-400 to-emerald-500 text-slate-950 shadow-[0_0_15px_rgba(20,184,166,0.4)]"
                      : "bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.4)]")
                  : "text-slate-400 hover:text-white"
              }`}
            >
              2. Sign In
            </button>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Select Platform Role</legend>
            <div className="grid grid-cols-2 gap-3">
              {[
                ["client", "Client / Enterprise", Briefcase],
                ["expert", "Senior Expert", Award]
              ].map(([rKey, rLabel, Icon]: any) => {
                const active = role === rKey;
                return (
                  <button
                    key={rKey}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRole(rKey)}
                    className={`p-3 text-left rounded-xl border transition-all flex flex-col justify-between cursor-pointer ${
                      active
                        ? (isRegisterLamp
                            ? "border-teal-400/80 bg-teal-500/10 shadow-[0_0_20px_rgba(20,184,166,0.18)]"
                            : "border-amber-500/80 bg-amber-500/10 shadow-[0_0_20px_rgba(245,158,11,0.15)]")
                        : "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]"
                    }`}
                  >
                    <Icon size={18} className={active ? (isRegisterLamp ? (isLight ? "text-teal-600" : "text-teal-400") : "text-amber-400") : "text-slate-400"} />
                    <span className={`text-xs font-bold mt-2 ${active ? (isRegisterLamp ? (isLight ? "text-teal-700" : "text-teal-300") : "text-amber-300") : "text-slate-300"}`}>{rLabel}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          </>)}

          {showReset ? (
            <PasswordResetPanel token={resetToken} initialEmail={email} onDone={() => { setShowReset(false); setMode("login"); }} />
          ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            {mode === "signup" && (
              <div>
                <label htmlFor="app-f16" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Full Name</label>
                <input id="app-f16"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your full name"
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="name"
                  className="w-full mt-1.5 px-3.5 py-2.5 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60 transition-colors"
                />
              </div>
            )}

            {mode === "signup" && (
              <div>
                <label htmlFor="app-f17" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Phone Number</label>
                <input id="app-f17"
                  type="tel"
                  required
                  inputMode="tel"
                  maxLength={16}
                  pattern="^(\+?91[\s-]?)?[6-9][0-9\s-]{9,11}$"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full mt-1.5 px-3.5 py-2.5 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60 transition-colors font-mono"
                />
              </div>
            )}

            {mode === "signup" && role === "client" && (
              <div>
                <label htmlFor="app-f18" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Company / Organization Name</label>
                <input id="app-f18"
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Your company (optional)"
                  maxLength={120}
                  className="w-full mt-1.5 px-3.5 py-2.5 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60 transition-colors"
                />
              </div>
            )}

            <div>
              <label htmlFor="app-f19" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Email address</label>
              <input id="app-f19"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full mt-1.5 px-3.5 py-2.5 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60 transition-colors font-mono"
              />
            </div>

            <div>
              <label htmlFor="app-f20" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Password</label>
              <div className="relative mt-1.5">
                <input id="app-f20"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-3.5 pr-10 py-2.5 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors cursor-pointer p-0.5"
                  title={showPassword ? "Hide password" : "Show password"}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {mode === "signup" && (
                <p className={`mt-1 text-[11px] ${password && password.length < 8 ? "text-red-400" : "text-slate-500"}`}>
                  At least 8 characters.{password.length >= 12 && /[^A-Za-z0-9]/.test(password) ? " Strong password." : password.length >= 8 ? " Tip: 12+ characters with a symbol is stronger." : ""}
                </p>
              )}
            </div>

            {mode === "signup" && (
              <div>
                <label htmlFor="app-f20b" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Confirm password</label>
                <input id="app-f20b"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  aria-invalid={Boolean(confirmPassword) && confirmPassword !== password}
                  className="w-full mt-1.5 px-3.5 py-2.5 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60 transition-colors"
                />
                {confirmPassword && confirmPassword !== password && <p className="mt-1 text-[11px] text-red-400">Passwords do not match.</p>}
              </div>
            )}

            {mode === "signup" && role === "expert" && (
              <div className="space-y-3 pt-3 border-t border-white/10">
                <span className={`text-xs font-bold uppercase tracking-wider block ${isRegisterLamp ? (isLight ? "text-teal-700" : "text-teal-400") : "text-amber-400"}`}>
                  Senior Professional Profile Details
                </span>

                <div>
                  <label htmlFor="app-f21" className="text-[11px] font-semibold text-slate-400">Executive Title</label>
                  <input id="app-f21"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Former Chief Financial Officer (Ex-CFO)"
                    required
                    maxLength={120}
                    className="w-full mt-1.5 px-3.5 py-2 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60"
                  />
                </div>

                <div>
                  <label htmlFor="app-f22" className="text-[11px] font-semibold text-slate-400">Company / Organization</label>
                  <input id="app-f22"
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="e.g. TATA Group, ICICI Bank"
                    maxLength={120}
                    className="w-full mt-1.5 px-3.5 py-2 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white placeholder-slate-500 focus:border-amber-500/60"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="app-f23" className="text-[11px] font-semibold text-slate-400">Expertise Field</label>
                    <select id="app-f23"
                      value={field}
                      onChange={(e) => setField(e.target.value)}
                      className="w-full mt-1.5 px-3 py-2 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white cursor-pointer"
                    >
                      {availableFields.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="app-f24" className="text-[11px] font-semibold text-slate-400">Experience (Yrs)</label>
                    <input id="app-f24"
                      type="number"
                      min={0}
                      max={60}
                      value={years}
                      onChange={(e) => setYears(Number(e.target.value) || 0)}
                      className="w-full mt-1.5 px-3 py-2 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white font-mono"
                    />
                  </div>

                  <div>
                    <label htmlFor="app-f25" className="text-[11px] font-semibold text-slate-400">Base Rate (₹/hr)</label>
                    <input id="app-f25"
                      type="number"
                      min={0}
                      max={1000}
                      step={50}
                      required
                      value={baseRate}
                      onChange={(e) => {
                        // PDF 18 / E1: keep what the expert typed; an out-of-range rate is
                        // reported by the "₹0 – ₹1,000" alert on submit (nothing is sent).
                        const raw = e.target.value;
                        setBaseRate(raw === "" ? 0 : Number(raw));
                      }}
                      className={`w-full mt-1.5 px-3 py-2 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] font-bold font-mono ${isRegisterLamp ? (isLight ? "text-teal-700" : "text-teal-400") : "text-amber-400"}`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="app-f26" className="text-[11px] font-semibold text-slate-400">Professional Bio</label>
                  <textarea id="app-f26"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    placeholder="e.g. Former CFO with 30 years in corporate tax and audit."
                    className="w-full mt-1.5 px-3 py-2 text-xs rounded-xl outline-none border border-white/10 bg-[#111A27] text-white"
                  />
                </div>
              </div>
            )}

            {mode === "signup" && (
              <div className="space-y-1 text-[11px] text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" required checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} className={isRegisterLamp ? "accent-teal-500" : "accent-amber-500"} />
                  I agree to the Terms of Service and Privacy Policy.
                </label>
                <a href="/terms" target="_blank" rel="noopener" className={`underline ${isRegisterLamp ? (isLight ? "text-teal-700" : "text-teal-400") : "text-amber-400"}`}>Read the Terms of Service</a>
                {' · '}
                <a href="/privacy" target="_blank" rel="noopener" className={`underline ${isRegisterLamp ? (isLight ? "text-teal-700" : "text-teal-400") : "text-amber-400"}`}>Read the Privacy Policy</a>
              </div>
            )}
            <Button3D full type="submit" variant={isRegisterLamp ? "moss" : "brass"} className="mt-4">
              <Save size={14} /> {mode === "signup" ? `Create account` : `Sign In`}
            </Button3D>
            {mode === "login" && (
              <button type="button" onClick={() => setShowReset(true)} className="w-full text-center text-xs text-amber-400 hover:text-amber-300 underline underline-offset-2">
                Forgot password?
              </button>
            )}
          </form>
          )}

        </div>
      </div>
  );

  return (
    <Surface
      onDismiss={onClose}
      aria-label="Account access"
      className={
        showLampScene
          ? (standalone ? "lamp-auth-page" : "lamp-auth-page fixed inset-0 z-50 overflow-y-auto overscroll-contain")
          : `${standalone ? "min-h-[calc(100dvh-4rem)]" : "fixed inset-0 z-50"} flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl`
      }
    >
      <LampScene
        enabled={showLampScene}
        variant={lampVariant}
        heading={
          lampVariant === "register"
            ? (normalizeRole(role) === "expert" ? "Register as an expert on Mentaura" : "Create your account on Mentaura")
            : "Sign in to Mentaura"
        }
        ctaLabel={lampVariant === "register" ? "Show registration form" : "Show sign-in form"}
        captionOff="Pull or tap the cord to switch on"
        captionOn="Pull or tap the cord to switch off"
        bottomPrompt={
          lampVariant === "register"
            ? { text: "Already have an account?", linkLabel: "Sign in", href: "/login", onClick: openSignIn }
            : { text: "New to Mentaura?", linkLabel: "Create an account", href: "/auth", onClick: openRegistration }
        }
        defaultOn={false}
        onClose={onClose}
      >
        {card}
      </LampScene>
    </Surface>
  );
}

/* CLIENT PAGE and EXPERT PAGE: own chunks (src/pages), loaded when a portal is opened, so the
   landing page no longer downloads ~6,000 lines of portal code. */
const ClientPageLazy = lazy(() => import("./pages/ClientPage"));
const ExpertPageLazy = lazy(() => import("./pages/ExpertPage"));
const ClientPage = (props: any) => (<Suspense fallback={<PageLoading />}><ClientPageLazy {...props} /></Suspense>);
const ExpertPage = (props: any) => (<Suspense fallback={<PageLoading />}><ExpertPageLazy {...props} /></Suspense>);


/* ---------------------------------------------------------------
   OWNER PAGE
---------------------------------------------------------------- */
// Shown only for a split second before the server-verified profile arrives; never a real person.
const DEFAULT_CLIENT_FALLBACK = {
  name: "",
  company: "",
  email: "",
  phone: "",
  field: "",
  bio: "",
  initials: ""
};

// Placeholder used only before the signed-in expert's profile is loaded: no identity, NOT verified.
const DEFAULT_EXPERT_FALLBACK = {
  id: "exp-1",
  name: "",
  title: "",
  field: "",
  years: 0,
  rate: 0,
  rating: 0,
  sessions: 0,
  email: "",
  phone: "",
  verified: false,
  verificationStatus: "pending",
  initials: "",
  bio: ""
};

/** A signed-in client: role + cached profile with an e-mail + an API session (own or Supabase Auth). */
function hasValidClientSession(): boolean {
  try {
    if (normalizeRole(localStorage.getItem("current_user_role")) !== "client") return false;
    const profile = JSON.parse(localStorage.getItem("current_logged_in_client") || "{}");
    if (!profile?.email) return false;
    const hasToken = Boolean(localStorage.getItem("mentora_session_token")) ||
      Object.keys(localStorage).some(k => k.startsWith("sb-") && k.endsWith("-auth-token"));
    return hasToken;
  } catch {
    return false;
  }
}

function hasValidExpertSession(): boolean {
  try {
    const savedRole = localStorage.getItem("current_user_role");
    const expertData = localStorage.getItem("current_logged_in_expert");
    const adminExpert = localStorage.getItem("admin_logged_in_expert");
    if (expertData || adminExpert) {
      try {
        const parsed = JSON.parse(expertData || adminExpert || '{}');
        if (parsed && (parsed.email || parsed.name || parsed.id)) {
          return true;
        }
      } catch {}
    }
    return Boolean(savedRole && normalizeRole(savedRole) === "expert");
  } catch {
    return false;
  }
}

function parseRouteFromLocation(): { page: string; isAdmin: boolean; blogSlug?: string } {
  try {
    const rawPath = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    const pathname = rawPath === '/index.html' ? '/' : rawPath;
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash.toLowerCase();
    const queryPage = params.get('page')?.toLowerCase();
    const portal = params.get('portal')?.toLowerCase();

    // 1. Admin desk routes & Protection
    const isAdminTarget = (
      pathname === '/admin' ||
      pathname === '/owner' ||
      pathname.startsWith('/admin/') ||
      portal === 'admin' ||
      queryPage === 'admin' ||
      queryPage === 'owner' ||
      hash === '#admin' ||
      hash === '#owner'
    );

    if (isAdminTarget) {
      // Check for authenticated Admin session
      const adminToken = localStorage.getItem("admin_token") || sessionStorage.getItem("admin_token") || localStorage.getItem("admin_session_token");
      const adminRole = localStorage.getItem("admin_user_role");
      if (adminToken && (adminRole === "admin" || !adminRole)) {
        return { page: "owner", isAdmin: true };
      }

      // PDF 3: a signed-in client who opens an admin URL goes back to their own portal;
      // everyone else without an admin session goes to the login page.
      if (hasValidClientSession()) {
        try { window.history.replaceState(window.history.state, "", "/client"); } catch { /* ignore */ }
        return { page: "client", isAdmin: false };
      }
      return { page: "login", isAdmin: false };
    }

    // 2. Explicit public routes
    if (pathname === '/about' || queryPage === 'about' || hash === '#about') {
      return { page: 'about', isAdmin: false };
    }
    if (pathname === '/blogs' || pathname.startsWith('/blogs/') || queryPage === 'blogs' || hash === '#blogs') {
      let blogSlug: string | undefined = undefined;
      if (pathname.startsWith('/blogs/')) {
        blogSlug = pathname.replace('/blogs/', '').replace(/\/+$/, '');
      }
      return { page: 'blogs', isAdmin: false, blogSlug };
    }
    if (pathname === '/client' || queryPage === 'client' || hash === '#client') {
      // PDF 3: the client portal needs a signed-in client (no anonymous fallback identity)
      return hasValidClientSession() ? { page: 'client', isAdmin: false } : { page: 'login', isAdmin: false };
    }
    if (
      pathname === '/expert' ||
      pathname === '/expert-portal' ||
      pathname === '/expertportal' ||
      pathname === '/portal/expert' ||
      queryPage === 'expert' ||
      queryPage === 'expert-portal' ||
      queryPage === 'expertportal' ||
      portal === 'expert' ||
      hash === '#expert' ||
      hash === '#expert-portal'
    ) {
      if (hasValidExpertSession()) {
        return { page: 'expert', isAdmin: false };
      }
      return { page: 'login', isAdmin: false };
    }
    if (pathname === '/login' || pathname === '/auth' || pathname === '/reset-password' || queryPage === 'login' || hash === '#login') {
      return { page: 'login', isAdmin: false };
    }
    // QA LEGAL-001: policy pages with their own URLs
    if (pathname === '/privacy' || pathname === '/terms' || pathname === '/refund-policy' || pathname === '/contact') {
      return { page: pathname.slice(1), isAdmin: false };
    }
    // QA SEO-001: an unknown URL shows "Page not found" (noindex) instead of silently the landing page
    if (pathname !== '/' && pathname !== '/home' && pathname !== '/landing') {
      return { page: 'not-found', isAdmin: false };
    }

    return { page: 'landing', isAdmin: false };
  } catch {
    return { page: 'landing', isAdmin: false };
  }
}

/* ---------------------------------------------------------------
   Main App Architecture
---------------------------------------------------------------- */
export default function App() {
  const [isAdminPortal, setIsAdminPortal] = useState<boolean>(() => {
    return parseRouteFromLocation().isAdmin;
  });

  // Persist userRole & active page across browser refreshes (Isolated session per portal)
  const [userRole, setUserRole] = useState<string | null>(() => {
    try {
      const route = parseRouteFromLocation();
      if (route.isAdmin) {
        const savedRole = localStorage.getItem("admin_user_role");
        const normSaved = normalizeRole(savedRole);
        if (savedRole && ["client", "expert", "admin"].includes(normSaved)) {
          return normSaved;
        }
        return "admin";
      } else {
        const savedRole = localStorage.getItem("current_user_role");
        const normSaved = normalizeRole(savedRole);
        if (savedRole && ["client", "expert"].includes(normSaved)) {
          return normSaved;
        }
        if (route.page === "expert") return "expert";
        return null;
      }
    } catch {}
    return null;
  });

  const [page, setPage] = useState<string>(() => {
    return parseRouteFromLocation().page;
  });

  const [blogSlug, setBlogSlug] = useState<string | undefined>(() => {
    return parseRouteFromLocation().blogSlug;
  });

  const prevPageRef = useRef<string>("landing");
  useEffect(() => {
    if (page !== "login") {
      prevPageRef.current = page;
    }
  }, [page]);

  const navigateTo = (newPage: string, replace = false, extraSlug?: string) => {
    try {
      const adminToken = localStorage.getItem("admin_token") || sessionStorage.getItem("admin_token") || localStorage.getItem("admin_session_token");
      const adminRole = localStorage.getItem("admin_user_role");

      // Authorization guard for Admin Portal (owner)
      if (newPage === "owner") {
        const isAdminSession = Boolean(adminToken && (adminRole === "admin" || userRole === "admin" || !adminRole));
        if (!isAdminSession) {
          newPage = "login";
        }
      }

      // Authorization guard for Client Portal (PDF 3: signed-in client only)
      if (newPage === "client" && !hasValidClientSession()) {
        newPage = "login";
      }

      // Authorization guard for Expert Portal (expert)
      if (newPage === "expert" || newPage === "expert-portal" || newPage === "expertportal") {
        if (!hasValidExpertSession()) {
          newPage = "login";
        } else {
          newPage = "expert";
        }
      }

      setPage(newPage);
      setBlogSlug(extraSlug);

      const isAdminRoute = newPage === "owner";
      setIsAdminPortal(isAdminRoute);

      if (isAdminRoute) {
        localStorage.setItem("current_admin_page", "owner");
        localStorage.removeItem("current_user_role");
        setUserRole("admin");
        try { localStorage.setItem("admin_user_role", "admin"); } catch {}
      } else {
        localStorage.setItem("current_page", newPage);
        const savedRole = localStorage.getItem("current_user_role");
        const normSavedRole = normalizeRole(savedRole);
        if (savedRole && (normSavedRole === "client" || normSavedRole === "expert")) {
          setUserRole(normSavedRole);
        }
      }

      let targetPath = "/";
      if (newPage === "client") targetPath = "/client";
      else if (newPage === "expert") targetPath = "/expert";
      else if (newPage === "owner") targetPath = "/?portal=admin";
      else if (newPage === "login") targetPath = "/login";
      else if (newPage === "about") targetPath = "/about";
      else if (newPage === "blogs") targetPath = extraSlug ? `/blogs/${extraSlug}` : "/blogs";
      else if (newPage === "landing") targetPath = "/";
      else if (["privacy", "terms", "refund-policy", "contact"].includes(newPage)) targetPath = `/${newPage}`;
      else if (newPage === "not-found") targetPath = window.location.pathname;

      const currentPath = window.location.pathname + window.location.search;
      if (currentPath !== targetPath) {
        if (replace) {
          window.history.replaceState({ page: newPage, slug: extraSlug }, "", targetPath);
        } else {
          window.history.pushState({ page: newPage, slug: extraSlug }, "", targetPath);
        }
      }
    } catch {}
  };

  // Light / Dark Theme State (Persisted in localStorage)
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = localStorage.getItem("app_theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch {}
    return "dark";
  });

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("app_theme", next);
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    if (theme === "light") {
      document.documentElement.classList.add("theme-light");
      document.documentElement.classList.remove("dark");
      document.body.style.backgroundColor = "#F8FAFC";
      document.body.style.color = "#0F172A";
    } else {
      document.documentElement.classList.remove("theme-light");
      document.documentElement.classList.add("dark");
      document.body.style.backgroundColor = "#05080E";
      document.body.style.color = "#F8FAFC";
    }
  }, [theme]);

  // Keep userRole and page synchronized with localStorage
  useEffect(() => {
    try {
      const roleKey = isAdminPortal ? "admin_user_role" : "current_user_role";
      if (userRole) {
        localStorage.setItem(roleKey, userRole);
      } else {
        localStorage.removeItem(roleKey);
      }
    } catch {}
  }, [userRole, isAdminPortal]);

  useEffect(() => {
    try {
      const pageKey = isAdminPortal ? "current_admin_page" : "current_page";
      localStorage.setItem(pageKey, page);
    } catch {}
  }, [page, isAdminPortal]);

  // Server-verified portal guard (QA ADM-001 / EXP-001). FAIL-CLOSED: the Admin, Client and
  // Expert portals render only after the server has confirmed the session —
  //   admin  → GET /api/auth/verify-admin must answer authenticated:true
  //   client → GET /api/auth/me must answer 200 with role "client"
  //   expert → GET /api/auth/me must answer 200 with role "expert"
  // 401/403/404 or a wrong role clears the stored session and opens the login. A network error
  // or 5xx shows "can't verify right now" with a Retry button, never the portal.
  // Browser storage alone (localStorage keys anyone can set in DevTools) is never enough.
  const [portalCheck, setPortalCheck] = useState<"checking" | "ok" | "unavailable">("checking");
  const [portalCheckNonce, setPortalCheckNonce] = useState(0);
  useEffect(() => {
    const portal = page === "owner" ? "admin" : page === "client" ? "client" : page === "expert" ? "expert" : null;
    if (!portal) return;
    let cancelled = false;
    setPortalCheck("checking");

    const deny = () => {
      if (cancelled) return;
      try {
        if (portal === "admin") {
          localStorage.removeItem("admin_token");
          sessionStorage.removeItem("admin_token");
          localStorage.removeItem("admin_session_token");
          localStorage.removeItem("admin_user_role");
          localStorage.removeItem("current_admin_page");
        } else {
          clearSessionToken();
          localStorage.removeItem("current_user_role");
          localStorage.removeItem("current_logged_in_client");
          localStorage.removeItem("current_logged_in_expert");
        }
      } catch {}
      setIsAdminPortal(false);
      setUserRole(null);
      navigateTo("login", true);
    };

    if (portal === "admin") {
      const token = localStorage.getItem("admin_token") || sessionStorage.getItem("admin_token") || localStorage.getItem("admin_session_token");
      if (!token) { deny(); return; }
      mongoDB.verifyAdminSession(token).then((res) => {
        if (cancelled) return;
        if (res?.authenticated === true) {
          setUserRole("admin");
          setIsAdminPortal(true);
          setPortalCheck("ok");
        } else {
          deny();
        }
      }).catch(() => { if (!cancelled) setPortalCheck("unavailable"); });
      return () => { cancelled = true; };
    }

    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (r) => {
        if (cancelled) return;
        if (r.status === 401 || r.status === 403 || r.status === 404) { deny(); return; }
        if (!r.ok) { setPortalCheck("unavailable"); return; }
        const body: any = await r.json().catch(() => null);
        const u = body?.user;
        if (!u?.email || normalizeRole(u.role) !== portal) { deny(); return; }
        if (portal === "expert") {
          // Verification status comes ONLY from the server, never from browser storage.
          setExpertProfile((prev: any) => {
            const next = {
              ...(prev || {}),
              id: u.id || prev?.id,
              email: u.email,
              verified: u.verified === true,
              is_verified: u.verified === true,
              isVerified: u.verified === true,
              verificationStatus: u.verificationStatus || (u.verified ? "approved" : "pending")
            };
            if (u.verified !== true && prev?.status === "Verified") next.status = "Pending";
            try { localStorage.setItem("current_logged_in_expert", JSON.stringify(next)); } catch {}
            return next;
          });
        }
        setPortalCheck("ok");
      })
      .catch(() => { if (!cancelled) setPortalCheck("unavailable"); });
    return () => { cancelled = true; };
  }, [page, portalCheckNonce]);

  const renderPortalGate = () => (
    portalCheck === "unavailable" ? (
      <div role="alert" className="min-h-screen flex items-center justify-center px-6">
        <div className="max-w-md text-center space-y-4">
          <h2 className="text-xl font-semibold">We can't verify your session right now</h2>
          <p className="text-sm text-slate-400">The service is temporarily unavailable. Please try again in a few minutes.</p>
          <div className="flex gap-3 justify-center">
            <button type="button" onClick={() => setPortalCheckNonce((n) => n + 1)} className="px-4 py-2 rounded-lg bg-amber-500 text-black text-sm font-semibold">Retry</button>
            <button type="button" onClick={() => navigateTo("landing")} className="px-4 py-2 rounded-lg border border-slate-500 text-sm">Back to home</button>
          </div>
        </div>
      </div>
    ) : <PageLoading />
  );

  // Protected Route Guard for Expert Portal
  useEffect(() => {
    if (page === "expert") {
      try {
        localStorage.setItem("current_user_role", "expert");
        setUserRole("expert");
      } catch {}
    }
  }, [page]);

  // MongoDB experts & pending verifications state
  const [experts, setExperts] = useState<ExpertDoc[]>([]);
  const [expertsLoaded, setExpertsLoaded] = useState(false);
  const [pendingVerifications, setPendingVerifications] = useState<any[]>([]);

  useEffect(() => {
    // EGRESS FIX: this effect used to run every 1.5 s on EVERY page and download the whole
    // experts table (incl. base64 files) three times per tick — ~1.7 GB per hour per open tab.
    // Now: one load on mount, a refresh every 60 s only while the tab is visible, and
    // event-driven refreshes collapsed by a debounce. Reads are cached (src/lib/requestCache.ts)
    // and the admin-only KYC queue is only fetched on admin pages.
    const needsPendingQueue = page === "owner" || isAdminPortal;
    const refreshData = async () => {
      try {
        const [freshExperts, freshPendings] = await Promise.all([
          mongoDB.getExperts(),
          needsPendingQueue ? mongoDB.getPendingVerifications() : Promise.resolve(null)
        ]);
        setExperts(Array.isArray(freshExperts) ? freshExperts : []);
        setExpertsLoaded(true);
        if (freshPendings !== null) {
          setPendingVerifications(Array.isArray(freshPendings) ? freshPendings : []);
        }

        setExpertProfile((prev: any) => {
          if (!prev) return prev;
          // EGRESS FIX: when nobody is logged in, expertProfile is the built-in demo profile
          // (DEFAULT_EXPERT_FALLBACK, "Sunita Rao"). Every anonymous visitor used to look up its
          // verification status in the database. Only check it for a real logged-in expert.
          let hasLoggedInExpert = false;
          try {
            hasLoggedInExpert = Boolean(
              localStorage.getItem(isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert")
            );
          } catch {}
          if (!hasLoggedInExpert || (prev.id === DEFAULT_EXPERT_FALLBACK.id && prev.email === DEFAULT_EXPERT_FALLBACK.email)) {
            return prev;
          }
          const queryKey = (prev.email || prev.id || prev.name || "").toLowerCase().trim();
          if (!queryKey) return prev;

          // Asynchronously query live single-source-of-truth audit status from database
          mongoDB.getAuditStatus(queryKey).then((statusRes) => {
            setExpertProfile((curr: any) => {
              if (!curr) return curr;
              const currEmail = curr.email?.toLowerCase().trim();
              const currId = curr.id?.toLowerCase().trim();
              const currName = curr.name?.toLowerCase().trim();
              const isMatch = (
                (currEmail && (queryKey === currEmail || statusRes.expert?.email?.toLowerCase().trim() === currEmail || statusRes.applicant?.email?.toLowerCase().trim() === currEmail)) ||
                (currId && (queryKey === currId || statusRes.expert?.id?.toLowerCase().trim() === currId || statusRes.applicant?.id?.toLowerCase().trim() === currId)) ||
                (currName && (queryKey === currName || statusRes.expert?.name?.toLowerCase().trim() === currName || statusRes.applicant?.name?.toLowerCase().trim() === currName))
              );
              if (!isMatch) return curr;
              if (!statusRes || statusRes.verified === undefined) return curr;

              if (
                curr.verified === statusRes.verified &&
                curr.verificationStatus === statusRes.verificationStatus &&
                curr.rejected === statusRes.rejected &&
                (!statusRes.expert || statusRes.expert.rate === curr.rate)
              ) {
                return curr;
              }

              const updated = {
                ...curr,
                ...(statusRes.expert || {}),
                email: curr.email || statusRes.expert?.email || statusRes.applicant?.email,
                verified: statusRes.verified,
                is_verified: statusRes.verified,
                verificationStatus: statusRes.verificationStatus,
                rejected: statusRes.rejected
              };
              const activeKey = isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert";
              try { localStorage.setItem(activeKey, JSON.stringify(updated)); } catch {}
              return updated;
            });
          });

          return prev;
        });
      } catch {}
    };

    refreshData();
    // Many events can fire at once (focus + storage + mongo_db_updated); run ONE refresh 400 ms
    // after the last of them instead of one per event.
    const debouncedRefresh = debounce(refreshData, 400);
    const unsub = mongoDB.subscribe(() => debouncedRefresh());
    const stopPolling = startVisibleInterval(refreshData, 60_000);
    window.addEventListener("focus", debouncedRefresh);
    window.addEventListener("mongo_db_updated", debouncedRefresh);

    return () => {
      unsub();
      stopPolling();
      debouncedRefresh.cancel();
      window.removeEventListener("focus", debouncedRefresh);
      window.removeEventListener("mongo_db_updated", debouncedRefresh);
    };
  }, [page, isAdminPortal]);

  // Sanitize any stale hardcoded reviews so newly registered experts start with 0 reviews
  useEffect(() => {
    try {
      const rawRevs = localStorage.getItem("app_platform_reviews");
      if (rawRevs) {
        const parsed = JSON.parse(rawRevs);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter((r: any) => 
            r && r.id !== "rev-2" && !(r.expertName === "JK" && r.comment?.includes("thirty years of real shop-floor"))
          );
          if (cleaned.length !== parsed.length) {
            localStorage.setItem("app_platform_reviews", JSON.stringify(cleaned));
            window.dispatchEvent(new CustomEvent("app_platform_reviews_updated", { detail: cleaned }));
          }
        }
      }
      ["jk", "jk@registry.com"].forEach((k) => {
        const staleKey = `expert_reviews_${k}`;
        const stale = localStorage.getItem(staleKey);
        if (stale && stale.includes("thirty years of real shop-floor")) {
          localStorage.removeItem(staleKey);
        }
      });
    } catch {}
  }, []);

  // QA BLOG-001 / SEO-001: per-page title, description, canonical and OG tags. Portals, login and
  // unknown URLs are noindex. Blog articles set their own tags in MentoraBlogsPage.
  useEffect(() => {
    // QA SEO-002/004/005: titles, descriptions and the canonical path come from src/seo/routeMeta.json
    // (also used by the build-time pre-render), never from the address bar.
    if (page === "blogs" && blogSlug) return; // the article view sets its own tags
    const all = ROUTE_META.pages as Record<string, { path: string; title?: string; description?: string; noindex?: boolean }>;
    const m = all[page] || { ...all["not-found"] };
    const crumbs = page === "landing" || m.noindex ? null : breadcrumbLd(SITE_URL, [{ name: m.title || SITE_NAME, path: m.path }]);
    setPageMeta({
      title: m.title || undefined,
      description: m.description,
      noindex: Boolean(m.noindex),
      path: m.path,
      jsonLd: page === "landing" ? organizationLd(SITE_URL, SITE_NAME) : crumbs
    });
  }, [page, blogSlug]);

  // Listen for browser popstate / back / forward navigation and sync route
  useEffect(() => {
    const handleRouteSync = () => {
      try {
        const route = parseRouteFromLocation();
        setIsAdminPortal(route.isAdmin);
        setPage(route.page);
        setBlogSlug(route.blogSlug);

        if (route.isAdmin) {
          const adminRole = localStorage.getItem("admin_user_role") || "admin";
          setUserRole(adminRole);
        } else {
          const publicRole = localStorage.getItem("current_user_role");
          const normRole = normalizeRole(publicRole);
          if (publicRole && ["client", "expert"].includes(normRole)) {
            setUserRole(normRole);
          }
        }

        const clientKey = route.isAdmin ? "admin_logged_in_client" : "current_logged_in_client";
        const savedClient = localStorage.getItem(clientKey);
        if (savedClient) {
          try {
            const parsed = JSON.parse(savedClient);
            if (parsed && (parsed.email || parsed.name)) {
              setClientProfile(parsed);
            }
          } catch {}
        }
      } catch {}
    };

    window.addEventListener("popstate", handleRouteSync);
    return () => {
      window.removeEventListener("popstate", handleRouteSync);
    };
  }, []);

  // Dynamic User Profiles State (Separated for Admin and Public Portals)
  const [clientProfile, setClientProfile] = useState<any>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const isAdminUrl = params.get("portal") === "admin" || window.location.hash === "#admin";
      const clientKey = isAdminUrl ? "admin_logged_in_client" : "current_logged_in_client";
      const saved = localStorage.getItem(clientKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && (parsed.email || parsed.name)) return parsed;
      }
    } catch {}
    return DEFAULT_CLIENT_FALLBACK;
  });

  useEffect(() => {
    try {
      const clientKey = isAdminPortal ? "admin_logged_in_client" : "current_logged_in_client";
      if (clientProfile && userRole === "client") {
        localStorage.setItem(clientKey, JSON.stringify(clientProfile));
      }
    } catch {}
  }, [clientProfile, userRole, isAdminPortal]);

  const [expertProfile, setExpertProfile] = useState<any>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const isAdminUrl = params.get("portal") === "admin" || window.location.hash === "#admin";
      const expertKey = isAdminUrl ? "admin_logged_in_expert" : "current_logged_in_expert";
      const saved = localStorage.getItem(expertKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && (parsed.name || parsed.id)) return parsed;
      }
    } catch {}
    return DEFAULT_EXPERT_FALLBACK;
  });

  useEffect(() => {
    try {
      const expertKey = isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert";
      if (expertProfile && userRole === "expert") {
        localStorage.setItem(expertKey, JSON.stringify(expertProfile));
      }
    } catch {}
  }, [expertProfile, userRole, isAdminPortal]);

  // Modals state
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<"signup" | "login">("signup");
  const [authInitialRole, setAuthInitialRole] = useState<string>("client");
  const [showMongoModal, setShowMongoModal] = useState(false);
  const [selectedExpertForProfile, setSelectedExpertForProfile] = useState<ExpertDoc | null>(null);
  const [selectedExpertForBooking, setSelectedExpertForBooking] = useState<ExpertDoc | null>(null);
  // Global state to trigger ProjectReviewRequestModal inside ClientPage from landing/App level
  const [pendingProjectReviewExpert, setPendingProjectReviewExpert] = useState<any | null>(null);

  const handleOpenAuth = (mode: "signup" | "login" = "signup", role: string = "client") => {
    setAuthInitialMode(mode);
    setAuthInitialRole(role);
    setShowAuthModal(true);
  };

  const handleLogout = () => {
    setUserRole(null);

    try {
      if (isAdminPortal || userRole === "admin") {
        mongoDB.adminLogout(); // revokes the server session; the token is read synchronously by fetch
        clearSessionToken();
        localStorage.removeItem("admin_token");
        sessionStorage.removeItem("admin_token");
        localStorage.removeItem("admin_user_role");
        localStorage.removeItem("admin_logged_in_client");
        localStorage.removeItem("admin_logged_in_expert");
        localStorage.removeItem("current_admin_authenticated");
        localStorage.removeItem("current_admin_page");
        setIsAdminPortal(false);
        navigateTo("login");
      } else {
        void fetch('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => {});
        if (hasStoredSupabaseSession()) void getSupabase().then(client => client.auth.signOut()).catch(() => {});
        clearSessionToken(); // server session for /api calls (src/lib/apiAuth.ts)
        localStorage.removeItem("current_user_role");
        localStorage.removeItem("current_logged_in_client");
        localStorage.removeItem("current_logged_in_expert");
        localStorage.setItem("current_page", "landing");
        navigateTo("landing");
      }
    } catch {}
  };

  useEffect(() => {
    if (page !== 'landing' || (userRole !== 'client' && userRole !== 'expert')) return;
    const controller = new AbortController();
    fetch('/api/auth/me', { signal: controller.signal, cache: 'no-store' }).then(response => {
      if (!controller.signal.aborted && [401, 403, 404].includes(response.status)) handleLogout();
    }).catch(() => {});
    return () => controller.abort();
  }, [page, userRole]);

  const handleSuccessLogin = async (role: string, userData: any) => {
    const normalizedRole = normalizeRole(role);
    setUserRole(normalizedRole);
    setShowAuthModal(false);

    if (normalizedRole === "client") {
      setIsAdminPortal(false);
      try {
        localStorage.setItem("current_user_role", "client");
      } catch {}

      const emailKey = (userData?.email || "guest").toLowerCase();
      const storageKey = `client_upcoming_${emailKey}`;
      const walletStorageKey = `client_wallet_${emailKey}`;

      const existing = localStorage.getItem(storageKey);
      if (existing) {
        try {
          const cleaned = sanitizeBookings(JSON.parse(existing));
          localStorage.setItem(storageKey, JSON.stringify(cleaned));
        } catch {
          localStorage.setItem(storageKey, JSON.stringify([]));
        }
      } else {
        localStorage.setItem(storageKey, JSON.stringify([]));
      }
      const clientData = {
        id: userData?.id || userData?.user_id || `usr-${emailKey}`,
        name: userData?.name || userData?.full_name || "",
        company: userData?.company || "",
        email: userData?.email || "",
        phone: userData?.phone || "",
        field: userData?.field || "",
        bio: userData?.bio || "",
        initials: userData?.name ? userData.name.split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2) : String(userData?.email || "").slice(0, 1).toUpperCase()
      };
      setClientProfile(clientData);

      const savedWallet = localStorage.getItem(walletStorageKey);
      const initialLocalBal = savedWallet !== null ? Number(savedWallet) : undefined;
      fetchWalletBalance(clientData.id, emailKey, initialLocalBal).then(res => {
        try {
          localStorage.setItem(walletStorageKey, String(res.balance));
        } catch {}
      }).catch(() => {});

      try {
        const srvBookings = await Promise.race([
          fetchClientBookings(clientData.id, emailKey),
          new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 1500))
        ]);
        if (Array.isArray(srvBookings) && srvBookings.length > 0) {
          localStorage.setItem(storageKey, JSON.stringify(srvBookings));
        }
      } catch {}

      notificationService.syncWithBackend('client', emailKey).catch(() => {});

      try {
        localStorage.setItem("current_logged_in_client", JSON.stringify(clientData));
        localStorage.setItem("current_page", "client");
      } catch {}
      navigateTo("client");
    } else if (normalizedRole === "expert") {
      setIsAdminPortal(false);
      try {
        localStorage.setItem("current_user_role", "expert");
      } catch {}

      const userEmail = (userData?.email || "").toLowerCase().trim();
      const userName = (userData?.name || userData?.full_name || "").toLowerCase().trim();
      const match = (experts || []).find(e => 
        (userEmail && e.email?.toLowerCase().trim() === userEmail) ||
        (userName && e.name?.toLowerCase().trim() === userName)
      );
      const isVerified = match 
        ? Boolean(match.verified === true && match.verificationStatus !== "pending" && !(match as any).rejected) 
        : Boolean(userData?.verified === true && userData?.verificationStatus === "approved" && !userData?.rejected);
      const status = isVerified ? "approved" : (match?.verificationStatus || userData?.verificationStatus || "pending");
      const isRejected = match ? Boolean((match as any).rejected === true || status === "rejected") : Boolean(userData?.rejected === true || status === "rejected");

      const merged = { 
        ...(expertProfile || {}), 
        ...(match || {}),
        ...userData, 
        role: "expert",
        name: userData?.name || userData?.full_name || match?.name || expertProfile?.name || "",
        email: userData?.email || match?.email || expertProfile?.email || "",
        phone: userData?.phone || match?.phone || expertProfile?.phone || "",
        title: userData?.title || match?.title || expertProfile?.title || "Senior Executive Advisor",
        company: userData?.company || match?.company || expertProfile?.company || "",
        field: userData?.field || match?.field || expertProfile?.field || "Finance & Taxation",
        verified: isVerified,
        verificationStatus: status,
        rejected: isRejected,
        rating: match?.rating !== undefined ? Number(match.rating) : (userData?.rating !== undefined ? Number(userData.rating) : 0),
        sessions: match?.sessions !== undefined ? Number(match.sessions) : (match?.total_sessions !== undefined ? Number(match.total_sessions) : (userData?.sessions !== undefined ? Number(userData.sessions) : 0)),
        initials: (userData?.name || userData?.full_name || match?.name || expertProfile?.name || "EX").split(" ").map((n: string) => n[0]).join("").toUpperCase().slice(0, 2) 
      };

      setExpertProfile(merged);
      try {
        localStorage.setItem("current_logged_in_expert", JSON.stringify(merged));
        localStorage.setItem("current_page", "expert");
      } catch {}

      // Pre-load expert bookings so Expert portal displays fresh accepted sessions immediately on login
      const expEmail = userEmail;
      const expId = String(merged.id || '').toLowerCase().trim();
      const acceptedKey = `expert_accepted_sessions_${expEmail}`;
      try {
        const srvExpertBookings = await Promise.race([
          fetchExpertBookings(expId, expEmail, 'all', merged.user_id),
          new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 1500))
        ]);
        if (Array.isArray(srvExpertBookings) && srvExpertBookings.length > 0) {
          const confirmed = srvExpertBookings.filter(b => !b.status?.toLowerCase().includes('pending') && b.status !== 'pending' && !b.status?.toLowerCase().includes('reject'));
          if (confirmed.length > 0) {
            localStorage.setItem(acceptedKey, JSON.stringify(confirmed));
          }
          const pending = srvExpertBookings.filter(b => b.status?.toLowerCase().includes('pending') || b.status === 'pending');
          if (pending.length > 0) {
            localStorage.setItem(`expert_requests_${expEmail}`, JSON.stringify(pending));
          }
        }
      } catch {}

      // Immediately navigate to the Expert Portal page (same mechanism as Client flow)
      navigateTo("expert");

      // Non-blocking background sync so expert verification and fresh directory data stay up to date
      (async () => {
        // PDF 4.3: after an expert signs in, submitExpertVerification(profile) keeps the profile
        // present in the audit data (server-side, own profile only, whitelisted fields).
        mongoDB.submitExpertVerification({ id: merged.id, name: merged.name, title: merged.title, field: merged.field, phone: merged.phone, bio: merged.bio }).catch(() => {});
        try {
          const freshExperts = await mongoDB.getExperts();
          if (Array.isArray(freshExperts) && freshExperts.length > 0) {
            setExperts(freshExperts);
            const freshMatch = freshExperts.find(e => 
              (userEmail && e.email?.toLowerCase().trim() === userEmail) ||
              (userName && e.name?.toLowerCase().trim() === userName)
            );
            if (freshMatch) {
              setExpertProfile((prev: any) => ({ ...prev, ...freshMatch }));
            }
          }
        } catch (syncErr) {
          console.error("Expert directory sync note:", syncErr);
        }
      })();
    } else if (normalizedRole === "admin") {
      setIsAdminPortal(true);
      setUserRole("admin");
      // QA ALL-008: only a token the server issued; the portal guard re-verifies it with the server.
      const token = userData?.token || localStorage.getItem("admin_token") || localStorage.getItem("admin_session_token") || "";
      if (token) try {
        localStorage.setItem("admin_user_role", "admin");
        localStorage.setItem("current_admin_page", "owner");
        localStorage.removeItem("current_user_role");
        localStorage.setItem("admin_token", token);
        sessionStorage.setItem("admin_token", token);
        localStorage.setItem("admin_session_token", token);

        // Pre-fetch platform sessions so admin portal displays immediately
        const srvAdminBookings = await Promise.race([
          fetchAllBookingsForAdmin(),
          new Promise<any[]>((resolve) => setTimeout(() => resolve([]), 1500))
        ]);
        if (Array.isArray(srvAdminBookings) && srvAdminBookings.length > 0) {
          localStorage.setItem("app_platform_sessions", JSON.stringify(srvAdminBookings));
        }
      } catch {}
      navigateTo("owner");
    }
  };

  // After an admin save, reload the (slim) expert list from the database, skipping the cache,
  // so the screen always shows what was really saved. These handlers used to call
  // setExperts(updated) with a { success, expert } object instead of a list — the old 1.5 s
  // poll hid that bug by overwriting it a moment later. Failed saves are now reported.
  const reloadExpertsAfterSave = async (saveResult: any): Promise<any[]> => {
    if (saveResult && saveResult.success === false) {
      console.error("[admin] save failed:", saveResult.error);
      alert(`❌ Could not save the change: ${saveResult.error || "unknown error"}. Please try again.`);
    }
    const fresh = await mongoDB.getExperts({ force: true });
    setExperts(Array.isArray(fresh) ? fresh : []);
    return Array.isArray(fresh) ? fresh : [];
  };

  const handleUpdateExpertMarkup = async (expId: string, base: number, markup: number) => {
    const updated = await mongoDB.saveExpertMarkup(expId, base, markup);
    await reloadExpertsAfterSave(updated);
  };

  const handleToggleFeatured = async (expId: string, featured: boolean) => {
    const updated = await mongoDB.toggleFeaturedOnLanding(expId, featured);
    await reloadExpertsAfterSave(updated);
  };

  const handleUpdateHeroSpotlight = async (expId: string, heroSpotlight: boolean, heroPosition?: "top" | "bottom") => {
    const updated = await mongoDB.updateHeroSpotlightCard(expId, heroSpotlight, heroPosition);
    await reloadExpertsAfterSave(updated);
  };

  const handleUpdatePhotoUrl = async (expId: string, imgUrl: string) => {
    const updated = await mongoDB.updateExpertProfile(expId, { img: imgUrl });
    await reloadExpertsAfterSave(updated);
  };

  const handleApproveVerification = async (item: any) => {
    const res = await mongoDB.approvePendingVerification(item);
    if (Array.isArray(res?.experts)) setExperts(res.experts);
    if (Array.isArray(res?.pendingVerifications)) setPendingVerifications(res.pendingVerifications);

    const itemEmail = item?.email?.toLowerCase().trim();
    const itemName = item?.name?.toLowerCase().trim();
    const itemId = item?.id;

    setExpertProfile((prev: any) => {
      const prevEmail = prev?.email?.toLowerCase().trim();
      const prevName = prev?.name?.toLowerCase().trim();
      const prevId = prev?.id;

      const isMatch = (
        (prevEmail && itemEmail && prevEmail === itemEmail) ||
        (prevId && itemId && prevId === itemId) ||
        (prevName && itemName && prevName === itemName)
      );

      if (prev && isMatch) {
        const updated = { 
          ...prev, 
          email: prev.email || item.email,
          verified: true, 
          verificationStatus: "approved", 
          rejected: false 
        };
        const activeKey = isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert";
        try { localStorage.setItem(activeKey, JSON.stringify(updated)); } catch {}
        return updated;
      }
      return prev;
    });

    try {
      const pubRaw = localStorage.getItem("current_logged_in_expert");
      if (pubRaw) {
        const parsed = JSON.parse(pubRaw);
        const parsedEmail = parsed?.email?.toLowerCase().trim();
        const isMatch = (
          (parsedEmail && itemEmail && parsedEmail === itemEmail) ||
          (parsed.id && itemId && parsed.id === itemId) ||
          (parsed.name && itemName && parsed.name?.toLowerCase().trim() === itemName)
        );
        if (isMatch) {
          localStorage.setItem("current_logged_in_expert", JSON.stringify({ 
            ...parsed, 
            email: parsed.email || item.email,
            verified: true, 
            verificationStatus: "approved", 
            rejected: false 
          }));
        }
      }
    } catch {}

    // Broadcast cross-tab instant synchronization
    localStorage.setItem("mongo_last_admin_action", Date.now().toString());
    window.dispatchEvent(new CustomEvent("mongo_db_updated"));

    notificationService.add({
      target: "expert",
      recipientId: item.email || item.name,
      type: "verification",
      title: "Credentials Approved & Profile Verified!",
      message: `Congratulations ${item.name}! Your professional credentials & certificates have been verified. Your profile is now live!`,
      actionLink: "expert"
    });

    // Notification engine event (PDF 10 / E10: expert_kyc_approved on the Admin KYC decision).
    notificationEngine.trigger("expert_kyc_approved", {
      recipientId: item.email || item.name,
      recipientName: item.name,
      recipientType: "expert",
      expertName: item.name,
      actionLink: "expert"
    }).catch(() => {});

    confetti({ particleCount: 70, spread: 60, origin: { y: 0.5 } });
    alert(`✅ Admin Approval Complete!\nExpert "${item.name}" approved. PDF documents verified. Saved and now visible to clients.`);
  };

  const handleResetPendingQueue = async () => {
    const { queue, seeded, demoOff } = await mongoDB.resetPendingQueue();
    setPendingVerifications(queue);
    localStorage.setItem("mongo_last_admin_action", Date.now().toString());
    window.dispatchEvent(new CustomEvent("mongo_db_updated"));
    confetti({ particleCount: 40, spread: 50, origin: { y: 0.5 } });
    alert(seeded
      ? `✅ DEMO MODE: ${seeded} labelled sample applicants are in the verification queue.`
      : demoOff
        ? "Queue reloaded from the server. Sample applicants are only added in DEMO_MODE (never in production)."
        : "Queue reloaded from the server.");
  };

  const handleDemoteToAuditQueue = async (expId: string) => {
    const res = await mongoDB.demoteExpertToAuditQueue(expId);
    if (Array.isArray(res?.experts)) setExperts(res.experts);
    if (Array.isArray(res?.pendingVerifications)) setPendingVerifications(res.pendingVerifications);

    const targetExp = Array.isArray(res?.experts) ? res.experts.find(e => e.id === expId || e.name.toLowerCase().trim() === expId.toLowerCase().trim()) : null;
    const targetEmail = targetExp?.email?.toLowerCase().trim();
    const targetName = targetExp?.name?.toLowerCase().trim();

    setExpertProfile((prev: any) => {
      const prevEmail = prev?.email?.toLowerCase().trim();
      const prevName = prev?.name?.toLowerCase().trim();
      const prevId = prev?.id;

      const isMatch = (
        prevId === expId ||
        (targetEmail && prevEmail && targetEmail === prevEmail) ||
        (targetName && prevName && targetName === prevName) ||
        prevName === expId.toLowerCase().trim()
      );

      if (prev && isMatch) {
        const updated = { ...prev, verified: false, verificationStatus: "pending", rejected: false };
        const activeKey = isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert";
        try { localStorage.setItem(activeKey, JSON.stringify(updated)); } catch {}
        return updated;
      }
      return prev;
    });

    try {
      const pubRaw = localStorage.getItem("current_logged_in_expert");
      if (pubRaw) {
        const parsed = JSON.parse(pubRaw);
        const parsedEmail = parsed?.email?.toLowerCase().trim();
        const isMatch = (
          parsed.id === expId ||
          (targetEmail && parsedEmail && targetEmail === parsedEmail) ||
          (targetName && parsed.name && targetName === parsed.name.toLowerCase().trim()) ||
          parsed.name?.toLowerCase().trim() === expId.toLowerCase().trim()
        );
        if (isMatch) {
          localStorage.setItem("current_logged_in_expert", JSON.stringify({
            ...parsed,
            verified: false,
            verificationStatus: "pending",
            rejected: false
          }));
        }
      }
    } catch {}

    localStorage.setItem("mongo_last_admin_action", Date.now().toString());
    window.dispatchEvent(new CustomEvent("mongo_db_updated"));
    confetti({ particleCount: 30, spread: 40, origin: { y: 0.5 } });
    alert(`⚡ Admin Action:\nExpert moved back into Document Audit & Verification Queue!`);
  };

  const handleDeleteExpert = async (expId: string) => {
    const targetInPending = pendingVerifications.find(p => p.id === expId || p.name.toLowerCase().trim() === expId.toLowerCase().trim());
    const targetEmail = targetInPending?.email?.toLowerCase().trim();
    const targetName = targetInPending?.name?.toLowerCase().trim();

    const res = await mongoDB.rejectPendingVerification(expId);
    if (Array.isArray(res?.experts)) setExperts(res.experts);
    if (Array.isArray(res?.pendingVerifications)) setPendingVerifications(res.pendingVerifications);

    setExpertProfile((prev: any) => {
      const prevEmail = prev?.email?.toLowerCase().trim();
      const prevName = prev?.name?.toLowerCase().trim();
      const prevId = prev?.id;

      const isMatch = (
        prevId === expId ||
        (targetEmail && prevEmail && targetEmail === prevEmail) ||
        (targetName && prevName && targetName === prevName) ||
        prevName === expId.toLowerCase().trim()
      );

      if (prev && isMatch) {
        const updated = { ...prev, verified: false, verificationStatus: "rejected", rejected: true };
        const activeKey = isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert";
        try { localStorage.setItem(activeKey, JSON.stringify(updated)); } catch {}
        return updated;
      }
      return prev;
    });

    try {
      const pubRaw = localStorage.getItem("current_logged_in_expert");
      if (pubRaw) {
        const parsed = JSON.parse(pubRaw);
        const parsedEmail = parsed?.email?.toLowerCase().trim();
        const isMatch = (
          parsed.id === expId ||
          (targetEmail && parsedEmail && targetEmail === parsedEmail) ||
          (targetName && parsed.name && targetName === parsed.name.toLowerCase().trim()) ||
          parsed.name?.toLowerCase().trim() === expId.toLowerCase().trim()
        );
        if (isMatch) {
          localStorage.setItem("current_logged_in_expert", JSON.stringify({
            ...parsed,
            verified: false,
            verificationStatus: "rejected",
            rejected: true
          }));
        }
      }
    } catch {}

    localStorage.setItem("mongo_last_admin_action", Date.now().toString());
    window.dispatchEvent(new CustomEvent("mongo_db_updated"));
    confetti({ particleCount: 30, spread: 40, origin: { y: 0.5 } });
    alert(`❌ Admin Governance: Expert audit rejected / removed from Client listings.`);
  };

  const handleToggleVerification = async (expId: string, verified: boolean) => {
    const updated = await reloadExpertsAfterSave(await mongoDB.toggleExpertVerification(expId, verified));


    const targetExp = updated.find(e => e.id === expId || e.name.toLowerCase().trim() === expId.toLowerCase().trim());
    const targetEmail = targetExp?.email?.toLowerCase().trim();
    const targetName = targetExp?.name?.toLowerCase().trim();

    setExpertProfile((prev: any) => {
      const prevEmail = prev?.email?.toLowerCase().trim();
      const prevName = prev?.name?.toLowerCase().trim();
      const prevId = prev?.id;

      const isMatch = (
        prevId === expId ||
        (targetEmail && prevEmail && targetEmail === prevEmail) ||
        (targetName && prevName && targetName === prevName) ||
        prevName === expId.toLowerCase().trim()
      );

      if (prev && isMatch) {
        const updatedProf = { 
          ...prev, 
          verified, 
          verificationStatus: verified ? "approved" : "rejected", 
          rejected: !verified 
        };
        const activeKey = isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert";
        try { localStorage.setItem(activeKey, JSON.stringify(updatedProf)); } catch {}
        return updatedProf;
      }
      return prev;
    });

    try {
      const pubRaw = localStorage.getItem("current_logged_in_expert");
      if (pubRaw) {
        const parsed = JSON.parse(pubRaw);
        const parsedEmail = parsed?.email?.toLowerCase().trim();
        const isMatch = (
          parsed.id === expId ||
          (targetEmail && parsedEmail && targetEmail === parsedEmail) ||
          (targetName && parsed.name && targetName === parsed.name.toLowerCase().trim()) ||
          parsed.name?.toLowerCase().trim() === expId.toLowerCase().trim()
        );
        if (isMatch) {
          localStorage.setItem("current_logged_in_expert", JSON.stringify({
            ...parsed,
            verified,
            verificationStatus: verified ? "approved" : "rejected",
            rejected: !verified
          }));
        }
      }
    } catch {}

    localStorage.setItem("mongo_last_admin_action", Date.now().toString());
    window.dispatchEvent(new CustomEvent("mongo_db_updated"));
  };

  const handleUpdateExpertProfile = async (updatedProfile: any) => {
    const isApproved = updatedProfile.verified === true && updatedProfile.verificationStatus === "approved" && !updatedProfile.rejected;
    const isRejected = updatedProfile.rejected === true || updatedProfile.verificationStatus === "rejected";
    const status = isApproved ? "approved" : (isRejected ? "rejected" : "pending");
    const finalProfile = { 
      ...updatedProfile, 
      verified: isApproved, 
      verificationStatus: status, 
      rejected: isRejected 
    };

    // Profile change audit log and realtime broadcast to Admin KYC desk
    try {
      const expId = finalProfile.id;
      const fieldsToCheck = [
        { key: 'baseRate', label: 'Base Rate', prefix: '₹' },
        { key: 'projectRate', label: 'Project Review Price', prefix: '₹' },
        { key: 'title', label: 'Professional Title' },
        { key: 'field', label: 'Domain Field' },
        { key: 'years', label: 'Experience Years' },
        { key: 'phone', label: 'Phone Number' },
        { key: 'bio', label: 'Executive Bio' },
      ];

      for (const f of fieldsToCheck) {
        const oldV = expertProfile ? expertProfile[f.key] : undefined;
        const newV = finalProfile[f.key];
        if (oldV !== undefined && newV !== undefined && String(oldV) !== String(newV)) {
          fetch('/api/expert/profile-change', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              expertId: expId,
              fieldName: f.key,
              oldValue: oldV,
              newValue: newV,
              changedBy: 'expert'
            })
          }).catch(() => {});

          void sendRealtimeBroadcast('admin-kyc-desk', 'expert_profile_updated', {
              expertId: expId,
              fieldName: f.key,
              oldValue: oldV,
              newValue: newV,
              expertName: finalProfile.name
            });
        }
      }
    } catch (diffErr) {
      console.warn('Profile diff broadcast error:', diffErr);
    }

    setExpertProfile(finalProfile);
    const expertKey = isAdminPortal ? "admin_logged_in_expert" : "current_logged_in_expert";
    try {
      localStorage.setItem(expertKey, JSON.stringify(finalProfile));
    } catch {}

    const res = await mongoDB.submitExpertVerification(finalProfile);
    if (Array.isArray(res?.experts)) setExperts(res.experts);
    if (Array.isArray(res?.pendingVerifications)) setPendingVerifications(res.pendingVerifications);
    if (typeof finalProfile.projectRate === 'number') {
      const safeProjectRate = Math.max(0, Math.min(2000, finalProfile.projectRate));
      await mongoDB.updateProjectReviewPrice(finalProfile.id, safeProjectRate, 'expert', finalProfile.id, finalProfile.email);
    }

    confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } });
    alert(`✅ Profile and rates saved.\nAll profile details for "${finalProfile.name}" have been updated.`);
  };

  return (
    <div className={theme === "light" ? "theme-light min-h-screen" : "theme-dark min-h-screen"}>
      <ProtoBar
        page={page}
        setPage={navigateTo}
        userRole={userRole}
        recipientId={userRole === "client" ? clientProfile?.email : (expertProfile?.email || expertProfile?.name)}
        onOpenMongoModal={() => setShowMongoModal(true)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        isAdminPortal={isAdminPortal}
        onLogout={handleLogout}
      />

      {page === "landing" && (
        <Landing
          setPage={navigateTo}
          onOpenAuth={handleOpenAuth}
          experts={expertsLoaded ? experts : undefined}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          userRole={userRole}
          onLogout={handleLogout}
          onViewDossier={(exp) => setSelectedExpertForProfile(exp)}
        />
      )}

      {(page === "privacy" || page === "terms" || page === "refund-policy" || page === "contact" || page === "not-found") && (
        <Suspense fallback={<PageLoading />}>
          <LegalPage doc={page as LegalDoc} theme={theme} onHome={() => navigateTo("landing")} />
        </Suspense>
      )}

      {page === "about" && (
        <Suspense fallback={<PageLoading />}>
        <MentoraAboutPage
          setPage={navigateTo}
          onOpenAuth={handleOpenAuth}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          userRole={userRole}
          onLogout={handleLogout}
        />
        </Suspense>
      )}

      {page === "blogs" && (
        <Suspense fallback={<PageLoading />}>
        <MentoraBlogsPage
          setPage={(p, s) => navigateTo(p, false, s)}
          initialSlug={blogSlug}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          userRole={userRole}
          onLogout={handleLogout}
          onOpenAuth={handleOpenAuth}
        />
        </Suspense>
      )}

      {page === "login" && (
        <AuthPage standalone
          onClose={() => navigateTo((prevPageRef.current && prevPageRef.current !== "expert" && prevPageRef.current !== "owner") ? prevPageRef.current : "landing")}
          onSuccessLogin={handleSuccessLogin}
          initialMode="login"
          initialRole={userRole || "client"}
          theme={theme}
        />
      )}

      {page === "client" && portalCheck !== "ok" && renderPortalGate()}
      {page === "client" && portalCheck === "ok" && (
        <ClientPage
          setPage={navigateTo}
          clientProfile={clientProfile || DEFAULT_CLIENT_FALLBACK}
          onUpdateClientProfile={(updated) => {
            // PDF 20 / C4: the edited profile is saved (browser copy + users table), not only
            // kept in React state, so it survives a reload.
            setClientProfile(updated);
            try { localStorage.setItem("current_logged_in_client", JSON.stringify(updated)); } catch {}
            fetch("/api/auth/profile", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ name: updated?.name, phone: updated?.phone, bio: updated?.bio, company: updated?.company })
            })
              .then(r => r.json().catch(() => ({})))
              .then((res: any) => { if (res && res.success === false) alert(`⚠️ Profile saved on this device only: ${res.error || "server error"}`); })
              .catch(() => {});
          }}
          experts={experts}
          pendingVerifications={pendingVerifications}
          userRole={userRole || "client"}
          onRequireAuth={() => handleOpenAuth("signup", "client")}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onLogout={handleLogout}
          initialExpertForProjectReview={pendingProjectReviewExpert}
          onProjectReviewExpertConsumed={() => setPendingProjectReviewExpert(null)}
        />
      )}

      {page === "expert" && portalCheck !== "ok" && renderPortalGate()}
      {page === "expert" && portalCheck === "ok" && (
        <ExpertPage
          setPage={navigateTo}
          expertProfile={expertProfile || DEFAULT_EXPERT_FALLBACK}
          onUpdateExpertProfile={handleUpdateExpertProfile}
          experts={experts}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onLogout={handleLogout}
        />
      )}

      {page === "owner" && portalCheck !== "ok" && renderPortalGate()}
      {page === "owner" && portalCheck === "ok" && userRole === "admin" && (
        <Suspense fallback={<PageLoading />}>
        <AdminGovernancePortal
          setPage={navigateTo}
          experts={experts || []}
          pendingVerifications={pendingVerifications || []}
          onUpdateExpertMarkup={handleUpdateExpertMarkup}
          onOpenMongoModal={() => setShowMongoModal(true)}
          onToggleFeatured={handleToggleFeatured}
          onUpdateHeroSpotlight={handleUpdateHeroSpotlight}
          onUpdatePhotoUrl={handleUpdatePhotoUrl}
          onApproveVerification={handleApproveVerification}
          onDeleteExpert={handleDeleteExpert}
          onToggleVerification={handleToggleVerification}
          onDemoteToAuditQueue={handleDemoteToAuditQueue}
          onResetPendingQueue={handleResetPendingQueue}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onLogout={handleLogout}
        />
        </Suspense>
      )}

      {page === "owner" && userRole !== "admin" && (typeof window !== "undefined" && localStorage.getItem("admin_user_role") !== "admin") && (
        <AuthPage
          onClose={() => navigateTo(userRole === "client" ? "client" : userRole === "expert" ? "expert" : "landing")}
          onSuccessLogin={handleSuccessLogin}
          initialMode="login"
          initialRole={userRole || "client"}
          theme={theme}
        />
      )}

      {/* Floating ChatGPT-Style Intelligent Assistant Chatbot (Only for Public / Client Portals) */}
      {page !== "owner" && (
        <AIChatbotWidget
          userRole={userRole}
          onBookExpert={(exp) => {
            navigateTo("client");
            setSelectedExpertForBooking(exp);
          }}
          onViewDossier={(exp) => setSelectedExpertForProfile(exp)}
          onRequireAuth={() => handleOpenAuth("signup", "client")}
          theme={theme}
        />
      )}

      {/* Auth Modal */}
      {showAuthModal && (
        <AuthPage
          onClose={() => setShowAuthModal(false)}
          onSuccessLogin={handleSuccessLogin}
          initialMode={authInitialMode}
          initialRole={authInitialRole}
          theme={theme}
        />
      )}

      {/* Supabase connection modal */}
      {showMongoModal && (
        <SupabaseSetupModal onClose={() => setShowMongoModal(false)} />
      )}

      {/* Full Profile Dossier Modal */}
      {selectedExpertForProfile && (
        <ExpertProfileModal
          expert={selectedExpertForProfile}
          onClose={() => setSelectedExpertForProfile(null)}
          onBook={(exp) => {
            setSelectedExpertForProfile(null);
            if (!userRole) {
              handleOpenAuth("signup", "client");
            } else {
              setSelectedExpertForBooking(exp);
            }
          }}
          theme={theme}
        />
      )}

      {/* Booking Modal */}
      {selectedExpertForBooking && (
        <BookingModal
          expert={selectedExpertForBooking}
          onClose={() => setSelectedExpertForBooking(null)}
          theme={theme}
          clientProfile={clientProfile}
          onBookSuccess={async (newBooking: any, cost: number, serverPaid?: { balance: number; booking: any }) => {
            // DATA-01: the booking row, the slot lock and the wallet debit were all written by
            // POST /api/bookings/checkout. Here we only mirror that result into this page; we never
            // write the booking a second time (that second write used to fail and free the paid slot).
            const serverRow = serverPaid?.booking ? normalizeBooking(serverPaid.booking) : null;
            const bookingWithClient = {
              ...newBooking,
              client: newBooking.client || serverRow?.client_name || clientProfile?.name || "",
              clientEmail: newBooking.clientEmail || clientProfile?.email || ""
            };

            const confirmedBooking = serverRow ? { ...bookingWithClient, ...serverRow, client: serverRow.client_name || bookingWithClient.client, clientEmail: serverRow.client_email || bookingWithClient.clientEmail, expert: serverRow.expert_name || bookingWithClient.expert, when: bookingWithClient.when, type: bookingWithClient.type } : bookingWithClient;
            const emailKey = (clientProfile?.email || "guest").toLowerCase();
            const storageKey = `client_upcoming_${emailKey}`;
            const walletStorageKey = `client_wallet_${emailKey}`;

            const savedBookings = localStorage.getItem(storageKey);
            const prevBookings = savedBookings ? JSON.parse(savedBookings) : [];
            const nextBookings = [confirmedBooking, ...prevBookings.filter((b: any) => b?.id !== confirmedBooking.id)];
            localStorage.setItem(storageKey, JSON.stringify(nextBookings));

            // B1-4: tell the expert's portal (and admin desks) that a booking appeared. Only the id
            // leaves this browser (realtimeBroadcast.ts); the receivers re-read it from the server.
            try { broadcastBookingUpdate({ ...confirmedBooking, id: String(confirmedBooking.id) }); } catch { /* the 5-minute refresh still catches up */ }

            // Show the balance the server returned after the debit (not a local guess).
            if (serverPaid && Number.isFinite(Number(serverPaid.balance))) {
              localStorage.setItem(walletStorageKey, String(Number(serverPaid.balance)));
            }

            // Sync to Admin Meeting & Session OPS Desk
            syncSessionToAdminOps({
              id: confirmedBooking.id,
              client: confirmedBooking.client,
              clientEmail: confirmedBooking.clientEmail,
              expert: confirmedBooking.expert,
              expertEmail: confirmedBooking.expertEmail,
              topic: confirmedBooking.topic,
              when: confirmedBooking.when,
              type: confirmedBooking.type === "hourly" || confirmedBooking.type === "Hourly" ? "Hourly Consultation" : "Project Advisory",
              rate: cost,
              payout: Math.round(cost * 0.85),
              status: "Pending Expert Acceptance",
              isLive: false,
              completed: false,
              meetUrl: "",
              meetCode: ""
            });

            // Sync into expert requests queue
            try {
              const expName = selectedExpertForBooking?.name || bookingWithClient.expert || "";
              const expEmail = selectedExpertForBooking?.email || bookingWithClient.expertEmail || "";
              const expId = selectedExpertForBooking?.id || bookingWithClient.expertId || "";

              const reqItem = {
                id: bookingWithClient.id,
                client: bookingWithClient.client,
                clientEmail: bookingWithClient.clientEmail,
                topic: bookingWithClient.topic,
                when: bookingWithClient.when,
                type: bookingWithClient.type || "Hourly",
                status: "Pending Expert Acceptance",
                rate: cost,
                meetUrl: ""
              };

              const keysToSync = [
                expEmail.toLowerCase().trim(),
                expName.toLowerCase().trim(),
                expId.toLowerCase().trim()
              ].filter(Boolean);

              keysToSync.forEach(k => {
                const reqKey = `expert_requests_${k}`;
                const existingRaw = localStorage.getItem(reqKey);
                const existing = existingRaw ? JSON.parse(existingRaw) : [];
                const updated = [reqItem, ...existing.filter((r: any) => r.id !== reqItem.id)];
                localStorage.setItem(reqKey, JSON.stringify(updated));
              });
            } catch {}

            // Real-time multi-party notifications
            notificationService.add({
              target: "expert",
              recipientId: selectedExpertForBooking?.email || bookingWithClient.expertEmail || bookingWithClient.expert,
              type: "booking",
              title: "New Advisory Session Booked!",
              message: `${bookingWithClient.client || bookingWithClient.clientEmail} booked "${bookingWithClient.topic}" for ${bookingWithClient.when}.`,
              actionLink: "expert"
            });
            notificationService.add({
              target: "client",
              recipientId: bookingWithClient.clientEmail,
              type: "booking",
              title: "Consultation Scheduled!",
              message: `Your session with ${bookingWithClient.expert} on ${bookingWithClient.when} is confirmed.`,
              actionLink: "client"
            });
            notificationService.add({
              target: "admin",
              type: "booking",
              title: "New Platform Booking",
              message: `${bookingWithClient.client || bookingWithClient.clientEmail} booked ${bookingWithClient.expert} (₹${cost}).`,
              actionLink: "owner"
            });

            setSelectedExpertForBooking(null);
            navigateTo("client");
            return { success: true, booking: confirmedBooking };
          }}
          walletBalance={(() => {
            const emailKey = (clientProfile?.email || "guest").toLowerCase();
            const savedWallet = localStorage.getItem(`client_wallet_${emailKey}`);
            const num = savedWallet !== null ? Number(savedWallet) : 0;
            return !isNaN(num) ? num : 0;
          })()}
          onSwitchToProjectReview={(expert: any) => {
            setSelectedExpertForBooking(null);
            setPendingProjectReviewExpert(expert);
            navigateTo("client");
          }}
        />
      )}
    </div>
  );
}
