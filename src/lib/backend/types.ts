/**
 * Backend Provider Interfaces
 *
 * These interfaces define the contract between the application and its
 * backend. The default implementation uses Supabase, but any backend
 * (raw Postgres + Express, Firebase, custom API, etc.) can be used by
 * implementing these interfaces.
 *
 * See docs/developer/backend-flexibility.md for architecture details.
 */

import type { Profile, Booking, ClassOccurrence, Membership, ClassPack, PublicScheduleRow, PublicOccurrenceRow, MyStudioRow, MyBookingRow, MyEntitlementRow, MyProfilePatch, MyAdminStudioRow, StudioStorefront, DiscoverClassRow, DiscoverClassesArgs, BookClassAutoResult } from "@/types/database";
import type { StudioSettingsPatch, StudioSettingsRow } from "@/lib/hosted/studioSettings";
import type { StudioCatalog, StaffName, CatalogTable } from "@/lib/hosted/catalog";
import type { FeedbackType } from "@/types/database";
import type { AttributionModel, AttributionSourceRow, AutomationSettingsRow, FirstVisitReturns, MemberAttribution } from "@/types/attribution";

// ---------------------------------------------------------------------------
// Auth Provider
// ---------------------------------------------------------------------------

/** Minimal user identity — what the app needs from any auth system */
import type { CancelFollowup, CancelPerson } from "@/lib/classCancel";

export interface TeachingClass {
  occurrence_id: string;
  offering_name: string;
  studio_name: string;
  studio_timezone: string;
  location_name: string | null;
  room: string | null;
  starts_at: string;
  ends_at: string;
  capacity: number;
  is_cancelled: boolean;
  booked: number;
  checked_in: number;
}

export interface TeachingAttendee {
  booking_id: string;
  student_name: string;
  status: "confirmed" | "checked_in" | "waitlisted";
}

/** Outcome of a Studio app check-in pass scan (check_in_with_pass, migration 00052). */
export type PassScanResult =
  | "checked_in" | "already_checked_in" | "not_confirmed" | "class_cancelled"
  | "outside_window" | "not_found" | "invalid_pass";

export interface PassScan {
  result: PassScanResult;
  booking_id: string | null;
  student_name: string | null;
  offering_name: string | null;
  starts_at: string | null;
  studio_timezone: string | null;
}

export interface UpcomingClass {
  id: string;
  starts_at: string;
  ends_at: string;
  capacity: number;
  is_cancelled: boolean;
  class_name: string;
  /** The studio's IANA time zone, for showing class times as the studio sees them. */
  timezone: string | null;
  booked: number;
  waitlisted: number;
  /** For a cancelled class: refunds and emails still owed, including "your refund went through" (finish with a resume). */
  followup_outstanding: number;
}

export type { CancelFollowup };

export interface ClassCancelPreview {
  occurrence_id: string;
  starts_at: string;
  class_name: string;
  already_cancelled: boolean;
  started: boolean;
  people: CancelPerson[];
}

export interface AuthUser {
  id: string;
  email: string;
}

export interface AuthError {
  message: string;
}

export interface SignUpMetadata {
  first_name: string;
  last_name: string;
  marketing_consent?: boolean;
  /** Slug of the studio page the sign-up started from; scopes marketing_consent to that studio. */
  marketing_consent_studio?: string;
}

export interface AuthProvider {
  /** Sign in with email and password */
  signInWithEmail(email: string, password: string): Promise<{ user: AuthUser | null; error: AuthError | null }>;

  /**
   * Create a new account with email and password.
   * `requiresEmailConfirmation` is true when the backend created the account
   * but withheld a session until the user confirms their email address.
   */
  signUpWithEmail(
    email: string,
    password: string,
    metadata: SignUpMetadata,
    /** Same-origin path to land on after the confirmation link. */
    next?: string
  ): Promise<{ error: AuthError | null; requiresEmailConfirmation?: boolean }>;

