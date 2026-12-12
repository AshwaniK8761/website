import { 
  AppNotification, 
  NotificationChannel, 
  NotificationDeliveryStatus, 
  NotificationEventName, 
  NotificationRule, 
  NotificationTemplate, 
  NotificationLog, 
  ScheduledNotification, 
  UserNotificationPreferences 
} from '../types';
import { notificationService, NOTIFICATION_EVENT_NAME } from './notificationService';
import { getSessionToken } from '../lib/apiAuth';

export const NOTIFICATION_ENGINE_UPDATED = 'app_platform_notification_engine_updated';

const RULES_STORAGE_KEY = 'app_notification_rules';
const TEMPLATES_STORAGE_KEY = 'app_notification_templates';
const LOGS_STORAGE_KEY = 'app_notification_logs';
const SCHEDULED_STORAGE_KEY = 'app_notification_scheduled';
const SETTINGS_STORAGE_KEY = 'app_notification_settings';
const SENT_REMINDERS_KEY = 'app_notification_sent_reminders';

export interface NotificationSettings {
  masterInAppEnabled: boolean;
  masterEmailEnabled: boolean;
  masterPushEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string; // e.g. "22:00"
  quietHoursEnd: string;   // e.g. "07:00"
  retryThreshold: number;  // e.g. 3
  sessionReminders: {
    remind24h: boolean;
    remind1h: boolean;
    remind15m: boolean;
  };
}

const DEFAULT_SETTINGS: NotificationSettings = {
  masterInAppEnabled: true,
  masterEmailEnabled: true,
  masterPushEnabled: true,
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  retryThreshold: 3,
  sessionReminders: {
    remind24h: true,
    remind1h: true,
    remind15m: true,
  },
};

