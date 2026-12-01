import React, { useState, useRef, useEffect, useMemo, Suspense, lazy } from "react";
import { ExpertAvailability } from "../types";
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

import { supabase } from "../supabaseClient";
import { sendRealtimeBroadcast } from "../lib/realtimeBroadcast";
import { clearSessionToken } from "../lib/apiAuth";
import { mongoDB, ExpertDoc, ExpertDocumentsRecord, ExpertDocumentItem, getDocFile } from "../mongoDBService";
import type { DocumentViewerItem } from "../components/DocumentViewerModal";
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
} from "../services/expertDocumentsService";
import { processRazorpayPayment } from "../services/razorpayService";
import { MetalButton } from "../components/ui/metal-button";
import { NotificationCenter } from "../components/NotificationCenter";
import { PasswordResetPanel, ChangePasswordForm } from "../components/PasswordResetPanel";
import { notificationService, NOTIFICATION_EVENT_NAME } from "../services/notificationService";
import { notificationEngine } from "../services/notificationEngine";
import { useDomains } from "../context/DomainsContext";


import { ProjectReviewRecord, ProjectReviewStatus } from "../types";
import { FeatureAccordionShowcase } from "../components/FeatureAccordionShowcase";

// Loaded only when the page is opened (smaller first download for every visitor).
// Portal-only pieces: own chunks, loaded when first shown (P19).
const TrendBars = lazy(() => import("../components/TrendBars"));
const lazyNamed = (load: () => Promise<any>, k: string) => {
  const C = lazy(() => load().then((m) => ({ default: m[k] as React.ComponentType<any> })));
  return (props: any) => (<Suspense fallback={null}><C {...props} /></Suspense>);
};
const DocumentViewerModal = lazyNamed(() => import("../components/DocumentViewerModal"), "DocumentViewerModal");
const ExpertAvailabilityManager = lazyNamed(() => import("../components/ExpertAvailabilityManager"), "ExpertAvailabilityManager");
const ProjectReviewRequestModal = lazyNamed(() => import("../components/ProjectReviewRequestModal"), "ProjectReviewRequestModal");
const ProjectReviewWorkspace = lazyNamed(() => import("../components/ProjectReviewWorkspace"), "ProjectReviewWorkspace");
const AdminGovernancePortal = lazy(() => import("../components/AdminGovernancePortal").then((m) => ({ default: m.AdminGovernancePortal })));
const MentoraAboutPage = lazy(() => import("../components/MentoraAboutPage").then((m) => ({ default: m.MentoraAboutPage })));
const MentoraBlogsPage = lazy(() => import("../components/MentoraBlogsPage").then((m) => ({ default: m.MentoraBlogsPage })));
const PageLoading = () => (
  <div className="min-h-screen flex items-center justify-center text-sm text-slate-400">Loading…</div>
);
import { LandingBackgroundVideo } from "../components/LandingBackgroundVideo";
import { Footer } from "../components/Footer";
import { PremiumNavigationDock, NavItemConfig } from "../components/PremiumNavigationDock";
import { fetchExpertDynamicStats } from "../services/reviewService";
import { FlowWallpaper } from "../components/FlowWallpaper";
import { ExpertBackgroundVideo } from "../components/ExpertBackgroundVideo";
import { motion } from "framer-motion";
import { GlobalButtonMagnification } from "../components/GlobalButtonMagnification";
import {
  createConsultationBooking,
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
} from "../services/consultationBookingService";
import {
  fetchWalletBalance,
  depositWallet,
  deductWallet,
  recordWalletTransaction
} from "../services/walletService";

import mentoraLogoHorizontalLight from "../assets/mentora-logo-horizontal-light.webp";
import mentoraLogoHorizontalDark from "../assets/mentora-logo-horizontal-dark.webp";
import mentoraLogoLight from "../assets/mentora-logo-light.webp";
import mentoraLogoDark from "../assets/mentora-logo-dark.webp";
import mentoraSymbol from "../assets/mentora-symbol.webp";
// Egress-safe polling helpers (skip ticks in hidden tabs, collapse event bursts)
import { startVisibleInterval, debounce } from "../lib/polling";
import { getExpertSlimByKey } from "../services/supabaseExpertiseService";
import { uploadAvatarImage } from "../lib/imageUpload";

// Shared pieces still defined in App.tsx (already loaded when a portal opens).
import { display, body, Logo, ThemeToggle, Pill, Stars, Button3D, TrophyGraphic, EditExpertProfileModal, ExpertProfileModal, syncSessionToAdminOps } from "../App";