  /** Initiate OAuth flow (redirects the browser) */
  /** `consentNonce` rides on the callback URL so a sign-up's marketing choice applies only to that attempt. */
  signInWithOAuth(provider: "google" | "apple", next?: string, consentNonce?: string): Promise<{ error: AuthError | null }>;

  /** Sign out the current user */
  signOut(): Promise<void>;

  /**
   * Email a link that lets the owner of `email` set a password.
   * Used for "forgot password" and for a guest saving their booking details as
   * an account (`claim: true`). Clicking the link proves control of the mailbox,
   * which is what makes claiming a passwordless guest identity safe.
   * `next` is the same-origin path to land on after the password is set.
   */
  resetPassword(
    email: string,
    options?: { next?: string; claim?: boolean }
  ): Promise<{ error: AuthError | null }>;

  /** Set a new password for the signed-in user (after a reset or claim link). */
  updatePassword(password: string): Promise<{ error: AuthError | null }>;

  /** Send a fresh sign-up confirmation email (the first link expired or was used). */
  resendConfirmation(email: string, next?: string): Promise<{ error: AuthError | null }>;

  /** Get the currently authenticated user (from persisted session) */
  getSession(): Promise<{ user: AuthUser | null }>;

  /**
   * Subscribe to auth state changes.
   * The callback fires on login, logout, token refresh, etc.
   * Returns an unsubscribe function.
   */
  onAuthStateChange(callback: (user: AuthUser | null) => void): () => void;
}

// ---------------------------------------------------------------------------
// Data Provider (database operations)
// ---------------------------------------------------------------------------

/** Standard result for single-item queries */
export interface DataResult<T> {
  data: T | null;
  error: { message: string } | null;
}

/** Standard result for mutations */
export interface MutationResult {
  error: { message: string } | null;
}

export interface CreateMessageInput {
  type: FeedbackType;
  studio_id?: string | null;
  class_id?: string | null;
  sender_id?: string | null;
  sender_name?: string | null;
  sender_email?: string | null;
  subject: string;
  body: string;
  honeypot?: string | null;
}

/** Book a class against a covered entitlement (membership or class pack). */
export interface BookClassInput {
  occurrenceId: string;
  sourceType: "membership" | "class_pack";
  sourceId: string;
  /** The booking page's analytics session (PRD-024), credited as the converting visit. */
  sessionId?: string;
}

/**
 * Guest-form submission for the login-free booking path (PRD-020).
 * Posted to the `express-book` Edge Function, which owns every write.
 */
export interface ExpressBookInput {
  slug: string;
  occurrenceId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  marketingConsent?: boolean;
  waiverAccepted?: boolean;
  utm?: { source?: string; medium?: string; campaign?: string };
  /** First-party visitor id and the current analytics session (PRD-024). */
  visitorId?: string;
  sessionId?: string;
}

/** What the `express-book` function answers with. */
export interface ExpressBookResult {
  outcome: "booked" | "waitlisted" | "pending_payment" | "continue_link_sent" | "rejected" | "rate_limited";
  bookingId?: string | null;
  waitlistPosition?: number | null;
  /** Present for `pending_payment`: redirect the visitor here to pay. */
  checkoutUrl?: string | null;
  /** Machine-readable rejection code (ExpressRejectReason). */
  reason?: string;
  /** Visitor-facing message. Always render this rather than `reason`. */
  message?: string;
  /** Per-field validation errors for a 400. */
  fields?: { code: string; message: string }[];
}

/** A member's entitlements for resolving booking coverage. */
export interface MemberEntitlements {
  memberships: Membership[];
  packs: ClassPack[];
}

export interface DataProvider {
  getMyTeachingClasses(): Promise<DataResult<TeachingClass[]>>;
  getTeachingRoster(occurrenceId: string): Promise<DataResult<TeachingAttendee[]>>;
  checkInTeachingBooking(bookingId: string): Promise<DataResult<Booking>>;
  checkInWithPass(pass: string): Promise<DataResult<PassScan>>;
  /** Fetch a user profile by ID */
  getProfile(userId: string): Promise<DataResult<Profile>>;

