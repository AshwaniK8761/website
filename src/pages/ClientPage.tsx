import React, { useState, useRef, useEffect, useMemo, Suspense, lazy } from "react";
import { ModalSurface } from '../components/ModalSurface';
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
import { topUpWalletOnline } from "../services/razorpayService";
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
import { display, body, sanitizeBookings, Logo, ThemeToggle, Pill, Stars, Button3D, GlobeGraphic, EditClientProfileModal, ExpertProfileModal, BookingModal, UPIPaymentGatewayModal, syncSessionToAdminOps } from "../App";

/* ---------------------------------------------------------------
   CLIENT PAGE
---------------------------------------------------------------- */
/** Part C: the simulated UPI top-up exists only in demo builds (VITE_DEMO_MODE=true). */
const DEMO_TOPUP = import.meta.env.VITE_DEMO_MODE === 'true';

function ClientPage({ 
  setPage, 
  clientProfile, 
  onUpdateClientProfile,
  experts,
  pendingVerifications = [],
  userRole,
  onRequireAuth,
  theme = "dark",
  onToggleTheme,
  onLogout,
  initialExpertForProjectReview,
  onProjectReviewExpertConsumed
}: { 
  setPage: (p: string) => void; 
  clientProfile: any;
  onUpdateClientProfile: (p: any) => void;
  experts: ExpertDoc[];
  pendingVerifications?: any[];
  userRole: string | null;
  onRequireAuth: () => void;
  theme?: "dark" | "light";
  onToggleTheme?: () => void;
  onLogout?: () => void;
  initialExpertForProjectReview?: any;
  onProjectReviewExpertConsumed?: () => void;
}) {
  const { domains, selectedDomain: activeCategory, setSelectedDomain: setActiveCategory, getDomainName, refreshDomains } = useDomains();
  const expertiseFields = useMemo(() => domains.filter(d => d.is_active !== false).map(d => d.name), [domains]);
  const [searchQuery, setSearchQuery] = useState("");
  const [rateLimit, setRateLimit] = useState(1500);
  const storageKey = `client_upcoming_${(clientProfile?.email || "guest").toLowerCase()}`;
  const walletStorageKey = `client_wallet_${(clientProfile?.email || "guest").toLowerCase()}`;

  const [walletBalance, setWalletBalance] = useState<number>(() => {
    const saved = localStorage.getItem(walletStorageKey);
    if (saved !== null) {
      const num = Number(saved);
      if (!isNaN(num)) return num;
    }
    return 0;
  });

  const clientEmailClean = (clientProfile?.email || '').toLowerCase().trim();
  const clientIdClean = String(clientProfile?.id || '').toLowerCase().trim();

  // ALL-002: set when the server could not be asked for this client's sessions.
  const [sessionsLoadError, setSessionsLoadError] = useState('');
  const [upcoming, setUpcoming] = useState<any[]>(() => {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return [];
    try {
      const parsed = JSON.parse(saved);
      const cleaned = sanitizeBookings(parsed).filter(b => b && b.id && !b.deletedByClient && !isClientRoleDeleted(b.id, clientProfile?.email));
      if (cleaned.length !== parsed.length) {
        localStorage.setItem(storageKey, JSON.stringify(cleaned));
      }
      return cleaned;
    } catch {
      return [];
    }
  });

  useEffect(() => {
    // Centralized decision handler for Client Portal: updates state, active storageKey, and all client keys
    const applyBookingDecision = (detail: any) => {
      if (!detail) return;
      const targetId = String(detail.bookingId || detail.id || '');
      if (!targetId) return;
      const newStatus = detail.status || detail.decision || 'accepted';
      const expertName = detail.expertName || detail.expert_name || detail.expert;
      const meetUrl = detail.meetUrl || detail.meet_link || detail.meeting_link || '';
      const codeMatch = meetUrl ? meetUrl.match(/meet\.google\.com\/([a-z0-9-]+)/i) : null;
      const meetCode = codeMatch ? codeMatch[1] : (detail.meetCode || (meetUrl ? meetUrl.split("/").pop() : ''));
      const isDone = newStatus.toLowerCase().includes('complete') || detail.completed === true;
      const isLiveNow = !isDone && (newStatus.toLowerCase().includes('live') || detail.isLive === true);

      // Soft-delete guard: if hidden in Client Portal, do NOT resurrect
      if (isClientRoleDeleted(targetId, clientEmailClean)) {
        console.log('[CLIENT PORTAL] Booking is hidden/deleted by client, skipping update:', targetId);
        return;
      }

      console.log('⚡ [CLIENT PORTAL] Applying real-time booking update:', { targetId, newStatus, expertName, meetUrl, meetCode, isLive: isLiveNow, completed: isDone });

      setUpcoming(prev => {
        const idx = prev.findIndex(b => b && String(b.id) === targetId);
        let next: any[];
        if (idx >= 0) {
          next = [...prev];
          next[idx] = {
            ...next[idx],
            ...detail,
            status: newStatus,
            expert: expertName || next[idx].expert,
            meetUrl: meetUrl || next[idx].meetUrl || '',
            meet_link: meetUrl || next[idx].meet_link || '',
            meetCode: meetCode || next[idx].meetCode || '',
            isLive: isLiveNow,
            completed: isDone
          };
        } else {
          next = [{
            id: targetId,
            topic: detail.topic || 'Consultation',
            status: newStatus,
            expert: expertName || 'Expert',
            when: detail.when || 'Scheduled Time',
            clientEmail: detail.clientEmail || '',
            meetUrl: meetUrl,
            meet_link: meetUrl,
            meetCode: meetCode,
            isLive: isLiveNow,
            completed: isDone
          }, ...prev];
        }

        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
          mongoDB.syncKv(storageKey, next);
        } catch {}
        return next;
      });

      // Update ALL client_upcoming_* keys in localStorage to prevent any stale cache overwrite
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith("client_upcoming_")) {
            const raw = localStorage.getItem(key);
            if (raw) {
              const list = JSON.parse(raw);
              if (Array.isArray(list)) {
                let changed = false;
                const updated = list.map((b: any) => {
                  if (b && String(b.id) === targetId) {
                    changed = true;
                    return {
                      ...b,
                      ...detail,
                      status: newStatus,
                      expert: expertName || b.expert,
                      meetUrl: meetUrl || b.meetUrl || '',
                      meet_link: meetUrl || b.meet_link || '',
                      meetCode: meetCode || b.meetCode || '',
                      isLive: isLiveNow,
                      completed: isDone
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
    };

    // 1. Initial Authoritative Fetch from backend bookings table
    const loadSupabaseBookings = async () => {
      try {
        const localBookingIds: string[] = [];
        try {
          const raw = localStorage.getItem(storageKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed.forEach((b: any) => { if (b && b.id) localBookingIds.push(String(b.id)); });
            }
          }
        } catch {}

        const rawSbBookings = await fetchClientBookings(clientProfile?.id, clientProfile?.email, localBookingIds);
        setSessionsLoadError('');
        const sbBookings = rawSbBookings.filter(b => !b.deletedByClient && !isClientRoleDeleted(b.id, clientEmailClean));

        if (sbBookings.length > 0) {
          setUpcoming(prev => {
            const sbMap = new Map<string, any>();
            sbBookings.forEach(b => sbMap.set(String(b.id), b));

            // Authoritative list from backend
            const merged = sbBookings.map(sbB => {
              const prevMatch = prev.find(p => p && String(p.id) === String(sbB.id));
              const realMeetUrl = sbB.meet_link || sbB.meeting_link || sbB.meetUrl || (prevMatch?.meetUrl || '');
              const codeMatch = realMeetUrl.match(/meet\.google\.com\/([a-z0-9-]+)/i);
              const realMeetCode = codeMatch ? codeMatch[1] : (realMeetUrl ? realMeetUrl.split("/").pop() : '');
              return {
                ...(prevMatch || {}),
                ...sbB,
                // "reviewed" is set by this browser after the client rates the session; the
                // server copy never sets it, so it must not switch the flag back off.
                reviewed: Boolean(prevMatch?.reviewed || sbB.reviewed),
                meetUrl: realMeetUrl,
                meet_link: realMeetUrl,
                meetCode: realMeetCode
              };
            });

            // Keep only recent optimistic bookings not yet synced
            prev.forEach(p => {
              if (p && p.id && !sbMap.has(String(p.id)) && !isClientRoleDeleted(p.id, clientEmailClean) && !p.deletedByClient) {
                const bClientEmail = (p.clientEmail || p.client_email || '').toLowerCase().trim();
                if (!bClientEmail || bClientEmail === clientEmailClean) {
                  const pCreated = p.created_at ? new Date(p.created_at).getTime() : 0;
                  if (Date.now() - pCreated < 120000) {
                    merged.push(p);
                  }
                }
              }
            });

            try {
              localStorage.setItem(storageKey, JSON.stringify(merged));
              mongoDB.syncKv(storageKey, merged);
            } catch {}
            return merged;
          });
        }
      } catch (err: any) {
        console.warn('[CLIENT PAGE] sessions could not be loaded:', err);
        setSessionsLoadError(err?.message || 'Could not load your sessions.');
      }
    };

    loadSupabaseBookings();

    // 2. Real-time Subscription to Supabase bookings table
    const unsubRealtime = subscribeToBookingsRealtime({
      channelName: 'bookings-realtime-channel',
      // B1-4: if the live connection is down, refresh every 30 s instead of waiting for the 5-minute timer.
      onLiveDown: () => { void refreshUpcoming(); },
      // Only this client's bookings (emails are stored lowercase). Without a filter every booking in
      // the whole table was pushed to every client's browser.
      filter: clientEmailClean ? `client_email=eq.${clientEmailClean}` : undefined,
      onInsert: (newBooking) => {
        if (newBooking.deletedByClient || isClientRoleDeleted(newBooking.id, clientEmailClean)) {
          return;
        }
        const bEmail = (newBooking.client_email || newBooking.clientEmail || '').toLowerCase().trim();
        const bId = String(newBooking.client_id || newBooking.clientId || '').toLowerCase().trim();
        if ((clientEmailClean && bEmail === clientEmailClean) || (clientIdClean && bId === clientIdClean)) {
          setUpcoming(prev => {
            if (prev.some(b => String(b.id) === String(newBooking.id))) return prev;
            const next = [newBooking, ...prev];
            localStorage.setItem(storageKey, JSON.stringify(next));
            return next;
          });
        }
      },
      onUpdate: (updatedBooking) => {
        console.log('[CLIENT REALTIME] Status updated on client session:', updatedBooking);
        if (updatedBooking.deletedByClient || isClientRoleDeleted(updatedBooking.id, clientEmailClean)) {
          setUpcoming(prev => {
            const next = prev.filter(b => String(b.id) !== String(updatedBooking.id));
            try {
              localStorage.setItem(storageKey, JSON.stringify(next));
              mongoDB.syncKv(storageKey, next);
            } catch {}
            return next;
          });
          return;
        }

        const meetLink = updatedBooking.meet_link || updatedBooking.meeting_link || updatedBooking.meetUrl || '';
        const codeMatch = meetLink.match(/meet\.google\.com\/([a-z0-9-]+)/i);
        const meetCode = codeMatch ? codeMatch[1] : (meetLink ? meetLink.split("/").pop() : '');

        applyBookingDecision({
          bookingId: updatedBooking.id,
          id: updatedBooking.id,
          status: updatedBooking.status,
          decision: updatedBooking.status,
          expertName: updatedBooking.expert_name || updatedBooking.expert,
          clientEmail: updatedBooking.client_email || updatedBooking.clientEmail,
          topic: updatedBooking.topic,
          meetUrl: meetLink,
          meet_link: meetLink,
          meetCode: meetCode,
          isLive: updatedBooking.status?.toLowerCase().includes('live') || updatedBooking.isLive,
          completed: updatedBooking.status?.toLowerCase().includes('complete') || updatedBooking.completed
        });
      },
      onDelete: (deletedId) => {
        setUpcoming(prev => {
          const next = prev.filter(b => String(b.id) !== String(deletedId));
          try {
            localStorage.setItem(storageKey, JSON.stringify(next));
            mongoDB.syncKv(storageKey, next);
          } catch {}
          return next;
        });
      }
    });

    // 3. Web API Native BroadcastChannel for instant cross-tab sync
    let bc: BroadcastChannel | null = null;
    let bcUpdates: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        bc = new BroadcastChannel('mentora_booking_decisions');
        bc.onmessage = (event) => {
          console.log('[CLIENT BROADCASTCHANNEL] Decision received:', event.data);
          applyBookingDecision(event.data);
        };
        bcUpdates = new BroadcastChannel('mentora_booking_updates');
        bcUpdates.onmessage = (event) => {
          console.log('[CLIENT BROADCASTCHANNEL] Update received:', event.data);
          applyBookingDecision(event.data);
        };
      }
    } catch {}

    // 4. Cross-tab Storage Event Listener
    const handleStorageEvent = (e: StorageEvent) => {
      if ((e.key === 'mentora_last_booking_decision' || e.key === 'mentora_last_booking_update') && e.newValue) {
        try {
          const decision = JSON.parse(e.newValue);
          applyBookingDecision(decision);
        } catch {}
      } else if (e.key && e.key.startsWith('client_upcoming_')) {
        refreshUpcoming();
      }
    };
    window.addEventListener('storage', handleStorageEvent);

    // 5. Same-window custom event listener
    const handleCustomBookingDecision = (e: any) => {
      applyBookingDecision(e.detail);
    };
    window.addEventListener('booking_decision_updated', handleCustomBookingDecision);
    window.addEventListener('booking_updated', handleCustomBookingDecision);

    // 6. Polling & synchronization fallback (authoritative backend sync)
    const refreshUpcoming = async () => {
      // Fast local read for cached view
      const savedUpcoming = localStorage.getItem(storageKey);
      let localList: any[] = [];
      if (savedUpcoming) {
        try {
          const parsed = JSON.parse(savedUpcoming);
          localList = sanitizeBookings(parsed);
          if (localList.length !== parsed.length) {
            localStorage.setItem(storageKey, JSON.stringify(localList));
          }
        } catch {}
      }

      // Authoritative fetch for client's bookings from backend
      try {
        const localIds = localList.map(b => String(b.id)).filter(Boolean);
        const sbBookings = await fetchClientBookings(clientProfile?.id, clientProfile?.email, localIds);
        setSessionsLoadError('');
        const validSbBookings = (sbBookings || []).filter(b => b && b.id && !b.deletedByClient && !isClientRoleDeleted(b.id, clientEmailClean));

        if (validSbBookings.length > 0) {
          setUpcoming(prev => {
            const sbMap = new Map<string, any>();
            validSbBookings.forEach(b => sbMap.set(String(b.id), b));

            const merged = validSbBookings.map(sbB => {
              const prevMatch = prev.find(p => p && String(p.id) === String(sbB.id));
              const realMeetUrl = sbB.meet_link || sbB.meeting_link || sbB.meetUrl || (prevMatch?.meetUrl || '');
              const codeMatch = realMeetUrl.match(/meet\.google\.com\/([a-z0-9-]+)/i);
              const realMeetCode = codeMatch ? codeMatch[1] : (realMeetUrl ? realMeetUrl.split("/").pop() : '');
              return {
                ...(prevMatch || {}),
                ...sbB,
                // "reviewed" is set by this browser after the client rates the session; the
                // server copy never sets it, so it must not switch the flag back off.
                reviewed: Boolean(prevMatch?.reviewed || sbB.reviewed),
                meetUrl: realMeetUrl,
                meet_link: realMeetUrl,
                meetCode: realMeetCode
              };
            });

            // Keep only recent optimistic bookings not yet synced
            prev.forEach(p => {
              if (p && p.id && !sbMap.has(String(p.id)) && !isClientRoleDeleted(p.id, clientEmailClean) && !p.deletedByClient) {
                const bClientEmail = (p.clientEmail || p.client_email || '').toLowerCase().trim();
                if (!bClientEmail || bClientEmail === clientEmailClean) {
                  const pCreated = p.created_at ? new Date(p.created_at).getTime() : 0;
                  if (Date.now() - pCreated < 120000) {
                    merged.push(p);
                  }
                }
              }
            });

            try {
              localStorage.setItem(storageKey, JSON.stringify(merged));
              mongoDB.syncKv(storageKey, merged);
            } catch {}
            return merged;
          });
        } else {
          // The server has no bookings for this client: keep only bookings made in the last
          // 2 minutes that may not have reached it yet (was: the whole browser copy, forever).
          setUpcoming(prev => prev.filter(p => p && p.id && p.created_at && Date.now() - new Date(p.created_at).getTime() < 120000));
        }
      } catch (sbErr: any) {
        // Say so; the copy kept in this browser stays visible but is marked as possibly out of date.
        setSessionsLoadError(sbErr?.message || 'Could not load your sessions.');
        if (localList.length > 0) {
          const cleaned = localList.filter(b => b && b.id && !isClientRoleDeleted(b.id, clientEmailClean) && !b.deletedByClient && ((b.clientEmail || b.client_email || '').toLowerCase().trim() === clientEmailClean || !(b.clientEmail || b.client_email)));
          setUpcoming(cleaned);
        }
      }

      // Authoritative Supabase & Backend Wallet Balance Fetch
      try {
        const savedWalletRaw = localStorage.getItem(walletStorageKey);
        const localBalNum = savedWalletRaw !== null ? Number(savedWalletRaw) : undefined;
        const walletRes = await fetchWalletBalance(clientProfile?.id, clientProfile?.email, localBalNum);
        if (typeof walletRes.balance === 'number') {
          setWalletBalance(walletRes.balance);
          try {
            localStorage.setItem(walletStorageKey, String(walletRes.balance));
          } catch {}
        }
      } catch {}

      refreshDomains().catch(() => {});
    };

    refreshUpcoming();
    // EGRESS FIX: was every 5 s even in hidden tabs. Booking changes already arrive instantly via
    // the realtime subscription + BroadcastChannel above, so this is only a safety-net refresh:
    // every 60 s while the tab is visible, and bursts of events are collapsed into one call.
    const debouncedRefreshUpcoming = debounce(refreshUpcoming, 400);
    window.addEventListener("focus", debouncedRefreshUpcoming);
    window.addEventListener("mongo_db_updated", debouncedRefreshUpcoming);
    window.addEventListener("mongo_kv_updated", debouncedRefreshUpcoming);
    const stopPolling = startVisibleInterval(refreshUpcoming, 5 * 60_000); // F16: bookings already arrive live via subscribeToBookingsRealtime above; this is only a safety refresh (filtered realtime gets no DELETE events and can miss events while reconnecting), so 5 min instead of 60 s.

    return () => {
      unsubRealtime();
      if (bc) bc.close();
      if (bcUpdates) bcUpdates.close();
      window.removeEventListener("storage", handleStorageEvent);
      window.removeEventListener("booking_decision_updated", handleCustomBookingDecision);
      window.removeEventListener("booking_updated", handleCustomBookingDecision);
      window.removeEventListener("focus", debouncedRefreshUpcoming);
      window.removeEventListener("mongo_db_updated", debouncedRefreshUpcoming);
      window.removeEventListener("mongo_kv_updated", debouncedRefreshUpcoming);
      debouncedRefreshUpcoming.cancel();
      stopPolling();
    };
  }, [clientProfile?.email, storageKey, walletStorageKey]);

  const [selectedExpertForBooking, setSelectedExpertForBooking] = useState<any | null>(null);
  const [selectedExpertForProfile, setSelectedExpertForProfile] = useState<any | null>(null);
  const [activeCallSession, setActiveCallSession] = useState<any | null>(null);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [topupAmt, setTopupAmt] = useState(2000);
  const [selectedUpiApp, setSelectedUpiApp] = useState<"phonepe" | "gpay" | "paytm" | "amazonpay" | "bhim">("gpay");
  const [activeUpiGatewayModal, setActiveUpiGatewayModal] = useState<{ amount: number; app: any; upiId?: string } | null>(null);
  const [customUpiId, setCustomUpiId] = useState("");

  // Dedicated Project Review Workflow State (WORKFLOW B)
  const [selectedExpertForProjectReview, setSelectedExpertForProjectReview] = useState<any | null>(null);
  const [activeProjectReviewWorkspaceId, setActiveProjectReviewWorkspaceId] = useState<string | null>(null);
  const [myProjectReviews, setMyProjectReviews] = useState<ProjectReviewRecord[]>([]);
  const [clientActiveView, setClientActiveView] = useState<'directory' | 'project_reviews'>('directory');

  // Consume initialExpertForProjectReview from parent (e.g. redirected from global BookingModal)
  useEffect(() => {
    if (initialExpertForProjectReview) {
      setSelectedExpertForProjectReview(initialExpertForProjectReview);
      if (onProjectReviewExpertConsumed) onProjectReviewExpertConsumed();
    }
  }, [initialExpertForProjectReview]);

  const loadClientProjectReviews = async () => {
    if (!clientProfile?.email && !clientProfile?.id && !clientProfile?.name) return;
    try {
      const list = await mongoDB.getProjectReviews({
        clientId: clientProfile.id,
        clientEmail: clientProfile.email,
        clientName: clientProfile.name,
        role: 'client'
      });
      setMyProjectReviews(Array.isArray(list) ? list : (Array.isArray((list as any)?.projectReviews) ? (list as any).projectReviews : []));
    } catch {
      setMyProjectReviews([]);
    }
  };

  useEffect(() => {
    loadClientProjectReviews();
    const handlePRUpdate = () => loadClientProjectReviews();
    window.addEventListener('project_review_updated', handlePRUpdate);
    window.addEventListener('storage', handlePRUpdate);
    window.addEventListener('mongo_kv_updated', handlePRUpdate);
    // EGRESS FIX: was every 3 s. Updates also arrive through the events above.
    const stopPolling = startVisibleInterval(loadClientProjectReviews, 60_000);
    return () => {
      window.removeEventListener('project_review_updated', handlePRUpdate);
      window.removeEventListener('storage', handlePRUpdate);
      window.removeEventListener('mongo_kv_updated', handlePRUpdate);
      stopPolling();
    };
  }, [clientProfile?.email]);


  // Review Modal State
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewExpertName, setReviewExpertName] = useState("JK");
  const [reviewSessionId, setReviewSessionId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");

  // PDF E6: one review per booking — the "Rate & Review" prompt disappears once a review for this
  // session exists, even if the booking list was refreshed from the server in the meantime.
  const hasStoredReviewForSession = (sessionId?: string): boolean => {
    if (!sessionId) return false;
    try {
      const list = JSON.parse(localStorage.getItem("app_platform_reviews") || "[]");
      return Array.isArray(list) && list.some((r: any) => r && (r.sessionId === sessionId || r.session_id === sessionId));
    } catch {
      return false;
    }
  };

  const handleSubmittingClientReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewComment.trim()) {
      alert("Please enter review comments before submitting.");
      return;
    }

    try {
      const raw = localStorage.getItem("app_platform_reviews");
      let current: any[] = [];
      if (raw) {
        try { current = JSON.parse(raw); } catch {}
      }

      const targetExp = experts.find((e: any) => 
        e.name?.toLowerCase() === reviewExpertName.toLowerCase() ||
        e.id === reviewExpertName ||
        e.email?.toLowerCase() === reviewExpertName.toLowerCase()
      );

      // Find completed sessions for this client & expert to link review
      // Bookings now store the canonical lower-case status ("completed"), older ones "Completed".
      const completedSessionsForExp = upcoming.filter((b: any) =>
        (String(b.status || "").toLowerCase().includes("complete") || b.completed === true) &&
        (
          !reviewExpertName || 
          b.expert?.toLowerCase() === reviewExpertName.toLowerCase() ||
          b.expertEmail?.toLowerCase() === targetExp?.email?.toLowerCase()
        )
      );

      const effectiveSessionId = reviewSessionId || completedSessionsForExp[0]?.id || `session-completed-${Date.now()}`;

      // Check if this completed session has already been reviewed
      const alreadyReviewed = current.some((r: any) => 
        (r.sessionId && r.sessionId === effectiveSessionId) ||
        (r.session_id && r.session_id === effectiveSessionId)
      );

      if (alreadyReviewed) {
        alert("A rating has already been submitted for this consultation session.");
        return;
      }

      const newRev = {
        id: `rev-${Date.now()}`,
        clientName: clientProfile?.name || clientProfile?.email || "Client",
        clientAvatar: "", // AUTH-003: no stock photo; the list shows initials
        clientId: clientProfile?.id || clientProfile?.email || "",
        clientEmail: clientProfile?.email || "",
        expertName: targetExp?.name || reviewExpertName,
        expertEmail: targetExp?.email || "",
        expertId: targetExp?.id || "",
        sessionId: effectiveSessionId,
        rating: reviewRating,
        comment: reviewComment.trim(),
        date: new Date().toISOString().split("T")[0],
        // PDF 6.4 / E6: a new rating is stored hidden from the expert until Admin approves it
        // in the Client Reviews Moderation desk (which also decides about featuring it).
        status: "pending",
        visibleToExpert: false,
        featuredOnLanding: false
      };

      // 1. Submit to the server (table public.reviews). The server checks the session belongs to
      //    this client and is completed, stores it pending + hidden, and notifies Admin (PDF 6.4/E6).
      //    The rating shown on profiles is recomputed on the server from APPROVED reviews only.
      const apiRes = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName: clientProfile?.name || "",
          sessionId: effectiveSessionId,
          rating: reviewRating,
          comment: reviewComment.trim()
        })
      });
      const apiJson: any = await apiRes.json().catch(() => ({}));
      if (!apiRes.ok || !apiJson?.success) {
        if (apiJson?.code === "duplicate") {
          setUpcoming(prev => prev.map(b => (b.id === effectiveSessionId ? { ...b, reviewed: true } : b)));
        }
        alert(`⚠️ ${apiJson?.error || "Your review could not be saved. Please try again."}`);
        return;
      }

      // 2. Local copy (cache only; the server is the source of truth)
      const updated = [{ ...newRev, id: apiJson.review?.id || newRev.id }, ...current];
      localStorage.setItem("app_platform_reviews", JSON.stringify(updated));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("app_platform_reviews_updated", { detail: updated }));
      }

      // Mark the completed session as reviewed in client portal upcoming list
      setUpcoming(prev => {
        const next = prev.map(b => {
          if ((effectiveSessionId && b.id === effectiveSessionId) || (!effectiveSessionId && b.expert?.toLowerCase() === reviewExpertName.toLowerCase())) {
            return { ...b, reviewed: true };
          }
          return b;
        });
        localStorage.setItem(storageKey, JSON.stringify(next));
        mongoDB.syncKv(storageKey, next);
        return next;
      });

      // Real-time notifications for review submission
      // (the Admin "awaiting moderation" notification is created on the server)
      notificationService.add({
        target: "client",
        recipientId: clientProfile?.email,
        type: "review",
        title: "Review Submitted",
        message: `Thank you! Your ${reviewRating}★ review for "${reviewExpertName}" has been submitted and will be published after moderation.`,
        actionLink: "client"
      });

      // Notification engine event (PDF 10: review_submitted). Sent to Admin only: the review is
      // not visible to the expert until it has been approved.
      notificationEngine.trigger("review_submitted", {
        recipientType: "admin",
        clientName: clientProfile?.name || "Client",
        expertName: targetExp?.name || reviewExpertName,
        topic: reviewComment.trim().slice(0, 80),
        bookingId: effectiveSessionId,
        actionLink: "owner"
      });

      setShowReviewModal(false);
      setReviewComment("");
      setReviewSessionId(null);
      confetti({ particleCount: 50, spread: 50, origin: { y: 0.5 } });
      alert(`⭐ Review Submitted Successfully!\nYour ${reviewRating}★ rating for "${reviewExpertName}" is recorded and will be published after Admin moderation.`);
    } catch (err) {
      console.error(err);
    }
  };

  const UPI_APPS = [
    { id: "gpay", name: "Google Pay", color: "#4285F4", bg: "#E8F0FE", logo: "GPay" },
    { id: "phonepe", name: "PhonePe", color: "#5F259F", bg: "#F3E8FF", logo: "PhonePe" },
    { id: "paytm", name: "Paytm", color: "#00B6F0", bg: "#E0F7FA", logo: "Paytm" },
    { id: "amazonpay", name: "Amazon Pay", color: "#FF9900", bg: "#FFF3E0", logo: "Amazon" },
    { id: "bhim", name: "BHIM UPI", color: "#F47721", bg: "#FBE9E7", logo: "BHIM" },
  ];

  const filteredExperts = experts.filter((e) => {
    // Visibility depends purely on the expert's verification status field in the database
    if (
      e.verified !== true || 
      e.verificationStatus === "pending" || 
      e.verificationStatus === "rejected" || 
      (e as any).rejected === true
    ) return false;
    const dName = getDomainName(e);
    if (activeCategory !== "All" && !dName?.toLowerCase().includes(activeCategory.toLowerCase()) && !activeCategory.toLowerCase().includes(dName?.toLowerCase() || "")) return false;
    if (searchQuery.trim() && !e.name.toLowerCase().includes(searchQuery.toLowerCase()) && !dName?.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (e.rate > rateLimit) return false;
    return true;
  });

  const handleBookingClick = (expert: ExpertDoc) => {
    if (!userRole) {
      alert("Registration Required: Please sign in or register your account first before booking an expert.");
      onRequireAuth();
    } else {
      setSelectedExpertForBooking(expert);
    }
  };

  const handleProjectReviewClick = (expert: ExpertDoc) => {
    if (!userRole) {
      alert("Registration Required: Please sign in or register your account first before requesting a Project Review.");
      onRequireAuth();
    } else {
      setSelectedExpertForProjectReview(expert);
    }
  };


  const handleBookingSuccess = async (newBooking: any, cost: number, paidOnServer?: { balance: number; booking: any }) => {
    const bookingWithClient = {
      ...newBooking,
      client: newBooking.client || clientProfile?.name || "",
      clientEmail: newBooking.clientEmail || clientProfile?.email || ""
    };

    // DATA-01: booking + slot lock + payment are written in one server call (checkout). This
    // handler only mirrors that result; there is no second "create the booking" write any more.
    const res = paidOnServer?.booking
      ? { success: true, booking: normalizeBooking(paidOnServer.booking), error: undefined as string | undefined, code: undefined as string | undefined }
      : { success: false, booking: undefined, error: "The booking was not confirmed by the server. Please reload and check your sessions.", code: 'no_server_booking' as string | undefined };

    if (!res.success) {
      console.error('❌ [CLIENT BOOKING] Booking insert failed:', res.error);
      const userMessage = res.code === '23505'
        ? "This slot was just booked, please choose another time"
        : (res.error || "Failed to confirm booking.");
      alert(`⚠️ Booking Error: ${userMessage}`);
      return { success: false, error: userMessage, code: res.code };
    }

    // ONLY ON SUCCESS: update state, deduct wallet, save to localStorage
    const confirmedBooking = res.booking || bookingWithClient;

    setUpcoming(prev => {
      const next = [confirmedBooking, ...prev];
      localStorage.setItem(storageKey, JSON.stringify(next));
      mongoDB.syncKv(storageKey, next);
      return next;
    });
    if (paidOnServer) {
      setWalletBalance(paidOnServer.balance);
      localStorage.setItem(walletStorageKey, String(paidOnServer.balance));
    } else {
    setWalletBalance(prev => {
      const nextBal = Math.max(0, prev - cost);
      localStorage.setItem(walletStorageKey, String(nextBal));
      mongoDB.syncKv(walletStorageKey, String(nextBal));
      return nextBal;
    });

    deductWallet({
      userId: clientProfile?.id || bookingWithClient.clientId || clientProfile?.email,
      userEmail: bookingWithClient.clientEmail,
      amount: cost,
      description: `Consultation Booking: ${confirmedBooking.topic} with ${confirmedBooking.expert}`,
      relatedBookingId: confirmedBooking.id // same booking can never be charged twice
    }).then(async res => {
      if (res?.success) {
        setWalletBalance(res.newBalance);
      } else {
        // Don't hide a failed payment: tell the user and show the real balance from the server.
        alert(`⚠️ Your booking is confirmed, but the wallet payment could not be recorded: ${res?.error || "unknown error"}. Please contact support.`);
        const fresh = await fetchWalletBalance(clientProfile?.id, clientProfile?.email);
        setWalletBalance(fresh.balance);
      }
    }).catch(() => {});
    }

    // Sync to Admin Meeting & Session OPS Desk immediately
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

    // Centralized Notification Engine: Incoming Consultant Request
    notificationEngine.trigger("consultant_request_sent", {
      recipientId: selectedExpertForBooking?.email || selectedExpertForBooking?.name || bookingWithClient.expert,
      recipientName: selectedExpertForBooking?.name || bookingWithClient.expert,
      recipientType: "expert",
      clientName: bookingWithClient.client,
      expertName: selectedExpertForBooking?.name || bookingWithClient.expert,
      meetingDate: bookingWithClient.when?.split(" ")[0] || "Upcoming Date",
      meetingTime: bookingWithClient.when?.split(" ")[1] || "Scheduled Time",
      topic: bookingWithClient.topic || "Executive Advisory Consultation",
      amount: `₹${cost}`,
      bookingId: bookingWithClient.id,
      actionLink: "expert"
    });

    // Real-time sync into target Expert's session requests queue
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
        mongoDB.syncKv(reqKey, updated);
      });
    } catch {}

    return { success: true, booking: confirmedBooking };
  };

  const handleTopup = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(topupAmt) || 0;
    if (amt <= 0) {
      alert("Please enter a valid deposit amount greater than ₹0.");
      return;
    }
    setShowWalletModal(false);

    // Part C-1: real money only through Razorpay; the server verifies the payment and credits the wallet.
    const online = await topUpWalletOnline({
      amountInRupees: amt,
      userEmail: clientProfile?.email || '',
      userName: clientProfile?.name,
      userPhone: clientProfile?.phone
    });
    if (online.success) {
      const bal = Number(online.balance) || 0;
      setWalletBalance(bal);
      try { localStorage.setItem(walletStorageKey, String(bal)); } catch {}
      notificationEngine.trigger("payment_success", {
        recipientId: clientProfile?.email,
        recipientName: clientProfile?.name,
        recipientType: "client",
        clientName: clientProfile?.name || "Client",
        amount: `₹${amt.toLocaleString("en-IN")}`,
        topic: "Wallet top-up",
        actionLink: "client"
      }).catch(() => {});
      alert(`✅ ₹${amt.toLocaleString("en-IN")} added to your wallet.`);
      return;
    }
    if (online.code !== 'not_configured' || import.meta.env.VITE_DEMO_MODE !== 'true') {
      if (online.code !== 'cancelled') {
        alert(online.code === 'not_configured'
          ? "Online wallet top-up is not available yet. Nothing was charged."
          : `⚠️ ${online.message}`);
      }
      return;
    }
    // DEMO_MODE only (never production): the labelled simulated UPI screen below.
    const chosenApp = UPI_APPS.find(a => a.id === selectedUpiApp) || UPI_APPS[0];

    // One idempotency key per top-up attempt: a retried / double-fired success can never credit twice.
    upiTopupKeyRef.current = `topup-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    // Demo mode only: show the simulated UPI screen (no real payment)
    setActiveUpiGatewayModal({
      amount: amt,
      app: chosenApp,
      upiId: customUpiId.trim() || undefined
    });
  };

  const upiTopupKeyRef = useRef<string | null>(null);
  const handleUpiSuccess = (addedAmt: number) => {
    const amt = Number(addedAmt) || 0;
    if (amt <= 0) return;

    setWalletBalance(prev => {
      const nextBal = prev + amt;
      localStorage.setItem(walletStorageKey, String(nextBal));
      mongoDB.syncKv(walletStorageKey, String(nextBal));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("mongo_kv_updated", {
          detail: { key: walletStorageKey, value: String(nextBal) }
        }));
      }
      return nextBal;
    });

    depositWallet({
      userId: clientProfile?.id || clientProfile?.email,
      userEmail: clientProfile?.email || '',
      amount: amt,
      description: `Wallet Funded via UPI (₹${amt})`,
      idempotencyKey: upiTopupKeyRef.current
    }).then(async res => {
      if (res?.success) {
        setWalletBalance(res.newBalance);
        // Notification engine event (PDF 10: payment_success) once the top-up is recorded.
        notificationEngine.trigger("payment_success", {
          recipientId: clientProfile?.email,
          recipientName: clientProfile?.name,
          recipientType: "client",
          clientName: clientProfile?.name || "Client",
          amount: `₹${amt.toLocaleString("en-IN")}`,
          topic: "Wallet top-up",
          actionLink: "client"
        }).catch(() => {});
      } else {
        // Undo the optimistic balance and tell the user the top-up was not saved.
        alert(`⚠️ Your top-up could not be saved: ${res?.error || "unknown error"}. Please try again or contact support.`);
        const fresh = await fetchWalletBalance(clientProfile?.id, clientProfile?.email);
        setWalletBalance(fresh.balance);
      }
    }).catch(() => {});

    notificationService.add({
      target: "client",
      recipientId: clientProfile?.email,
      type: "wallet",
      title: "Wallet Funded Successfully!",
      message: `₹${amt.toLocaleString("en-IN")} deposited dynamically into your client wallet.`,
      actionLink: "client"
    });
  };

  const handleRemoveBooking = (bookingId?: string, sessionItem?: any) => {
    const sessId = bookingId || sessionItem?.id;

    if (sessId) {
      recordRoleDeleted(sessId, 'client', clientProfile?.email);
      try {
        const delKey = `client_deleted_sessions_${clientEmailClean || 'default'}`;
        const raw = localStorage.getItem(delKey);
        const arr = raw ? JSON.parse(raw) : [];
        const nextArr = Array.from(new Set([...arr, sessId]));
        localStorage.setItem(delKey, JSON.stringify(nextArr));
        mongoDB.syncKv(delKey, nextArr);
      } catch {}
      deleteBooking(sessId, {
        userId: clientProfile?.id,
        userEmail: clientProfile?.email,
        userRole: 'client'
      }).then((r) => { if (!r?.success) alert(`Could not remove it on the server (${r?.error || 'error'}); it may appear again on another device.`); }).catch(() => {});
    }

    setUpcoming(prev => {
      const next = prev.filter(b => {
        if (bookingId && b.id && b.id === bookingId) return false;
        if (sessionItem) {
          if (sessionItem.id && b.id && sessionItem.id === b.id) return false;
          if (sessionItem.topic && sessionItem.when && sessionItem.expert &&
              b.topic === sessionItem.topic && b.when === sessionItem.when && b.expert === sessionItem.expert) {
            return false;
          }
          if (b === sessionItem) return false;
        }
        if (bookingId && !b.id && sessionItem?.topic && b.topic === sessionItem.topic) return false;
        return true;
      });

      // 1. Sync updated state to client active storageKey and mongoDB
      localStorage.setItem(storageKey, JSON.stringify(next));
      mongoDB.syncKv(storageKey, next);

      // 2. Also clean from all client_upcoming_* keys in localStorage
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith("client_upcoming_")) {
            const raw = localStorage.getItem(key);
            if (raw) {
              try {
                const list = JSON.parse(raw);
                if (Array.isArray(list)) {
                  const filtered = list.filter((b: any) => {
                    if (bookingId && b.id && b.id === bookingId) return false;
                    if (sessionItem) {
                      if (sessionItem.id && b.id && sessionItem.id === b.id) return false;
                      if (sessionItem.topic && sessionItem.when && sessionItem.expert &&
                          b.topic === sessionItem.topic && b.when === sessionItem.when && b.expert === sessionItem.expert) {
                        return false;
                      }
                      if (b === sessionItem) return false;
                    }
                    return true;
                  });
                  if (filtered.length !== list.length) {
                    localStorage.setItem(key, JSON.stringify(filtered));
                    mongoDB.syncKv(key, filtered);
                  }
                }
              } catch {}
            }
          }
        }
      } catch {}

      // 3. Dispatch real-time event to refresh any listening components
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("mongo_kv_updated", { detail: { key: storageKey, value: next } }));
      }

      return next;
    });
  };

  const isLight = theme === "light";
  const safeProjectReviews = Array.isArray(myProjectReviews) ? myProjectReviews : [];

  return (
    <div style={{ color: isLight ? "#0F172A" : "#F8FAFC", ...body, minHeight: "100vh", position: "relative", overflowX: "clip" }} className="transition-colors duration-300">
      {/* Flow Wallpaper Background (Dedicated to Client Portal); its blobs are wider than a phone, hence overflowX: clip above */}
      <FlowWallpaper theme={theme} />

      {/* Main Client Portal Content */}
      <div className="relative z-10 min-h-screen flex flex-col">
        {/* Executive Cockpit Header */}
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
        
        <div className={`order-last w-full sm:order-none sm:w-auto sm:flex-1 flex items-center gap-2 sm:max-w-md px-3.5 py-2 rounded-xl border shadow-inner ${isLight ? "bg-slate-50 border-slate-200" : "bg-[#070C15] border-white/10"}`}>
          <Search size={15} className="text-slate-400" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by field or expert — finance, HR, legal..."
            aria-label="Search experts by field or name"
            className={`bg-transparent outline-none text-xs flex-1 placeholder-slate-500 font-medium ${isLight ? "text-slate-900" : "text-white"}`}
          />
        </div>



        <div className="hidden 2xl:block w-36 h-14 relative overflow-hidden">
          <GlobeGraphic />
        </div>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          {onToggleTheme && <ThemeToggle theme={theme} onToggle={onToggleTheme} />}
          <NotificationCenter role="client" recipientId={clientProfile?.email} darkTheme={!isLight} onNavigate={setPage} />
          <button
            onClick={() => setShowWalletModal(true)}
            className="flex items-center gap-2 text-xs px-3 sm:px-4 py-2 rounded-xl font-bold border transition-all cursor-pointer hover:brightness-110"
            style={{
              background: "rgba(245, 158, 11, 0.12)",
              borderColor: "rgba(245, 158, 11, 0.4)",
              color: isLight ? "#B45309" : "#FCD34D",
              boxShadow: "0 0 15px rgba(245, 158, 11, 0.15)"
            }}
            title="Top up wallet balance"
          >
            <Wallet size={14} className="text-amber-500" /> ₹{walletBalance.toLocaleString("en-IN")}
            <span className="hidden sm:inline text-[11px] uppercase font-mono px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-600 font-bold">Deposit</span>
          </button>

          <button onClick={onLogout || (() => setPage("landing"))} className={`p-2 rounded-lg transition-colors cursor-pointer ${isLight ? "text-slate-500 hover:text-slate-900 hover:bg-slate-100" : "text-slate-400 hover:text-white hover:bg-white/10"}`} title="Sign Out" aria-label="Sign out">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Profile Bar */}
      <div 
        className={`px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b backdrop-blur-md transition-colors ${
          isLight ? "border-slate-200 shadow-sm" : "border-white/10"
        }`} 
        style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black bg-gradient-to-tr from-amber-500 to-amber-700 text-slate-950 shadow-md">
            {clientProfile?.initials || "—"}
          </div>
          <div>
            <span className={`text-xs font-bold block ${isLight ? "text-slate-900" : "text-white"}`}>
              {clientProfile?.name || clientProfile?.email || "Client"}{clientProfile?.company ? <span className={`${isLight ? "text-slate-500" : "text-slate-400"} font-normal`}> ({clientProfile.company})</span> : null}
            </span>
            <span className={`text-[11px] font-mono ${isLight ? "text-slate-500" : "text-slate-400"}`}>
              {clientProfile?.email || ""} · {clientProfile?.phone || ""}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => {
              setReviewExpertName(filteredExperts[0]?.name || "");
              setShowReviewModal(true);
            }}
            className="text-xs px-3.5 py-1.5 rounded-xl font-bold border flex items-center gap-1.5 cursor-pointer transition-all hover:brightness-110 shadow-sm"
            style={{ background: "linear-gradient(135deg, #F59E0B 0%, #D97706 100%)", borderColor: "rgba(254, 240, 138, 0.4)", color: "#05080E" }}
            title="Submit consultation review to Admin Governance Desk"
          >
            <Star size={13} fill="#05080E" /> Rate & Review
          </button>
          <Button3D size="sm" variant="ghost" onClick={() => setShowEditProfileModal(true)}>
            <Edit3 size={13} /> Edit Profile
          </Button3D>
        </div>
      </div>

      {/* Client View Switcher Tabs (WORKFLOW A vs WORKFLOW B) */}
      <div className={`px-4 sm:px-8 pt-4 pb-0 flex items-center gap-4 sm:gap-6 overflow-x-auto border-b transition-colors ${isLight ? "border-slate-200" : "border-white/10"}`}>
        <button
          onClick={() => setClientActiveView('directory')}
          className={`pb-3 px-2 text-xs font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
            clientActiveView === 'directory'
              ? 'border-amber-500 text-amber-500'
              : (isLight ? 'border-transparent text-slate-500 hover:text-slate-900' : 'border-transparent text-slate-400 hover:text-white')
          }`}
        >
          <Users size={15} /> Advisory Directory (60-Min Consultations)
        </button>
        <button
          onClick={() => setClientActiveView('project_reviews')}
          className={`pb-3 px-2 text-xs font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer relative ${
            clientActiveView === 'project_reviews'
              ? 'border-cyan-500 text-cyan-400'
              : (isLight ? 'border-transparent text-slate-500 hover:text-slate-900' : 'border-transparent text-slate-400 hover:text-white')
          }`}
        >
          <Briefcase size={15} /> My Dedicated Project Reviews
          {safeProjectReviews.length > 0 && (
            <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full font-bold ${
              clientActiveView === 'project_reviews'
                ? 'bg-cyan-500 text-slate-950'
                : (isLight ? 'bg-slate-200 text-slate-700' : 'bg-white/10 text-slate-300')
            }`}>
              {safeProjectReviews.length}
            </span>
          )}
          {safeProjectReviews.some(r => r && (r.status === 'Accepted' || r.status === 'InReview' || r.status === 'PendingExpertAcceptance')) && (
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
          )}
        </button>
      </div>

      {clientActiveView === 'directory' ? (
      <div className="grid grid-cols-1 md:grid-cols-[230px_1fr_320px] gap-6 sm:gap-8 px-4 sm:px-8 py-6 sm:py-8">
        {/* Filter Sidebar */}
        <aside className="space-y-6">
          <div>
            <p className={`text-xs mb-3 flex items-center gap-1.5 font-bold uppercase tracking-wider ${isLight ? "text-slate-600" : "text-slate-400"}`}>
              <SlidersHorizontal size={13} className={isLight ? "text-amber-600" : "text-amber-400"} /> Domain Category
            </p>
            <div className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-x-visible md:overflow-y-auto md:max-h-[min(340px,42vh)] pb-1 md:pb-0 pr-1.5 scrollbar-thin select-text" role="group" aria-label="Filter experts by domain">{/* L3: one scrollable row on phones, the list on desktop */}
              {["All", ...expertiseFields].map((c) => {
                const active = activeCategory === c;
                return (
                  <button
                    key={c}
                    onClick={(e) => {
                      setActiveCategory(c);
                      e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }}
                    aria-pressed={active}
                    className={`text-left text-xs px-3.5 py-2 rounded-xl transition-all font-semibold cursor-pointer border shrink-0 whitespace-nowrap md:whitespace-normal ${
                      active
                        ? isLight
                          ? "text-amber-800 border-amber-500/60 bg-amber-50 shadow-sm"
                          : "text-amber-300 border-amber-500/50 bg-amber-500/15 shadow-[0_0_15px_rgba(245,158,11,0.2)]"
                        : isLight
                          ? "text-slate-600 border-transparent hover:text-slate-900 hover:bg-slate-100"
                          : "text-slate-400 border-transparent hover:text-white hover:bg-white/[0.04]"
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          <div 
            className={`p-4 rounded-2xl border shadow-sm transition-colors ${
              isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]/80 shadow-md"
            }`}
            style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
          >
            <label htmlFor="client-budget-cap" className={`block text-xs mb-3 font-bold uppercase tracking-wider ${isLight ? "text-slate-700" : "text-slate-400"}`}>Hourly Budget Cap</label>
            <input
              id="client-budget-cap"
              aria-valuetext={`₹${rateLimit} per hour`}
              type="range"
              min={0}
              max={1500}
              step={50}
              value={rateLimit}
              onChange={(e) => setRateLimit(Number(e.target.value))}
              className="w-full accent-amber-500 cursor-pointer"
            />
            <div className="flex justify-between text-xs mt-2 font-mono">
              <span className={isLight ? "text-slate-400" : "text-slate-500"}>₹0</span>
              <span className={`font-bold ${isLight ? "text-amber-600" : "text-amber-400"}`}>Cap: ₹{rateLimit}</span>
              <span className={isLight ? "text-slate-400" : "text-slate-500"}>₹1,500</span>
            </div>
          </div>
        </aside>

        {/* Experts Directory */}
        <section>
          <div className="flex justify-between items-center mb-5">
            <p style={{ ...display }} className={`text-xl font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
              Verified Executive Advisors ({filteredExperts.length})
            </p>
            <span className={`text-xs font-bold px-3 py-1 rounded-full border flex items-center gap-1.5 ${
              isLight ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-emerald-950/80 text-emerald-300 border-emerald-500/30"
            }`}>
              <ShieldCheck size={14} className={isLight ? "text-emerald-600" : "text-emerald-400"} /> 100% History Checked
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            {filteredExperts.map((e) => (
              <div
                key={e.id}
                className={`p-5 rounded-2xl border transition-all duration-300 flex flex-col justify-between group ${
                  isLight 
                    ? "border-slate-200 shadow-sm hover:border-amber-500/50 hover:shadow-md" 
                    : "border-white/10 hover:border-amber-500/40 hover:shadow-[0_0_25px_rgba(245,158,11,0.12)]"
                }`}
                style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
              >
                <div>
                  <div className="flex items-center gap-3 cursor-pointer" onClick={() => setSelectedExpertForProfile(e)}>
                    <div className={`w-11 h-11 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 border transition-colors ${
                      isLight ? "bg-slate-100 border-amber-500/30 text-amber-700" : "bg-slate-900 border-amber-500/40 text-amber-300 group-hover:border-amber-400"
                    }`}>
                      {e.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-bold truncate transition-colors ${
                        isLight ? "text-slate-900 group-hover:text-amber-600" : "text-white group-hover:text-amber-300"
                      }`}>{e.name}</p>
                      <p className={`text-xs truncate ${isLight ? "text-slate-500" : "text-slate-400"}`}>{getDomainName(e)}</p>
                    </div>
                    {e.verified !== false ? (
                      <span title="Verified Expert" className="ml-auto shrink-0 flex items-center">
                        <ShieldCheck size={16} className={isLight ? "text-emerald-600" : "text-emerald-400"} />
                      </span>
                    ) : (
                      <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold border ml-auto shrink-0 ${
                        isLight ? "bg-amber-100 text-amber-800 border-amber-300" : "bg-amber-500/20 text-amber-400 border-amber-500/30"
                      }`}>New Expert</span>
                    )}
                  </div>

                  <div className={`flex items-center gap-2 mt-3 text-xs ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                    <Stars n={e.rating || 0} /> 
                    <span className={`font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
                      {e.rating && Number(e.rating) > 0 ? Number(e.rating).toFixed(1) : "0.0"}
                    </span> 
                    <span className={isLight ? "text-slate-400" : "text-slate-500"}>
                      · {e.sessions || e.total_sessions || 0} consultations
                    </span>
                  </div>

                  <p className={`text-xs mt-2 italic line-clamp-2 ${isLight ? "text-slate-600" : "text-slate-300"}`}>"{e.bio}"</p>
                  <button onClick={() => setSelectedExpertForProfile(e)} className={`text-xs mt-2.5 font-bold flex items-center gap-1 cursor-pointer ${
                    isLight ? "text-amber-600 hover:text-amber-700" : "text-amber-400 hover:text-amber-300"
                  }`}>
                    <FileText size={12} /> View Complete Dossier →
                  </button>
                </div>

                <div className={`flex items-center justify-between mt-5 pt-3 border-t ${isLight ? "border-slate-100" : "border-white/10"}`}>
                  <div>
                    <span className={`text-[11px] uppercase font-mono block ${isLight ? "text-slate-400" : "text-slate-500"}`}>Hourly Rate</span>
                    <span className={`text-base font-bold font-mono ${isLight ? "text-amber-600" : "text-amber-400"}`}>₹{e.rate}/hr</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button3D size="sm" variant="ghost" onClick={() => setSelectedExpertForProfile(e)}>
                      Dossier
                    </Button3D>
                    <Button3D size="sm" variant="brass" onClick={() => handleBookingClick(e)}>
                      Book
                    </Button3D>
                    <button
                      type="button"
                      onClick={() => handleProjectReviewClick(e)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer border ${
                        isLight
                          ? "bg-cyan-50 text-cyan-800 border-cyan-300 hover:bg-cyan-100"
                          : "bg-cyan-500/15 text-cyan-300 border-cyan-500/40 hover:bg-cyan-500/25 hover:border-cyan-400 hover:shadow-[0_0_15px_rgba(6,182,212,0.3)]"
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
        </section>

        {/* Scheduled Consultations Sidebar */}
        <aside className="space-y-4">
          <p className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
            <CalendarDays size={13} className={isLight ? "text-amber-600" : "text-amber-400"} /> Scheduled Sessions ({upcoming.length})
          </p>
          {sessionsLoadError && (
            <div role="alert" className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${isLight ? "bg-rose-50 border-rose-200 text-rose-800" : "bg-rose-500/10 border-rose-500/30 text-rose-200"}`}>
              <div className="flex-1">
                <p className="font-bold">Your sessions could not be loaded</p>
                <p className="text-[11px] mt-0.5 leading-relaxed">{sessionsLoadError}{upcoming.length > 0 ? " The list below is the copy saved in this browser and may be out of date." : ""}</p>
              </div>
              <button type="button" onClick={() => window.dispatchEvent(new Event("mongo_db_updated"))} className="px-2.5 py-1 rounded-lg border border-current text-[11px] font-bold">Retry</button>
            </div>
          )}
          <div className="flex flex-col gap-3.5">
            {upcoming.length === 0 && !sessionsLoadError ? (
              <div 
                className={`p-6 rounded-2xl text-center border space-y-2 shadow-sm ${
                  isLight ? "border-slate-200 bg-white" : "border-white/10 bg-[#0B111A]/80 shadow-md"
                }`}
                style={{ background: isLight ? "#FFFFFF" : "#0B111A" }}
              >
                <CalendarDays size={24} className={`mx-auto ${isLight ? "text-slate-400" : "text-slate-500"}`} />
                <p className={`text-xs font-bold ${isLight ? "text-slate-800" : "text-white"}`}>No Booked Consultations Yet</p>
                <p className={`text-[11px] leading-relaxed ${isLight ? "text-slate-500" : "text-slate-400"}`}>Select an expert from the directory and book your advisory consultation!</p>
              </div>
            ) : (
              upcoming.map((s, idx) => {
                const rawStatus = (s.status || '').toLowerCase().trim();
                const isPending = rawStatus === 'pending' || rawStatus.includes('pending') || rawStatus === 'pending expert acceptance';
                const isDeclined = !isPending && (rawStatus.includes("decline") || rawStatus.includes("reject"));
                const isCompleted = !isPending && !isDeclined && (s.status === "Completed" || s.completed || rawStatus.includes("complete"));
                const isLive = !isPending && !isDeclined && !isCompleted && (s.status === "live" || s.isLive || rawStatus.includes("live"));
                const isAccepted = !isPending && !isDeclined && !isCompleted && !isLive && (rawStatus.includes("accept") || rawStatus.includes("confirm") || (!!s.meetUrl && !isDeclined));
                return (
                  <div
                    key={s.id || `session-${idx}`}
                    className={`p-4 rounded-2xl space-y-3 shadow-md transition-all border ${
                      isDeclined
                        ? "bg-rose-950/20 border-rose-500/40 text-rose-200"
                        : isLight
                          ? "bg-white border-slate-200 text-slate-900"
                          : "bg-[#0B111A] border-white/15 text-white"
                    }`}
                    style={{ background: isDeclined ? undefined : isLight ? "#FFFFFF" : "#0B111A" }}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <p className={`text-sm font-bold ${isLight ? "text-slate-900" : "text-white"}`}>{s.topic}</p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            handleRemoveBooking(s.id, s);
                          }}
                          className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                            isLight ? "text-slate-400 hover:text-rose-600 hover:bg-rose-50" : "text-slate-500 hover:text-rose-400 hover:bg-rose-950/40"
                          }`}
                          title="Remove booking from list"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <p className={`text-xs mt-0.5 ${isLight ? "text-slate-500" : "text-slate-400"}`}>with <strong className={isLight ? "text-slate-800" : "text-slate-200"}>{s.expert}</strong></p>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className={`flex items-center gap-1 font-semibold font-mono ${isLight ? "text-amber-600" : "text-amber-400"}`}><Clock size={12} /> {s.when}</span>
                      <Pill tone={isDeclined ? "rust" : isCompleted ? "moss" : isLive ? "rust" : isAccepted ? "moss" : "brass"}>
                        {isDeclined ? "Rejected" : isCompleted ? "Completed" : isLive ? "LIVE NOW" : isAccepted ? "Accepted/Confirmed" : "Pending Expert Acceptance"}
                      </Pill>
                    </div>

                    {isDeclined ? (
                      <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/30 text-rose-300 text-[11px] space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                            <AlertCircle size={13} className="text-rose-400 shrink-0" />
                            <span>Request Rejected</span>
                          </div>
                          <span className={`text-[11px] font-mono px-2 py-0.5 rounded font-bold border ${
                            isLight ? "bg-white text-rose-800 border-rose-300" : "bg-rose-900/50 text-rose-300 border-rose-500/30"
                          }`}>
                            Rejected
                          </span>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${isLight ? "text-rose-900/80" : "text-rose-200/90 font-medium"}`}>
                          Expert {s.expert || 'Expert'} has rejected your request.
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            handleRemoveBooking(s.id, s);
                          }}
                          className="w-full py-1.5 text-xs font-bold rounded-lg border border-rose-500 bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <Trash2 size={13} /> Remove Request
                        </button>
                      </div>
                    ) : (s.status === "Completed" || s.completed || isCompleted) ? (
                      <div className={`p-3.5 rounded-xl border space-y-2.5 transition-colors ${
                        isLight ? "bg-emerald-50 border-emerald-200 text-emerald-950 shadow-sm" : "bg-emerald-950/40 border-emerald-500/30 text-emerald-200 shadow-inner"
                      }`}>
                        <div className="flex items-center justify-between">
                          <div className={`flex items-center gap-1.5 text-xs font-bold ${isLight ? "text-emerald-800" : "text-emerald-400"}`}>
                            <CheckCircle2 size={14} className={isLight ? "text-emerald-600" : "text-emerald-400"} />
                            <span>Session Completed ✅</span>
                          </div>
                          <span className={`text-[11px] font-mono px-2 py-0.5 rounded font-bold border ${
                            isLight ? "bg-white text-emerald-800 border-emerald-300" : "bg-emerald-900/60 text-emerald-300 border-emerald-500/40"
                          }`}>
                            Meet Ended
                          </span>
                        </div>

                        <p className={`text-[11px] leading-relaxed ${isLight ? "text-emerald-900/80" : "text-emerald-200/80"}`}>
                          The advisory consultation with {s.expert} has concluded. Please share your rating and experience!
                        </p>

                        {(s.reviewed || hasStoredReviewForSession(s.id)) ? (
                          <div className={`py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 border ${
                            isLight ? "bg-white text-emerald-800 border-emerald-300" : "bg-emerald-900/50 text-emerald-300 border-emerald-500/40"
                          }`}>
                            <Check size={13} /> ⭐ Feedback Submitted for Audit
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              setReviewExpertName(s.expert || "");
                              setReviewSessionId(s.id);
                              setShowReviewModal(true);
                            }}
                            className="w-full py-2 px-3 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-all hover:scale-[1.01]"
                          >
                            <Star size={13} fill="#0F172A" /> ⭐ Rate & Review {s.expert}
                          </button>
                        )}
                      </div>
                    ) : isLive ? (
                      <div className={`p-3.5 rounded-xl border space-y-3 transition-colors ${
                        isLight ? "bg-rose-50/90 border-rose-300 text-rose-950 shadow-sm" : "bg-rose-950/40 border-rose-500/40 text-rose-100 shadow-inner"
                      }`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-500">
                            <span className="relative flex h-2.5 w-2.5">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
                            </span>
                            <span>🔴 Live Meeting In Progress</span>
                          </div>
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded font-bold border bg-rose-500 text-white border-rose-600 animate-pulse">
                            LIVE NOW
                          </span>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${isLight ? "text-rose-900 font-medium" : "text-rose-200 font-medium"}`}>
                          Your consultation with <strong>{s.expert}</strong> is active right now! Please join the Google Meet room.
                        </p>
                        {s.meetUrl && (
                          <div className={`p-2 rounded-lg border text-[11px] font-mono truncate select-all ${
                            isLight ? "bg-white border-rose-200 text-slate-800" : "bg-black/40 border-rose-500/30 text-rose-200"
                          }`}>
                            {s.meetUrl}
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button
                            onClick={() => window.open(s.meetUrl, "_blank", "noopener,noreferrer")}
                            className="flex-1 py-2 px-3 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-all hover:scale-[1.01]"
                          >
                            <Video size={13} /> Join Meeting ↗
                          </button>
                          {s.meetUrl && (
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(s.meetUrl);
                                alert(`📋 Copied Google Meet link for ${s.expert}:\n${s.meetUrl}`);
                              }}
                              className={`py-2 px-2.5 rounded-lg text-xs font-bold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                                isLight ? "bg-white hover:bg-slate-100 text-slate-700 border-slate-300" : "bg-white/10 hover:bg-white/20 text-slate-200 border-white/10"
                              }`}
                              title="Copy Link"
                            >
                              <Copy size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (!s.meetUrl) ? (
                      <div className={`p-3.5 rounded-xl border space-y-2 transition-colors ${
                        isAccepted
                          ? isLight ? "bg-emerald-50/80 border-emerald-200 text-emerald-950 shadow-sm" : "bg-emerald-950/30 border-emerald-500/40 text-emerald-200 shadow-inner"
                          : isLight ? "bg-amber-50/80 border-amber-200 text-amber-950 shadow-sm" : "bg-amber-950/30 border-amber-500/30 text-amber-200 shadow-inner"
                      }`}>
                        <div className="flex items-center justify-between">
                          <div className={`flex items-center gap-1.5 text-xs font-bold ${
                            isAccepted
                              ? isLight ? "text-emerald-800" : "text-emerald-400"
                              : isLight ? "text-amber-800" : "text-amber-400"
                          }`}>
                            {isAccepted ? (
                              <CheckCircle2 size={13} className="text-emerald-400" />
                            ) : (
                              <Clock size={13} className="animate-pulse text-amber-500" />
                            )}
                            <span>{isAccepted ? "Request Accepted" : "Awaiting Expert Acceptance"}</span>
                          </div>
                          <span className={`text-[11px] font-mono px-2 py-0.5 rounded font-bold border ${
                            isAccepted
                              ? isLight ? "bg-white text-emerald-800 border-emerald-300" : "bg-emerald-900/50 text-emerald-300 border-emerald-500/30"
                              : isLight ? "bg-white text-amber-800 border-amber-300" : "bg-amber-900/50 text-amber-300 border-amber-500/30"
                          }`}>
                            {isAccepted ? "Accepted" : "Pending"}
                          </span>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${
                          isAccepted
                            ? isLight ? "text-emerald-900/90 font-medium" : "text-emerald-200/90 font-medium"
                            : isLight ? "text-amber-900/80" : "text-amber-200/80"
                        }`}>
                          {isAccepted
                            ? `Expert ${s.expert || 'Expert'} has accepted your request.`
                            : `Your consultation request was sent to Expert ${s.expert || 'Expert'}. Awaiting expert confirmation.`}
                        </p>
                      </div>
                    ) : (
                      <div 
                        className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
                          isLight ? "bg-slate-50 border-slate-200 text-slate-900 shadow-sm" : "bg-[#070C15] text-white border-white/10 shadow-inner"
                        }`}
                        style={{ background: isLight ? "#F8FAFC" : "#070C15" }}
                      >
                        <div className="flex items-center justify-between">
                          <div className={`flex items-center gap-1.5 text-xs font-bold ${isLight ? "text-emerald-700" : "text-emerald-400"}`}>
                            <Video size={13} />
                            <span>Google Meet Ready</span>
                          </div>
                          <span className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
                            isLight ? "text-cyan-700 bg-cyan-50 border-cyan-200 font-bold" : "text-cyan-300 bg-cyan-950/60 border-cyan-500/30"
                          }`}>{s.meetCode || (s.meetUrl ? (s.meetUrl.match(/meet\.google\.com\/([a-z0-9-]+)/i)?.[1] || s.meetUrl.split("/").pop()) : "")}</span>
                        </div>

                        <div className={`p-2 rounded-lg border text-[11px] font-mono truncate select-all ${
                          isLight ? "bg-white border-slate-200 text-slate-700" : "bg-black/40 border-white/10 text-cyan-300"
                        }`}>
                          {s.meetUrl}
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            onClick={() => window.open(s.meetUrl, "_blank", "noopener,noreferrer")}
                            className="py-1.5 px-2.5 rounded-lg text-xs font-bold bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center gap-1 cursor-pointer transition-all shadow-md hover:scale-[1.01]"
                          >
                            <Video size={12} /> Join Meeting ↗
                          </button>
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(s.meetUrl);
                              alert(`📋 Copied Google Meet link for ${s.expert}:\n${s.meetUrl}\n\nReady to join or share with team!`);
                            }}
                            className={`py-1.5 px-2 rounded-lg text-xs font-bold border flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                              isLight ? "bg-white hover:bg-slate-100 text-slate-700 border-slate-300 shadow-sm" : "bg-white/10 hover:bg-white/20 text-slate-200 border-white/10"
                            }`}
                          >
                            <Copy size={11} /> Copy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>
      ) : (
        /* Dedicated Project Reviews View (WORKFLOW B) */
        <div className="px-8 py-8 space-y-6 max-w-7xl mx-auto">
          {/* Header Banner */}
          <div className={`p-6 rounded-3xl border flex flex-col md:flex-row md:items-center justify-between gap-6 relative overflow-hidden ${
            isLight ? "bg-gradient-to-r from-amber-50 via-white to-cyan-50 border-slate-200 text-slate-900 shadow-sm" : "bg-gradient-to-r from-[#0d1522] via-[#09101a] to-[#07131e] border-white/10 text-white"
          }`}>
            <div className="relative z-10 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold mb-3 border bg-cyan-500/10 border-cyan-500/30 text-cyan-400">
                <Sparkles size={14} /> Workflow B — Dedicated Executive Advisory
              </div>
              <h2 style={{ ...display }} className="text-2xl font-black tracking-tight">
                My Dedicated Project Reviews
              </h2>
              <p className={`text-xs mt-1.5 leading-relaxed ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                Comprehensive end-to-end code & architecture reviews, strategic audits, and project evaluations. Includes multi-round materials inspection, up to 2 scheduled video consultations, real-time private messaging, dynamic escrow protection, and written executive findings.
              </p>
            </div>

            <div className="relative z-10 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setClientActiveView('directory')}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all flex items-center gap-2 shadow-lg shadow-amber-500/20 cursor-pointer"
              >
                <Plus size={14} /> Request New Review
              </button>
            </div>
          </div>

          {/* Quick Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
              <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>Total Reviews</div>
              <div className={`text-2xl font-black font-mono mt-1 ${isLight ? "text-slate-900" : "text-white"}`}>{myProjectReviews.length}</div>
            </div>
            <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
              <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>Active Workspaces</div>
              <div className="text-2xl font-black font-mono mt-1 text-cyan-400">
                {myProjectReviews.filter(r => r.status === 'Accepted' || r.status === 'InReview' || r.status === 'ProjectSubmitted' || r.status === 'MeetingScheduled' || r.status === 'MeetingRequested').length}
              </div>
            </div>
            <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
              <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>Awaiting Action</div>
              <div className="text-2xl font-black font-mono mt-1 text-amber-400">
                {myProjectReviews.filter(r => r.status === 'PendingExpertAcceptance').length}
              </div>
            </div>
            <div className={`p-4 rounded-2xl border ${isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"}`}>
              <div className={`text-[11px] font-bold uppercase tracking-wider ${isLight ? "text-slate-500" : "text-slate-400"}`}>Completed Reviews</div>
              <div className="text-2xl font-black font-mono mt-1 text-emerald-400">
                {myProjectReviews.filter(r => r.status === 'ReviewCompleted' || r.status === 'Completed').length}
              </div>
            </div>
          </div>

          {/* Reviews List */}
          {myProjectReviews.length === 0 ? (
            <div className={`p-12 rounded-3xl border text-center space-y-4 ${
              isLight ? "bg-white border-slate-200" : "bg-[#0B111A] border-white/10"
            }`}>
              <div className="w-16 h-16 mx-auto rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                <Briefcase size={28} />
              </div>
              <div>
                <h3 className={`text-lg font-bold ${isLight ? "text-slate-900" : "text-white"}`}>No Dedicated Project Reviews Yet</h3>
                <p className={`text-xs max-w-md mx-auto mt-1 ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                  Need comprehensive feedback on your codebase, architecture, or executive strategy? Select an advisor from Mentora and choose <strong>Review</strong> to get started.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClientActiveView('directory')}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-all inline-flex items-center gap-2 cursor-pointer shadow-md"
              >
                Browse Advisors Directory →
              </button>
            </div>
          ) : (
            <div className="grid gap-4">
              {myProjectReviews.map((pr) => {
                const getStatusPill = (status: ProjectReviewStatus) => {
                  switch (status) {
                    case 'PendingExpertAcceptance':
                      return { label: 'Pending Expert Decision', color: 'bg-amber-500/20 text-amber-400 border-amber-500/40' };
                    case 'Declined':
                      return { label: 'Declined by Expert', color: 'bg-red-500/20 text-red-400 border-red-500/40' };
                    case 'Accepted':
                      return { label: 'Accepted — In Workspace', color: 'bg-blue-500/20 text-blue-400 border-blue-500/40' };
                    case 'ProjectSubmitted':
                      return { label: 'Materials Submitted', color: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/40' };
                    case 'InReview':
                      return { label: 'Active In Review', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' };
                    case 'MeetingRequested':
                    case 'MeetingScheduled':
                      return { label: 'Consultation Scheduled', color: 'bg-purple-500/20 text-purple-300 border-purple-500/40' };
                    case 'ReviewCompleted':
                    case 'Completed':
                      return { label: 'Review Completed', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
                    case 'Cancelled':
                      return { label: 'Cancelled', color: 'bg-slate-500/20 text-slate-400 border-slate-500/40' };
                    default:
                      return { label: String(status), color: 'bg-white/10 text-slate-300 border-white/20' };
                  }
                };
                const pill = getStatusPill(pr.status);

                return (
                  <div
                    key={pr.projectReviewId}
                    className={`p-6 rounded-2xl border transition-all duration-300 ${
                      isLight
                        ? "bg-white border-slate-200 hover:border-cyan-500/50 hover:shadow-lg"
                        : "bg-[#0B111A] border-white/10 hover:border-cyan-500/40 hover:shadow-[0_0_25px_rgba(6,182,212,0.15)]"
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-start gap-4">
                        <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500/20 to-cyan-500/20 border border-cyan-500/30 flex items-center justify-center font-bold text-cyan-400 text-sm shrink-0">
                          {pr.expertName?.slice(0, 2).toUpperCase() || "EX"}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1">
                            <span className="font-mono text-xs text-slate-500">{pr.projectReviewId}</span>
                            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${pill.color}`}>
                              {pill.label}
                            </span>
                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${isLight ? "bg-slate-100 border-slate-200 text-slate-600" : "bg-white/5 border-white/10 text-slate-400"}`}>
                              {pr.packageName || "Dedicated Project Review"}
                            </span>
                          </div>
                          <h3 className={`text-base font-bold flex items-center gap-2 ${isLight ? "text-slate-900" : "text-white"}`}>
                            {pr.expectedScope || pr.reviewType || "Project Review"}
                            <span className={`text-xs font-normal ${isLight ? "text-slate-500" : "text-slate-400"}`}>with {pr.expertName}</span>
                          </h3>
                          <p className={`text-xs mt-1 line-clamp-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                            {pr.submission?.description || pr.requestNotes || "Initial submission pending review."}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-6 lg:justify-end">
                        <div className="text-right">
                          <div className={`text-[11px] uppercase font-mono ${isLight ? "text-slate-500" : "text-slate-400"}`}>Escrow Value</div>
                          <div className={`text-base font-bold font-mono ${isLight ? "text-amber-700" : "text-amber-400"}`}>₹{pr.price.toLocaleString('en-IN')}</div>
                          <div className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                            {pr.paymentStatus === 'PaymentSuccessful' ? '✅ Escrow Funded' : '⏳ Awaiting Deposit'}
                          </div>
                        </div>

                        <div className={`text-right border-l pl-4 ${isLight ? "border-slate-200" : "border-white/10"}`}>
                          <div className={`text-[11px] uppercase font-mono ${isLight ? "text-slate-500" : "text-slate-400"}`}>Consultations</div>
                          <div className="text-base font-bold font-mono text-cyan-400">
                            {pr.completedMeetingCount} / 2 used
                          </div>
                          <div className={`text-[11px] ${isLight ? "text-slate-500" : "text-slate-400"}`}>
                            {pr.submission?.files?.length || 0} docs · {pr.chat?.length ?? pr.chatCount ?? 0} msgs
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-2">
                          {pr.status === 'PendingExpertAcceptance' && (
                            <button
                              type="button"
                              onClick={() => setActiveProjectReviewWorkspaceId(pr.projectReviewId)}
                              className="px-4 py-2 rounded-xl text-xs font-bold border border-amber-500/40 text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 transition-all cursor-pointer"
                            >
                              View Request Details
                            </button>
                          )}
                          {pr.status === 'Declined' && (
                            <button
                              type="button"
                              onClick={() => setActiveProjectReviewWorkspaceId(pr.projectReviewId)}
                              className="px-4 py-2 rounded-xl text-xs font-bold border border-red-500/40 text-red-400 bg-red-500/10 hover:bg-red-500/20 transition-all cursor-pointer"
                            >
                              View Decline Reason
                            </button>
                          )}
                          {pr.status !== 'PendingExpertAcceptance' && pr.status !== 'Declined' && (
                            <button
                              type="button"
                              onClick={() => setActiveProjectReviewWorkspaceId(pr.projectReviewId)}
                              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-all flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 cursor-pointer"
                            >
                              Open Dedicated Workspace <ArrowUpRight size={14} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      </div>

      {showEditProfileModal && (
        <EditClientProfileModal
          profile={clientProfile}
          onClose={() => setShowEditProfileModal(false)}
          onSave={onUpdateClientProfile}
          theme={theme}
        />
      )}

      {showWalletModal && (
        <ModalSurface onDismiss={() => setShowWalletModal(false)} aria-label="Add money to wallet" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
          <div 
            className={`w-full max-w-md p-6 rounded-2xl space-y-5 shadow-2xl relative max-h-[90vh] overflow-y-auto border transition-all ${
              isLight ? "bg-white border-slate-200 text-slate-900 shadow-2xl" : "bg-[#0B111A] border-white/15 text-white"
            }`} 
            style={{ ...body }}
          >
            <div className={`flex justify-between items-center pb-3 border-b ${isLight ? "border-slate-100" : "border-white/10"}`}>
              <div>
                <span style={{ ...display }} className={`text-xl font-extrabold block ${isLight ? "text-slate-900" : "text-white"}`}>Top Up Client Smart Wallet</span>
                <span className={`text-xs ${isLight ? "text-slate-500" : "text-slate-400"}`}>Pay by UPI, card or net banking</span>
              </div>
              <button aria-label="Close" 
                onClick={() => setShowWalletModal(false)} 
                className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                  isLight ? "bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200" : "bg-white/10 text-slate-300 hover:text-white"
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleTopup} className="space-y-4">
              {/* Dynamic Real-time Balance Overview Card */}
              <div className={`p-3.5 rounded-xl border space-y-2 ${
                isLight ? "bg-amber-50/70 border-amber-200/80 shadow-sm" : "bg-[#111A27] border-amber-500/30 shadow-inner"
              }`}>
                <div className="flex justify-between items-center text-xs">
                  <span className={`flex items-center gap-1.5 font-medium ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                    <Wallet size={13} className={isLight ? "text-amber-600" : "text-amber-400"} /> Current Escrow Balance:
                  </span>
                  <span className={`font-bold font-mono text-sm ${isLight ? "text-amber-700" : "text-amber-400"}`}>
                    ₹{walletBalance.toLocaleString("en-IN")}
                  </span>
                </div>
                <div className={`flex justify-between items-center text-xs pt-1.5 border-t ${isLight ? "border-amber-200/60" : "border-white/10"}`}>
                  <span className={`font-semibold ${isLight ? "text-slate-700" : "text-slate-300"}`}>
                    Projected Balance After Deposit:
                  </span>
                  <span className={`font-bold font-mono text-sm ${isLight ? "text-emerald-700" : "text-emerald-400"}`}>
                    ₹{(walletBalance + (Number(topupAmt) || 0)).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>

              {/* Deposit Amount Input */}
              <div>
                <label className={`text-[11px] font-bold uppercase tracking-wider block mb-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                  1. Enter Deposit Amount (₹)
                </label>
                <div className="relative">
                  <span className={`absolute left-3.5 top-2.5 text-base font-bold ${isLight ? "text-amber-600" : "text-amber-400"}`}>₹</span>
                  <input
                    type="number"
                    aria-label="Deposit amount in rupees"
                    min={100}
                    max={100000}
                    value={topupAmt}
                    onChange={(e) => setTopupAmt(Number(e.target.value))}
                    className={`w-full pl-8 pr-3 py-2.5 font-mono font-bold text-lg rounded-xl outline-none border shadow-inner transition-colors ${
                      isLight 
                        ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                        : "bg-[#111A27] border-white/10 text-white focus:border-amber-500/60"
                    }`}
                  />
                </div>
                {/* Amount Quick Presets */}
                <div className="flex gap-2 mt-2">
                  {[500, 1000, 2000, 5000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setTopupAmt(amt)}
                      className={`text-xs px-3 py-1 rounded-lg border font-semibold transition-all cursor-pointer ${
                        topupAmt === amt
                          ? (isLight ? "bg-amber-100 text-amber-900 border-amber-300 shadow-sm" : "bg-amber-500/20 text-amber-300 border-amber-500/50")
                          : (isLight ? "bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200 hover:text-slate-900" : "bg-white/[0.03] text-slate-400 border-white/10 hover:text-white")
                      }`}
                    >
                      +₹{amt.toLocaleString("en-IN")}
                    </button>
                  ))}
                </div>
              </div>

              {/* Indian UPI Apps Selection Grid: only for the simulated demo top-up. Real payments choose
                  UPI / card / net banking inside Razorpay Checkout, so these controls would do nothing. */}
              {DEMO_TOPUP && (<>
              <div>
                <label className={`text-[11px] font-bold uppercase tracking-wider block mb-1.5 ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                  2. Select UPI Payment App
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {UPI_APPS.map((app) => {
                    const isSelected = selectedUpiApp === app.id;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => setSelectedUpiApp(app.id as any)}
                        className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                          isSelected
                            ? (isLight ? "border-amber-500 bg-amber-50/90 shadow-sm ring-1 ring-amber-500/30" : "border-amber-500/80 bg-amber-500/10 shadow-[0_0_15px_rgba(245,158,11,0.15)]")
                            : (isLight ? "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50" : "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]")
                        }`}
                      >
                        <div
                          className="w-7 h-7 rounded-lg flex items-center justify-center font-black text-[11px] shrink-0 shadow-sm"
                          style={{ background: app.color, color: "#fff" }}
                        >
                          {app.logo.slice(0, 2)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className={`text-xs font-bold truncate ${isLight ? "text-slate-900" : "text-white"}`}>{app.name}</p>
                          <p className={`text-[11px] truncate font-mono ${isLight ? "text-slate-500" : "text-slate-400"}`}>Instant UPI</p>
                        </div>
                        {isSelected && (
                          <div className={`w-2 h-2 rounded-full shrink-0 ${isLight ? "bg-amber-600" : "bg-amber-400 shadow-[0_0_6px_#F59E0B]"}`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom UPI VPA ID Input */}
              <div>
                <label className={`text-[11px] font-semibold block ${isLight ? "text-slate-600" : "text-slate-400"}`}>
                  Or Custom UPI VPA / ID (Optional)
                </label>
                <input
                  type="text"
                  aria-label="UPI ID"
                  value={customUpiId}
                  onChange={(e) => setCustomUpiId(e.target.value)}
                  placeholder="e.g. mobile@ybl / username@upi"
                  className={`w-full mt-1.5 px-3.5 py-2 text-xs rounded-xl outline-none border font-mono transition-colors ${
                    isLight 
                      ? "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-amber-500" 
                      : "bg-[#111A27] border-white/10 text-white placeholder-slate-500"
                  }`}
                />
              </div>
              </>)}

              {/* Payment note: plain facts only (no certification claims). */}
              <div className={`flex items-center justify-between p-3 rounded-xl border text-[11px] ${
                isLight ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-emerald-950/40 border-emerald-500/30 text-emerald-300"
              }`}>
                <span className="flex items-center gap-1.5 font-semibold">
                  <ShieldCheck size={14} className={isLight ? "text-emerald-700 shrink-0" : "text-emerald-400 shrink-0"} /> {DEMO_TOPUP ? "Demo mode: no real money is charged." : "Payment is processed by Razorpay. You choose UPI, card or net banking in the next step."}
                </span>
              </div>

              {/* Submit Payment Button */}
              <Button3D full type="submit" variant="brass" className="py-3 font-bold text-sm">
                <Wallet size={15} /> Pay ₹{topupAmt.toLocaleString("en-IN")}{DEMO_TOPUP ? ` via ${UPI_APPS.find(a => a.id === selectedUpiApp)?.name || "UPI"}` : ""}
              </Button3D>
            </form>
          </div>
        </ModalSurface>
      )}

      <ExpertProfileModal
        expert={selectedExpertForProfile}
        onClose={() => setSelectedExpertForProfile(null)}
        onBook={(e) => handleBookingClick(e)}
        theme={theme}
      />

      {selectedExpertForBooking && (
        <BookingModal
          expert={selectedExpertForBooking}
          onClose={() => setSelectedExpertForBooking(null)}
          onBookSuccess={handleBookingSuccess}
          walletBalance={walletBalance}
          theme={theme}
          clientProfile={clientProfile}
          onSwitchToProjectReview={(expert: any) => {
            setSelectedExpertForBooking(null);
            setSelectedExpertForProjectReview(expert);
          }}
        />
      )}

      {activeUpiGatewayModal && (
        <UPIPaymentGatewayModal
          amount={activeUpiGatewayModal.amount}
          app={activeUpiGatewayModal.app}
          upiId={activeUpiGatewayModal.upiId}
          onClose={() => setActiveUpiGatewayModal(null)}
          onSuccess={() => handleUpiSuccess(activeUpiGatewayModal.amount)}
        />
      )}

      {showReviewModal && (
        <ModalSurface onDismiss={() => setShowReviewModal(false)} aria-label="Rate your session" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl">
          <div 
            className={`w-full max-w-md p-6 rounded-2xl space-y-4 shadow-2xl relative border transition-all ${
              isLight ? "bg-white border-slate-200 text-slate-900 shadow-2xl" : "bg-[#0B111A] border-white/15 text-white"
            }`} 
            style={{ ...body }}
          >
            <div className={`flex justify-between items-center pb-3 border-b ${isLight ? "border-slate-100" : "border-white/10"}`}>
              <div>
                <span style={{ ...display }} className={`text-xl font-bold block ${isLight ? "text-slate-900" : "text-white"}`}>Rate & Review Consultation</span>
                <span className={`text-xs ${isLight ? "text-slate-500" : "text-slate-400"}`}>Submit feedback to Admin Audit Desk for moderation</span>
              </div>
              <button aria-label="Close" 
                onClick={() => setShowReviewModal(false)} 
                className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                  isLight ? "bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200" : "bg-white/10 text-slate-300 hover:text-white"
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmittingClientReview} className="space-y-4">
              <div>
                <label htmlFor="cp-f1" className={`text-[11px] font-bold uppercase tracking-wider block mb-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>1. Select Expert / Senior Pro</label>
                <select id="cp-f1"
                  value={reviewExpertName}
                  onChange={(e) => setReviewExpertName(e.target.value)}
                  className={`w-full px-3.5 py-2 text-xs rounded-xl outline-none border font-bold cursor-pointer transition-colors ${
                    isLight 
                      ? "bg-slate-50 border-slate-200 text-slate-900 focus:bg-white focus:border-amber-500" 
                      : "bg-[#111A27] border-white/10 text-white"
                  }`}
                >
                  {experts && experts.length > 0 ? (
                    experts.map((exp: any) => (
                      <option key={exp.id || exp.name} value={exp.name}>
                        {exp.name} ({exp.field || "Expert Advisor"})
                      </option>
                    ))
                  ) : (
                    <option value="" disabled>No experts available yet</option>
                  )}
                </select>
              </div>

              <div>
                <label className={`text-[11px] font-bold uppercase tracking-wider block mb-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>2. Rating (1 to 5 Stars)</label>
                <div className={`flex items-center gap-2 p-2.5 rounded-xl border ${
                  isLight ? "bg-slate-50 border-slate-200" : "bg-[#111A27] border-white/10"
                }`}>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      type="button"
                      key={star}
                      aria-label={`Rate ${star} star${star === 1 ? "" : "s"}`}
                      aria-pressed={star <= reviewRating}
                      onClick={() => setReviewRating(star)}
                      className="p-1 cursor-pointer transition-transform hover:scale-110"
                    >
                      <Star size={20} fill={star <= reviewRating ? "#F59E0B" : "none"} stroke="#F59E0B" strokeWidth={1.5} className="drop-shadow-[0_0_4px_rgba(245,158,11,0.4)]" />
                    </button>
                  ))}
                  <span className={`text-xs font-bold ml-2 font-mono ${isLight ? "text-amber-700" : "text-amber-400"}`}>{reviewRating} Stars</span>
                </div>
              </div>

              <div>
                <label htmlFor="cp-f2" className={`text-[11px] font-bold uppercase tracking-wider block mb-1 ${isLight ? "text-slate-600" : "text-slate-400"}`}>3. Session Review Feedback</label>
                <textarea id="cp-f2"
                  required
                  rows={4}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Describe your session experience, key takeaways, and recommendations..."
                  className={`w-full p-3 text-xs rounded-xl outline-none border shadow-inner transition-colors ${
                    isLight 
                      ? "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-amber-500" 
                      : "bg-[#111A27] border-white/10 text-white placeholder-slate-500 focus:border-amber-500/60"
                  }`}
                />
              </div>

              <div className={`p-3 rounded-xl border text-[11px] flex items-center gap-2 ${
                isLight ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-amber-950/40 border-amber-500/30 text-amber-300"
              }`}>
                <Check size={14} className={isLight ? "text-amber-700 shrink-0" : "text-amber-400 shrink-0"} />
                <span>Submitted reviews are audited by Admin before appearing on Expert Profile or Landing Page.</span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button3D 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => setShowReviewModal(false)}
                  className={isLight ? "text-slate-600 hover:text-slate-900 hover:bg-slate-100" : ""}
                >
                  Cancel
                </Button3D>
                <Button3D type="submit" variant="brass" size="sm">Submit Review to Admin Desk</Button3D>
              </div>
            </form>
          </div>
        </ModalSurface>
      )}

      {/* Dedicated Project Review Modals (WORKFLOW B) */}
      {selectedExpertForProjectReview && (
        <ProjectReviewRequestModal
          expert={selectedExpertForProjectReview}
          clientProfile={clientProfile}
          isOpen={!!selectedExpertForProjectReview}
          onClose={() => setSelectedExpertForProjectReview(null)}
          onRequestSuccess={(_newRecord: ProjectReviewRecord) => {
            setSelectedExpertForProjectReview(null);
            loadClientProjectReviews();
            setClientActiveView('project_reviews');
          }}
          theme={theme}
          walletBalance={walletBalance}
          onWalletUpdate={(newBal) => {
            setWalletBalance(newBal);
            try {
              localStorage.setItem(walletStorageKey, String(newBal));
              mongoDB.syncKv(walletStorageKey, String(newBal));
            } catch {}
          }}
        />
      )}

      {activeProjectReviewWorkspaceId && (
        <ProjectReviewWorkspace
          projectReviewId={activeProjectReviewWorkspaceId}
          userRole="client"
          currentUserId={clientProfile?.id || clientProfile?.email || ""}
          currentUserName={clientProfile?.name || "Client"}
          currentUserEmail={clientProfile?.email || ""}
          onClose={() => {
            setActiveProjectReviewWorkspaceId(null);
            loadClientProjectReviews();
          }}
          onRefreshList={() => {
            loadClientProjectReviews();
          }}
          theme={theme}
        />
      )}
    </div>
  );
}

export default ClientPage;