const DEFAULT_RULES: NotificationRule[] = [
  {
    id: 'rule-client-registered',
    eventName: 'client_registered',
    title: 'Client Onboarding Alert',
    description: 'Triggered when a new enterprise or individual client creates an account.',
    recipientTypes: ['client', 'admin'],
    channels: ['in_app', 'email'],
    templateId: 'tmpl-client-welcome',
    enabled: true,
    priority: 'high',
  },
  {
    id: 'rule-expert-registered',
    eventName: 'expert_registered',
    title: 'Expert Application Received',
    description: 'Triggered when a veteran leader or IAS/CXO submits their registration.',
    recipientTypes: ['expert', 'admin'],
    channels: ['in_app', 'email'],
    templateId: 'tmpl-expert-welcome',
    enabled: true,
    priority: 'high',
  },
  {
    id: 'rule-kyc-approved',
    eventName: 'expert_kyc_approved',
    title: 'Expert KYC Credentials Verified',
    description: 'Notifies expert when admin approves their verified identity credentials.',
    recipientTypes: ['expert'],
    channels: ['in_app', 'email', 'push'],
    templateId: 'tmpl-kyc-approved',
    enabled: true,
    priority: 'high',
  },
  {
    id: 'rule-kyc-rejected',
    eventName: 'expert_kyc_rejected',
    title: 'Expert KYC Clarification Required',
    description: 'Notifies expert if documentation requires updates or corrections.',
    recipientTypes: ['expert'],
    channels: ['in_app', 'email'],
    templateId: 'tmpl-kyc-rejected',
    enabled: true,
    priority: 'high',
  },
  {
    id: 'rule-consultant-requested',
    eventName: 'consultant_request_sent',
    title: 'Incoming Consultation Request',
    description: 'Dispatched to expert and admin when a client books an advisory session.',
    recipientTypes: ['expert', 'admin'],
    channels: ['in_app', 'email', 'push'],
    templateId: 'tmpl-consultant-request',
    enabled: true,
    priority: 'urgent',
  },
  {
    id: 'rule-request-accepted',
    eventName: 'request_accepted',
    title: 'Consultation Request Accepted',
    description: 'Dispatched to client and admin when expert accepts the booking.',
    recipientTypes: ['client', 'admin'],
    channels: ['in_app', 'email', 'push'],
    templateId: 'tmpl-request-accepted',
    enabled: true,
    priority: 'urgent',
  },
  {
    id: 'rule-request-declined',
    eventName: 'request_declined',
    title: 'Consultation Request Declined',
    description: 'Dispatched to client and admin when expert is unavailable.',
    recipientTypes: ['client', 'admin'],
    channels: ['in_app', 'email'],
    templateId: 'tmpl-request-declined',
    enabled: true,
    priority: 'high',
  },
  {
    id: 'rule-meet-link-sent',
    eventName: 'meet_link_sent',
    title: 'Google Meet Link Generated & Dispatched',
    description: 'Instant notification when expert adds or dispatches the meeting link.',
    recipientTypes: ['client', 'admin'],
    channels: ['in_app', 'email', 'push'],
    templateId: 'tmpl-meet-link',
    enabled: true,
    priority: 'urgent',
  },
  {
    id: 'rule-session-reminder-24h',
    eventName: 'session_reminder_24h',
    title: '24-Hour Consultation Countdown',
    description: 'Automated notification sent 24 hours prior to scheduled advisory session.',
    recipientTypes: ['client', 'expert'],
    channels: ['in_app', 'email'],
    templateId: 'tmpl-reminder-24h',
    enabled: true,
    priority: 'medium',
  },
  {
    id: 'rule-session-reminder-1h',
    eventName: 'session_reminder_1h',
    title: '1-Hour Advisory Readiness Check',
    description: 'Automated alert sent 1 hour before scheduled consultation session.',
    recipientTypes: ['client', 'expert'],
    channels: ['in_app', 'email', 'push'],
    templateId: 'tmpl-reminder-1h',
    enabled: true,
    priority: 'high',
  },
  {
    id: 'rule-session-reminder-15m',
    eventName: 'session_reminder_15m',
    title: '15-Minute Session Direct Call Prompt',
    description: 'High-priority alert with Google Meet link sent 15 minutes before meeting.',
    recipientTypes: ['client', 'expert'],
    channels: ['in_app', 'push'],
    templateId: 'tmpl-reminder-15m',
    enabled: true,
    priority: 'urgent',
  },
  {
    id: 'rule-session-completed',
    eventName: 'session_completed',
    title: 'Consultation Concluded',
    description: 'Sent when advisory session is marked complete by expert or admin.',
    recipientTypes: ['client', 'expert', 'admin'],
    channels: ['in_app', 'email'],
    templateId: 'tmpl-session-completed',
    enabled: true,
    priority: 'medium',
  },
  {
    id: 'rule-payment-success',
    eventName: 'payment_success',
    title: 'Advisory Retainer / Escrow Secured',
    description: 'Dispatched upon successful client payment verification.',
    recipientTypes: ['client', 'expert', 'admin'],
    channels: ['in_app', 'email'],
    templateId: 'tmpl-payment-success',
    enabled: true,
    priority: 'high',
  },
  {
    id: 'rule-review-submitted',
    eventName: 'review_submitted',
    title: 'Session Review & Testimonial Added',
    description: 'Dispatched when client rates an expert or leaves governance feedback.',
    recipientTypes: ['expert', 'admin'],
    channels: ['in_app'],
    templateId: 'tmpl-review-submitted',
    enabled: true,
    priority: 'medium',
  },
  {
    id: 'rule-platform-broadcast',
    eventName: 'platform_broadcast',
    title: 'Admin Platform Announcement Broadcast',
    description: 'Platform-wide bulletin dispatched directly by Administrator.',
    recipientTypes: ['client', 'expert', 'landing'],
    channels: ['in_app', 'email', 'push'],
    templateId: 'tmpl-broadcast',
    enabled: true,
    priority: 'high',
  },
];