  /**
   * Mark the signed-in user's guest profile as claimed (PRD-020 claim flow):
   * is_guest = false, claimed_at = now. A no-op for a profile that was never a
   * guest, and harmless where migration 00019 is not applied yet.
   */
  markProfileClaimed(userId: string): Promise<MutationResult>;

  /** Create a new message (contact form, feedback, etc.) */
  createMessage(input: CreateMessageInput): Promise<MutationResult>;

  /**
   * Atomically book a class against a membership or class pack via the
   * book_class() RPC (server-side eligibility check + entitlement decrement).
   * Drop-in/paid bookings use the Stripe checkout flow instead.
   */
  bookClass(input: BookClassInput): Promise<DataResult<Booking>>;
  /** Book with the best available source, or report that payment is needed. */
  bookClassAuto(occurrenceId: string, sessionId?: string): Promise<DataResult<BookClassAutoResult>>;

  /** Book the signed-in user into a zero-price class (book_free_class() RPC, migration 00023). */
  bookFreeClass(occurrenceId: string, sessionId?: string): Promise<DataResult<Booking>>;

  /** Cancel a booking via the cancel_booking() RPC (late-cancel detection + refund/fee). */
  cancelBooking(bookingId: string): Promise<DataResult<Booking>>;
  /** The signed-in user's own bookings, newest class first (get_my_bookings, 00039). */
  getMyBookings(): Promise<DataResult<MyBookingRow[]>>;
  /** The signed-in user's memberships and class packs across studios (get_my_entitlements, 00040). */
  getMyEntitlements(): Promise<DataResult<MyEntitlementRow[]>>;
  /** Update the signed-in user's own profile (RLS: own row only). */
  updateMyProfile(userId: string, patch: MyProfilePatch): Promise<DataResult<Profile>>;

  /** Public upcoming schedule for a discoverable studio (by slug) — used by the embed widget. */
  getPublicSchedule(slug: string, limit?: number): Promise<DataResult<PublicScheduleRow[]>>;

  /** Public storefront (profile + offerings + pricing) for a discoverable studio by slug. Null if not discoverable. */
  getStudioStorefront(slug: string): Promise<DataResult<StudioStorefront>>;

  /** Upcoming classes across all discoverable studios, with optional city/style/date filters. */
  discoverClasses(args?: DiscoverClassesArgs): Promise<DataResult<DiscoverClassRow[]>>;
  /**
   * Public booking-relevant facts for ONE occurrence of a discoverable studio —
   * what the express booking page renders. Returns the row even when the class
   * is cancelled or past, so the page can say why it cannot be booked.
   */
  getPublicOccurrence(slug: string, occurrenceId: string): Promise<DataResult<PublicOccurrenceRow>>;

  /**
   * The signed-in staff member's own studio — slug, branding and flags for
   * owner-facing screens. Null when the caller has no active staff record.
   */
  getMyStudio(): Promise<DataResult<MyStudioRow>>;
  /** A studio the caller is an active owner/admin of (owner-only screens). */
  getMyAdminStudio(): Promise<DataResult<MyAdminStudioRow>>;

  /** Classes, prices, weekly schedule and locations an owner edits (LP-5, 00042). */
  getStudioCatalog(studioId: string): Promise<DataResult<StudioCatalog>>;
  /** Active staff of a studio the caller owns or admins, for the teacher picker. */
  getStudioStaffNames(studioId: string): Promise<DataResult<StaffName[]>>;
  /** The studio's classes in the next `days` days, with booked and waitlist counts (LP-1d). */
  getStudioClassesAhead(studioId: string, days: number): Promise<DataResult<UpcomingClass[]>>;
  /** Who a cancellation would affect, without changing anything (00043). Staff only. */
  previewClassCancellation(occurrenceId: string): Promise<DataResult<ClassCancelPreview>>;
  /** What a cancellation has sent and still owes (class_cancel_followup, 00043). Staff only. */
  getClassCancelFollowup(occurrenceId: string): Promise<DataResult<CancelFollowup>>;
  /** Close the remaining notices after contacting people directly (class_cancel_mark_handled). Staff only. */
  markClassCancelHandled(occurrenceId: string): Promise<MutationResult>;
  /** Insert (no id) or update (id) one catalog row of the caller's studio. RLS: owner/admin only. */
  saveCatalogRow(table: CatalogTable, studioId: string, row: Record<string, unknown> & { id?: string }): Promise<MutationResult>;