/* ---------------------------------------------------------------
   EXPERT PAGE
---------------------------------------------------------------- */
function ExpertPage({ 
  setPage, 
  expertProfile, 
  onUpdateExpertProfile,
  experts,
  theme = "dark",
  onToggleTheme,
  onLogout
}: { 
  setPage: (p: string) => void; 
  expertProfile: any;
  onUpdateExpertProfile: (p: any) => void;
  experts?: ExpertDoc[];
  theme?: "dark" | "light";
  onToggleTheme?: () => void;
  onLogout?: () => void;
}) {
  const expertEmailKey = (expertProfile?.email || "guest_expert").toLowerCase();
  const earningsKey = `expert_earnings_${expertEmailKey}`;
  const walletKey = `expert_wallet_${expertEmailKey}`;
  const trendKey = `expert_trend_${expertEmailKey}`;
  const requestsKey = `expert_requests_${expertEmailKey}`;
  const reviewsKey = `expert_reviews_${expertEmailKey}`;

  const resolvedExpertId = expertProfile?.id || (
    experts?.find(e => 
      (expertProfile?.email && e.email?.toLowerCase() === expertProfile.email.toLowerCase()) || 
      (expertProfile?.name && e.name?.toLowerCase() === expertProfile.name.toLowerCase())
    )?.id
  );

  const [activeExpertTab, setActiveExpertTab] = useState<"sessions" | "availability" | "project_reviews">("sessions");

  // Dedicated Project Review Workflow State (WORKFLOW B)

  // Dynamic Authoritative Project Review Pricing State
  const [currentProjectReviewPrice, setCurrentProjectReviewPrice] = useState<number>(() => {
    if (typeof expertProfile?.projectRate === "number") return expertProfile.projectRate;
    return 1000;
  });
  const [priceInputVal, setPriceInputVal] = useState<string>(() => String(typeof expertProfile?.projectRate === "number" ? expertProfile.projectRate : 1000));
  const [isEditingPRPrice, setIsEditingPRPrice] = useState(false);
  const [isSavingPrice, setIsSavingPrice] = useState(false);
  const [priceFeedbackMsg, setPriceFeedbackMsg] = useState<string | null>(null);

  const loadExpertPRPrice = async () => {
    if (!resolvedExpertId) return;
    const res = await mongoDB.getProjectReviewPricing(resolvedExpertId, false, 'expert');
    if (res.success && typeof res.projectRate === "number") {
      setCurrentProjectReviewPrice(res.projectRate);
      setPriceInputVal(String(res.projectRate));
    }
  };

  useEffect(() => {
    loadExpertPRPrice();
    const handleSync = () => loadExpertPRPrice();
    window.addEventListener('project_review_updated', handleSync);
    window.addEventListener('mongo_db_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('project_review_updated', handleSync);
      window.removeEventListener('mongo_db_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [resolvedExpertId]);

  const handleSavePRPrice = async () => {
    const num = Number(priceInputVal);
    if (priceInputVal === "" || isNaN(num) || num < 0 || num > 2000) {
      setPriceFeedbackMsg("❌ Project Review price must be between ₹0 and ₹2,000.");
      return;
    }
    setIsSavingPrice(true);
    setPriceFeedbackMsg(null);
    const oldPrice = currentProjectReviewPrice;
    const res = await mongoDB.updateProjectReviewPrice(
      resolvedExpertId || expertProfile?.id,
      num,
      'expert',
      resolvedExpertId || expertProfile?.id,
      expertProfile?.email
    );
    setIsSavingPrice(false);
    if (res.success) {
      setCurrentProjectReviewPrice(res.projectRate ?? num);
      setIsEditingPRPrice(false);
      setPriceFeedbackMsg("✅ Price updated and synchronized across all portals!");
      setTimeout(() => setPriceFeedbackMsg(null), 4000);

      // Log profile diff and broadcast in real-time to Admin Document Audit & KYC desk
      try {
        const expId = resolvedExpertId || expertProfile?.id;
        await fetch('/api/expert/profile-change', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expertId: expId,
            fieldName: 'Project Review Price',
            oldValue: `₹${oldPrice}`,
            newValue: `₹${num}`,
            changedBy: 'expert'
          })
        });

        await sendRealtimeBroadcast('admin-kyc-desk', 'expert_profile_updated', {
            expertId: expId,
            fieldName: 'project_rate',
            oldValue: oldPrice,
            newValue: num,
            expertName: expertProfile?.name
          });
      } catch (err) {
        console.warn('Realtime price change broadcast note:', err);
      }
    } else {
      setPriceFeedbackMsg(`❌ ${res.error || "Failed to update price"}`);
    }
  };

  const [expertProjectReviews, setExpertProjectReviews] = useState<ProjectReviewRecord[]>([]);
  const [activeExpertPRWorkspaceId, setActiveExpertPRWorkspaceId] = useState<string | null>(null);
  const [declineReasonModalId, setDeclineReasonModalId] = useState<string | null>(null);
  const [declineReasonText, setDeclineReasonText] = useState("");
  const [isProcessingPRAction, setIsProcessingPRAction] = useState(false);

  const loadExpertProjectReviews = async () => {
    if (!expertProfile?.email && !resolvedExpertId && !expertProfile?.name) return;
    try {
      const list = await mongoDB.getProjectReviews({
        expertId: resolvedExpertId,
        expertEmail: expertProfile?.email,
        expertName: expertProfile?.name,
        role: 'expert'
      });
      setExpertProjectReviews(Array.isArray(list) ? list : (Array.isArray((list as any)?.projectReviews) ? (list as any).projectReviews : []));
    } catch {
      setExpertProjectReviews([]);
    }
  };

  useEffect(() => {
    loadExpertProjectReviews();
    const handlePRUpdate = () => loadExpertProjectReviews();
    window.addEventListener('project_review_updated', handlePRUpdate);
    window.addEventListener('storage', handlePRUpdate);
    const interval = startVisibleInterval(loadExpertProjectReviews, 60_000); // EGRESS FIX: was every 3 s, now 60 s and only while the tab is visible
    return () => {
      window.removeEventListener('project_review_updated', handlePRUpdate);
      window.removeEventListener('storage', handlePRUpdate);
      interval();
    };
  }, [expertProfile?.email, expertProfile?.name, resolvedExpertId]);

  const handleAcceptProjectReview = async (reviewId: string) => {
    setIsProcessingPRAction(true);
    try {
      const res = await mongoDB.respondProjectReview(reviewId, 'accept', { id: resolvedExpertId, role: 'expert' });
      if (res.success && res.projectReview) {
        const updated = res.projectReview;
        notificationService.add({
          target: "client",
          recipientId: updated.clientEmail,
          type: "session",
          title: "Project Review Request Accepted!",
          message: `${expertProfile?.name || "Your Expert"} has accepted your project review request! Open workspace to fund escrow and begin.`,
          actionLink: "client"
        });
        notificationService.add({
          target: "admin",
          type: "session",
          title: "Project Review Accepted by Expert",
          message: `${expertProfile?.name || "Expert"} accepted review request ${reviewId}.`,
          actionLink: "owner"
        });
        loadExpertProjectReviews();
        setActiveExpertPRWorkspaceId(reviewId);
      } else {
        alert("Failed to accept review request: " + (res.error || "Unknown error"));
      }
    } catch (err: any) {
      alert("Failed to accept review request: " + (err.message || String(err)));
    } finally {
      setIsProcessingPRAction(false);
    }
  };

  const handleDeclineProjectReview = async (reviewId: string, reason?: string) => {
    setIsProcessingPRAction(true);
    try {
      const res = await mongoDB.respondProjectReview(reviewId, 'decline', {
        id: resolvedExpertId,
        role: 'expert',
        reason: reason || declineReasonText || 'Schedule conflict'
      });
      if (res.success && res.projectReview) {
        const updated = res.projectReview;
        notificationService.add({
          target: "client",
          recipientId: updated.clientEmail,
          type: "session",
          title: "Project Review Request Declined",
          message: `${expertProfile?.name || "Your Expert"} was unable to accept your review request: "${reason || declineReasonText || 'Schedule conflict'}"`,
          actionLink: "client"
        });
        notificationService.add({
          target: "admin",
          type: "session",
          title: "Project Review Declined by Expert",
          message: `${expertProfile?.name || "Expert"} declined review request ${reviewId}.`,
          actionLink: "owner"
        });
        setDeclineReasonModalId(null);
        setDeclineReasonText("");
        loadExpertProjectReviews();
        alert("Project Review request declined.");
      } else {
        alert("Failed to decline review request: " + (res.error || "Unknown error"));
      }
    } catch (err: any) {
      alert("Failed to decline review request: " + (err.message || String(err)));
    } finally {
      setIsProcessingPRAction(false);
    }
  };

  const [earnings, setEarnings] = useState<number>(() => {
    const saved = localStorage.getItem(earningsKey);
    return saved !== null ? Number(saved) : 0;
  });

  const [walletBalance, setWalletBalance] = useState<number>(() => {
    const saved = localStorage.getItem(walletKey);
    return (saved !== null && saved !== "6850") ? Number(saved) : 0;
  });

  const [trendData, setTrendData] = useState<any[]>(() => {
    const saved = localStorage.getItem(trendKey);
    if (saved) return JSON.parse(saved);
    return [
      { week: "W1", amount: 0 },
      { week: "W2", amount: 0 },
      { week: "W3", amount: 0 },
      { week: "W4", amount: 0 }
    ];
  });

  const acceptedKey = `expert_accepted_sessions_${expertEmailKey}`;

  const getExpertAcceptedSessions = () => {
    const sessionsMap = new Map<string, any>();

    // Load blacklist of expert deleted sessions so deleted items never resurrect in Expert Portal
    const deletedIds = new Set<string>();
    try {
      const savedExp = localStorage.getItem(`expert_deleted_sessions_${expertEmailKey}`);
      if (savedExp) {
        const parsed = JSON.parse(savedExp);
        if (Array.isArray(parsed)) parsed.forEach((id: string) => deletedIds.add(id));
      }
    } catch {}

    const savedDirect = localStorage.getItem(acceptedKey);
    if (savedDirect) {
      try {
        const parsed = JSON.parse(savedDirect);
        if (Array.isArray(parsed)) {
          parsed.forEach(s => {
            if (s && s.id && !deletedIds.has(s.id) && !s.deletedByExpert && !isExpertRoleDeleted(s.id, expertEmailKey)) {
              sessionsMap.set(s.id, s);
            }
          });
        }
      } catch {}
    }

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();

    [nameKey, emailKey].filter(Boolean).forEach(k => {
      const raw = localStorage.getItem(`expert_accepted_sessions_${k}`);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach(s => {
              if (s && s.id && !deletedIds.has(s.id) && !s.deletedByExpert && !isExpertRoleDeleted(s.id, expertEmailKey)) {
                sessionsMap.set(s.id, s);
              }
            });
          }
        } catch {}
      }
    });

    const result = Array.from(sessionsMap.values()).filter(s => s && s.id && !deletedIds.has(s.id) && !s.deletedByExpert && !isExpertRoleDeleted(s.id, expertEmailKey));
    if (result.length > 0) {
      localStorage.setItem(acceptedKey, JSON.stringify(result));
      return result;
    }

    return [];
  };

  const getExpertSessionRequests = () => {
    const reqsMap = new Map<string, any>();
    const acceptedList = getExpertAcceptedSessions();
    const acceptedIds = new Set<string>(acceptedList.map((s: any) => s.id).filter(Boolean));

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();
    const idKey = (expertProfile?.id || "").toLowerCase().trim();
    const declinedKey = `expert_declined_${nameKey || emailKey || idKey || "default"}`;

    let declinedIds = new Set<string>();
    try {
      const rawDeclined = localStorage.getItem(declinedKey);
      if (rawDeclined) {
        const arr = JSON.parse(rawDeclined);
        if (Array.isArray(arr)) declinedIds = new Set(arr);
      }
      const rawExpDeleted = localStorage.getItem(`expert_deleted_sessions_${expertEmailKey}`);
      if (rawExpDeleted) {
        const arr = JSON.parse(rawExpDeleted);
        if (Array.isArray(arr)) arr.forEach((id: string) => declinedIds.add(id));
      }
    } catch {}

    // 1. Direct key
    const savedDirect = localStorage.getItem(requestsKey);
    if (savedDirect) {
      try {
        const parsed = JSON.parse(savedDirect);
        if (Array.isArray(parsed)) {
          parsed.forEach(r => {
            if (r && r.id && !acceptedIds.has(r.id) && !declinedIds.has(r.id)) {
              reqsMap.set(r.id, r);
            }
          });
        }
      } catch {}
    }

    // 2. Name / Email / Id keys
    [nameKey, emailKey, idKey].filter(Boolean).forEach(k => {
      const raw = localStorage.getItem(`expert_requests_${k}`);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            parsed.forEach(r => {
              if (r && r.id && !acceptedIds.has(r.id) && !declinedIds.has(r.id)) {
                reqsMap.set(r.id, r);
              }
            });
          }
        } catch {}
      }
    });

    // 3. Scan all client_upcoming_* keys for bookings matching this expert (e.g. JK)
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("client_upcoming_")) {
          const raw = localStorage.getItem(key);
          if (raw) {
            const bookings = JSON.parse(raw);
            if (Array.isArray(bookings)) {
              bookings.forEach((b: any) => {
                const expNameInBooking = b.expert || b.expertName || "";
                const matchesName = expNameInBooking && expertProfile?.name && expNameInBooking.toLowerCase().trim() === expertProfile.name.toLowerCase().trim();
                const matchesEmail = b.expertEmail && expertProfile?.email && b.expertEmail.toLowerCase().trim() === expertProfile.email.toLowerCase().trim();
                const matchesId = b.expertId && expertProfile?.id && b.expertId.toLowerCase().trim() === expertProfile.id.toLowerCase().trim();

                const statusStr = (b.status || "").toLowerCase();
                const isAlreadyConfirmedOrDeclined = 
                  statusStr.includes("decline") || 
                  statusStr.includes("confirm") || 
                  statusStr.includes("accept") || 
                  statusStr.includes("complete");

                if ((matchesName || matchesEmail || matchesId) && !isAlreadyConfirmedOrDeclined && !b.deletedByExpert && !isExpertRoleDeleted(b.id, expertEmailKey)) {
                  if (b.id && !acceptedIds.has(b.id) && !declinedIds.has(b.id)) {
                    if (!reqsMap.has(b.id)) {
                      reqsMap.set(b.id, {
                        id: b.id,
                        client: b.client || b.clientName || "Corporate Client",
                        clientEmail: b.clientEmail || "",
                        topic: b.topic || "Advisory Consultation",
                        when: b.when || b.date || "Scheduled Time",
                        type: b.type || b.serviceType || "Hourly"
                      });
                    }
                  }
                }
              });
            }
          }
        }
      }
    } catch {}

    const result = Array.from(reqsMap.values()).filter(r => r && r.id && !acceptedIds.has(r.id) && !declinedIds.has(r.id) && !r.deletedByExpert && !isExpertRoleDeleted(r.id, expertEmailKey));

    localStorage.setItem(requestsKey, JSON.stringify(result));
    return result;
  };

  const [requests, setRequests] = useState<any[]>(getExpertSessionRequests);

  const getApprovedPlatformReviews = () => {
    const reviewsMap = new Map<string, any>();

    const expName = (expertProfile?.name || '').toLowerCase().trim();
    const expEmail = (expertProfile?.email || '').toLowerCase().trim();
    const expInitials = (expertProfile?.initials || '').toLowerCase().trim();
    const expId = (expertProfile?.id || '').toLowerCase().trim();
    const expClean = expName.replace(/[^a-z0-9]/g, '');

    const isReviewMatch = (r: any) => {
      if (!r) return false;
      // Must be explicitly approved by Admin Governance Desk to appear on Expert Portal
      if (r.visibleToExpert !== true) return false;
      if (r.id === "rev-2") return false;

      const rExpName = (r.expertName || '').toLowerCase().trim();
      const rExpEmail = (r.expertEmail || '').toLowerCase().trim();
      const rExpId = (r.expertId || '').toLowerCase().trim();
      const rClean = rExpName.replace(/[^a-z0-9]/g, '');

      // 1. Email match
      if (expEmail && rExpEmail && expEmail === rExpEmail) return true;

      // 2. ID match
      if (expId && rExpId && expId === rExpId) return true;

      // 3. Name match (exact or substring)
      if (expName && rExpName && (expName === rExpName || expName.includes(rExpName) || rExpName.includes(expName))) return true;

      // 4. Normalized clean name match (ignoring spaces & punctuation)
      if (expClean && rClean && (expClean === rClean || expClean.includes(rClean) || rClean.includes(expClean))) return true;

      // 5. Initials match (e.g. target "JK" matches initials "JK")
      if (expInitials && (rExpName === expInitials || rClean === expInitials.replace(/[^a-z0-9]/g, ''))) return true;
      if (rClean && rClean.length <= 4 && expClean.startsWith(rClean)) return true;

      // 6. Special JK match (reviews targeting JK should match any profile with JK in name, initials, email, or fallback profile)
      if (rClean === "jk" && (expClean.includes("jk") || expInitials.includes("jk") || expEmail.includes("jk") || expName.includes("jk") || !expName || expName === "senior expert" || expName === "expert")) {
        return true;
      }

      // 7. Word parts match
      if (expName) {
        const parts = expName.split(/\s+/).filter(Boolean);
        for (const p of parts) {
          if (p.length >= 2 && (rExpName === p || rClean === p)) return true;
        }
      }

      return false;
    };

    // 1. Scan app_platform_reviews in localStorage
    let platformReviewsList: any[] | null = null;
    try {
      const raw = localStorage.getItem('app_platform_reviews');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          platformReviewsList = parsed;
          parsed.forEach((r: any) => {
            if (r && isReviewMatch(r)) {
              const reviewId = r.id || `${r.clientName || r.from}_${r.date}_${r.comment || r.note}`;
              reviewsMap.set(reviewId, {
                id: reviewId,
                from: r.clientName || r.from || "Corporate Client",
                note: r.comment || r.note || "",
                stars: r.rating || r.stars || 5,
                date: r.date || ""
              });
            }
          });
        }
      }
    } catch {}

    // 2. Also check dedicated expert reviews storage keys, but strictly respect platform deletions
    const checkKeys = [
      reviewsKey,
      `expert_reviews_${expertEmailKey}`,
      expEmail ? `expert_reviews_${expEmail}` : null,
      expClean ? `expert_reviews_${expClean}` : null,
      expInitials ? `expert_reviews_${expInitials}` : null,
      (expClean.includes("jk") || expInitials.includes("jk") || expEmail.includes("jk") || !expName || expName === "senior expert") ? "expert_reviews_jk" : null,
      (expClean.includes("jk") || expInitials.includes("jk") || expEmail.includes("jk") || !expName || expName === "senior expert") ? "expert_reviews_jk@registry.com" : null,
    ].filter(Boolean) as string[];

    checkKeys.forEach(k => {
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            let needsPrune = false;
            const kept: any[] = [];

            parsed.forEach((r: any) => {
              if (!r || r.id === "rev-2") return;
              const reviewId = r.id || `${r.from || r.clientName}_${r.date}_${r.note || r.comment}`;

              // If master platformReviewsList exists, verify this review was not deleted and is visibleToExpert
              if (platformReviewsList !== null) {
                const masterReview = platformReviewsList.find(p => 
                  (p.id && p.id === r.id) || 
                  (reviewId && reviewId === (p.id || `${p.clientName}_${p.date}_${p.comment}`))
                );
                if (!masterReview || masterReview.visibleToExpert !== true) {
                  // Review was deleted or revoked by Admin! Prune it from dedicated storage
                  needsPrune = true;
                  return;
                }
              }

              if (r.visibleToExpert !== false) {
                if (!reviewsMap.has(reviewId)) {
                  reviewsMap.set(reviewId, {
                    id: reviewId,
                    from: r.from || r.clientName || "Corporate Client",
                    note: r.note || r.comment || "",
                    stars: r.stars || r.rating || 5,
                    date: r.date || ""
                  });
                }
                kept.push(r);
              }
            });

            if (needsPrune) {
              localStorage.setItem(k, JSON.stringify(kept));
              mongoDB.syncKv(k, kept);
            }
          }
        }
      } catch {}
    });

    return Array.from(reviewsMap.values());
  };

  const [reviews, setReviews] = useState<any[]>(getApprovedPlatformReviews);

  useEffect(() => {
    // Clear any stale legacy hardcoded reviews stored under old keys
    try {
      const saved = localStorage.getItem(reviewsKey);
      if (saved && saved.includes("thirty years of real shop-floor")) {
        localStorage.removeItem(reviewsKey);
      }
    } catch {}

    const savedEarn = localStorage.getItem(earningsKey);
    setEarnings(savedEarn !== null ? Number(savedEarn) : 0);

    const savedWall = localStorage.getItem(walletKey);
    setWalletBalance((savedWall !== null && savedWall !== "6850") ? Number(savedWall) : 0);
    // Authoritative balance = server wallet ledger (session payouts and Project Review payouts land there)
    if (expertProfile?.email) {
      fetchWalletBalance(String(expertProfile.id || ''), String(expertProfile.email)).then(r => {
        if (r && Number.isFinite(Number(r.balance))) { setWalletBalance(Number(r.balance)); try { localStorage.setItem(walletKey, String(r.balance)); } catch {} }
      }).catch(() => {});
    }

    const savedTrend = localStorage.getItem(trendKey);
    if (savedTrend) {
      setTrendData(JSON.parse(savedTrend));
    } else {
      setTrendData([
        { week: "W1", amount: 0 },
        { week: "W2", amount: 0 },
        { week: "W3", amount: 0 },
        { week: "W4", amount: 0 }
      ]);
    }

    const currentReqs = getExpertSessionRequests();
    setRequests(currentReqs);

    setReviews(getApprovedPlatformReviews());
    // Authoritative list: approved reviews from the server (PDF 7.6) — the local list above is
    // only an instant first paint / offline fallback.
    const loadServerReviews = async () => {
      try {
        const p = new URLSearchParams();
        if (expertProfile?.id) p.set('expertId', String(expertProfile.id));
        if (expertProfile?.email) p.set('expertEmail', String(expertProfile.email).toLowerCase());
        if (!p.toString()) return;
        const res = await fetch(`/api/reviews?${p.toString()}`);
        if (!res.ok) return;
        const json = await res.json();
        if (Array.isArray(json?.reviews)) {
          setReviews(json.reviews.map((r: any) => ({ id: r.id, from: r.clientName || 'Client', note: r.comment || '', stars: r.rating || 5, date: r.date || '' })));
        }
      } catch {}
    };
    loadServerReviews();

    // Real-time listener: when client submits or Admin approves/toggles reviews or documents, update Expert Portal immediately
    const handleExpertUpdates = async () => {
      setReviews(getApprovedPlatformReviews());
      loadServerReviews();
      const localReqs = getExpertSessionRequests();
      setRequests(prev => {
        const map = new Map<string, any>();
        // Preserve all existing requests (including Supabase requests)
        prev.forEach(r => { if (r && r.id) map.set(r.id, r); });
        localReqs.forEach(r => { if (r && r.id && !map.has(r.id)) map.set(r.id, r); });
        return Array.from(map.values());
      });
      setAcceptedSessions(getExpertAcceptedSessions());

      // Synchronize expert requests and accepted sessions from MongoDB KV server backend
      try {
        const nameKey = (expertProfile?.name || "").toLowerCase().trim();
        const emailKey = (expertProfile?.email || "").toLowerCase().trim();
        const idKey = (expertProfile?.id || "").toLowerCase().trim();
        const keysToCheck = [emailKey, nameKey, idKey].filter(Boolean);

        // ONE batched request for all request/accepted queues (was 6 sequential requests per refresh).
        await mongoDB.getKvMany(keysToCheck.flatMap(k => [`expert_requests_${k}`, `expert_accepted_sessions_${k}`]));
        const refreshedLocal = getExpertSessionRequests();
        setRequests(prev => {
          const map = new Map<string, any>();
          prev.forEach(r => { if (r && r.id) map.set(r.id, r); });
          refreshedLocal.forEach(r => { if (r && r.id && !map.has(r.id)) map.set(r.id, r); });
          return Array.from(map.values());
        });
        setAcceptedSessions(getExpertAcceptedSessions());
      } catch {}
    };

    handleExpertUpdates();
    window.addEventListener("storage", handleExpertUpdates);
    window.addEventListener("focus", handleExpertUpdates);
    window.addEventListener("app_platform_reviews_updated", handleExpertUpdates);
    window.addEventListener("mongo_db_updated", handleExpertUpdates);
    window.addEventListener("mongo_kv_updated", handleExpertUpdates);
    window.addEventListener("expert_documents_updated", handleExpertUpdates);
    const expertSyncInterval = startVisibleInterval(handleExpertUpdates, 60_000); // EGRESS FIX: skip ticks while the tab is hidden

    return () => {
      window.removeEventListener("storage", handleExpertUpdates);
      window.removeEventListener("focus", handleExpertUpdates);
      window.removeEventListener("app_platform_reviews_updated", handleExpertUpdates);
      window.removeEventListener("mongo_db_updated", handleExpertUpdates);
      window.removeEventListener("mongo_kv_updated", handleExpertUpdates);
      window.removeEventListener("expert_documents_updated", handleExpertUpdates);
      expertSyncInterval();
    };
  }, [expertProfile?.id, expertProfile?.name, expertProfile?.email, earningsKey, walletKey, trendKey, requestsKey, reviewsKey]);

  // Authoritative Supabase Real-time Sync for Expert Requests & Confirmed Sessions
  useEffect(() => {
    const expEmail = (expertProfile?.email || '').toLowerCase().trim();
    const expId = String(resolvedExpertId || expertProfile?.id || expertProfile?.user_id || '').toLowerCase().trim();
    const expName = String(expertProfile?.name || '').toLowerCase().trim();

    if (!expEmail && !expId && !expName) return;

    // 1. Initial Authoritative Fetch from Supabase bookings table
    const loadSupabaseExpertBookings = async () => {
      try {
        const rawBookings = await fetchExpertBookings(expId, expEmail, 'all', expertProfile?.user_id);
        const sbBookings = rawBookings.filter(b => !b.deletedByExpert && !isExpertRoleDeleted(b.id, expEmail));
        const pending = sbBookings.filter(b => b.status?.toLowerCase().includes('pending') || b.status === 'pending');
        const confirmed = sbBookings.filter(b => !b.status?.toLowerCase().includes('pending') && b.status !== 'pending' && !b.status?.toLowerCase().includes('reject'));

        if (pending.length > 0) {
          setRequests(prev => {
            const map = new Map<string, any>();
            pending.forEach(b => map.set(b.id, b));
            prev.forEach(p => {
              if (p && p.id && !map.has(p.id) && !p.deletedByExpert && !isExpertRoleDeleted(p.id, expEmail) && (p.status?.toLowerCase().includes('pending') || p.status === 'pending')) {
                map.set(p.id, p);
              }
            });
            const merged = Array.from(map.values());
            try { localStorage.setItem(requestsKey, JSON.stringify(merged)); } catch {}
            return merged;
          });
        }

        if (confirmed.length > 0) {
          setAcceptedSessions(prev => {
            const map = new Map<string, any>();
            confirmed.forEach(b => {
              const isDone = b.status?.toLowerCase().includes('complete') || b.completed === true;
              const isLiveNow = !isDone && (b.status?.toLowerCase().includes('live') || b.isLive === true);
              map.set(b.id, {
                ...b,
                meetUrl: b.meet_link || b.meeting_link || b.meetUrl || '',
                isLive: isLiveNow,
                completed: isDone
              });
            });
            prev.forEach(p => {
              if (p && p.id && !map.has(p.id) && !p.deletedByExpert && !isExpertRoleDeleted(p.id, expEmail)) {
                map.set(p.id, p);
              }
            });
            const merged = Array.from(map.values());
            try { localStorage.setItem(acceptedKey, JSON.stringify(merged)); } catch {}
            return merged;
          });
        }
      } catch (err) {
        console.warn('[EXPERT PORTAL] Supabase bookings load note:', err);
      }
    };

    loadSupabaseExpertBookings();

    const handleExpertLiveUpdate = (updatedBooking: any) => {
      if (!updatedBooking || !updatedBooking.id) return;
      if (updatedBooking.deletedByExpert || isExpertRoleDeleted(updatedBooking.id, expEmail)) {
        setRequests(prev => {
          const next = prev.filter(r => r.id !== updatedBooking.id);
          try { localStorage.setItem(requestsKey, JSON.stringify(next)); } catch {}
          return next;
        });
        setAcceptedSessions(prev => {
          const next = prev.filter(s => s.id !== updatedBooking.id);
          try { localStorage.setItem(acceptedKey, JSON.stringify(next)); } catch {}
          return next;
        });
        return;
      }

      const bExpId = String(updatedBooking.expert_id || '').toLowerCase().trim();
      const bExpEmail = String(updatedBooking.expert_email || '').toLowerCase().trim();
      const bExpName = String(updatedBooking.expert_name || '').toLowerCase().trim();

      const isForMe = (expId && bExpId === expId) ||
                      (expEmail && bExpEmail === expEmail) ||
                      (expName && bExpName === expName) ||
                      (expertProfile?.user_id && bExpId === String(expertProfile.user_id).toLowerCase());

      if (!isForMe) return;

      const isStillPending = updatedBooking.status?.toLowerCase().includes('pending') || updatedBooking.status === 'pending';
      const isDone = updatedBooking.status?.toLowerCase().includes('complete') || updatedBooking.completed === true;
      const isLiveNow = !isDone && (updatedBooking.status?.toLowerCase().includes('live') || updatedBooking.isLive === true);
      const meetUrl = updatedBooking.meet_link || updatedBooking.meeting_link || updatedBooking.meetUrl || '';

      console.log('⚡ [EXPERT REALTIME] Processing booking update for expert:', { id: updatedBooking.id, status: updatedBooking.status, meetUrl, isLive: isLiveNow, completed: isDone });

      setRequests(prev => {
        let next: any[];
        if (!isStillPending) {
          next = prev.filter(r => r.id !== updatedBooking.id);
        } else {
          next = prev.map(r => r.id === updatedBooking.id ? updatedBooking : r);
        }
        try { localStorage.setItem(requestsKey, JSON.stringify(next)); } catch {}
        return next;
      });

      if (!isStillPending && !updatedBooking.status?.toLowerCase().includes('reject')) {
        setAcceptedSessions(prev => {
          const mapped = {
            ...updatedBooking,
            meetUrl: meetUrl,
            isLive: isLiveNow,
            completed: isDone
          };
          const idx = prev.findIndex(s => s.id === updatedBooking.id);
          let next: any[];
          if (idx >= 0) {
            next = [...prev];
            next[idx] = { ...next[idx], ...mapped };
          } else {
            next = [mapped, ...prev];
          }
          try { localStorage.setItem(acceptedKey, JSON.stringify(next)); } catch {}
          return next;
        });
      }
    };

    // 2. Real-time Subscription to Supabase bookings table
    const unsubRealtime = subscribeToBookingsRealtime({
      channelName: 'bookings-realtime-channel',
      // Only this expert's bookings (emails are stored lowercase). Without a filter every booking in
      // the whole table was pushed to every expert's browser.
      filter: expEmail ? `expert_email=eq.${expEmail}` : undefined,
      onInsert: (newBooking) => {
        if (newBooking.deletedByExpert || isExpertRoleDeleted(newBooking.id, expEmail)) {
          return;
        }

        const bExpId = String(newBooking.expert_id || '').toLowerCase().trim();
        const bExpEmail = String(newBooking.expert_email || '').toLowerCase().trim();
        const bExpName = String(newBooking.expert_name || '').toLowerCase().trim();

        const isForMe = (expId && bExpId === expId) ||
                        (expEmail && bExpEmail === expEmail) ||
                        (expName && bExpName === expName) ||
                        (expertProfile?.user_id && bExpId === String(expertProfile.user_id).toLowerCase());

        const isPending = newBooking.status?.toLowerCase().includes('pending') || newBooking.status === 'pending';

        if (isForMe && isPending) {
          console.log('⚡ [EXPERT REALTIME] New incoming client booking request received:', newBooking);
          setRequests(prev => {
            if (prev.some(r => r.id === newBooking.id)) return prev;
            const next = [newBooking, ...prev];
            try { localStorage.setItem(requestsKey, JSON.stringify(next)); } catch {}
            return next;
          });
        }
      },
      onUpdate: (updatedBooking) => {
        handleExpertLiveUpdate(updatedBooking);
      },
      onDelete: (deletedId) => {
        console.log('⚡ [EXPERT REALTIME] Booking request deleted:', deletedId);
        setRequests(prev => {
          const next = prev.filter(r => r.id !== deletedId);
          try { localStorage.setItem(requestsKey, JSON.stringify(next)); } catch {}
          return next;
        });
        setAcceptedSessions(prev => {
          const next = prev.filter(s => s.id !== deletedId);
          try { localStorage.setItem(acceptedKey, JSON.stringify(next)); } catch {}
          return next;
        });
      }
    });

    // 3. BroadcastChannel & Custom window events for instantaneous cross-portal sync
    let bcUpdates: BroadcastChannel | null = null;
    let bcDecisions: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bcUpdates = new BroadcastChannel('mentora_booking_updates');
        bcUpdates.onmessage = (event) => {
          if (event.data) handleExpertLiveUpdate(normalizeBooking(event.data));
        };
        bcDecisions = new BroadcastChannel('mentora_booking_decisions');
        bcDecisions.onmessage = (event) => {
          if (event.data) handleExpertLiveUpdate(normalizeBooking(event.data));
        };
      }
    } catch {}

    const handleWindowBookingUpdate = (e: any) => {
      if (e.detail) handleExpertLiveUpdate(normalizeBooking(e.detail));
    };
    window.addEventListener("booking_updated", handleWindowBookingUpdate);
    window.addEventListener("booking_decision_updated", handleWindowBookingUpdate);
    window.addEventListener("app_platform_sessions_updated", loadSupabaseExpertBookings);
    window.addEventListener("focus", loadSupabaseExpertBookings);
    const periodicExpertSync = startVisibleInterval(loadSupabaseExpertBookings, 5 * 60_000); // F16: bookings already arrive live via subscribeToBookingsRealtime above; this is only a safety refresh (filtered realtime gets no DELETE events and can miss events while reconnecting), so 5 min instead of 60 s.

    return () => {
      unsubRealtime();
      bcUpdates?.close();
      bcDecisions?.close();
      window.removeEventListener("booking_updated", handleWindowBookingUpdate);
      window.removeEventListener("booking_decision_updated", handleWindowBookingUpdate);
      window.removeEventListener("app_platform_sessions_updated", loadSupabaseExpertBookings);
      window.removeEventListener("focus", loadSupabaseExpertBookings);
      periodicExpertSync();
    };
  }, [resolvedExpertId, expertProfile?.id, expertProfile?.user_id, expertProfile?.email, expertProfile?.name]);

  const [acceptedSessions, setAcceptedSessions] = useState<any[]>(getExpertAcceptedSessions);
  const [activeCallSession, setActiveCallSession] = useState<any | null>(null);
  const [meetSetupRequest, setMeetSetupRequest] = useState<any | null>(null);
  const [enteredMeetUrl, setEnteredMeetUrl] = useState<string>("");
  const [boostActive, setBoostActive] = useState(false);
  const [selectedExpertForProfile, setSelectedExpertForProfile] = useState<any | null>(null);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);

  // Supabase Documents State (Eliminates localStorage quota issues)
  const [supabaseDocs, setSupabaseDocs] = useState<Record<ExpertDocType, SupabaseExpertDoc | null>>({
    work_experience_cert: null,
    offer_relieving_letter: null,
    executive_cv: null
  });
  const [selectedUploadFiles, setSelectedUploadFiles] = useState<{
    work_experience_cert?: File;
    offer_relieving_letter?: File;
    executive_cv?: File;
  }>({});
  const [isSavingDocs, setIsSavingDocs] = useState(false);
  const [isLoadingDocs, setIsLoadingDocs] = useState(false);
  const [docToast, setDocToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [resolvedExpertUuid, setResolvedExpertUuid] = useState<string>("");
  const [viewerDoc, setViewerDoc] = useState<DocumentViewerItem | null>(null);

  const showDocToast = (message: string, type: 'success' | 'error' = 'success') => {
    setDocToast({ message, type });
    setTimeout(() => {
      setDocToast(prev => prev?.message === message ? null : prev);
    }, 4500);
  };

  // Resolve expert profile UUID and clean up legacy localStorage entries
  useEffect(() => {
    cleanupLegacyExpertDocsLocalStorage();
    let isMounted = true;

    async function resolveUuid() {
      const isUuid = (val: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

      // Check current Supabase Auth user
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.id && isUuid(user.id)) {
          if (isMounted) setResolvedExpertUuid(user.id);
          return;
        }
      } catch {}

      const candidate = expertProfile?.user_id || expertProfile?.id;
      if (candidate && isUuid(candidate)) {
        if (isMounted) setResolvedExpertUuid(candidate);
        return;
      }

      // Check email in users / profiles table
      const cleanEmail = (expertProfile?.email || '').toLowerCase().trim();
      if (cleanEmail) {
        try {
          const { data: u } = await supabase
            .from('users')
            .select('id')
            .eq('email', cleanEmail)
            .maybeSingle();
          if (u?.id && isUuid(u.id)) {
            if (isMounted) setResolvedExpertUuid(u.id);
            return;
          }
        } catch {}

        // (the 'profiles' table does not exist; that lookup returned 404 on every load)
      }

      if (candidate && isMounted) {
        setResolvedExpertUuid(String(candidate));
      }
    }

    resolveUuid();
    return () => { isMounted = false; };
  }, [expertProfile?.id, expertProfile?.user_id, expertProfile?.email]);

  const loadDocumentsFromDb = async (uuidToUse: string) => {
    if (!uuidToUse) return;
    setIsLoadingDocs(true);
    try {
      const res = await fetchExpertDocuments(uuidToUse);
      if (res.success) {
        setSupabaseDocs(res.documents);
      } else {
        console.warn('[DOCUMENTS] Fetch warning:', res.error);
      }
    } catch (err: any) {
      console.error('[DOCUMENTS] Load error:', err);
    } finally {
      setIsLoadingDocs(false);
    }
  };

  useEffect(() => {
    if (resolvedExpertUuid) {
      loadDocumentsFromDb(resolvedExpertUuid);
    }
  }, [resolvedExpertUuid]);

  // Realtime subscription for expert documents table
  useEffect(() => {
    if (!resolvedExpertUuid) return;
    const channel = supabase.channel(`expert-docs-realtime-${resolvedExpertUuid}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'expert_documents',
        filter: `expert_id=eq.${resolvedExpertUuid}`
      }, () => {
        console.log('[REALTIME] Document change received for expert:', resolvedExpertUuid);
        loadDocumentsFromDb(resolvedExpertUuid);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [resolvedExpertUuid]);

  const [meetLinkInputs, setMeetLinkInputs] = useState<{ [sessionId: string]: string }>({});
  const [editingMeetSessionId, setEditingMeetSessionId] = useState<string | null>(null);
  const [meetLinkErrors, setMeetLinkErrors] = useState<{ [sessionId: string]: string }>({});
  const [meetLinkSuccess, setMeetLinkSuccess] = useState<{ [sessionId: string]: string }>({});
  const [isSendingMeetLink, setIsSendingMeetLink] = useState<{ [sessionId: string]: boolean }>({});

  // Supabase Realtime synchronization with Admin Document Audit & KYC desk
  useEffect(() => {
    const ch = supabase.channel('admin-kyc-desk', {
      config: { broadcast: { self: false } }
    });

    ch.on('broadcast', { event: 'expert_status_changed' }, (payload: any) => {
      const p = payload.payload;
      if (!p) return;
      const myId = String(expertProfile?.id || '').toLowerCase();
      const myEmail = String(expertProfile?.email || '').toLowerCase();
      const targetId = String(p.expertId || '').toLowerCase();
      const targetEmail = String(p.email || '').toLowerCase();

      if ((targetId && (targetId === myId || targetId === resolvedExpertUuid)) || (targetEmail && targetEmail === myEmail)) {
        console.log('[EXPERT PORTAL] Real-time status event received:', p);
        const isApproved = p.status === 'approved' || p.status === 'Verified' || p.isApproved === true;
        const isRejected = p.status === 'changes_requested' || p.status === 'rejected' || p.status === 'Rejected' || p.isRejected === true;

        const updatedProfile = {
          ...expertProfile,
          verified: isApproved,
          verificationStatus: isApproved ? 'approved' : (isRejected ? 'rejected' : 'pending'),
          status: isApproved ? 'Verified' : (isRejected ? 'Rejected' : (p.status || 'Pending Review')),
          rejected: isRejected,
          rejectionReason: p.rejectionReason || null
        };

        if (onUpdateExpertProfile) {
          onUpdateExpertProfile(updatedProfile);
        }

        try {
          const activeKey = localStorage.getItem("admin_logged_in_expert") ? "admin_logged_in_expert" : "current_logged_in_expert";
          localStorage.setItem(activeKey, JSON.stringify(updatedProfile));
        } catch {}

        if (resolvedExpertUuid) {
          loadDocumentsFromDb(resolvedExpertUuid);
        }
      }
    });

    ch.on('broadcast', { event: 'expert_deleted' }, (payload: any) => {
      const p = payload.payload;
      if (!p) return;
      const myId = String(expertProfile?.id || '').toLowerCase();
      const targetId = String(p.expertId || '').toLowerCase();

      if (targetId && (targetId === myId || targetId === resolvedExpertUuid)) {
        console.log('[EXPERT PORTAL] Expert deleted event received, resetting profile');
        try {
          localStorage.removeItem("current_logged_in_expert");
          localStorage.removeItem("admin_logged_in_expert");
        } catch {}
        if (onLogout) onLogout();
      }
    });

    // PERF (F5): filter on the server by this expert's id. Without the filter Supabase pushed
    // EVERY experts UPDATE (full row incl. documents, up to 282 KB) to every open expert portal,
    // and this code then ignored all rows but one. No id yet → no row listener (the broadcast
    // events above still deliver status changes).
    const myExpertId = String(expertProfile?.id || '').trim();
    if (myExpertId) ch.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'experts',
        filter: `id=eq.${myExpertId}`
      },
      (payload: any) => {
        const newRecord = payload.new;
        if (!newRecord) return;
        const myId = String(expertProfile?.id || '').toLowerCase();
        const myEmail = String(expertProfile?.email || '').toLowerCase();
        if (newRecord.id === myId || (newRecord.email && newRecord.email.toLowerCase() === myEmail)) {
          const isApproved = newRecord.verified === true || newRecord.status === 'approved' || newRecord.verification_status === 'approved';
          const isRejected = newRecord.status === 'rejected' || newRecord.verification_status === 'rejected' || newRecord.rejected === true;

          const updatedProfile = {
            ...expertProfile,
            verified: isApproved,
            verificationStatus: isApproved ? 'approved' : (isRejected ? 'rejected' : 'pending'),
            status: isApproved ? 'Verified' : (isRejected ? 'Rejected' : (newRecord.status || 'Pending Review')),
            rejected: isRejected,
            rejectionReason: newRecord.rejection_reason || null
          };

          if (onUpdateExpertProfile) {
            onUpdateExpertProfile(updatedProfile);
          }

          try {
            const activeKey = localStorage.getItem("admin_logged_in_expert") ? "admin_logged_in_expert" : "current_logged_in_expert";
            localStorage.setItem(activeKey, JSON.stringify(updatedProfile));
          } catch {}
        }
      }
    );

    ch.subscribe((status) => {
      console.log('[EXPERT PORTAL] Realtime channel status:', status);
    });

    return () => {
      supabase.removeChannel(ch);
    };
  }, [expertProfile?.id, expertProfile?.email]);

  // Placeholder handler for Accept Booking (as specified in requirements)
  const handleAcceptBooking = async (bookingId: string) => {
    try {
      const targetReq = requests.find(r => r.id === bookingId);
      const callerInfo = {
        userId: expertProfile?.id || expertProfile?.user_id || '',
        userEmail: expertProfile?.email || '',
        userRole: 'expert'
      };
      await updateBookingStatus(bookingId, 'accepted', {}, callerInfo);
      if (targetReq) {
        handleAcceptRequest(targetReq);
      } else {
        setRequests(prev => prev.filter(r => r.id !== bookingId));
      }

      // Event emit & notification trigger AFTER existing action has already succeeded
      broadcastBookingDecision({
        bookingId,
        decision: 'accepted',
        expertName: expertProfile?.name || targetReq?.expert || 'Senior Expert',
        clientEmail: targetReq?.clientEmail || targetReq?.client_email || '',
        topic: targetReq?.topic || ''
      });
    } catch (err) {
      console.error('[EXPERT PORTAL] handleAcceptBooking error:', err);
    }
  };

  // Placeholder handler for Reject Booking (as specified in requirements)
  const handleRejectBooking = async (bookingId: string) => {
    // PDF 7.4 / 21: declining an hourly request asks for confirmation first.
    const pendingReq = requests.find(r => r.id === bookingId);
    if (!confirm(`Decline the consultation request${pendingReq?.topic ? ` "${pendingReq.topic}"` : ""}${pendingReq?.client ? ` from ${pendingReq.client}` : ""}?`)) {
      return;
    }
    try {
      const targetReq = requests.find(r => r.id === bookingId);
      const callerInfo = {
        userId: expertProfile?.id || expertProfile?.user_id || '',
        userEmail: expertProfile?.email || '',
        userRole: 'expert'
      };
      await updateBookingStatus(bookingId, 'rejected', {}, callerInfo);
      if (targetReq) {
        handleDeclineRequest(targetReq);
      } else {
        setRequests(prev => prev.filter(r => r.id !== bookingId));
      }

      // Event emit & notification trigger AFTER existing action has already succeeded
      broadcastBookingDecision({
        bookingId,
        decision: 'rejected',
        expertName: expertProfile?.name || targetReq?.expert || 'Senior Expert',
        clientEmail: targetReq?.clientEmail || targetReq?.client_email || '',
        topic: targetReq?.topic || ''
      });
    } catch (err) {
      console.error('[EXPERT PORTAL] handleRejectBooking error:', err);
    }
  };

  const handleAcceptRequest = (req: any) => {
    if (!req) return;
    const callerInfo = {
      userId: expertProfile?.id || expertProfile?.user_id || '',
      userEmail: expertProfile?.email || '',
      userRole: 'expert'
    };
    updateBookingStatus(req.id, 'accepted', {}, callerInfo).catch(() => {});
    const basePay = expertProfile?.baseRate || 600;
    const payout = req.type === "Project" ? basePay * 3 : basePay;

    // 1. Remove from active requests state and requestsKey
    const updatedRequests = requests.filter(r => r.id !== req.id);
    setRequests(updatedRequests);
    localStorage.setItem(requestsKey, JSON.stringify(updatedRequests));
    mongoDB.syncKv(requestsKey, updatedRequests);

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();
    const idKey = (expertProfile?.id || "").toLowerCase().trim();

    [nameKey, emailKey, idKey].filter(Boolean).forEach(k => {
      const reqKey = `expert_requests_${k}`;
      const raw = localStorage.getItem(reqKey);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((r: any) => r.id !== req.id);
            localStorage.setItem(reqKey, JSON.stringify(filtered));
            mongoDB.syncKv(reqKey, filtered);
          }
        } catch {}
      }
    });

    // 2. Add to acceptedSessions with status "Accepted — Awaiting Google Meet Link" and meetUrl: ""
    const acceptedItem = {
      id: req.id,
      client: req.client || "Client ABC",
      clientEmail: req.clientEmail || "",
      topic: req.topic || "Advisory Session",
      when: req.when || "Scheduled Time",
      type: req.type || "Hourly",
      payout: payout,
      status: "Accepted — Awaiting Google Meet Link",
      completed: false,
      expert: expertProfile?.name || "Senior Expert",
      expertEmail: expertProfile?.email || "",
      meetUrl: ""
    };

    const updatedAccepted = [acceptedItem, ...acceptedSessions.filter(s => s.id !== req.id)];
    setAcceptedSessions(updatedAccepted);
    localStorage.setItem(acceptedKey, JSON.stringify(updatedAccepted));
    mongoDB.syncKv(acceptedKey, updatedAccepted);

    if (nameKey) {
      localStorage.setItem(`expert_accepted_sessions_${nameKey}`, JSON.stringify(updatedAccepted));
      mongoDB.syncKv(`expert_accepted_sessions_${nameKey}`, updatedAccepted);
    }
    if (emailKey) {
      localStorage.setItem(`expert_accepted_sessions_${emailKey}`, JSON.stringify(updatedAccepted));
      mongoDB.syncKv(`expert_accepted_sessions_${emailKey}`, updatedAccepted);
    }

    // 3. Cross-sync to client's upcoming sessions
    try {
      const targetClientEmail = (req.clientEmail || "").toLowerCase().trim();
      if (targetClientEmail) {
        const clientKey = `client_upcoming_${targetClientEmail}`;
        mongoDB.getKv(clientKey).then((serverData: any) => {
          const list = Array.isArray(serverData) ? serverData : [];
          let srvChanged = false;
          const updated = list.map((b: any) => {
            if (b.id === req.id || (b.topic === req.topic && (b.expert === expertProfile?.name || b.expertEmail === expertProfile?.email))) {
              srvChanged = true;
              return {
                ...b,
                status: "accepted",
                meetUrl: "",
                completed: false
              };
            }
            return b;
          });
          if (srvChanged) {
            localStorage.setItem(clientKey, JSON.stringify(updated));
            mongoDB.syncKv(clientKey, updated);
          }
        });
      }
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("client_upcoming_")) {
          const raw = localStorage.getItem(key);
          if (raw) {
            const bookings = JSON.parse(raw);
            if (Array.isArray(bookings)) {
              let changed = false;
              const updated = bookings.map((b: any) => {
                if (b.id === req.id || (b.topic === req.topic && (b.expert === expertProfile?.name || b.expertEmail === expertProfile?.email))) {
                  changed = true;
                  return {
                    ...b,
                    status: "accepted",
                    meetUrl: "",
                    completed: false
                  };
                }
                return b;
              });
              if (changed) {
                localStorage.setItem(key, JSON.stringify(updated));
                mongoDB.syncKv(key, updated);
              }
            }
          }
        }
      }
    } catch {}

    // 4. Sync accepted status to Admin Meeting & Session OPS Desk
    syncSessionToAdminOps({
      id: req.id,
      client: req.client || "Client ABC",
      clientEmail: req.clientEmail || "",
      expert: expertProfile?.name || "Senior Expert",
      expertEmail: expertProfile?.email || "",
      topic: req.topic || "Advisory Session",
      when: req.when || "Scheduled Time",
      type: req.type || "Hourly Consultation",
      rate: req.rate || (payout ? Math.round(payout * 1.25) : 750),
      payout: payout,
      status: "accepted",
      isLive: false,
      completed: false,
      meetUrl: "",
      meetCode: ""
    });

    // 5. Send notification to Client ABC
    notificationService.add({
      target: "client",
      recipientId: req.clientEmail,
      type: "session",
      title: "Consultation Request Accepted! 🎉",
      message: `Your consultation request has been accepted by Expert ${expertProfile?.name || "Expert"}. Your session is now ready to be scheduled.`,
      actionLink: "client"
    });
    notificationService.add({
      target: "expert",
      recipientId: expertProfile?.email || expertProfile?.name,
      type: "session",
      title: "Session Accepted",
      message: `You accepted "${req.topic}" with ${req.client}. Move down to "Confirm & Schedule Session" to provide the Google Meet link.`,
      actionLink: "expert"
    });

    // Centralized Notification Engine: Request Accepted Multi-Channel Trigger
    notificationEngine.trigger("request_accepted", {
      recipientId: req.clientEmail || req.client,
      recipientName: req.client,
      recipientType: "client",
      clientName: req.client,
      expertName: expertProfile?.name || "Senior Expert",
      meetingDate: req.when?.split(" ")[0] || "Scheduled Date",
      meetingTime: req.when?.split(" ")[1] || "Scheduled Time",
      topic: req.topic,
      bookingId: req.id,
      actionLink: "client"
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: "client_upcoming" } }));
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: acceptedKey } }));
      window.dispatchEvent(new Event("storage"));
    }

    confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } });
    alert(`✅ Consultation Request Accepted!\n\nSession with ${req.client} has been accepted and moved to "Confirm & Schedule Session".\nPlease generate and paste your Google Meet link there.`);
  };

  const handleSendMeetLink = async (session: any, inputUrl?: string) => {
    if (!session) return;
    const sessId = session.id;
    const rawUrl = (inputUrl !== undefined ? inputUrl : (meetLinkInputs[sessId] || "")).trim();

    if (!rawUrl) {
      setMeetLinkErrors(prev => ({ ...prev, [sessId]: "Please enter or paste a valid Google Meet link before sending." }));
      alert("⚠️ Please enter or paste a valid Google Meet link before sending.");
      return;
    }

    let cleanUrl = rawUrl;
    if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
      cleanUrl = `https://${cleanUrl}`;
    }

    const isGoogleMeet = /^https:\/\/meet\.google\.com\/[a-zA-Z0-9_\-]+(\?.*)?$/i.test(cleanUrl);
    if (!isGoogleMeet) {
      setMeetLinkErrors(prev => ({
        ...prev,
        [sessId]: "Please enter a valid Google Meet link (e.g. https://meet.google.com/xxx-yyyy-zzz)"
      }));
      alert("⚠️ Please enter a valid Google Meet link (e.g. https://meet.google.com/xxx-yyyy-zzz).");
      return;
    }

    setIsSendingMeetLink(prev => ({ ...prev, [sessId]: true }));

    // Single source of truth: write exact character-for-character meet link to Supabase / DB
    const expId = expertProfile?.id || expertProfile?.user_id || "";
    const expEmail = expertProfile?.email || "";
    const sentAt = new Date().toISOString();

    const updateRes = await updateBookingStatus(
      sessId,
      session.isLive || session.status === "live" ? "live" : "accepted",
      {
        meet_link: cleanUrl,
        meeting_link: cleanUrl,
        meet_url: cleanUrl,
        meeting_link_sent_at: sentAt,
        updated_at: sentAt
      },
      {
        userId: expId,
        userEmail: expEmail,
        userRole: "expert"
      }
    );

    setIsSendingMeetLink(prev => ({ ...prev, [sessId]: false }));

    if (!updateRes || !updateRes.success) {
      const errMsg = (updateRes && updateRes.error) || "Failed to update Google Meet link in Supabase. Please try again.";
      setMeetLinkErrors(prev => ({ ...prev, [sessId]: errMsg }));
      alert(`❌ Error sending meeting link:\n${errMsg}`);
      return;
    }

    setMeetLinkErrors(prev => {
      const next = { ...prev };
      delete next[sessId];
      return next;
    });
    setMeetLinkSuccess(prev => ({ ...prev, [sessId]: "Link sent to client and admin" }));

    const codeMatch = cleanUrl.match(/meet\.google\.com\/([a-z0-9-]+)/i);
    const meetCode = codeMatch ? codeMatch[1] : cleanUrl.split("/").pop() || "meet-session";

    const basePay = expertProfile?.baseRate || 600;
    const payout = session.payout || (session.type === "Project" ? basePay * 3 : basePay);

    // 1. Update session in acceptedSessions
    const updatedAccepted = acceptedSessions.map((s: any) => {
      if (s.id === sessId) {
        return {
          ...s,
          meetUrl: cleanUrl,
          meet_link: cleanUrl,
          meeting_link: cleanUrl,
          meeting_link_sent_at: sentAt,
          meetCode: meetCode,
          status: "Confirmed — Meet Link Ready",
          payout: payout
        };
      }
      return s;
    });
    setAcceptedSessions(updatedAccepted);

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();
    const idKey = (expertProfile?.id || "").toLowerCase().trim();

    localStorage.setItem(acceptedKey, JSON.stringify(updatedAccepted));
    mongoDB.syncKv(acceptedKey, updatedAccepted);

    if (nameKey) {
      localStorage.setItem(`expert_accepted_sessions_${nameKey}`, JSON.stringify(updatedAccepted));
      mongoDB.syncKv(`expert_accepted_sessions_${nameKey}`, updatedAccepted);
    }
    if (emailKey) {
      localStorage.setItem(`expert_accepted_sessions_${emailKey}`, JSON.stringify(updatedAccepted));
      mongoDB.syncKv(`expert_accepted_sessions_${emailKey}`, updatedAccepted);
    }

    // 2. Cross-sync to client's upcoming sessions
    try {
      const targetClientEmail = (session.clientEmail || "").toLowerCase().trim();
      if (targetClientEmail) {
        const clientKey = `client_upcoming_${targetClientEmail}`;
        mongoDB.getKv(clientKey).then((serverData: any) => {
          const list = Array.isArray(serverData) ? serverData : [];
          let srvChanged = false;
          const updated = list.map((b: any) => {
            if (b.id === sessId || (b.topic === session.topic && (b.expert === expertProfile?.name || b.expertEmail === expertProfile?.email))) {
              srvChanged = true;
              return {
                ...b,
                status: "Confirmed — Meet Link Ready",
                meetUrl: cleanUrl,
                meet_link: cleanUrl,
                meeting_link: cleanUrl,
                meeting_link_sent_at: sentAt,
                meetCode: meetCode,
                completed: false
              };
            }
            return b;
          });
          if (srvChanged) {
            localStorage.setItem(clientKey, JSON.stringify(updated));
            mongoDB.syncKv(clientKey, updated);
          }
        });
      }
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("client_upcoming_")) {
          const raw = localStorage.getItem(key);
          if (raw) {
            const bookings = JSON.parse(raw);
            if (Array.isArray(bookings)) {
              let changed = false;
              const updated = bookings.map((b: any) => {
                if (b.id === sessId || (b.topic === session.topic && (b.expert === expertProfile?.name || b.expertEmail === expertProfile?.email))) {
                  changed = true;
                  return {
                    ...b,
                    status: "Confirmed — Meet Link Ready",
                    meetUrl: cleanUrl,
                    meet_link: cleanUrl,
                    meeting_link: cleanUrl,
                    meeting_link_sent_at: sentAt,
                    meetCode: meetCode,
                    completed: false
                  };
                }
                return b;
              });
              if (changed) {
                localStorage.setItem(key, JSON.stringify(updated));
                mongoDB.syncKv(key, updated);
              }
            }
          }
        }
      }
    } catch {}

    // 3. Expert earning (PDF 7.4): credited on the SERVER ledger exactly once per session
    //    (POST /api/bookings/:id/payout → credit_session_payout, key "payout:<booking>"); Admin
    //    "Disburse Payout" uses the same key, so the session can never be paid twice.
    if (!session.meetUrl) {
      let credited = 0;
      let serverBalance: number | null = null;
      try {
        const pr = await fetch(`/api/bookings/${encodeURIComponent(sessId)}/payout`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'meet-link' })
        });
        const pj: any = await pr.json().catch(() => ({}));
        if (pr.ok && pj?.success) {
          credited = pj.credited ? Number(pj.amount) || 0 : 0;
          serverBalance = Number(pj.expert_balance);
        } else if (pj?.code === 'migration_missing') {
          credited = payout; // database migration not installed yet: previous local-only behaviour
        }
      } catch {}
      if (credited > 0) {
        const newEarnings = earnings + credited;
        setEarnings(newEarnings);
        localStorage.setItem(earningsKey, String(newEarnings));
        const updatedTrend = trendData.map((t, idx) => (idx === 3 ? { ...t, amount: t.amount + credited } : t));
        setTrendData(updatedTrend);
        localStorage.setItem(trendKey, JSON.stringify(updatedTrend));
      }
      const newWallet = serverBalance !== null && Number.isFinite(serverBalance) ? serverBalance : walletBalance + credited;
      setWalletBalance(newWallet);
      localStorage.setItem(walletKey, String(newWallet));
    }

    // 4. Sync exact Google Meet link to Admin Meeting & Session OPS Desk
    syncSessionToAdminOps({
      id: sessId,
      client: session.client || "Client ABC",
      clientEmail: session.clientEmail || "",
      expert: expertProfile?.name || session.expert || "Senior Expert",
      expertEmail: expertProfile?.email || session.expertEmail || "",
      topic: session.topic,
      when: session.when,
      type: session.type || "Hourly Consultation",
      payout: payout,
      status: "Confirmed — Meet Link Ready",
      isLive: false,
      completed: false,
      meetUrl: cleanUrl,
      meet_link: cleanUrl,
      meeting_link: cleanUrl,
      meeting_link_sent_at: sentAt,
      meetCode: meetCode
    });

    // 5. Broadcast across realtime channel and window events
    try {
      broadcastBookingUpdate({
        id: sessId,
        meetUrl: cleanUrl,
        meet_link: cleanUrl,
        meeting_link: cleanUrl,
        meeting_link_sent_at: sentAt,
        status: session.isLive || session.status === "live" ? "live" : "accepted",
        expert_name: expertProfile?.name || session.expert || "Senior Expert",
        expert_email: expertProfile?.email || session.expertEmail || "",
        client_name: session.client || "Client ABC",
        client_email: session.clientEmail || "",
        topic: session.topic
      });
    } catch {}

    // 6. Dispatch real-time notifications
    notificationService.add({
      target: "client",
      recipientId: session.clientEmail,
      type: "session",
      title: "Google Meet Link Received! 🎥",
      message: `Expert ${expertProfile?.name || "Expert"} has sent the Google Meet link for "${session.topic}". You can now join the session.`,
      actionLink: "client"
    });
    notificationService.add({
      target: "expert",
      recipientId: expertProfile?.email || expertProfile?.name,
      type: "session",
      title: "Meet Link Sent & Session Confirmed",
      message: `Google Meet link sent to ${session.client} for "${session.topic}". Payout of ₹${payout.toLocaleString("en-IN")} credited.`,
      actionLink: "expert"
    });

    // Centralized Notification Engine: Google Meet Link Dispatched Multi-Channel Trigger
    notificationEngine.trigger("meet_link_sent", {
      recipientId: session.clientEmail || session.client,
      recipientName: session.client,
      recipientType: "client",
      clientName: session.client,
      expertName: expertProfile?.name || session.expert || "Senior Expert",
      meetingDate: session.when?.split(" ")[0] || "Scheduled Date",
      meetingTime: session.when?.split(" ")[1] || "Scheduled Time",
      meetingLink: cleanUrl,
      topic: session.topic,
      bookingId: sessId,
      actionLink: "client"
    });

    setEditingMeetSessionId(null);

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: "client_upcoming" } }));
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: acceptedKey } }));
      window.dispatchEvent(new Event("storage"));
    }

    confetti({ particleCount: 60, spread: 50, origin: { y: 0.5 } });
    alert(`🎉 Google Meet Link Sent to Client!\n\nSession with ${session.client} is confirmed.\nGoogle Meet Link: ${cleanUrl}\n\nBoth you and the client can now join directly via Google Meet.`);
  };

  const handleMarkSessionCompleted = (s: any) => {
    if (!confirm(`Mark session "${s.topic}" with ${s.client} as completed? This will prompt the client to submit their Rating and Review.`)) {
      return;
    }

    // Single source of truth: write completed status to Supabase / DB and broadcast to Client & Admin
    const expId = expertProfile?.id || expertProfile?.user_id || "";
    const expEmail = expertProfile?.email || "";
    updateBookingStatus(
      s.id,
      "completed",
      {
        completed: true,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        userId: expId,
        userEmail: expEmail,
        userRole: "expert"
      }
    ).catch(err => {
      console.error("[EXPERT] Failed to mark booking completed in DB:", err);
    });

    const updatedAccepted = acceptedSessions.map(item => {
      if (item.id === s.id) {
        return { ...item, status: "Completed", completed: true, completedAt: new Date().toISOString() };
      }
      return item;
    });
    setAcceptedSessions(updatedAccepted);

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();
    if (nameKey) {
      localStorage.setItem(`expert_accepted_sessions_${nameKey}`, JSON.stringify(updatedAccepted));
      mongoDB.syncKv(`expert_accepted_sessions_${nameKey}`, updatedAccepted);
    }
    if (emailKey) {
      localStorage.setItem(`expert_accepted_sessions_${emailKey}`, JSON.stringify(updatedAccepted));
      mongoDB.syncKv(`expert_accepted_sessions_${emailKey}`, updatedAccepted);
    }

    // Cross-sync into client upcoming sessions
    try {
      const targetClientEmail = (s.clientEmail || "").toLowerCase().trim();
      if (targetClientEmail) {
        const clientKey = `client_upcoming_${targetClientEmail}`;
        mongoDB.getKv(clientKey).then((serverData: any) => {
          const list = Array.isArray(serverData) ? serverData : [];
          let srvChanged = false;
          const updated = list.map((b: any) => {
            if (b.id === s.id || (b.topic === s.topic && (b.expert === expertProfile?.name || b.expertEmail === expertProfile?.email))) {
              srvChanged = true;
              return { ...b, status: "Completed", completed: true, completedAt: new Date().toISOString() };
            }
            return b;
          });
          if (srvChanged) {
            localStorage.setItem(clientKey, JSON.stringify(updated));
            mongoDB.syncKv(clientKey, updated);
          }
        });
      }
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("client_upcoming_")) {
          const raw = localStorage.getItem(key);
          if (raw) {
            const bookings = JSON.parse(raw);
            if (Array.isArray(bookings)) {
              let changed = false;
              const updated = bookings.map((b: any) => {
                if (b.id === s.id || (b.topic === s.topic && (b.expert === expertProfile?.name || b.expertEmail === expertProfile?.email))) {
                  changed = true;
                  return { ...b, status: "Completed", completed: true, completedAt: new Date().toISOString() };
                }
                return b;
              });
              if (changed) {
                localStorage.setItem(key, JSON.stringify(updated));
                mongoDB.syncKv(key, updated);
              }
            }
          }
        }
      }
    } catch {}

    // Sync completed status to Admin Meeting & Session OPS Desk
    syncSessionToAdminOps({
      id: s.id,
      client: s.client,
      clientEmail: s.clientEmail,
      expert: expertProfile?.name || s.expert,
      expertEmail: expertProfile?.email || s.expertEmail,
      topic: s.topic,
      when: s.when,
      status: "Completed",
      completed: true,
      completedAt: new Date().toISOString()
    });

    notificationService.add({
      target: "client",
      recipientId: s.clientEmail,
      type: "review",
      title: "Session Completed! Please Rate & Review ⭐",
      message: `Your consultation "${s.topic}" with ${expertProfile?.name || "Expert"} is completed. Please rate your experience!`,
      actionLink: "client"
    });
    notificationService.add({
      target: "expert",
      recipientId: expertProfile?.email || expertProfile?.name,
      type: "session",
      title: "Session Marked Completed ✅",
      message: `Consultation with ${s.client} marked complete. Client invited to rate & review.`,
      actionLink: "expert"
    });

    // Notification engine event (PDF 10: session_completed on completion).
    notificationEngine.trigger("session_completed", {
      recipientId: s.clientEmail || s.client,
      recipientName: s.client,
      recipientType: "client",
      clientName: s.client,
      expertName: expertProfile?.name || "Expert",
      meetingDate: s.when?.split(" ")[0] || "Scheduled Date",
      meetingTime: s.when?.split(" ")[1] || "Scheduled Time",
      topic: s.topic,
      bookingId: s.id,
      actionLink: "client"
    }).catch(() => {});

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: "client_upcoming" } }));
    }

    confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } });
    alert(`✅ Session Marked Completed!\n\nThe client (${s.client}) has been notified to Rate and Review your consultation.`);
  };

  const handleDeleteAcceptedSession = (s: any) => {
    if (!s) return;
    const sessId = s.id;
    const sessTopic = s.topic || "Consultation";
    const sessClient = s.client || "Client";

    if (!confirm(`Are you sure you want to delete session "${sessTopic}" with ${sessClient}? This will remove it from your scheduled sessions.`)) {
      return;
    }

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();
    const idKey = (expertProfile?.id || "").toLowerCase().trim();
    const deletedSessionKey = `expert_deleted_sessions_${expertEmailKey || nameKey || emailKey || "default"}`;

    // 1. Add to persistent expert deleted sessions blacklist
    if (sessId) {
      recordRoleDeleted(sessId, 'expert', expertProfile?.email);
      try {
        const rawDeleted = localStorage.getItem(deletedSessionKey);
        const existing = rawDeleted ? JSON.parse(rawDeleted) : [];
        const next = Array.from(new Set([...existing, sessId]));
        localStorage.setItem(deletedSessionKey, JSON.stringify(next));
        mongoDB.syncKv(deletedSessionKey, next);
      } catch {}

      // Call role-based soft-delete API (does NOT delete globally)
      deleteBooking(sessId, {
        userId: expertProfile?.id,
        userEmail: expertProfile?.email,
        userRole: 'expert'
      }).then((r) => { if (!r?.success) alert(`Could not remove it on the server (${r?.error || 'error'}); it may appear again on another device.`); }).catch(() => {});
    }

    // 2. Remove from active acceptedSessions state
    const updatedAccepted = acceptedSessions.filter(item => item.id !== sessId);
    setAcceptedSessions(updatedAccepted);

    // 3. Save to primary acceptedKey
    localStorage.setItem(acceptedKey, JSON.stringify(updatedAccepted));
    mongoDB.syncKv(acceptedKey, updatedAccepted);

    // 4. Clean from expert_accepted_sessions_* keys for this expert only
    const checkAcceptedKeys = new Set<string>([
      acceptedKey,
      nameKey ? `expert_accepted_sessions_${nameKey}` : "",
      emailKey ? `expert_accepted_sessions_${emailKey}` : "",
      idKey ? `expert_accepted_sessions_${idKey}` : "",
      "expert_accepted_sessions_jk",
      "expert_accepted_sessions_jk@registry.com",
    ]);

    checkAcceptedKeys.forEach(k => {
      if (!k) return;
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((item: any) => item && item.id !== sessId);
            localStorage.setItem(k, JSON.stringify(filtered));
            mongoDB.syncKv(k, filtered);
          }
        }
      } catch {}
    });

    // 5. Dispatch events (ONLY expert-local events, DO NOT touch client or admin)
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: acceptedKey } }));
      window.dispatchEvent(new Event("storage"));
    }

    notificationService.add({
      target: "expert",
      recipientId: expertProfile?.email || expertProfile?.name,
      type: "session",
      title: "Session Deleted 🗑️",
      message: `Consultation session "${sessTopic}" with ${sessClient} has been deleted.`,
      actionLink: "expert"
    });
  };

  const handleDeleteRequest = (r: any) => {
    if (!r) return;
    const reqId = r.id;
    const reqTopic = r.topic || "Consultation Request";
    const reqClient = r.client || r.client_name || "Client";

    if (!confirm(`Are you sure you want to delete request "${reqTopic}" from ${reqClient}? This will remove it from your incoming requests.`)) {
      return;
    }

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();
    const deletedSessionKey = `expert_deleted_sessions_${expertEmailKey || nameKey || emailKey || "default"}`;

    if (reqId) {
      recordRoleDeleted(reqId, 'expert', expertProfile?.email);
      try {
        const rawDeleted = localStorage.getItem(deletedSessionKey);
        const existing = rawDeleted ? JSON.parse(rawDeleted) : [];
        const next = Array.from(new Set([...existing, reqId]));
        localStorage.setItem(deletedSessionKey, JSON.stringify(next));
        mongoDB.syncKv(deletedSessionKey, next);
      } catch {}

      deleteBooking(reqId, {
        userId: expertProfile?.id,
        userEmail: expertProfile?.email,
        userRole: 'expert'
      }).then((r) => { if (!r?.success) alert(`Could not remove it on the server (${r?.error || 'error'}); it may appear again on another device.`); }).catch(() => {});
    }

    const updatedRequests = requests.filter(item => item.id !== reqId);
    setRequests(updatedRequests);
    try {
      localStorage.setItem(requestsKey, JSON.stringify(updatedRequests));
      mongoDB.syncKv(requestsKey, updatedRequests);
    } catch {}

    const checkRequestKeys = [
      requestsKey,
      nameKey ? `expert_requests_${nameKey}` : "",
      emailKey ? `expert_requests_${emailKey}` : ""
    ].filter(Boolean);

    checkRequestKeys.forEach(k => {
      try {
        const raw = localStorage.getItem(k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((item: any) => item && item.id !== reqId);
            localStorage.setItem(k, JSON.stringify(filtered));
            mongoDB.syncKv(k, filtered);
          }
        }
      } catch {}
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: requestsKey } }));
      window.dispatchEvent(new Event("storage"));
    }
  };

  const handleDeclineRequest = (reqItem: any) => {
    const reqId = typeof reqItem === "object" ? reqItem.id : reqItem;
    if (reqId) {
      updateBookingStatus(reqId, 'rejected').catch(() => {});
    }
    const reqTopic = typeof reqItem === "object" ? reqItem.topic : "";
    const reqClient = typeof reqItem === "object" ? reqItem.client : "";
    const reqClientEmail = typeof reqItem === "object" ? (reqItem.clientEmail || "") : "";

    const nameKey = (expertProfile?.name || "").toLowerCase().trim();
    const emailKey = (expertProfile?.email || "").toLowerCase().trim();
    const idKey = (expertProfile?.id || "").toLowerCase().trim();
    const declinedKey = `expert_declined_${nameKey || emailKey || idKey || "default"}`;

    // 1. Add to persistent declinedIds list
    if (reqId) {
      try {
        const rawDeclined = localStorage.getItem(declinedKey);
        const existing = rawDeclined ? JSON.parse(rawDeclined) : [];
        const next = Array.from(new Set([...existing, reqId]));
        localStorage.setItem(declinedKey, JSON.stringify(next));
        mongoDB.syncKv(declinedKey, next);
      } catch {}
    }

    // 2. Remove from active requests state and requestsKey
    const updatedRequests = requests.filter(r => {
      if (reqId && r.id && r.id === reqId) return false;
      if (reqTopic && r.topic === reqTopic && (r.client === reqClient || !reqClient)) return false;
      return true;
    });
    setRequests(updatedRequests);
    localStorage.setItem(requestsKey, JSON.stringify(updatedRequests));
    mongoDB.syncKv(requestsKey, updatedRequests);

    // 3. Clean from ALL expert_requests_* keys in localStorage and mongoDB
    [nameKey, emailKey, idKey, requestsKey.replace("expert_requests_", "")].filter(Boolean).forEach(k => {
      const rk = `expert_requests_${k}`;
      const raw = localStorage.getItem(rk);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((r: any) => {
              if (reqId && r.id && r.id === reqId) return false;
              if (reqTopic && r.topic === reqTopic) return false;
              return true;
            });
            localStorage.setItem(rk, JSON.stringify(filtered));
            mongoDB.syncKv(rk, filtered);
          }
        } catch {}
      }
    });

    // 4. Update matching client booking status to "Declined by Expert" across all client_upcoming_* keys
    try {
      const targetClientEmail = reqClientEmail ? reqClientEmail.toLowerCase().trim() : "";
      if (targetClientEmail) {
        const clientKey = `client_upcoming_${targetClientEmail}`;
        mongoDB.getKv(clientKey).then((serverData: any) => {
          const list = Array.isArray(serverData) ? serverData : [];
          let srvChanged = false;
          const updated = list.map((b: any) => {
            const matchesId = reqId && b.id && b.id === reqId;
            const matchesTopic = reqTopic && b.topic === reqTopic && (
              !b.expert || !expertProfile?.name ||
              b.expert.toLowerCase().trim() === expertProfile.name.toLowerCase().trim() ||
              (b.expertEmail && expertProfile?.email && b.expertEmail.toLowerCase().trim() === expertProfile.email.toLowerCase().trim())
            );
            if (matchesId || matchesTopic) {
              srvChanged = true;
              return {
                ...b,
                status: "rejected",
                declineReason: "The Expert is currently busy/unavailable and has declined your consultation request."
              };
            }
            return b;
          });
          if (srvChanged) {
            localStorage.setItem(clientKey, JSON.stringify(updated));
            mongoDB.syncKv(clientKey, updated);
          }
        });
      }
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("client_upcoming_")) {
          const raw = localStorage.getItem(key);
          if (raw) {
            const bookings = JSON.parse(raw);
            if (Array.isArray(bookings)) {
              let changed = false;
              const updated = bookings.map((b: any) => {
                const matchesId = reqId && b.id && b.id === reqId;
                const matchesTopic = reqTopic && b.topic === reqTopic && (
                  !b.expert || !expertProfile?.name ||
                  b.expert.toLowerCase().trim() === expertProfile.name.toLowerCase().trim() ||
                  (b.expertEmail && expertProfile?.email && b.expertEmail.toLowerCase().trim() === expertProfile.email.toLowerCase().trim())
                );
                if (matchesId || matchesTopic) {
                  changed = true;
                  return { 
                    ...b, 
                    status: "rejected",
                    declineReason: "The Expert is currently busy/unavailable and has declined your consultation request."
                  };
                }
                return b;
              });
              if (changed) {
                localStorage.setItem(key, JSON.stringify(updated));
                mongoDB.syncKv(key, updated);
              }
            }
          }
        }
      }
    } catch {}

    // 5. Sync declined status to Admin Meeting & Session OPS Desk
    if (reqId) {
      syncSessionToAdminOps({
        id: reqId,
        client: reqClient || "Client ABC",
        clientEmail: reqClientEmail,
        expert: expertProfile?.name || "Senior Expert",
        expertEmail: expertProfile?.email,
        topic: reqTopic,
        status: "rejected",
        isLive: false,
        completed: false,
        meetUrl: "",
        meetCode: ""
      });
    }

    // 6. Dispatch real-time notification to client
    notificationService.add({
      target: "client",
      recipientId: reqClientEmail,
      type: "session",
      title: "Consultation Request Declined",
      message: "The Expert is currently busy/unavailable and has declined your consultation request.",
      actionLink: "client"
    });

    // Centralized Notification Engine: Request Declined Multi-Channel Trigger
    notificationEngine.trigger("request_declined", {
      recipientId: reqClientEmail || reqClient,
      recipientName: reqClient,
      recipientType: "client",
      clientName: reqClient,
      expertName: expertProfile?.name || "Senior Expert",
      topic: reqTopic,
      bookingId: reqId,
      actionLink: "client"
    });

    // 6. Broadcast real-time update
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: "client_upcoming" } }));
      window.dispatchEvent(new CustomEvent("storage"));
    }

    confetti({ particleCount: 30, spread: 40, origin: { y: 0.5 } });
    alert(`❌ Consultation Request Declined!\nThe request has been declined and removed from your queue.`);
  };

  const handleDecline = handleDeclineRequest;

  const handleWithdraw = async () => {
    if (walletBalance <= 0) {
      alert("⚠️ No earnings available for withdrawal yet. Complete client consultation sessions to earn payouts!");
      return;
    }

    const withdrawAmt = walletBalance;
    // Simulated bank transfer (PDF 21 [sim]) recorded as a ledger DEBIT so the server balance agrees.
    const res = await recordWalletTransaction({
      userId: String(expertProfile?.id || ''), userEmail: String(expertProfile?.email || ''), userRole: 'expert',
      amount: withdrawAmt, type: 'DEBIT', description: 'Bank payout (simulated)',
      idempotencyKey: `withdraw-${Date.now()}`
    });
    if (!res.success) { alert(`⚠️ Withdrawal failed: ${res.error || 'server error'}`); return; }
    setWalletBalance(res.newBalance);
    localStorage.setItem(walletKey, String(res.newBalance));

    notificationService.add({
      target: "expert",
      recipientId: expertProfile?.email || expertProfile?.name,
      type: "wallet",
      title: "Bank Payout Dispatched",
      message: `₹${withdrawAmt.toLocaleString("en-IN")} has been dispatched to your registered bank account.`,
      actionLink: "expert"
    });

    confetti({ particleCount: 70, spread: 60, origin: { y: 0.5 } });
    alert(`✅ Bank Payout Initiated!\n₹${withdrawAmt.toLocaleString("en-IN")} has been transferred to your registered bank account via NEFT/UPI.`);
  };

  const handleSelectDocFile = (docType: ExpertDocType, file: File | null) => {
    if (!file) {
      setSelectedUploadFiles(prev => {
        const copy = { ...prev };
        delete copy[docType];
        return copy;
      });
      return;
    }

    const val = validateDocumentFile(file);
    if (!val.valid) {
      showDocToast(val.error || "Invalid file", "error");
      return;
    }

    setSelectedUploadFiles(prev => ({
      ...prev,
      [docType]: file
    }));
  };

  const handleSaveAllDocs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedExpertUuid) {
      showDocToast("Could not resolve expert profile identifier. Please sign in again.", "error");
      return;
    }

    const filesToUpload = Object.entries(selectedUploadFiles).filter(([_, f]) => Boolean(f)) as [ExpertDocType, File][];

    if (filesToUpload.length === 0) {
      showDocToast("⚠️ Please choose at least one PDF credential document to submit.", "error");
      return;
    }

    setIsSavingDocs(true);
    let successCount = 0;
    const errors: string[] = [];
    const updatedDocsMap = { ...supabaseDocs };

    for (const [docType, file] of filesToUpload) {
      const existingDoc = supabaseDocs[docType];
      const res = await uploadSingleExpertDocument(
        resolvedExpertUuid,
        docType,
        file,
        existingDoc?.file_path
      );

      if (res.success && res.document) {
        successCount++;
        updatedDocsMap[docType] = res.document;
      } else {
        errors.push(res.error || `Failed to upload ${docType}`);
      }
    }

    setIsSavingDocs(false);

    if (errors.length > 0) {
      showDocToast(errors.join("; "), "error");
    }

    if (successCount > 0) {
      // Update state immediately without waiting for page refresh
      setSupabaseDocs(updatedDocsMap);
      setSelectedUploadFiles({});

      // Reset verification status upon new upload
      const isResubmit = expertProfile?.rejected === true || expertProfile?.verificationStatus === 'rejected' || expertProfile?.status === 'Rejected';
      const nextStatus = isResubmit ? 'Pending Review (Re-submitted)' : 'Pending Review';

      if (onUpdateExpertProfile && expertProfile) {
        onUpdateExpertProfile({
          ...expertProfile,
          status: nextStatus,
          verified: false,
          verificationStatus: "pending",
          rejected: false,
          rejectionReason: null
        });
      }

      try {
        void sendRealtimeBroadcast('admin-kyc-desk', 'document_uploaded', {
            expertId: resolvedExpertUuid,
            status: nextStatus,
            verificationStatus: 'pending_verification',
            isResubmission: isResubmit
          });
      } catch {}

      confetti({ particleCount: 50, spread: 60, origin: { y: 0.5 } });
      showDocToast("✅ Documents successfully uploaded and synchronized with Supabase database!", "success");
    }
  };

  const handleViewDocument = async (doc: SupabaseExpertDoc) => {
    try {
      const signedUrl = await getDocumentSignedUrl(doc.file_path, 3600);
      window.open(signedUrl, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      console.error("View document error:", err);
      showDocToast(err?.message || "Failed to generate signed document preview URL", "error");
    }
  };

  const handleReplaceDocument = async (docType: ExpertDocType, file: File) => {
    if (!resolvedExpertUuid) {
      showDocToast("Could not resolve expert identifier.", "error");
      return;
    }

    const val = validateDocumentFile(file);
    if (!val.valid) {
      showDocToast(val.error || "Invalid file", "error");
      return;
    }

    setIsSavingDocs(true);
    const existingDoc = supabaseDocs[docType];
    const res = await uploadSingleExpertDocument(
      resolvedExpertUuid,
      docType,
      file,
      existingDoc?.file_path
    );
    setIsSavingDocs(false);

    if (res.success && res.document) {
      setSupabaseDocs(prev => ({
        ...prev,
        [docType]: res.document!
      }));

      // Status resets upon document replacement
      const isResubmit = expertProfile?.rejected === true || expertProfile?.verificationStatus === 'rejected' || expertProfile?.status === 'Rejected';
      const nextStatus = isResubmit ? 'Pending Review (Re-submitted)' : 'Pending Review';

      if (onUpdateExpertProfile && expertProfile) {
        onUpdateExpertProfile({
          ...expertProfile,
          status: nextStatus,
          verified: false,
          verificationStatus: "pending",
          rejected: false,
          rejectionReason: null
        });
      }

      try {
        void sendRealtimeBroadcast('admin-kyc-desk', 'document_uploaded', {
            expertId: resolvedExpertUuid,
            documentType: docType,
            document: res.document,
            status: nextStatus,
            verificationStatus: 'pending_verification',
            isResubmission: isResubmit
          });
      } catch {}

      showDocToast(`✅ ${res.document.file_name} replaced and queued for Admin audit!`, "success");
    } else {
      showDocToast(res.error || "Failed to replace document", "error");
    }
  };

  const handleDeleteDocument = async (docType: ExpertDocType) => {
    const existingDoc = supabaseDocs[docType];
    if (!existingDoc || !resolvedExpertUuid) return;

    const confirmDelete = window.confirm(`Are you sure you want to delete ${existingDoc.file_name}?`);
    if (!confirmDelete) return;

    setIsSavingDocs(true);
    const res = await deleteExpertDocument(
      resolvedExpertUuid,
      docType,
      existingDoc.file_path
    );
    setIsSavingDocs(false);

    if (res.success) {
      setSupabaseDocs(prev => ({
        ...prev,
        [docType]: null
      }));
      showDocToast("Document deleted successfully.", "success");
    } else {
      showDocToast(res.error || "Failed to delete document", "error");
    }
  };

  const handleOpenDocPreview = async (docSlot?: any, defaultTitle = "Document Proof") => {
    if (!docSlot) return;
    const docId = docSlot.id || `doc-${expertProfile?.id || "exp"}-${docSlot.type}`;
    let fileData = docSlot.fileData;

    // 1. Try Supabase Storage signed URL if filePath exists
    const filePath = docSlot.filePath || docSlot.file_path;
    if (filePath && (!fileData || (!fileData.startsWith("data:") && !fileData.startsWith("blob:") && !fileData.includes("supabase.co")))) {
      try {
        const sRes = await fetch(`/api/documents/signed-url?filePath=${encodeURIComponent(filePath)}`);
        if (sRes.ok) {
          const sData = await sRes.json();
          if (sData.signedUrl) {
            fileData = sData.signedUrl;
          }
        }
      } catch (e) {
        console.warn("Signed URL fetch failed:", e);
      }
    }

    // Direct static server check
    if (docSlot.fileName && (!fileData || !fileData.startsWith("data:"))) {
      try {
        const staticUrl = `/uploaded_docs/${encodeURIComponent(docSlot.fileName)}`;
        const chk = await fetch(staticUrl, { method: "HEAD" });
        if (chk.ok) {
          fileData = staticUrl;
        }
      } catch {}
    }

    if (!fileData) {
      fileData = (await getDocFile(docSlot.fileName || docId, {
        id: docId,
        type: docSlot.type,
        title: docSlot.title || defaultTitle,
        fileName: docSlot.fileName,
        expertId: expertProfile?.id,
        expertName: expertProfile?.name,
        expertEmail: expertProfile?.email,
        status: docSlot.status || "Verified in Database"
      })) || undefined;
    }
    setViewerDoc({
      id: docId,
      title: docSlot.title || defaultTitle,
      fileName: docSlot.fileName,
      fileSize: docSlot.fileSize || "1.8 MB",
      fileData,
      uploadedAt: docSlot.uploadedAt,
      status: docSlot.status || "Verified in Database",
      expertName: expertProfile?.name,
      expertEmail: expertProfile?.email,
      expertField: expertProfile?.field
    });
  };

  const isLight = theme === "light";

  return (
    <div 
      style={{ 
        color: isLight ? "#0F172A" : "#F8FAFC", 
        ...body, 
        minHeight: "100vh", 
        position: "relative",
        overflowX: "clip" // background video/decoration is wider than a phone screen
      }} 
      className="transition-colors duration-300 relative min-h-screen"
    >
      {/* Animated Video Background for Mentora Expert Portal */}
      <ExpertBackgroundVideo theme={theme} />

      {/* Main Expert Portal Content Layer */}
      <div className="relative z-10 min-h-screen flex flex-col">
        {/* Executive Command Desk Header */}
        <header className={`flex flex-wrap items-center gap-3 sm:gap-6 px-4 sm:px-8 py-3 sm:py-4 border-b relative z-30 backdrop-blur-xl ${isLight ? "bg-white/95 border-slate-200" : "bg-[#0B111A]/85 border-white/10"}`}>
        <button
          type="button"
          onClick={() => {
            setPage("landing");
          }}
          className="bg-transparent border-0 p-0 cursor-pointer hover:opacity-90 transition-opacity"
          title="Return to Mentora Home"
        >
          <Logo theme={theme} />
        </button>


        
        <div className="hidden 2xl:block w-36 h-14 relative overflow-hidden">
          <TrophyGraphic />
        </div>

        <div className="ml-auto flex items-center gap-3">
          {onToggleTheme && <ThemeToggle theme={theme} onToggle={onToggleTheme} />}
          <NotificationCenter role="expert" recipientId={expertProfile?.email || expertProfile?.name} darkTheme={!isLight} onNavigate={setPage} />
          <span className="text-xs px-3 py-1 rounded-full font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ background: "rgba(245, 158, 11, 0.12)", color: isLight ? "#B45309" : "#FCD34D", border: "1px solid rgba(245, 158, 11, 0.35)" }}>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
            Senior Advisory Desk
          </span>
          <button onClick={onLogout || (() => setPage("landing"))} className={`p-2 rounded-lg transition-colors cursor-pointer ${isLight ? "text-slate-500 hover:text-slate-900 hover:bg-slate-100" : "text-slate-400 hover:text-white hover:bg-white/10"}`} title="Sign Out" aria-label="Sign out">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-[300px_1fr] gap-6 sm:gap-8 px-4 sm:px-8 py-6 sm:py-8">
        {/* Left Aside: Profile & Document Verification Zone */}
        <aside className="space-y-6">
          <div 
            className={`p-5 rounded-2xl border shadow-xl space-y-4 transition-colors ${
              isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]"
            }`} 
            style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
          >
            <div className="flex items-center gap-3.5">
              <div className="w-13 h-13 rounded-2xl flex items-center justify-center text-sm font-black shrink-0 bg-gradient-to-tr from-amber-500 to-amber-700 text-slate-950 shadow-md">
                {expertProfile?.initials || "EX"}
              </div>
              <div className="min-w-0 flex-1">
                <p style={{ ...display }} className={`text-lg font-bold truncate ${isLight ? "text-slate-900" : "text-white"}`}>{expertProfile?.name || "Senior Expert"}</p>
                <p className={`text-xs truncate ${isLight ? "text-slate-500" : "text-slate-400"}`}>{expertProfile?.field || "Advisory"}</p>
              </div>
            </div>

            <div className="pt-1">
              <Pill tone={expertProfile?.verified ? "moss" : (expertProfile?.rejected ? "rust" : "brass")}>
                <ShieldCheck size={12} /> {expertProfile?.verified ? "Verified History" : (expertProfile?.rejected ? "Audit Rejected" : "Pending Audit")}
              </Pill>
            </div>

            <div className={`pt-3.5 flex items-center justify-between text-xs border-t ${isLight ? "border-slate-100" : "border-white/10"}`}>
              <span className={`${isLight ? "text-slate-500" : "text-slate-400"} uppercase font-mono`}>Base Demand</span>
              <span className={`font-bold font-mono text-base ${isLight ? "text-amber-600" : "text-amber-400"}`}>₹{expertProfile?.baseRate || 600}/hr</span>
            </div>
            <div className={`pt-2 flex items-center justify-between text-xs`}>
              <span className={`${isLight ? "text-slate-500" : "text-slate-400"} uppercase font-mono`}>Project Review</span>
              <span className={`font-bold font-mono text-base ${isLight ? "text-cyan-600" : "text-cyan-400"}`}>₹{currentProjectReviewPrice.toLocaleString('en-IN')}</span>
            </div>

            <div className="pt-2 space-y-2">
              <Button3D 
                full 
                size="sm" 
                variant={activeExpertTab === "availability" ? "moss" : "brass"} 
                onClick={() => setActiveExpertTab("availability")}
              >
                <CalendarDays size={14} /> Availability Management
              </Button3D>
              <Button3D full size="sm" variant="brass" onClick={() => setShowEditProfileModal(true)}>
                <Edit3 size={14} /> Edit Profile & Rate
              </Button3D>
              <Button3D full size="sm" variant="ghost" onClick={() => setSelectedExpertForProfile(expertProfile)}>
                <FileText size={14} /> View Live Dossier
              </Button3D>
            </div>
          </div>

          <div 
            className={`p-5 rounded-2xl border shadow-xl space-y-3.5 transition-colors ${
              isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]"
            }`} 
            style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
          >
            <div className="flex items-center justify-between">
              <p className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${isLight ? "text-slate-900" : "text-white"}`}>
                <FileCheck size={14} className={isLight ? "text-amber-600" : "text-amber-400"} /> Upload Credentials (PDF)
              </p>
              {(() => {
                const uploaded = Object.values(supabaseDocs).filter(Boolean);
                const allVerified = REQUIRED_DOC_TYPES.every(t => supabaseDocs[t]?.status === 'verified');
                if (uploaded.length > 0) {
                  return (
                    <span className={`text-[9px] font-mono px-2 py-0.5 rounded-full border ${
                      allVerified
                        ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                        : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                    }`}>
                      {allVerified ? "Verified Badge" : "Database Synced"}
                    </span>
                  );
                }
                return null;
              })()}
            </div>

            <p className={`text-[11px] leading-relaxed ${isLight ? "text-slate-500" : "text-slate-400"}`}>
              Upload work experience certificate, offer letter & CV (PDF only, up to 10MB) for Admin audit to earn official Verified Badge.
            </p>

            <form onSubmit={handleSaveAllDocs} className="space-y-3 pt-1">
              {REQUIRED_DOC_TYPES.map((docType) => {
                const meta = DOC_TYPE_META[docType];
                const doc = supabaseDocs[docType];
                const selectedFile = selectedUploadFiles[docType];

                if (doc) {
                  // Document already uploaded in Supabase -> Show View / Replace / Delete
                  return (
                    <div key={docType} className={`p-3 border rounded-xl space-y-2 transition-all ${
                      isLight ? "border-slate-200 bg-slate-50" : "border-white/10 bg-[#111A27]"
                    }`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <span className={`font-semibold block text-[11px] truncate ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                            {meta.title}
                          </span>
                          <span className={`text-[10px] font-mono block truncate ${isLight ? "text-slate-600" : "text-slate-400"}`} title={doc.file_name}>
                            {doc.file_name}
                          </span>
                          <span className="text-[9px] text-amber-500 font-mono block">
                            {formatDocumentSize(doc.file_size)} · {new Date(doc.uploaded_at).toLocaleDateString()}
                          </span>
                        </div>

                        {/* Status Badge */}
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border shrink-0 flex items-center gap-1 uppercase tracking-wider ${
                          doc.status === 'verified'
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : doc.status === 'rejected'
                            ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                            : "bg-amber-500/15 text-amber-400 border-amber-500/30"
                        }`}>
                          {doc.status === 'verified' ? (
                            <><Check size={10} /> Verified</>
                          ) : doc.status === 'rejected' ? (
                            <><AlertCircle size={10} /> Rejected</>
                          ) : (
                            <><Clock size={10} /> Pending</>
                          )}
                        </span>
                      </div>

                      {/* Admin Remark if Rejected */}
                      {doc.status === 'rejected' && doc.admin_remark && (
                        <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-[10px] text-rose-300 font-mono">
                          <span className="font-bold">Admin Remark:</span> {doc.admin_remark}
                        </div>
                      )}

                      {/* 3 Action Buttons: View, Replace, Delete */}
                      <div className="flex items-center gap-2 pt-1 border-t border-slate-200/40 dark:border-white/5">
                        <button
                          type="button"
                          onClick={() => handleViewDocument(doc)}
                          className="text-[11px] font-bold text-amber-500 hover:text-amber-400 flex items-center gap-1 cursor-pointer transition-colors"
                          title="Open document in a new tab"
                        >
                          <ExternalLink size={12} /> View
                        </button>

                        <span className="text-slate-500 text-[10px]">·</span>

                        <label className="text-[11px] font-bold text-sky-500 hover:text-sky-400 flex items-center gap-1 cursor-pointer transition-colors">
                          <RefreshCw size={12} /> Replace
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            className="hidden"
                            disabled={isSavingDocs}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleReplaceDocument(docType, file);
                              e.target.value = '';
                            }}
                          />
                        </label>

                        <span className="text-slate-500 text-[10px]">·</span>

                        <button
                          type="button"
                          onClick={() => handleDeleteDocument(docType)}
                          disabled={isSavingDocs}
                          className="text-[11px] font-bold text-rose-500 hover:text-rose-400 flex items-center gap-1 cursor-pointer transition-colors ml-auto"
                          title="Delete this document"
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      </div>
                    </div>
                  );
                }

                // Document not yet uploaded -> Render File Input with client validation
                return (
                  <div key={docType} className={`p-2.5 border rounded-xl space-y-1.5 ${
                    isLight ? "border-slate-200 bg-slate-50" : "border-white/10 bg-[#111A27]"
                  }`}>
                    <span className={`font-semibold block text-[11px] ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                      {meta.title}
                    </span>
                    <span className="text-[10px] text-slate-500 block">
                      {meta.subtitle} (PDF only, max 10MB)
                    </span>

                    {selectedFile ? (
                      <div className="flex items-center justify-between p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10px]">
                        <span className="truncate text-amber-400 font-mono font-medium">
                          📄 {selectedFile.name} ({formatDocumentSize(selectedFile.size)})
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectDocFile(docType, null)}
                          className="text-slate-400 hover:text-white ml-2 cursor-pointer"
                          title="Remove file"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ) : (
                      <input
                        type="file"
                        accept=".pdf,application/pdf"
                        disabled={isSavingDocs}
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          handleSelectDocFile(docType, file);
                        }}
                        className={`text-[10px] mt-1 block w-full file:mr-2 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-[10px] file:font-semibold file:bg-amber-500/10 file:text-amber-500 hover:file:bg-amber-500/20 cursor-pointer ${
                          isLight ? "text-slate-600" : "text-slate-400"
                        }`}
                      />
                    )}
                  </div>
                );
              })}

              {/* Save Documents to Database Button */}
              {Object.keys(selectedUploadFiles).length > 0 && (
                <Button3D
                  full
                  size="sm"
                  type="submit"
                  variant="brass"
                  disabled={isSavingDocs}
                >
                  <Upload size={13} className={isSavingDocs ? "animate-spin" : ""} /> {isSavingDocs ? "Saving to Database..." : "Save Documents to Database"}
                </Button3D>
              )}
            </form>
          </div>
        </aside>

        {/* Right Section: Telemetry & Sessions */}
        <section>
          {/* Dynamic Admin Audit Status Notification Banner */}
          {(() => {
            const isApproved = expertProfile?.verified === true && expertProfile?.verificationStatus === "approved" && !expertProfile?.rejected;
            const isRejected = expertProfile?.status === 'Rejected' || expertProfile?.verificationStatus === 'rejected' || expertProfile?.rejected === true;
            const isResubmitted = expertProfile?.status === 'Pending Review (Re-submitted)' || String(expertProfile?.status).includes('Re-submitted');

            if (isApproved) {
              return (
                <div className={`mb-6 p-4 rounded-2xl border flex items-center gap-3.5 shadow-xl backdrop-blur-md ${
                  isLight ? "bg-emerald-50 text-emerald-900 border-emerald-300 shadow-sm" : "bg-emerald-950/50 text-emerald-200 border-emerald-500/40"
                }`}>
                  <ShieldCheck size={22} className={isLight ? "text-emerald-600 shrink-0" : "text-emerald-400 shrink-0"} />
                  <div>
                    <p className={`font-bold text-sm ${isLight ? "text-emerald-900" : "text-emerald-100"}`}>
                      Your documents have been audited and your account has been verified by Admin. Your profile is now live and you are ready to take work.
                    </p>
                  </div>
                </div>
              );
            }

            if (isRejected) {
              return (
                <div className="mb-6 p-4 rounded-2xl border flex items-start gap-3.5 shadow-xl backdrop-blur-md bg-rose-950/70 text-rose-200 border-rose-500/50 animate-fadeIn">
                  <AlertCircle size={22} className="text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-sm text-rose-200 flex items-center gap-2">
                      Submission Rejected
                    </p>
                    <p className="text-xs mt-1 leading-relaxed text-rose-300 font-medium">
                      {expertProfile?.rejectionReason || "Your submission has been rejected because the uploaded documents were not valid. Please upload valid documents and re-apply."}
                    </p>
                    <p className="text-[11px] text-rose-400/80 mt-1.5 font-mono">
                      You can replace or re-upload your credential documents on the left. Upon uploading, your submission will automatically change to &quot;Pending Review (Re-submitted)&quot; for admin verification.
                    </p>
                  </div>
                </div>
              );
            }

            if (isResubmitted) {
              return (
                <div className="mb-6 p-4 rounded-2xl border flex items-start gap-3.5 shadow-xl backdrop-blur-md bg-indigo-950/50 text-indigo-200 border-indigo-500/40 animate-fadeIn">
                  <RefreshCw size={22} className="text-indigo-400 shrink-0 mt-0.5 animate-spin" />
                  <div>
                    <p className="font-bold text-sm text-indigo-200 flex items-center gap-2">
                      Pending Review (Re-submitted)
                    </p>
                    <p className="text-xs mt-1 leading-relaxed text-indigo-300">
                      Your updated credentials have been re-submitted to the Admin KYC Verification Queue. The admin is auditing your latest documents.
                    </p>
                  </div>
                </div>
              );
            }

            return (
              <div className={`mb-6 p-4 rounded-2xl border flex items-start gap-3.5 shadow-xl backdrop-blur-md ${
                isLight ? "bg-amber-50 text-amber-950 border-amber-300 shadow-sm" : "bg-amber-950/40 text-amber-200 border-amber-500/40"
              }`}>
                <Clock size={22} className="text-amber-500 shrink-0 mt-0.5 animate-pulse" />
                <div>
                  <p className={`font-bold text-sm flex items-center gap-2 ${isLight ? "text-amber-900" : "text-amber-100"}`}>
                    Verification pending – admin audit
                  </p>
                  <p className={`text-xs mt-1 leading-relaxed ${isLight ? "text-amber-800 font-medium" : "text-amber-300/90"}`}>
                    Please upload all your documents in the Documents section so the admin can verify them.
                  </p>
                </div>
              </div>
            );
          })()}

          {/* Top Navigation Tabs for Expert Desk */}
          <div className="flex items-center gap-2 mb-6 border-b border-slate-200 dark:border-white/10 pb-3">
            <button
              onClick={() => setActiveExpertTab("sessions")}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                activeExpertTab === "sessions"
                  ? "bg-amber-500 text-slate-950 shadow-md"
                  : (isLight ? "bg-white/90 text-slate-900 border border-slate-300/80 shadow-xs backdrop-blur-md hover:bg-white hover:text-black font-extrabold" : "text-slate-400 hover:bg-white/10")
              }`}
            >
              <CalendarDays size={14} /> Advisory Sessions & Telemetry
            </button>
            <button
              onClick={() => setActiveExpertTab("availability")}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                activeExpertTab === "availability"
                  ? "bg-amber-500 text-slate-950 shadow-md"
                  : (isLight ? "bg-white/90 text-slate-900 border border-slate-300/80 shadow-xs backdrop-blur-md hover:bg-white hover:text-black font-extrabold" : "text-slate-400 hover:bg-white/10")
              }`}
            >
              <Clock size={14} /> Availability Management
            </button>
            <button
              onClick={() => setActiveExpertTab("project_reviews")}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer relative ${
                activeExpertTab === "project_reviews"
                  ? "bg-cyan-500 text-slate-950 shadow-md"
                  : (isLight ? "bg-white/90 text-slate-900 border border-slate-300/80 shadow-xs backdrop-blur-md hover:bg-white hover:text-black font-extrabold" : "text-slate-400 hover:bg-white/10")
              }`}
            >
              <Briefcase size={14} /> Dedicated Project Reviews
              {expertProjectReviews.filter(r => r.status === 'PendingExpertAcceptance').length > 0 && (
                <span className="bg-red-500 text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-full animate-pulse ml-1">
                  {expertProjectReviews.filter(r => r.status === 'PendingExpertAcceptance').length}
                </span>
              )}
            </button>
          </div>

          {activeExpertTab === "availability" ? (
            <div id="expert-availability-manager-container" className="space-y-6">
              <ExpertAvailabilityManager
                expertId={resolvedExpertId}
                expertName={expertProfile?.name}
                isAdmin={false}
                theme={theme}
              />
            </div>
          ) : activeExpertTab === "project_reviews" ? (
            <div className="space-y-6">
              {/* Expert Project Reviews Desk (WORKFLOW B) */}
              <div className={`p-6 rounded-3xl border flex flex-col md:flex-row md:items-center justify-between gap-6 relative overflow-hidden ${
                isLight ? "bg-gradient-to-r from-amber-50 via-white to-cyan-50 border-slate-200 text-slate-900 shadow-sm" : "bg-gradient-to-r from-[#0d1522] via-[#09101a] to-[#07131e] border-white/10 text-white"
              }`}>
                <div className="relative z-10 max-w-2xl">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold mb-3 border bg-cyan-500/10 border-cyan-500/30 text-cyan-400">
                    <Sparkles size={14} /> Workflow B — Dedicated Executive Advisory
                  </div>
                  <h2 style={{ ...display }} className="text-2xl font-black tracking-tight">
                    Dedicated Project Reviews Desk
                  </h2>
                  <p className={`text-xs mt-1.5 leading-relaxed ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                    Comprehensive multi-day engagements. Review incoming client project audits, inspect submitted code & documents, consult via Google Meet (up to 2 sessions), and submit written advisory findings to unlock escrow payouts.
                  </p>
                </div>
              </div>

              {/* Project Review Authoritative Pricing Synchronization Card */}
              <div className={`p-5 rounded-2xl border flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                isLight ? "bg-white border-slate-200 shadow-sm" : "bg-[#0B111A] border-white/10"
              }`}>
                <div className="flex items-start sm:items-center gap-3.5">
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 shrink-0 mt-0.5 sm:mt-0">
                    <IndianRupee size={22} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-xs tracking-wider uppercase text-slate-400">PROJECT REVIEW PRICE</h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        Synchronized
                      </span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-xs text-slate-400">Your Current Price:</span>
                      <strong className="font-mono text-amber-400 text-xl font-black">₹{currentProjectReviewPrice.toLocaleString('en-IN')}</strong>
                    </div>
                    <p className={`text-xs mt-0.5 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                      This is the amount charged for your Project Review service.
                    </p>
                    <span className="text-[10px] text-slate-500 font-medium block mt-0.5">
                      Maximum allowed price: ₹2,000
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 self-start md:self-center">
                  {!isEditingPRPrice ? (
                    <button
                      onClick={() => {
                        setPriceInputVal(String(currentProjectReviewPrice));
                        setIsEditingPRPrice(true);
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all cursor-pointer shadow flex items-center gap-1.5"
                    >
                      <Save size={13} />
                      <span>Edit Price</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="relative">
                        <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">₹</span>
                        <input
                          type="number"
                          min={0}
                          max={2000}
                          value={priceInputVal}
                          onChange={(e) => setPriceInputVal(e.target.value)}
                          placeholder="0 - 2000"
                          className={`w-32 pl-7 pr-3 py-1.5 text-xs rounded-xl outline-none font-bold font-mono border transition-all ${
                            isLight
                              ? "bg-slate-50 border-slate-300 text-slate-900 focus:bg-white focus:border-amber-500"
                              : "bg-[#111A27] border-white/15 text-white focus:border-amber-400"
                          }`}
                        />
                      </div>
                      <button
                        onClick={handleSavePRPrice}
                        disabled={isSavingPrice}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all cursor-pointer shadow flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Save size={13} />
                        <span>{isSavingPrice ? "Saving..." : "Save Price"}</span>
                      </button>
                      <button
                        onClick={() => setIsEditingPRPrice(false)}
                        className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white transition-all cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {priceFeedbackMsg && (
                    <span className={`text-[11px] font-bold block sm:inline ${priceFeedbackMsg.startsWith('✅') ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {priceFeedbackMsg}
                    </span>
                  )}
                </div>
              </div>


              {/* Metrics Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>Pending Requests</div>
                  <div className="text-2xl font-black font-mono mt-1 text-amber-400">
                    {expertProjectReviews.filter(r => r.status === 'PendingExpertAcceptance').length}
                  </div>
                </div>
                <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>Active Workspaces</div>
                  <div className="text-2xl font-black font-mono mt-1 text-cyan-400">
                    {expertProjectReviews.filter(r => r.status === 'Accepted' || r.status === 'InReview' || r.status === 'ProjectSubmitted' || r.status === 'MeetingScheduled' || r.status === 'MeetingRequested').length}
                  </div>
                </div>
                <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>Completed Reviews</div>
                  <div className="text-2xl font-black font-mono mt-1 text-emerald-400">
                    {expertProjectReviews.filter(r => r.status === 'ReviewCompleted' || r.status === 'Completed').length}
                  </div>
                </div>
                <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>PR Payouts Earned</div>
                  <div className="text-2xl font-black font-mono mt-1 text-emerald-400">
                    ₹{expertProjectReviews
                      .filter(r => r.status === 'ReviewCompleted' || r.status === 'Completed')
                      .reduce((sum, r) => sum + (r.expertEarning || 0), 0)
                      .toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Project Review Requests Section (Requirement 2) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className={`text-xs font-bold uppercase tracking-wider flex items-center gap-2 ${isLight ? "text-amber-800" : "text-amber-400"}`}>
                    <AlertCircle size={14} className="text-amber-500 animate-pulse" /> Project Review Requests ({expertProjectReviews.filter(r => r.status === 'PendingExpertAcceptance').length})
                  </h3>
                  <button
                    type="button"
                    onClick={loadExpertProjectReviews}
                    className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer flex items-center gap-1.5 ${
                      isLight ? "border-slate-300 hover:bg-slate-100 text-slate-700" : "border-white/10 hover:bg-white/5 text-slate-300"
                    }`}
                  >
                    <RefreshCw size={12} /> Refresh Requests
                  </button>
                </div>

                {expertProjectReviews.filter(r => r.status === 'PendingExpertAcceptance').length === 0 ? (
                  <div className={`p-8 rounded-2xl border text-center ${
                    isLight ? "bg-white border-slate-200 text-slate-500" : "bg-[#0B111A] border-white/10 text-slate-400"
                  }`}>
                    <Clock size={22} className="mx-auto mb-2 text-amber-500/60" />
                    <p className="text-xs font-bold">No Pending Project Review Requests</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">When a client requests a Dedicated Project Review with you, it will appear here for your decision.</p>
                  </div>
                ) : (
                  <div className="grid gap-4">
                    {expertProjectReviews.filter(r => r.status === 'PendingExpertAcceptance').map((pr) => (
                      <div
                        key={pr.projectReviewId}
                        className={`p-6 rounded-2xl border transition-all ${
                          isLight
                            ? "bg-amber-50/60 border-amber-300 shadow-md"
                            : "bg-[#0B111A] border-amber-500/40 shadow-[0_0_20px_rgba(245,158,11,0.15)]"
                        }`}
                      >
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="space-y-1.5 max-w-xl">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs text-amber-500 font-bold">{pr.projectReviewId}</span>
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40">
                                Pending Expert Acceptance
                              </span>
                              <span className={`text-[10px] px-2 py-0.5 rounded-full border ${isLight ? "bg-white border-slate-200 text-slate-700" : "bg-white/5 border-white/10 text-slate-300"}`}>
                                {pr.packageName || "Dedicated Project Review"}
                              </span>
                              <span className="text-[10px] text-slate-400 flex items-center gap-1 font-mono">
                                <Clock size={11} className="text-amber-400" />
                                {new Date(pr.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                              </span>
                            </div>
                            <h4 className={`text-base font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
                              {pr.expectedScope || pr.reviewType || "Project Review Request"}
                            </h4>
                            <p className={`text-xs ${isLight ? "text-slate-600" : "text-slate-300"}`}>
                              Requested by <strong>{pr.clientName}</strong> ({pr.clientEmail})
                            </p>
                            <p className={`text-xs italic line-clamp-2 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                              "{pr.submission?.description || pr.requestNotes || "Initial submission provided."}"
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-6 lg:justify-end">
                            <div className="text-right">
                              <div className={`text-[10px] uppercase font-mono ${isLight ? "text-slate-500" : "text-slate-400"}`}>Your Net Payout</div>
                              <div className="text-xl font-black font-mono text-emerald-400">
                                ₹{(pr.expertEarning || Math.round(pr.price * 0.85)).toLocaleString('en-IN')}
                              </div>
                              <div className={`text-[10px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                                Client Escrow: ₹{pr.price.toLocaleString('en-IN')} {pr.paymentStatus === 'PaymentSuccessful' ? '(Funded)' : ''}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={isProcessingPRAction}
                                onClick={() => handleAcceptProjectReview(pr.projectReviewId)}
                                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-all shadow-md cursor-pointer flex items-center gap-1.5"
                              >
                                <Check size={14} /> Accept Review
                              </button>
                              <button
                                type="button"
                                disabled={isProcessingPRAction}
                                onClick={() => {
                                  setDeclineReasonModalId(pr.projectReviewId);
                                  setDeclineReasonText("");
                                }}
                                className="px-3.5 py-2 rounded-xl text-xs font-bold border border-red-500/40 text-red-400 hover:bg-red-500/10 transition-all cursor-pointer"
                              >
                                Decline
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveExpertPRWorkspaceId(pr.projectReviewId)}
                                className="px-3.5 py-2 rounded-xl text-xs font-bold border border-white/20 text-slate-300 hover:text-white hover:bg-white/10 transition-all cursor-pointer"
                              >
                                Details
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Active & Completed Reviews */}
              <div className="space-y-3">
                <h3 className={`text-xs font-bold uppercase tracking-wider flex items-center gap-2 ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                  <Briefcase size={14} className="text-cyan-400" /> Active & Completed Workspaces ({expertProjectReviews.filter(r => r.status !== 'PendingExpertAcceptance').length})
                </h3>

                {expertProjectReviews.filter(r => r.status !== 'PendingExpertAcceptance').length === 0 ? (
                  <div className={`p-8 rounded-2xl border text-center ${isLight ? "bg-white border-slate-200 text-slate-500" : "bg-[#0B111A] border-white/10 text-slate-400"}`}>
                    <p className="text-xs">No active or completed Dedicated Project Reviews found.</p>
                  </div>
                ) : (
                  <div className="grid gap-4">
                    {expertProjectReviews.filter(r => r.status !== 'PendingExpertAcceptance').map((pr) => {
                      const isComplete = pr.status === 'ReviewCompleted' || pr.status === 'Completed';
                      const isDeclined = pr.status === 'Declined';
                      return (
                        <div
                          key={pr.projectReviewId}
                          className={`p-5 rounded-2xl border transition-all ${
                            isLight
                              ? "bg-white border-slate-200 hover:border-cyan-500/40"
                              : "bg-[#0B111A] border-white/10 hover:border-cyan-500/40 hover:shadow-[0_0_20px_rgba(6,182,212,0.1)]"
                          }`}
                        >
                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs text-slate-500">{pr.projectReviewId}</span>
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  isComplete
                                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                    : isDeclined
                                      ? "bg-red-500/20 text-red-400 border-red-500/40"
                                      : "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                                }`}>
                                  {isComplete ? "Completed" : isDeclined ? "Declined" : "Active In Progress"}
                                </span>
                                <span className={`text-[10px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                                  Client: {pr.clientName}
                                </span>
                              </div>
                              <h4 className={`text-base font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
                                {pr.expectedScope || pr.reviewType || "Dedicated Project Review"}
                              </h4>
                              <p className={`text-xs line-clamp-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                                {pr.submission?.description || pr.requestNotes || "Initial materials in workspace."}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-6 lg:justify-end">
                              <div className="text-right">
                                <div className={`text-[10px] uppercase font-mono ${isLight ? "text-slate-500" : "text-slate-400"}`}>Your Payout</div>
                                <div className="text-base font-bold font-mono text-emerald-400">
                                  ₹{(pr.expertEarning || Math.round(pr.price * 0.85)).toLocaleString('en-IN')}
                                </div>
                                <div className={`text-[10px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                                  {pr.expertEarningStatus === 'EarningReleased' ? '✅ Released to Wallet' : '⏳ Escrow Pending'}
                                </div>
                              </div>

                              <div className={`text-right border-l pl-4 ${isLight ? "border-slate-200" : "border-white/10"}`}>
                                <div className={`text-[10px] uppercase font-mono ${isLight ? "text-slate-500" : "text-slate-400"}`}>Consultations</div>
                                <div className="text-base font-bold font-mono text-cyan-400">
                                  {pr.completedMeetingCount} / 2 used
                                </div>
                                <div className={`text-[10px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                                  {pr.submission?.files?.length || 0} docs · {pr.chat?.length ?? pr.chatCount ?? 0} msgs
                                </div>
                              </div>

                              <div className="shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setActiveExpertPRWorkspaceId(pr.projectReviewId)}
                                  className="px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-all flex items-center gap-1.5 shadow-md cursor-pointer"
                                >
                                  Open Workspace <ArrowUpRight size={13} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
          {/* Telemetry KPI Cards */}
          <div className="grid sm:grid-cols-3 gap-4 mb-8">
            <div 
              className={`p-5 rounded-2xl border shadow-xl transition-colors ${
                isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]"
              }`} 
              style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
            >
              <p className={`text-xs flex items-center gap-1.5 font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                <IndianRupee size={12} className={isLight ? "text-amber-600" : "text-amber-400"} /> Month Earnings
              </p>
              <p style={{ ...display }} className={`text-3xl mt-1.5 font-extrabold font-mono ${isLight ? "text-slate-900" : "text-white"}`}>
                ₹{earnings.toLocaleString("en-IN")}
              </p>
              <span className={`text-[11px] mt-1 block font-medium ${isLight ? "text-emerald-700" : "text-emerald-400"}`}>
                100% Payout Disbursed
              </span>
            </div>

            <div 
              className={`p-5 rounded-2xl border shadow-xl transition-colors ${
                isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]"
              }`} 
              style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
            >
              <p className={`text-xs flex items-center gap-1.5 font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                <Wallet size={12} className={isLight ? "text-cyan-600" : "text-cyan-400"} /> Wallet Balance
              </p>
              <p style={{ ...display }} className={`text-3xl mt-1.5 font-extrabold font-mono ${isLight ? "text-amber-600" : "text-amber-400"}`}>
                ₹{walletBalance.toLocaleString("en-IN")}
              </p>
              <button onClick={handleWithdraw} className={`text-xs font-bold mt-1.5 block cursor-pointer ${isLight ? "text-cyan-700 hover:underline" : "text-cyan-400 hover:underline"}`}>
                Withdraw to Bank ↗
              </button>
            </div>

            <div 
              className={`p-5 rounded-2xl border shadow-xl flex flex-col justify-between transition-colors ${
                isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]"
              }`} 
              style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
            >
              <p className={`text-xs flex items-center gap-1.5 font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                <TrendingUp size={12} className={isLight ? "text-emerald-600" : "text-emerald-400"} /> 4-Week Trend
              </p>
              <div style={{ height: 46 }}>
                <Suspense fallback={null}>
                  <TrendBars data={trendData} />
                </Suspense>
              </div>
            </div>
          </div>

          {/* Interactive Slot Availability Management UI directly on Main Dashboard */}
          <div className="mb-8 p-6 rounded-3xl border border-amber-500/30 shadow-2xl space-y-6" style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10 pb-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-amber-500 font-mono block">
                  Calendar & Consultation Slots
                </span>
                <h3 className={`text-xl font-black flex items-center gap-2 mt-0.5 ${isLight ? "text-slate-900" : "text-white"}`}>
                  <Clock size={20} className="text-amber-500" />
                  Slot Availability Management
                </h3>
                <p className={`text-xs mt-1 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Configure explicit consultation dates, time slots, and quick presets for client advisory bookings.
                </p>
              </div>
              <button
                onClick={() => setActiveExpertTab("availability")}
                className="text-xs px-4 py-2 rounded-xl font-bold bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 flex items-center gap-2 cursor-pointer shadow hover:brightness-110 shrink-0"
              >
                <CalendarDays size={13} /> Full Schedule View →
              </button>
            </div>

            <ExpertAvailabilityManager
              expertId={resolvedExpertId}
              expertName={expertProfile?.name}
              isAdmin={false}
              theme={theme}
            />
          </div>

          {/* Section 1: Incoming Client Consultant Request */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <p style={{ ...display }} className={`text-xl font-bold flex items-center gap-2 ${isLight ? "text-slate-900" : "text-white"}`}>
                <CalendarDays size={20} className={isLight ? "text-amber-600" : "text-amber-400"} />
                Incoming Client Consultant Request ({requests.length})
              </p>
              <span className={`text-xs px-3 py-1 rounded-full font-bold border ${
                isLight ? "bg-amber-100 text-amber-800 border-amber-300" : "bg-amber-950/80 text-amber-300 border-amber-500/30"
              }`}>
                Pending Requests
              </span>
            </div>

            {requests.length === 0 ? (
              <div 
                className={`p-6 rounded-2xl text-center border space-y-2 shadow-sm ${
                  isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]/80 shadow-md"
                }`}
                style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
              >
                <CalendarDays size={24} className={`mx-auto ${isLight ? "text-slate-400" : "text-slate-500"}`} />
                <p className={`text-xs font-bold ${isLight ? "text-slate-800" : "text-white"}`}>No Pending Client Requests</p>
                <p className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>Client consultation requests will appear here once submitted by clients on the platform!</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {requests.map((r) => {
                  const reqDate = r.date || r.scheduled_date || (r.when ? r.when.split(',')[0].trim() : '');
                  const reqTime = r.time || r.scheduled_time || (r.when ? r.when.split(',')[1]?.trim() : '');
                  const reqDuration = r.duration_minutes || r.duration || 60;
                  const reqClient = r.client || r.client_name || "Client";
                  const reqClientEmail = r.clientEmail || r.client_email || "";

                  return (
                    <div 
                      key={r.id} 
                      className={`p-4.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 border shadow-xl transition-all ${
                        isLight ? "border-slate-200 bg-white hover:border-amber-400/60" : "border-white/10 bg-[#0B111A] hover:border-amber-500/30"
                      }`} 
                      style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className={`text-sm font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{r.topic}</p>
                          <span className={`text-[10px] px-2 py-0.5 rounded font-mono border font-bold flex items-center gap-1 ${
                            isLight ? "bg-amber-50 text-amber-800 border-amber-300" : "bg-amber-950/60 text-amber-300 border-amber-500/30"
                          }`}>
                            Pending
                          </span>
                        </div>
                        <div className={`text-xs space-y-0.5 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                          <p>
                            Client: <strong className={isLight ? "text-slate-800" : "text-slate-200"}>{reqClient}</strong>
                            {reqClientEmail ? <span className="font-mono text-[11px] ml-1 opacity-80">({reqClientEmail})</span> : null}
                          </p>
                          <p className="flex items-center gap-2 flex-wrap">
                            {reqDate && <span>📅 {reqDate}</span>}
                            {reqTime && <span>⏰ {reqTime}</span>}
                            <span>⏳ {reqDuration} mins</span>
                            <span>• {r.type || r.package_type || "Hourly Consultation"}</span>
                            <span>• ₹{r.rate || r.value || r.price || (expertProfile?.baseRate || 600)}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button3D
                          size="sm"
                          variant="moss"
                          onClick={() => handleAcceptBooking(r.id)}
                        >
                          <Check size={13} /> Accept
                        </Button3D>
                        <button 
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            handleRejectBooking(r.id);
                          }}
                          className={`text-xs px-3.5 py-1.5 rounded-xl border font-semibold cursor-pointer transition-colors ${
                            isLight ? "border-rose-300 text-rose-700 hover:bg-rose-50" : "border-rose-500/40 text-rose-300 hover:bg-rose-950/30"
                          }`}
                        >
                          <X size={13} className="inline mr-1" /> Reject
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            handleDeleteRequest(r);
                          }}
                          className={`p-2 rounded-xl border transition-all cursor-pointer ${
                            isLight
                              ? "bg-slate-50 hover:bg-rose-50 text-slate-400 hover:text-rose-600 border-slate-200 hover:border-rose-300 shadow-sm"
                              : "bg-white/5 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border-white/10 hover:border-rose-500/40"
                          }`}
                          title="Delete Request"
                          aria-label="Delete Request"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 2: Confirm & Schedule Session */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-4">
              <p style={{ ...display }} className={`text-xl font-bold flex items-center gap-2 ${isLight ? "text-slate-900" : "text-white"}`}>
                <CalendarDays size={20} className={isLight ? "text-emerald-600" : "text-emerald-400"} />
                Confirm & Schedule Session ({acceptedSessions.length})
              </p>
              <span className={`text-xs px-3 py-1 rounded-full font-bold border ${
                isLight ? "bg-emerald-100 text-emerald-800 border-emerald-300" : "bg-emerald-950/80 text-emerald-300 border-emerald-500/30"
              }`}>
                Active Schedule
              </span>
            </div>

            {acceptedSessions.length === 0 ? (
              <div 
                className={`p-6 rounded-2xl text-center border space-y-2 shadow-sm ${
                  isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]/80 shadow-md"
                }`}
                style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
              >
                <Clock size={24} className={`mx-auto ${isLight ? "text-slate-400" : "text-slate-500"}`} />
                <p className={`text-xs font-bold ${isLight ? "text-slate-800" : "text-white"}`}>No Confirmed Sessions Scheduled Yet</p>
                <p className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>When you accept client consultant requests above, sessions appear here for scheduling and providing Google Meet links!</p>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                {acceptedSessions.map((s) => {
                  const isCompleted = s.completed || s.status === "Completed";
                  const hasMeetUrl = Boolean(s.meetUrl && s.meetUrl.trim() !== "");
                  const isEditingThis = editingMeetSessionId === s.id;
                  const showMeetSetup = !hasMeetUrl || isEditingThis;

                  return (
                    <div 
                      key={s.id} 
                      className={`p-5 rounded-2xl border shadow-xl space-y-3.5 transition-colors ${
                        isLight ? "border-emerald-300 bg-white" : "border-emerald-500/30 bg-[#0B111A]"
                      }`}
                      style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className={`text-sm font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{s.topic}</p>
                            <Pill tone={isCompleted ? "moss" : (s.isLive || s.status?.toLowerCase().includes("live")) ? "rust" : hasMeetUrl ? "moss" : "brass"}>
                              {isCompleted ? "Completed" : (s.isLive || s.status?.toLowerCase().includes("live")) ? "🔴 LIVE NOW" : hasMeetUrl ? "Confirmed" : "Accepted — Ready to Schedule"}
                            </Pill>
                          </div>
                          <p className={`text-xs mt-1 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                            Client: <strong className={isLight ? "text-slate-800" : "text-slate-200"}>{s.client}</strong> · {s.when} · {s.type} Package
                          </p>
                        </div>
                        <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                          <div className="text-right shrink-0">
                            <span className={`text-xs block ${isLight ? "text-slate-400" : "text-slate-400"}`}>Earned Payout</span>
                            <span className={`text-base font-bold font-mono ${isLight ? "text-amber-600" : "text-amber-400"}`}>₹{s.payout || expertProfile.baseRate || 600}</span>
                          </div>
                          <button
                            onClick={() => handleDeleteAcceptedSession(s)}
                            className={`p-2 rounded-xl border transition-all cursor-pointer ${
                              isLight
                                ? "bg-slate-50 hover:bg-rose-50 text-slate-400 hover:text-rose-600 border-slate-200 hover:border-rose-300 shadow-sm"
                                : "bg-white/5 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 border-white/10 hover:border-rose-500/40"
                            }`}
                            title="Delete Session"
                            aria-label="Delete Session"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      <div className={`pt-3 border-t space-y-3 ${isLight ? "border-slate-100" : "border-white/10"}`}>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className={`text-xs font-semibold flex items-center gap-1 ${isLight ? "text-emerald-700" : "text-emerald-400"}`}>
                            <Check size={14} className={isLight ? "text-emerald-600" : "text-emerald-400"} /> Allotted Slot: {s.when}
                          </span>
                          <span className={`text-[10px] font-mono px-2.5 py-0.5 rounded border font-bold flex items-center gap-1 ${
                            isCompleted
                              ? (isLight ? "bg-emerald-100 text-emerald-900 border-emerald-300" : "bg-emerald-950/80 text-emerald-300 border-emerald-500/50")
                              : (s.isLive || s.status?.toLowerCase().includes("live"))
                                ? (isLight ? "bg-rose-100 text-rose-900 border-rose-300 animate-pulse" : "bg-rose-950/80 text-rose-300 border-rose-500/50 animate-pulse")
                                : hasMeetUrl
                                  ? (isLight ? "bg-emerald-50 text-emerald-800 border-emerald-300" : "bg-emerald-950/60 text-emerald-300 border-emerald-500/30")
                                  : (isLight ? "bg-amber-50 text-amber-800 border-amber-300" : "bg-amber-950/60 text-amber-300 border-amber-500/30")
                          }`}>
                            {isCompleted ? (
                              <>
                                <CheckCircle2 size={11} className="text-emerald-500" /> Session Completed
                              </>
                            ) : (s.isLive || s.status?.toLowerCase().includes("live")) ? (
                              <>
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 inline-block animate-ping mr-0.5" /> 🔴 Live Meeting In Progress
                              </>
                            ) : hasMeetUrl ? (
                              <>
                                <Video size={11} className={isLight ? "text-emerald-600" : "text-emerald-400"} /> Link Sent
                              </>
                            ) : (
                              <>
                                <Clock size={11} className="text-amber-500" /> Awaiting Google Meet Link
                              </>
                            )}
                          </span>
                        </div>

                        {/* Google Meet Workflow Box */}
                        {showMeetSetup ? (
                          <div className={`p-4 rounded-xl border space-y-3.5 ${
                            isLight ? "bg-amber-50/70 border-amber-200 text-slate-900" : "bg-[#111A27] border-amber-500/30 text-white"
                          }`}>
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold flex items-center gap-1.5 text-amber-500">
                                <Video size={14} /> Prepare Google Meet Link for {s.client}
                              </span>
                              {isEditingThis && (
                                <button
                                  type="button"
                                  onClick={() => setEditingMeetSessionId(null)}
                                  className={`text-[11px] px-2 py-0.5 rounded border font-medium cursor-pointer ${
                                    isLight ? "bg-white text-slate-600 border-slate-200" : "bg-white/10 text-slate-300 border-white/10"
                                  }`}
                                >
                                  Cancel Edit
                                </button>
                              )}
                            </div>

                            {/* Step 1: Open Google Meet */}
                            <div className="space-y-1.5">
                              <label className={`text-[11px] font-bold uppercase tracking-wider block ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                                1. Go to Google Meet:
                              </label>
                              <button
                                type="button"
                                onClick={() => window.open("https://meet.google.com/new", "_blank")}
                                className="py-2 px-3.5 rounded-xl text-xs font-bold bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center gap-2 cursor-pointer shadow-md transition-all hover:scale-[1.01]"
                              >
                                <ExternalLink size={13} /> Open meet.google.com/new in New Tab ↗
                              </button>
                              <p className={`text-[11px] leading-relaxed ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                                Generate a Google Meet link there, then return and paste it into the field below.
                              </p>
                            </div>

                            {/* Step 2 & 3: Paste Link & Send */}
                            <div className="space-y-1.5">
                              <label className={`text-[11px] font-bold uppercase tracking-wider block ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                                2. Paste Generated Google Meet Link:
                              </label>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="url"
                                  value={meetLinkInputs[s.id] ?? (s.meetUrl || "")}
                                  onChange={(e) => {
                                    setMeetLinkInputs(prev => ({ ...prev, [s.id]: e.target.value }));
                                    if (meetLinkErrors[s.id]) {
                                      setMeetLinkErrors(prev => {
                                        const next = { ...prev };
                                        delete next[s.id];
                                        return next;
                                      });
                                    }
                                  }}
                                  placeholder="https://meet.google.com/xxx-yyyy-zzz"
                                  className={`flex-1 px-3.5 py-2 text-xs font-mono rounded-xl outline-none border transition-colors ${
                                    meetLinkErrors[s.id]
                                      ? "border-rose-500 bg-rose-50/10 focus:border-rose-500"
                                      : isLight 
                                        ? "bg-white border-slate-300 text-slate-900 focus:border-amber-500" 
                                        : "bg-[#070C15] border-white/15 text-white focus:border-amber-500/60"
                                  }`}
                                />
                                <button
                                  type="button"
                                  disabled={Boolean(isSendingMeetLink[s.id])}
                                  onClick={() => handleSendMeetLink(s, meetLinkInputs[s.id])}
                                  className={`py-2 px-4 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-all hover:scale-[1.01] shrink-0 ${
                                    isSendingMeetLink[s.id] ? "bg-emerald-700 opacity-75 cursor-wait" : "bg-emerald-600 hover:bg-emerald-700"
                                  }`}
                                >
                                  <Send size={13} /> {isSendingMeetLink[s.id] ? "Sending..." : "Send Meeting Link"}
                                </button>
                              </div>
                              {meetLinkSuccess[s.id] && (
                                <p className="text-[11px] text-emerald-400 font-medium flex items-center gap-1 mt-1">
                                  <CheckCircle2 size={12} className="shrink-0" /> {meetLinkSuccess[s.id]}
                                </p>
                              )}
                              {meetLinkErrors[s.id] && (
                                <p className="text-[11px] text-rose-500 font-medium flex items-center gap-1 mt-1">
                                  <AlertCircle size={12} className="shrink-0" /> {meetLinkErrors[s.id]}
                                </p>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div 
                            className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                              isLight ? "bg-slate-50 border-slate-200 text-slate-900 shadow-sm" : "bg-[#070C15] text-white border-white/10 shadow-inner"
                            }`}
                            style={{ background: isLight ? "#F8FAFC" : "#070C15" }}
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-2 mb-1">
                                <span className={`text-xs font-bold flex items-center gap-1.5 ${isLight ? "text-slate-800" : "text-white"}`}>
                                  <Video size={13} className={isLight ? "text-emerald-600" : "text-emerald-400"} /> Google Meet Link:
                                </span>
                                <span className="text-[10px] font-semibold text-emerald-400 flex items-center gap-1 bg-emerald-950/40 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                                  <CheckCircle2 size={11} className="text-emerald-400" /> Link sent to client and admin
                                </span>
                              </div>
                              <span className={`text-xs font-mono select-all ${isLight ? "text-cyan-700" : "text-cyan-300"}`}>{s.meetUrl}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                onClick={() => window.open(s.meetUrl, "_blank", "noopener,noreferrer")}
                                className="px-3.5 py-1.5 text-xs rounded-lg font-bold bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center gap-1.5 cursor-pointer transition-all shadow-md"
                              >
                                <Video size={12} /> Join Meeting ↗
                              </button>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(s.meetUrl);
                                  alert(`📋 Copied Google Meet link for ${s.client}:\n${s.meetUrl}`);
                                }}
                                className={`px-2.5 py-1.5 text-xs rounded-lg font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                                  isLight ? "bg-white hover:bg-slate-100 text-slate-700 border-slate-300 shadow-sm" : "bg-white/10 hover:bg-white/20 text-slate-200 border-white/10"
                                }`}
                                title="Copy Google Meet Link"
                              >
                                <Copy size={12} /> Copy
                              </button>
                              <button
                                onClick={() => {
                                  setEditingMeetSessionId(s.id);
                                  setMeetLinkInputs(prev => ({ ...prev, [s.id]: s.meetUrl || "" }));
                                }}
                                className={`px-2.5 py-1.5 text-xs rounded-lg font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                                  isLight ? "bg-white hover:bg-slate-100 text-slate-700 border-slate-300 shadow-sm" : "bg-white/10 hover:bg-white/20 text-slate-200 border-white/10"
                                }`}
                                title="Edit Link"
                              >
                                <Edit3 size={12} /> Edit Link
                              </button>
                              <button
                                onClick={() => handleDeleteAcceptedSession(s)}
                                className={`px-2.5 py-1.5 text-xs rounded-lg font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                                  isLight 
                                    ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 shadow-sm" 
                                    : "bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border-rose-500/30"
                                }`}
                                title="Delete Session"
                              >
                                <Trash2 size={12} /> Delete
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Completed Status / Action to mark completed */}
                        {isCompleted ? (
                          <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                            isLight ? "bg-emerald-50 text-emerald-900 border-emerald-200" : "bg-emerald-950/40 text-emerald-300 border-emerald-500/30"
                          }`}>
                            <span className="flex items-center gap-1.5">
                              <CheckCircle2 size={14} className="text-emerald-500" /> Meeting Marked Completed ✅
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] opacity-80">Client invited to Rate & Review</span>
                              <button
                                onClick={() => handleDeleteAcceptedSession(s)}
                                className={`px-2 py-1 text-[11px] rounded-md font-bold border flex items-center gap-1 cursor-pointer transition-colors ${
                                  isLight ? "bg-white hover:bg-rose-50 text-rose-700 border-rose-200 shadow-sm" : "bg-black/40 hover:bg-rose-950/60 text-rose-300 border-rose-500/40"
                                }`}
                                title="Delete Session Record"
                              >
                                <Trash2 size={11} /> Delete
                              </button>
                            </div>
                          </div>
                        ) : hasMeetUrl ? (
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              onClick={() => handleDeleteAcceptedSession(s)}
                              className={`py-1.5 px-3 rounded-lg text-xs font-bold border flex items-center gap-1.5 cursor-pointer transition-all ${
                                isLight ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200" : "bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 border-rose-500/30"
                              }`}
                              title="Delete Session"
                            >
                              <Trash2 size={12} /> Delete Session
                            </button>
                            <button
                              onClick={() => handleMarkSessionCompleted(s)}
                              className="py-1.5 px-3.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer shadow-md transition-all hover:scale-[1.01]"
                            >
                              <CheckCircle2 size={13} /> Mark Session as Completed ✅
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Reviews */}
          <p style={{ ...display }} className={`text-xl font-bold mb-4 ${isLight ? "text-slate-900" : "text-white"}`}>
            Recent Client Reviews ({reviews.length})
          </p>
          <div className="flex flex-col gap-3.5">
            {reviews.length === 0 ? (
              <div 
                className={`p-6 rounded-2xl text-center border space-y-2 shadow-sm ${
                  isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]/80 shadow-md"
                }`}
                style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
              >
                <Star size={24} className={`mx-auto ${isLight ? "text-slate-400" : "text-slate-500"}`} />
                <p className={`text-xs font-bold ${isLight ? "text-slate-800" : "text-white"}`}>No Client Reviews Yet</p>
                <p className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>Client reviews will appear here after you complete consultations!</p>
              </div>
            ) : (
              reviews.map((r: any, i: number) => (
                <div 
                  key={i} 
                  className={`p-4.5 rounded-2xl border shadow-xl space-y-2 transition-colors ${
                    isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]"
                  }`} 
                  style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
                >
                  <div className="flex items-center justify-between">
                    <p className={`text-sm font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{r.from}</p>
                    <Stars n={r.stars || 5} />
                  </div>
                  <p className={`text-xs leading-relaxed italic ${isLight ? "text-slate-600" : "text-slate-300"}`}>"{r.note}"</p>
                </div>
              ))
            )}
          </div>
            </>
          )}
        </section>
      </div>
      </div>

      {showEditProfileModal && (
        <EditExpertProfileModal
          profile={expertProfile}
          onClose={() => setShowEditProfileModal(false)}
          onSave={onUpdateExpertProfile}
          theme={theme}
        />
      )}

      <ExpertProfileModal
        expert={selectedExpertForProfile}
        onClose={() => setSelectedExpertForProfile(null)}
        onBook={() => alert("Self-booking not permitted. Active in Expert Portal view.")}
        theme={theme}
      />



      {viewerDoc && (
        <DocumentViewerModal
          document={viewerDoc}
          onClose={() => setViewerDoc(null)}
          theme={theme}
        />
      )}

      {/* Decline Reason Modal */}
      {declineReasonModalId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className={`w-full max-w-md p-6 rounded-2xl border space-y-4 shadow-2xl ${
            isLight ? "bg-white border-slate-200 text-slate-900" : "bg-[#0B111A] border-white/10 text-white"
          }`}>
            <div className="flex justify-between items-center pb-2 border-b border-white/10">
              <h3 className="font-bold text-sm text-red-400">Decline Project Review Request</h3>
              <button
                type="button"
                onClick={() => setDeclineReasonModalId(null)}
                className="text-slate-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Please let the client know why you're unable to take on this project review (e.g., bandwidth constraints, domain mismatch).
            </p>
            <textarea
              rows={3}
              value={declineReasonText}
              onChange={(e) => setDeclineReasonText(e.target.value)}
              placeholder="e.g. Currently at maximum capacity this week. Please feel free to request next month."
              className={`w-full p-3 rounded-xl text-xs border outline-none ${
                isLight
                  ? "bg-slate-50 border-slate-200 text-slate-900"
                  : "bg-white/5 border-white/10 text-white focus:border-red-400"
              }`}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeclineReasonModalId(null)}
                className="px-3.5 py-1.5 rounded-xl text-xs text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingPRAction}
                onClick={() => handleDeclineProjectReview(declineReasonModalId, declineReasonText)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white transition-all shadow-md cursor-pointer"
              >
                Confirm Decline
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Project Review Workspace Modal (WORKFLOW B) */}
      {activeExpertPRWorkspaceId && (
        <ProjectReviewWorkspace
          projectReviewId={activeExpertPRWorkspaceId}
          userRole="expert"
          currentUserId={resolvedExpertId}
          currentUserName={expertProfile?.name || "Executive Expert"}
          currentUserEmail={expertProfile?.email || "expert@company.com"}
          onClose={() => {
            setActiveExpertPRWorkspaceId(null);
            loadExpertProjectReviews();
          }}
          onRefreshList={() => {
            loadExpertProjectReviews();
          }}
          theme={theme}
        />
      )}

      {/* Floating Document Action Toast Notification */}
      {docToast && (
        <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl border backdrop-blur-md transition-all ${
          docToast.type === 'error'
            ? 'bg-rose-950/90 border-rose-500/40 text-rose-200 shadow-rose-950/50'
            : 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200 shadow-emerald-950/50'
        }`}>
          {docToast.type === 'error' ? (
            <AlertCircle size={18} className="text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
          )}
          <span className="text-xs font-semibold">{docToast.message}</span>
          <button
            onClick={() => setDocToast(null)}
            className="ml-2 text-slate-400 hover:text-white cursor-pointer"
            title="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export default ExpertPage;