const DEFAULT_TEMPLATES: NotificationTemplate[] = [
  {
    id: 'tmpl-client-welcome',
    name: 'Client Welcome & Onboarding',
    eventName: 'client_registered',
    subject: 'Welcome to Mentaura',
    titleTemplate: 'Welcome to Mentaura, {{client_name}}!',
    bodyTemplate: 'Your corporate advisory account has been provisioned. Browse senior CXOs, retired IAS officers, and defense advisors.',
    variables: ['{{client_name}}'],
    category: 'account',
  },
  {
    id: 'tmpl-expert-welcome',
    name: 'Expert Registration Received',
    eventName: 'expert_registered',
    subject: 'Advisory Dossier Received for Governance Audit',
    titleTemplate: 'Profile Received: {{expert_name}}',
    bodyTemplate: 'Thank you for enrolling in Mentaura. Our admin governance desk will audit your credentials shortly.',
    variables: ['{{expert_name}}'],
    category: 'account',
  },
  {
    id: 'tmpl-kyc-approved',
    name: 'Expert Verification Approval',
    eventName: 'expert_kyc_approved',
    subject: 'Your Expert Dossier & Credentials Have Been Verified',
    titleTemplate: 'Credentials Verified & Approved',
    bodyTemplate: 'Congratulations {{expert_name}}, your identity and advisory dossier are verified. You are now live for client bookings.',
    variables: ['{{expert_name}}'],
    category: 'account',
  },
  {
    id: 'tmpl-kyc-rejected',
    name: 'Expert Verification Clarification',
    eventName: 'expert_kyc_rejected',
    subject: 'Action Required: Documentation Verification Update',
    titleTemplate: 'Verification Clarification Needed',
    bodyTemplate: 'Hello {{expert_name}}, please re-upload your service records or identity proof via your Expert Profile portal.',
    variables: ['{{expert_name}}'],
    category: 'account',
  },
  {
    id: 'tmpl-consultant-request',
    name: 'Incoming Consultation Request',
    eventName: 'consultant_request_sent',
    subject: 'New Consultation Request from {{client_name}}',
    titleTemplate: 'New Advisory Request from {{client_name}}',
    bodyTemplate: '{{client_name}} has requested a session on "{{topic}}" for {{meeting_date}} at {{meeting_time}} (Booking ID: {{booking_id}}). Please review and accept or decline.',
    variables: ['{{client_name}}', '{{topic}}', '{{meeting_date}}', '{{meeting_time}}', '{{booking_id}}'],
    category: 'booking',
  },
  {
    id: 'tmpl-request-accepted',
    name: 'Consultation Request Accepted',
    eventName: 'request_accepted',
    subject: 'Your Consultation Request has been Accepted by {{expert_name}}',
    titleTemplate: 'Request Accepted by {{expert_name}}',
    bodyTemplate: 'Great news! {{expert_name}} has accepted your consultation request for {{meeting_date}} at {{meeting_time}}. The meeting link will be dispatched shortly.',
    variables: ['{{expert_name}}', '{{meeting_date}}', '{{meeting_time}}'],
    category: 'booking',
  },
  {
    id: 'tmpl-request-declined',
    name: 'Consultation Request Declined',
    eventName: 'request_declined',
    subject: 'Update on Your Consultation Request with {{expert_name}}',
    titleTemplate: 'Request Declined by {{expert_name}}',
    bodyTemplate: 'The expert is currently unavailable and has declined your consultation request. Please select an alternate schedule or consult another certified expert.',
    variables: ['{{expert_name}}'],
    category: 'booking',
  },
  {
    id: 'tmpl-meet-link',
    name: 'Google Meet Link Dispatched',
    eventName: 'meet_link_sent',
    subject: 'Meeting Link Confirmed for Your Session with {{expert_name}}',
    titleTemplate: 'Google Meet Link Ready: {{meeting_link}}',
    bodyTemplate: 'The meeting link for your advisory session with {{expert_name}} is confirmed: {{meeting_link}}. Session scheduled for {{meeting_date}} at {{meeting_time}}.',
    variables: ['{{expert_name}}', '{{meeting_link}}', '{{meeting_date}}', '{{meeting_time}}'],
    category: 'session',
  },
  {
    id: 'tmpl-reminder-24h',
    name: 'Session Reminder (24 Hours)',
    eventName: 'session_reminder_24h',
    subject: 'Reminder: Consultation Session Tomorrow at {{meeting_time}}',
    titleTemplate: 'Upcoming Session in 24 Hours',
    bodyTemplate: 'Your advisory consultation on "{{topic}}" is scheduled for tomorrow ({{meeting_date}}) at {{meeting_time}}. Join Link: {{meeting_link}}.',
    variables: ['{{topic}}', '{{meeting_date}}', '{{meeting_time}}', '{{meeting_link}}'],
    category: 'session',
  },
  {
    id: 'tmpl-reminder-1h',
    name: 'Session Reminder (1 Hour)',
    eventName: 'session_reminder_1h',
    subject: 'Reminder: Consultation Starting in 1 Hour',
    titleTemplate: 'Starting in 1 Hour: Consultation on {{topic}}',
    bodyTemplate: 'Your session begins at {{meeting_time}}. Please ensure your microphone and video camera are ready. Link: {{meeting_link}}.',
    variables: ['{{topic}}', '{{meeting_time}}', '{{meeting_link}}'],
    category: 'session',
  },
  {
    id: 'tmpl-reminder-15m',
    name: 'Session Starting Prompt (15 Mins)',
    eventName: 'session_reminder_15m',
    subject: 'Starting in 15 Minutes: Join Google Meet',
    titleTemplate: '15 Mins to Session: Click to Join Meet',
    bodyTemplate: 'Your advisory session is commencing in 15 minutes. Join now via Google Meet: {{meeting_link}}.',
    variables: ['{{meeting_link}}'],
    category: 'session',
  },
  {
    id: 'tmpl-session-completed',
    name: 'Session Concluded & Feedback Request',
    eventName: 'session_completed',
    subject: 'Advisory Consultation Concluded',
    titleTemplate: 'Session Completed: {{topic}}',
    bodyTemplate: 'Your advisory meeting has concluded. Please take a moment to rate your experience and provide feedback for {{expert_name}}.',
    variables: ['{{topic}}', '{{expert_name}}'],
    category: 'session',
  },
  {
    id: 'tmpl-payment-success',
    name: 'Advisory Fee Payment Confirmed',
    eventName: 'payment_success',
    subject: 'Receipt: Advisory Retainer {{amount}} Confirmed',
    titleTemplate: 'Payment Confirmed: {{amount}}',
    bodyTemplate: 'Payment for booking #{{booking_id}} with {{expert_name}} has been verified and deposited into platform escrow.',
    variables: ['{{amount}}', '{{booking_id}}', '{{expert_name}}'],
    category: 'payment',
  },
  {
    id: 'tmpl-review-submitted',
    name: 'New Advisory Review Received',
    eventName: 'review_submitted',
    subject: 'New Client Review Received',
    titleTemplate: 'New Review for {{expert_name}}',
    bodyTemplate: 'Client {{client_name}} has submitted a review for their recent consultation on "{{topic}}".',
    variables: ['{{expert_name}}', '{{client_name}}', '{{topic}}'],
    category: 'system',
  },
  {
    id: 'tmpl-broadcast',
    name: 'Platform Broadcast Template',
    eventName: 'platform_broadcast',
    subject: 'Official Platform Notice: {{topic}}',
    titleTemplate: 'Platform Announcement: {{topic}}',
    bodyTemplate: '{{topic}}',
    variables: ['{{topic}}'],
    category: 'system',
  },
];