  /** The owner-editable studio row for /manage/settings (RLS: staff read, owner/admin write). */
  getStudioSettings(studioId: string): Promise<DataResult<StudioSettingsRow>>;

  /** Update studio columns. Returns the saved row so the form shows what the database holds. */
  updateStudioSettings(
    studioId: string,
    patch: StudioSettingsPatch | { discoverable?: boolean; express_booking_enabled?: boolean; page_live?: boolean },
  ): Promise<DataResult<StudioSettingsRow>>;

  /** Upcoming (non-cancelled, future) class occurrences for a studio, with offering + location joined. */
  getUpcomingClasses(studioId: string): Promise<DataResult<ClassOccurrence[]>>;

  /** A member's memberships + class packs (with their types joined) for entitlement resolution. */
  getMemberEntitlements(profileId: string, studioId: string): Promise<DataResult<MemberEntitlements>>;

  /**
   * Join this browser's anonymous visitor id to the signed-in person
   * (link_my_visitor RPC, migration 00035), so visits before sign-in count
   * toward their journey. Best effort; never rewrites another person's link.
   */
  /** owned: whether the caller owns the id afterwards (false: someone else does; null: not signed in). */
  linkMyVisitor(visitorId: string, via: string): Promise<MutationResult & { owned?: boolean | null }>;

  /**
   * Record the sign-up marketing choice for the studio the person signed up
   * from, once (migration 00035). Email sign-ups carry it in auth metadata;
   * OAuth sign-ups pass the choice kept in the browser across the redirect.
   */
  applyMySignupConsent(pending?: { slug: string; granted: boolean; startedAt: string }): Promise<MutationResult>;

  /** Owner/admin report: sessions, new people, bookings and revenue by channel + source + campaign. */
  getAttributionSources(studioId: string, from: Date, to: Date, model: AttributionModel): Promise<DataResult<AttributionSourceRow[]>>;

  /** How one person found the studio (staff only; null when they are not a member of the caller's studio). */
  getMemberAttribution(studioId: string, profileId: string): Promise<DataResult<MemberAttribution>>;

  getFirstVisitReturns(studioId: string): Promise<DataResult<FirstVisitReturns>>;

  /** The studio's automation switches; null data means no row yet (defaults apply). */
  getAutomationSettings(studioId: string): Promise<DataResult<AutomationSettingsRow>>;

  /** Create or update the studio's automation switches (owner/admin by RLS). */
  saveAutomationSettings(row: AutomationSettingsRow): Promise<MutationResult>;
}

// ---------------------------------------------------------------------------
// API Provider (serverless function calls)
// ---------------------------------------------------------------------------

export interface ApiResult<T = unknown> {
  data: T | null;
  error: { message: string } | null;
}

export interface ApiProvider {
  /**
   * Invoke a backend function by name.
   * In Supabase, this maps to Edge Functions.
   * In a custom backend, this maps to API endpoints.
   */
  invoke<T = unknown>(functionName: string, body: Record<string, unknown>): Promise<ApiResult<T>>;
}

// ---------------------------------------------------------------------------
// Combined backend — all three providers in one object
// ---------------------------------------------------------------------------

export interface Backend {
  auth: AuthProvider;
  data: DataProvider;
  api: ApiProvider;
  /** Whether this backend is fully configured and operational */
  isConfigured(): boolean;
}