// H7: rules, templates and settings are stored in Supabase (kv_settings admin_notification_*),
// scheduled sends in scheduled_notifications, and the delivery log is read from the notifications
// table. This class keeps an in-memory copy for the screens; nothing here is a source of truth.
const LEGACY_KEYS = [RULES_STORAGE_KEY, TEMPLATES_STORAGE_KEY, SETTINGS_STORAGE_KEY, LOGS_STORAGE_KEY, SCHEDULED_STORAGE_KEY, SENT_REMINDERS_KEY];

class NotificationEngine {
  private rules: NotificationRule[] = DEFAULT_RULES;
  private templates: NotificationTemplate[] = DEFAULT_TEMPLATES;
  private settings: NotificationSettings = DEFAULT_SETTINGS;
  private logs: NotificationLog[] = [];
  private scheduled: ScheduledNotification[] = [];
  private configLoad: Promise<boolean> | null = null;
  /** true once the server stores one row per rule (migration 10); then rules are saved one at a time. */
  private rulesPerRow = false;

  constructor() {
    void this.ensureConfig();
  }

  /** Loads the admin's rules/templates/settings once per page (retried after a failed / signed-out try). */
  public ensureConfig(): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    // signed-out visitors use the built-in defaults (the endpoint needs a session: no 401 noise)
    // (B2-11: only the token the API wrapper actually sends counts; an admin_session_token alone made a 401)
    const token = getSessionToken();
    if (!token) return Promise.resolve(false);
    if (!this.configLoad) {
      // The engine is created at import time, before main.tsx installs the fetch wrapper that adds the
      // session header, so the header is set here explicitly (it was a 401 on every page load).
      this.configLoad = fetch('/api/notification-config', { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        this.rulesPerRow = d.rulesPerRow === true;
        if (Array.isArray(d.rules)) {
          // ADM-003: server rules win; built-in defaults the server does not have yet are kept (version 0 = new)
          const byId = new Map((d.rules as NotificationRule[]).map((r) => [r.id, r]));
          const merged = DEFAULT_RULES.map((r) => byId.get(r.id) || { ...r, version: 0 });
          for (const r of d.rules as NotificationRule[]) if (!DEFAULT_RULES.some((x) => x.id === r.id)) merged.push(r);
          this.rules = merged;
        }
        if (Array.isArray(d.templates)) this.templates = d.templates;
        if (d.settings && typeof d.settings === 'object') this.settings = { ...DEFAULT_SETTINGS, ...d.settings };
        this.dispatchUpdate();
        return true;
      }).catch(() => { this.configLoad = null; return false; });
    }
    return this.configLoad;
  }

  /** Admin desk: fresh config, delivery log and scheduled list from the server (+ one-time import). */
  public async loadAdmin(): Promise<void> {
    this.configLoad = null;
    await this.importLegacyLocalData();
    await this.ensureConfig();
    try {
      const [l, sc] = await Promise.all([fetch('/api/admin/notification-logs'), fetch('/api/admin/scheduled-notifications')]);
      if (l.ok) this.logs = (await l.json()).logs || [];
      if (sc.ok) this.scheduled = (await sc.json()).scheduled || [];
    } catch {}
    this.dispatchUpdate();
  }

  /** One time: an admin browser that still holds the old localStorage copy pushes it to Supabase
   *  (only the parts the server does not have yet), keeps a backup key, and stops using it. */
  private async importLegacyLocalData(): Promise<void> {
    try {
      if (typeof localStorage === 'undefined' || (!localStorage.getItem(RULES_STORAGE_KEY) && !localStorage.getItem(SCHEDULED_STORAGE_KEY))) return;
      const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
      const cfg = await fetch('/api/notification-config');
      if (!cfg.ok) return;
      const server = await cfg.json();
      const body: Record<string, unknown> = {};
      if (server.rules == null && Array.isArray(read(RULES_STORAGE_KEY))) body.rules = read(RULES_STORAGE_KEY);
      if (server.templates == null && Array.isArray(read(TEMPLATES_STORAGE_KEY))) body.templates = read(TEMPLATES_STORAGE_KEY);
      if (server.settings == null && read(SETTINGS_STORAGE_KEY)) body.settings = read(SETTINGS_STORAGE_KEY);
      if (Object.keys(body).length) {
        const r = await fetch('/api/admin/notification-config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!r.ok) return; // not an admin / server error: keep the local data and try again next time
      }
      for (const item of ((read(SCHEDULED_STORAGE_KEY) || []) as ScheduledNotification[])) {
        if (item?.status !== 'scheduled' || !(new Date(item.scheduledTime).getTime() > Date.now())) continue;
        await fetch('/api/admin/scheduled-notifications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...item, scheduledTime: new Date(item.scheduledTime).toISOString() }) });
      }
      localStorage.setItem('app_notification_legacy_backup', JSON.stringify(Object.fromEntries(LEGACY_KEYS.map((k) => [k, read(k)]))));
      LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
    } catch {}
  }

  private async saveConfig(part: { rules?: NotificationRule[]; templates?: NotificationTemplate[]; settings?: NotificationSettings }): Promise<boolean> {
    this.dispatchUpdate();
    try {
      const r = await fetch('/api/admin/notification-config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(part) });
      if (r.ok) return true;
      alert(`Could not save notification settings: ${(await r.json().catch(() => ({})))?.error || r.status}`);
    } catch {
      alert('Could not save notification settings. Check your connection and try again.');
    }
    this.configLoad = null; // show what the server really has
    await this.ensureConfig();
    return false;
  }

  // --- Settings ---
  public getSettings(): NotificationSettings {
    return this.settings;
  }

  public updateSettings(partial: Partial<NotificationSettings>): Promise<boolean> {
    this.settings = { ...this.settings, ...partial };
    return this.saveConfig({ settings: this.settings });
  }

  // --- Rules ---
  public getRules(): NotificationRule[] {
    return this.rules;
  }

  public updateRule(ruleId: string, updates: Partial<NotificationRule>): Promise<boolean> {
    const before = this.rules.find(r => r.id === ruleId);
    this.rules = this.rules.map(r => r.id === ruleId ? { ...r, ...updates, version: before?.version } : r);
    return this.saveRule(ruleId);
  }

  public toggleRule(ruleId: string): Promise<boolean> {
    this.rules = this.rules.map(r => r.id === ruleId ? { ...r, enabled: !r.enabled } : r);
    return this.saveRule(ruleId);
  }

  /** ADM-003: saves ONE rule with the version it was edited from. If another admin saved it in
   *  between, the server answers 409 with its copy: that copy is shown and the admin is told. */
  private async saveRule(ruleId: string): Promise<boolean> {
    const rule = this.rules.find(r => r.id === ruleId);
    if (!rule) return false;
    if (!this.rulesPerRow) return this.saveConfig({ rules: this.rules.map(({ version: _v, ...r }) => r as NotificationRule) });
    this.dispatchUpdate();
    const { version, ...body } = rule;
    try {
      const r = await fetch(`/api/admin/notification-rules/${encodeURIComponent(ruleId)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rule: body, expectedVersion: version || 0, position: this.rules.findIndex(x => x.id === ruleId) })
      });
      const d = await r.json().catch(() => ({} as any));
      if (r.ok && d.rule) {
        this.rules = this.rules.map(x => x.id === ruleId ? d.rule : x);
        this.dispatchUpdate();
        return true;
      }
      if (r.status === 409 && d.current) {
        this.rules = this.rules.map(x => x.id === ruleId ? d.current : x);
        this.dispatchUpdate();
        alert(d.error || 'Another admin changed this rule. The latest version has been loaded; please make your change again.');
        return false;
      }
      alert(`Could not save this rule: ${d.error || r.status}`);
    } catch {
      alert('Could not save this rule. Check your connection and try again.');
    }
    this.configLoad = null; // show what the server really has
    await this.ensureConfig();
    return false;
  }

  // --- Templates ---
  public getTemplates(): NotificationTemplate[] {
    return this.templates;
  }

  public updateTemplate(templateId: string, updates: Partial<NotificationTemplate>): void {
    this.templates = this.templates.map(t => t.id === templateId ? { ...t, ...updates } : t);
    void this.saveConfig({ templates: this.templates });
  }

  // --- Logs (server: the notifications table; loadAdmin() refreshes) ---
  public getLogs(): NotificationLog[] {
    return this.logs;
  }

  /** Shows a just-sent item at once; the server log replaces it on the next loadAdmin(). */
  public addLog(log: Omit<NotificationLog, 'id' | 'createdAt'>): NotificationLog {
    const newLog: NotificationLog = { ...log, id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`, createdAt: new Date().toISOString() };
    this.logs = [newLog, ...this.logs.slice(0, 199)];
    this.dispatchUpdate();
    return newLog;
  }

  /** In-app delivery is a database insert, so there is no failed delivery to resend. */
  public retryLog(_logId: string): boolean {
    void this.loadAdmin();
    return false;
  }

  // --- Scheduled Notifications (server: scheduled_notifications, sent by pg_cron) ---
  public getScheduled(): ScheduledNotification[] {
    return this.scheduled;
  }

  public scheduleNotification(notif: Omit<ScheduledNotification, 'id' | 'createdAt' | 'status'>): ScheduledNotification {
    const item: ScheduledNotification = { ...notif, id: `pending-${Date.now()}`, status: 'scheduled', createdAt: new Date().toISOString() };
    this.scheduled = [item, ...this.scheduled];
    this.dispatchUpdate();
    fetch('/api/admin/scheduled-notifications', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // datetime-local has no time zone: send the instant the admin meant, in their own zone
      body: JSON.stringify({ ...notif, scheduledTime: new Date(notif.scheduledTime).toISOString() })
    }).then(async (r) => {
      if (!r.ok) alert(`Could not schedule: ${(await r.json().catch(() => ({})))?.error || r.status}`);
    }).catch(() => alert('Could not schedule. Check your connection and try again.')).finally(() => void this.loadAdmin());
    return item;
  }

  public cancelScheduled(id: string): void {
    fetch(`/api/admin/scheduled-notifications/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
      .then(async (r) => { if (!r.ok) alert(`Could not cancel: ${(await r.json().catch(() => ({})))?.error || r.status}`); })
      .catch(() => alert('Could not cancel. Check your connection and try again.'))
      .finally(() => void this.loadAdmin());
  }

  // --- User Preferences ---
  public getUserPreferences(userId: string): UserNotificationPreferences {
    try {
      const raw = localStorage.getItem(`app_user_prefs_${userId}`);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {
      userId,
      emailNotifications: true,
      pushNotifications: true,
      inAppNotifications: true,
      bookingAlerts: true,
      meetingReminders: true,
      paymentAlerts: true,
      messageAlerts: true,
      marketingAnnouncements: true,
    };
  }

  public saveUserPreferences(prefs: UserNotificationPreferences): void {
    try {
      localStorage.setItem(`app_user_prefs_${prefs.userId}`, JSON.stringify(prefs)); // display cache
    } catch {}
    // stored per user in Supabase (kv_settings notification_prefs_<e-mail>, owner-only)
    if (String(prefs.userId).includes('@')) {
      fetch('/api/kv', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: `notification_prefs_${String(prefs.userId).toLowerCase()}`, value: prefs }) })
        .then((r) => { if (!r.ok) alert('Could not save your notification preferences. Please try again.'); })
        .catch(() => alert('Could not save your notification preferences. Check your connection.'));
    }
  }

  /** The user's saved preferences from Supabase (null when none saved yet or not signed in). */
  public async loadUserPreferences(userId: string): Promise<UserNotificationPreferences | null> {
    if (!String(userId).includes('@') || !getSessionToken()) return null; // signed in only
    try {
      const r = await fetch(`/api/kv?key=${encodeURIComponent(`notification_prefs_${userId.toLowerCase()}`)}`);
      const v = r.ok ? (await r.json())?.value : null;
      if (!v || typeof v !== 'object') return null;
      try { localStorage.setItem(`app_user_prefs_${userId}`, JSON.stringify(v)); } catch {}
      return { ...this.getUserPreferences(userId), ...v, userId };
    } catch { return null; }
  }

  // --- Template Interpolation Helper ---
  public interpolate(template: string, vars: Record<string, any> = {}): string {
    if (!template) return '';
    let result = template;
    for (const [key, val] of Object.entries(vars)) {
      const pattern = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'gi');
      result = result.replace(pattern, String(val || ''));
    }
    return result;
  }

  // --- MAIN TRIGGER EVENT PIPELINE ---
  public async trigger(
    eventName: NotificationEventName, 
    payload: {
      recipientId?: string;
      recipientName?: string;
      recipientType?: 'client' | 'expert' | 'admin' | 'landing' | 'all';
      clientName?: string;
      expertName?: string;
      meetingDate?: string;
      meetingTime?: string;
      meetingLink?: string;
      topic?: string;
      amount?: string;
      bookingId?: string;
      actionLink?: string;
      customTitle?: string;
      customMessage?: string;
      metadata?: Record<string, any>;
    }
  ): Promise<NotificationLog[]> {
    await this.ensureConfig();
    const settings = this.getSettings();
    const rules = this.getRules();
    const templates = this.getTemplates();

    // 1. Locate matching active rule
    const rule = rules.find(r => r.eventName === eventName);
    if (rule && !rule.enabled) {
      console.log(`[NotificationEngine] Rule for event ${eventName} is disabled. Skipping.`);
      return [];
    }

    // 2. Locate template or construct default
    const tmpl = templates.find(t => t.eventName === eventName) || templates.find(t => t.id === rule?.templateId);
    
    // Variables dictionary
    const vars: Record<string, any> = {
      client_name: payload.clientName || 'Client',
      expert_name: payload.expertName || 'Expert',
      meeting_date: payload.meetingDate || 'Upcoming Date',
      meeting_time: payload.meetingTime || 'Scheduled Time',
      meeting_link: payload.meetingLink || 'Virtual Session Room',
      topic: payload.topic || 'Executive Advisory Consultation',
      amount: payload.amount || '₹0',
      booking_id: payload.bookingId || 'BK-1001',
      ...payload.metadata,
    };

    const title = payload.customTitle || (tmpl ? this.interpolate(tmpl.titleTemplate, vars) : `Notification: ${eventName}`);
    const message = payload.customMessage || (tmpl ? this.interpolate(tmpl.bodyTemplate, vars) : 'You have a new update.');

    const channels: NotificationChannel[] = rule?.channels || ['in_app', 'email', 'push'];
    let recipientTypes: ('all' | 'client' | 'expert' | 'admin' | 'landing')[];
    if (payload.recipientId) {
      // Individual custom dispatch: single targeted notification
      recipientTypes = [payload.recipientType && payload.recipientType !== 'all' ? payload.recipientType : 'all'];
    } else if (payload.recipientType) {
      recipientTypes = [payload.recipientType];
    } else {
      recipientTypes = rule?.recipientTypes || ['all'];
    }

    const generatedLogs: NotificationLog[] = [];

    // 3. Dispatch for each target & channel
    for (const rType of recipientTypes) {
      const isIndividual = Boolean(payload.recipientId);
      const targetRecipientId = isIndividual ? payload.recipientId : undefined;
      const targetRecipientName = payload.recipientName || 
        (rType === 'client' ? (payload.clientName || 'All Platform Clients') : 
         rType === 'expert' ? (payload.expertName || 'All Senior Experts') : 
         rType === 'landing' ? 'Public Landing Page' : 
         rType === 'all' ? 'All Platform Users' : 'Admin Governance');

      for (const ch of channels) {
        // Check master switch
        if (ch === 'in_app' && !settings.masterInAppEnabled) continue;
        if (ch === 'email' && !settings.masterEmailEnabled) continue;
        if (ch === 'push' && !settings.masterPushEnabled) continue;

        // Determine mapped notification type for in_app
        let notifCategory: any = 'announcement';
        if (eventName.includes('booking') || eventName.includes('request')) notifCategory = 'booking';
        else if (eventName.includes('meet') || eventName.includes('session')) notifCategory = 'session';
        else if (eventName.includes('kyc') || eventName.includes('verification')) notifCategory = 'verification';
        else if (eventName.includes('review')) notifCategory = 'review';
        else if (eventName.includes('payment')) notifCategory = 'wallet';

        // Deliver via in-app notification center if in_app
        if (ch === 'in_app') {
          notificationService.add({
            target: rType,
            recipientId: targetRecipientId,
            recipientName: targetRecipientName,
            type: notifCategory,
            title,
            message,
            actionLink: payload.actionLink || (rType === 'admin' ? 'owner' : rType === 'landing' ? 'landing' : rType),
            channel: 'in_app',
            channels: channels,
            senderId: 'admin',
            eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            eventName: eventName,
            metadata: payload.metadata
          });
        }

        // Add log entry
        const log = this.addLog({
          eventId: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          eventName,
          recipientId: targetRecipientId || `${rType}-broadcast`,
          recipientName: targetRecipientName,
          recipientType: rType,
          channel: ch,
          title,
          message,
          status: 'delivered',
          deliveredAt: 'Just now',
          metadata: { ...payload.metadata, bookingId: payload.bookingId, meetingLink: payload.meetingLink }
        });

        generatedLogs.push(log);
      }
    }

    return generatedLogs;
  }

  // (Session reminders are sent by the database: run_session_reminders(), migration 20261202_05.
  //  The old in-browser scanner only ran while a tab was open and addressed reminders to names.)

  private dispatchUpdate() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(NOTIFICATION_ENGINE_UPDATED));
      window.dispatchEvent(new CustomEvent(NOTIFICATION_EVENT_NAME, { detail: { action: 'engine_update' } }));
    }
  }
}

export const notificationEngine = new NotificationEngine();
