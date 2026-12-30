import { apiErrorMessage } from "./apiError";
import { nativeApp, blocksNativePayment, authRedirectOrigin, allowsSignUp } from '@/lib/native/platform';
/**
 * Supabase Backend Provider
 *
 * Implements AuthProvider, DataProvider, and ApiProvider using the
 * Supabase JS SDK. This is the default (and recommended) backend.
 *
 * Supabase provides:
 *   - PostgreSQL database with Row-Level Security
 *   - Built-in auth (email, OAuth, magic links, MFA)
 *   - Edge Functions (serverless, Deno runtime)
 *   - Realtime subscriptions
 *
 * All in one SDK with zero custom backend code.
 */

import { captchaOption } from "@/lib/auth/captcha";
import { safeNextPath } from "@/lib/auth/next";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { STUDIO_SETTINGS_COLUMNS, type StudioSettingsRow } from "@/lib/hosted/studioSettings";
import { CATALOG_COLUMNS, type StudioCatalog, type StaffName } from "@/lib/hosted/catalog";
import type {
  AuthProvider,
  AuthUser,
  AuthError,
  SignUpMetadata,
  DataProvider,
  TeachingClass,
  TeachingAttendee,
  PassScan,
  DataResult,
  MutationResult,
  CreateMessageInput,
  BookClassInput,
  MemberEntitlements,
  ApiProvider,
  ApiResult,
  Backend,
  UpcomingClass,
  ClassCancelPreview,
  CancelFollowup,
} from "./types";
import type { Profile, Booking, ClassOccurrence, Membership, ClassPack, PublicScheduleRow, PublicOccurrenceRow, MyStudioRow, MyBookingRow, MyEntitlementRow, MyProfilePatch, MyAdminStudioRow, StudioStorefront, DiscoverClassRow, DiscoverClassesArgs, BookClassAutoResult } from "@/types/database";
import type { AttributionSourceRow, AutomationSettingsRow, FirstVisitReturns, MemberAttribution } from "@/types/attribution";

/** Request header carrying the analytics session into booking RPCs (read by the bookings trigger, migration 00035). */
const SESSION_HEADER = "x-tandava-session";

// ---------------------------------------------------------------------------
// Supabase client singleton
// ---------------------------------------------------------------------------

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

let client: SupabaseClient<Database> | null = null;

function getClient(): SupabaseClient<Database> {
  if (!client) {
    client = createClient<Database>(
      supabaseUrl || "https://placeholder.supabase.co",
      supabaseAnonKey || "placeholder-key",
      {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      }
    );
  }
  return client;
}

function isConfigured(): boolean {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes("placeholder") &&
      !supabaseAnonKey.includes("placeholder")
  );
}

// ---------------------------------------------------------------------------
// Auth Provider
// ---------------------------------------------------------------------------

function mapUser(supabaseUser: { id: string; email?: string } | null): AuthUser | null {
  if (!supabaseUser) return null;
  return { id: supabaseUser.id, email: supabaseUser.email || "" };
}

function mapError(err: unknown): AuthError | null {
  if (!err) return null;
  if (typeof err === "object" && err !== null && "message" in err) {
    return { message: (err as { message: string }).message };
  }
  return { message: String(err) };
}

const supabaseAuth: AuthProvider = {
  async signInWithEmail(email, password) {
    const { data, error } = await getClient().auth.signInWithPassword({ email, password, options: captchaOption() });
    return { user: mapUser(data?.user ?? null), error: mapError(error) };
  },

  async signUpWithEmail(email, password, metadata: SignUpMetadata, next) {
    if (!allowsSignUp(nativeApp)) {
      return { error: { message: "Accounts are created on the web at tandavastudio.com." }, requiresEmailConfirmation: false };
    }
    const path = safeNextPath(next);
    const { data, error } = await getClient().auth.signUp({
      email,
      password,
      options: {
        data: metadata,
        ...captchaOption(),
        // The confirmation link lands on the callback, which forwards to `next`
        // (e.g. the class someone was booking when they registered).
        emailRedirectTo: `${authRedirectOrigin(nativeApp, window.location.origin)}/auth/callback${path === "/" ? "" : `?next=${encodeURIComponent(path)}`}`,
      },
    });
    // A user without a session means Supabase is waiting for email confirmation.
    const requiresEmailConfirmation = Boolean(data?.user && !data?.session);
    return { error: mapError(error), requiresEmailConfirmation };
  },

  async signInWithOAuth(provider, next, consentNonce) {
    const path = safeNextPath(next);
    const params = new URLSearchParams();
    if (path !== "/") params.set("next", path);
    if (consentNonce) params.set("cn", consentNonce);
    const query = params.toString() ? `?${params.toString()}` : "";
    const { error } = await getClient().auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback${query}` },
    });
    return { error: mapError(error) };
  },

  async signOut() {
    const { error } = await getClient().auth.signOut();
    if (error) throw new Error(error.message);
  },

  async resetPassword(email, options) {
    const params = new URLSearchParams();
    if (options?.next) params.set("next", safeNextPath(options.next));
    if (options?.claim) params.set("claim", "1");
    const query = params.toString();
    const { error } = await getClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${authRedirectOrigin(nativeApp, window.location.origin)}/auth/reset-confirm${query ? `?${query}` : ""}`,
      ...captchaOption(),
    });
    return { error: mapError(error) };
  },

  async updatePassword(password) {
    const { error } = await getClient().auth.updateUser({ password });
    return { error: mapError(error) };
  },

  async resendConfirmation(email, next) {
    const path = safeNextPath(next);
    const { error } = await getClient().auth.resend({
      type: "signup",
      email,
      options: {
        emailRedirectTo: `${authRedirectOrigin(nativeApp, window.location.origin)}/auth/callback${path === "/" ? "" : `?next=${encodeURIComponent(path)}`}`,
        ...captchaOption(),
      },
    });
    return { error: mapError(error) };
  },

  async getSession() {
    const { data } = await getClient().auth.getSession();
    return { user: mapUser(data?.session?.user ?? null) };
  },

  onAuthStateChange(callback) {
    const { data: { subscription } } = getClient().auth.onAuthStateChange((_event, session) => {
      callback(mapUser(session?.user ?? null));
    });
    return () => subscription.unsubscribe();
  },
};

// ---------------------------------------------------------------------------
// Data Provider
// ---------------------------------------------------------------------------

const supabaseData: DataProvider = {
  async getMyTeachingClasses(): Promise<DataResult<TeachingClass[]>> {
    const { data, error } = await getClient().rpc("get_my_teaching_classes" as never);
    return { data: data as TeachingClass[] | null, error: error ? { message: error.message } : null };
  },
  async getTeachingRoster(occurrenceId): Promise<DataResult<TeachingAttendee[]>> {
    const { data, error } = await getClient().rpc("get_teaching_roster" as never, { p_occurrence_id: occurrenceId } as never);
    return { data: data as TeachingAttendee[] | null, error: error ? { message: error.message } : null };
  },
  async checkInTeachingBooking(bookingId): Promise<DataResult<Booking>> {
    const { data, error } = await getClient().rpc("check_in_teaching_booking" as never, { p_booking_id: bookingId } as never);
    return { data: data as Booking | null, error: error ? { message: error.message } : null };
  },
  async checkInWithPass(pass): Promise<DataResult<PassScan>> {
    const { data, error } = await getClient().rpc("check_in_with_pass" as never, { p_pass: pass } as never);
    const rows = data as unknown as PassScan[] | null;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (error) return { data: null, error: { message: error.message } };
    return row ? { data: row, error: null } : { data: null, error: { message: "The scan was not confirmed. Try again." } };
  },
  async markProfileClaimed(userId): Promise<MutationResult> {
    // RLS "Users can update own profile" scopes this to the caller. The
    // is_guest filter keeps claimed_at the first-claim time.
    const { error } = await getClient()
      .from("profiles")
      .update({ is_guest: false, claimed_at: new Date().toISOString() })
      .eq("id", userId)
      .eq("is_guest", true);
    return { error: error ? { message: error.message } : null };
  },

  async getProfile(userId): Promise<DataResult<Profile>> {
    const client = getClient();
    // Roles live in studio_staff, not profiles. Resolve the caller's highest
    // studio role server-side so permission gating works in production. The
    // RPC always describes the *session* user, so only stamp it onto their
    // own profile — never onto another user's row.
    const [profileRes, sessionRes, roleRes] = await Promise.all([
      client.from("profiles").select("*").eq("id", userId).single(),
      client.auth.getSession(),
      client.rpc("get_my_effective_role"),
    ]);

    const profile = profileRes.data as Profile | null;
    if (profileRes.error || !profile) {
      return { data: null, error: { message: profileRes.error?.message ?? "Profile not found" } };
    }

    if (roleRes.error) {
      // Older deployments may not have the function yet — default to student.
      console.warn("get_my_effective_role unavailable:", roleRes.error.message);
    }

    const isOwnProfile = sessionRes.data?.session?.user?.id === userId;
    const role = isOwnProfile ? roleRes.data ?? "student" : profile.role;
    return { data: { ...profile, role }, error: null };
  },

  async createMessage(input: CreateMessageInput): Promise<MutationResult> {
    const { error } = await getClient().from("messages").insert({
      type: input.type,
      studio_id: input.studio_id || null,
      class_id: input.class_id || null,
      sender_id: input.sender_id || null,
      sender_name: input.sender_name || null,
      sender_email: input.sender_email || null,
      subject: input.subject,
      body: input.body,
      honeypot: input.honeypot || null,
    });

    return { error: error ? { message: error.message } : null };
  },

  async bookClass(input: BookClassInput): Promise<DataResult<Booking>> {
    const call = getClient().rpc("book_class", {
      p_occurrence_id: input.occurrenceId,
      p_source_type: input.sourceType,
      p_source_id: input.sourceId,
    });
    // The booking trigger reads this header to credit the visit (validated
    // server side against the member's own linked visitors).
    const { data, error } = await (input.sessionId ? call.setHeader(SESSION_HEADER, input.sessionId) : call);

    return {
      data: (data as Booking) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async bookClassAuto(occurrenceId, sessionId): Promise<DataResult<BookClassAutoResult>> {
    const call = getClient().rpc("book_class_auto", { p_occurrence_id: occurrenceId } as never);
    const { data, error } = await (sessionId ? call.setHeader(SESSION_HEADER, sessionId) : call);
    return {
      data: (data as BookClassAutoResult) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async bookFreeClass(occurrenceId, sessionId): Promise<DataResult<Booking>> {
    const call = getClient().rpc("book_free_class", {
      p_occurrence_id: occurrenceId,
    });
    const { data, error } = await (sessionId ? call.setHeader(SESSION_HEADER, sessionId) : call);
    return {
      data: (data as Booking) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async cancelBooking(bookingId): Promise<DataResult<Booking>> {
    const { data, error } = await getClient().rpc("cancel_booking", {
      p_booking_id: bookingId,
    });
    return {
      data: (data as Booking) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async getMyBookings(): Promise<DataResult<MyBookingRow[]>> {
    const { data, error } = await getClient().rpc("get_my_bookings", { p_limit: 100 });
    return {
      data: (data as MyBookingRow[] | null) ?? [],
      error: error ? { message: error.message } : null,
    };
  },

  async getMyEntitlements(): Promise<DataResult<MyEntitlementRow[]>> {
    const { data, error } = await getClient().rpc("get_my_entitlements");
    return {
      data: (data as MyEntitlementRow[] | null) ?? [],
      error: error ? { message: error.message } : null,
    };
  },

  async updateMyProfile(userId: string, patch: MyProfilePatch): Promise<DataResult<Profile>> {
    const { data, error } = await getClient()
      .from("profiles")
      .update(patch)
      .eq("id", userId)
      .select("*")
      .single();
    return {
      data: (data as Profile | null) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async getPublicSchedule(slug, limit = 12): Promise<DataResult<PublicScheduleRow[]>> {
    const { data, error } = await getClient().rpc("get_public_schedule", {
      p_slug: slug,
      p_limit: limit,
    });
    return {
      data: (data as PublicScheduleRow[]) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async getStudioStorefront(slug): Promise<DataResult<StudioStorefront>> {
    // The hand-written Database type doesn't satisfy supabase-js's rpc generic,
    // so args resolve to `never` (same as the other rpc calls here); assert.
    const { data, error } = await getClient().rpc("get_studio_storefront", { p_slug: slug } as never);
    return {
      data: (data as StudioStorefront) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async discoverClasses(args = {}): Promise<DataResult<DiscoverClassRow[]>> {
    const { data, error } = await getClient().rpc("discover_classes", args as never);
    return {
      data: (data as DiscoverClassRow[]) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async getPublicOccurrence(slug, occurrenceId): Promise<DataResult<PublicOccurrenceRow>> {
    // The hand-written Database type doesn't satisfy supabase-js's rpc generic,
    // so args resolve to `never` (same as the other rpc calls here); assert.
    const { data, error } = await getClient().rpc("get_public_occurrence", {
      p_slug: slug,
      p_occurrence_id: occurrenceId,
    } as never);
    const rows = (data as PublicOccurrenceRow[] | null) ?? [];
    return {
      data: rows[0] ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async linkMyVisitor(visitorId, via): Promise<MutationResult & { owned?: boolean | null }> {
    const { data, error } = await getClient().rpc("link_my_visitor", {
      p_visitor_id: visitorId,
      p_via: via,
    } as never);
    return { error: error ? { message: error.message } : null, owned: error ? undefined : ((data as boolean | null) ?? null) };
  },

  async applyMySignupConsent(pending): Promise<MutationResult> {
    const { error } = await getClient().rpc("apply_my_signup_consent", {
      p_studio_slug: pending?.slug ?? null,
      p_granted: pending?.granted ?? null,
      p_started_at: pending?.startedAt ?? null,
    } as never);
    return { error: error ? { message: error.message } : null };
  },

  async getAttributionSources(studioId, from, to, model): Promise<DataResult<AttributionSourceRow[]>> {
    const { data, error } = await getClient().rpc("get_attribution_sources", {
      p_studio_id: studioId,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_model: model,
    } as never);
    const rows = ((data as AttributionSourceRow[] | null) ?? []).map((r) => ({
      ...r,
      // bigint columns arrive as numbers or numeric strings depending on size.
      sessions: Number(r.sessions),
      new_people: Number(r.new_people),
      bookings: Number(r.bookings),
      purchases: Number(r.purchases),
      revenue_cents: Number(r.revenue_cents),
    }));
    return { data: rows, error: error ? { message: error.message } : null };
  },

  async getMemberAttribution(studioId, profileId): Promise<DataResult<MemberAttribution>> {
    const { data, error } = await getClient().rpc("get_member_attribution", {
      p_studio_id: studioId,
      p_profile_id: profileId,
    } as never);
    const rows = (data as MemberAttribution[] | null) ?? [];
    return { data: rows[0] ?? null, error: error ? { message: error.message } : null };
  },

  async getFirstVisitReturns(studioId): Promise<DataResult<FirstVisitReturns>> {
    const { data, error } = await getClient().rpc("get_first_visit_returns" as never, {
      p_studio_id: studioId,
    } as never);
    const rows = data as FirstVisitReturns[] | null;
    return { data: rows?.length === 1 ? rows[0] : null, error: error ? { message: error.message } : null };
  },

  async getAutomationSettings(studioId): Promise<DataResult<AutomationSettingsRow>> {
    const { data, error } = await getClient()
      .from("automation_settings" as never)
      .select("studio_id, guest_to_member_enabled, first_visit_enabled, lapsed_enabled, lapsed_days_override, intro_offer_url")
      .eq("studio_id", studioId)
      .maybeSingle();
    return {
      data: (data as AutomationSettingsRow | null) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async saveAutomationSettings(row): Promise<MutationResult> {
    const { error } = await getClient()
      .from("automation_settings" as never)
      .upsert({ ...row, updated_at: new Date().toISOString() } as never, { onConflict: "studio_id" });
    return { error: error ? { message: error.message } : null };
  },

  async getMyAdminStudio(): Promise<DataResult<MyAdminStudioRow>> {
    const { data, error } = await getClient().rpc("get_my_admin_studio" as never);
    const rows = (data as MyAdminStudioRow[] | null) ?? [];
    return { data: rows[0] ?? null, error: error ? { message: error.message } : null };
  },

  async getStudioCatalog(studioId): Promise<DataResult<StudioCatalog>> {
    const db = getClient();
    const q = (table: keyof typeof CATALOG_COLUMNS) =>
      db.from(table as never).select(CATALOG_COLUMNS[table]).eq("studio_id", studioId).order("created_at");
    const [offerings, packs, memberships, rules, locations] = await Promise.all([
      q("offerings"), q("class_pack_types"), q("membership_types"), q("schedule_rules"), q("locations"),
    ]);
    const failed = [offerings, packs, memberships, rules, locations].find((r) => r.error);
    if (failed?.error) return { data: null, error: { message: failed.error.message } };
    return {
      data: {
        offerings: (offerings.data ?? []) as unknown as StudioCatalog["offerings"],
        packs: (packs.data ?? []) as unknown as StudioCatalog["packs"],
        memberships: (memberships.data ?? []) as unknown as StudioCatalog["memberships"],
        rules: (rules.data ?? []) as unknown as StudioCatalog["rules"],
        locations: (locations.data ?? []) as unknown as StudioCatalog["locations"],
      },
      error: null,
    };
  },

  async getStudioClassesAhead(studioId, days): Promise<DataResult<UpcomingClass[]>> {
    const now = new Date();
    const until = new Date(now.getTime() + days * 86_400_000);
    const db = getClient();
    const columns = "id, starts_at, ends_at, capacity, is_cancelled, offering:offerings(name), studio:studios(timezone), bookings(status), refund_requests(status), class_cancel_notices(status, refund_told)";
    type Row = {
      id: string; starts_at: string; ends_at: string; capacity: number; is_cancelled: boolean | null;
      offering: { name: string } | null; studio: { timezone: string | null } | null; bookings: { status: string }[] | null;
      refund_requests: { status: string }[] | null;
      class_cancel_notices: { status: string; refund_told: string | null }[] | null;
    };
    // Cancelled classes whose time has passed but which still owe a refund or an
    // email stay on the list, so the owner can always finish them.
    const [ahead, owedRefunds, owedNotices] = await Promise.all([
      db.from("class_occurrences").select(columns)
        .eq("studio_id", studioId).gte("starts_at", now.toISOString()).lt("starts_at", until.toISOString())
        .order("starts_at"),
      db.from("refund_requests").select("occurrence_id").eq("studio_id", studioId).neq("status", "sent"),
      db.from("class_cancel_notices").select("occurrence_id").eq("studio_id", studioId)
        .or("status.in.(pending,sending,failed,unknown,no_email),and(status.in.(sent,handled),refund_told.eq.failed)"),
    ]);
    const error = ahead.error ?? owedRefunds.error ?? owedNotices.error;
    if (error) return { data: null, error: { message: error.message } };
    const aheadRows = (ahead.data ?? []) as unknown as Row[];
    const seen = new Set(aheadRows.map((r) => r.id));
    const owedIds = [...new Set([...(owedRefunds.data ?? []), ...(owedNotices.data ?? [])]
      .map((r) => (r as { occurrence_id: string | null }).occurrence_id)
      .filter((id): id is string => Boolean(id) && !seen.has(id as string)))];
    let pastRows: Row[] = [];
    if (owedIds.length) {
      const past = await db.from("class_occurrences").select(columns).in("id", owedIds).order("starts_at");
      if (past.error) return { data: null, error: { message: past.error.message } };
      pastRows = (past.data ?? []) as unknown as Row[];
    }
    return {
      data: [...pastRows, ...aheadRows].map((r) => ({
        id: r.id,
        starts_at: r.starts_at,
        ends_at: r.ends_at,
        capacity: r.capacity,
        is_cancelled: Boolean(r.is_cancelled),
        class_name: r.offering?.name ?? "Class",
        timezone: r.studio?.timezone ?? null,
        booked: (r.bookings ?? []).filter((b) => b.status === "confirmed" || b.status === "checked_in").length,
        waitlisted: (r.bookings ?? []).filter((b) => b.status === "waitlisted").length,
        followup_outstanding:
          (r.refund_requests ?? []).filter((x) => x.status !== "sent").length
          + (r.class_cancel_notices ?? []).filter((x) =>
            ["pending", "sending", "failed", "unknown", "no_email"].includes(x.status) || (["sent", "handled"].includes(x.status) && x.refund_told === "failed")).length,
      })),
      error: null,
    };
  },

  async previewClassCancellation(occurrenceId): Promise<DataResult<ClassCancelPreview>> {
    const { data, error } = await getClient().rpc("preview_class_cancellation" as never, { p_occurrence_id: occurrenceId } as never);
    return { data: (data as ClassCancelPreview | null) ?? null, error: error ? { message: error.message } : null };
  },

  async getClassCancelFollowup(occurrenceId): Promise<DataResult<CancelFollowup>> {
    const { data, error } = await getClient().rpc("class_cancel_followup" as never, { p_occurrence_id: occurrenceId } as never);
    return { data: (data as CancelFollowup | null) ?? null, error: error ? { message: error.message } : null };
  },

  async markClassCancelHandled(occurrenceId): Promise<MutationResult> {
    const { error } = await getClient().rpc("class_cancel_mark_handled" as never, { p_occurrence_id: occurrenceId } as never);
    return { error: error ? { message: error.message } : null };
  },

  async getStudioStaffNames(studioId): Promise<DataResult<StaffName[]>> {
    const { data, error } = await getClient().rpc("get_studio_staff_names" as never, { p_studio_id: studioId } as never);
    return { data: (data as StaffName[] | null) ?? [], error: error ? { message: error.message } : null };
  },

  async saveCatalogRow(table, studioId, row): Promise<MutationResult> {
    const { id, ...fields } = row;
    const db = getClient();
    if (id) {
      // .select() so a row RLS hid (0 rows updated) is reported, not silently ignored.
      const { data, error } = await db.from(table as never).update(fields as never).eq("id", id).eq("studio_id", studioId).select("id");
      if (error) return { error: { message: error.message } };
      return { error: (data as unknown[] | null)?.length ? null : { message: "Not saved: you may not have permission to edit this studio." } };
    }
    const { error } = await db.from(table as never).insert({ ...fields, studio_id: studioId } as never);
    return { error: error ? { message: error.message } : null };
  },

  async getStudioSettings(studioId): Promise<DataResult<StudioSettingsRow>> {
    const { data, error } = await getClient()
      .from("studios")
      .select(STUDIO_SETTINGS_COLUMNS)
      .eq("id", studioId)
      .single();
    return { data: (data as unknown as StudioSettingsRow) ?? null, error: error ? { message: error.message } : null };
  },

  async updateStudioSettings(studioId, patch): Promise<DataResult<StudioSettingsRow>> {
    const { data, error } = await getClient()
      .from("studios")
      .update(patch as never)
      .eq("id", studioId)
      .select(STUDIO_SETTINGS_COLUMNS)
      .single();
    return { data: (data as unknown as StudioSettingsRow) ?? null, error: error ? { message: error.message } : null };
  },

  async getMyStudio(): Promise<DataResult<MyStudioRow>> {
    const { data, error } = await getClient().rpc("get_my_studio");
    const rows = (data as MyStudioRow[] | null) ?? [];
    return {
      data: rows[0] ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async getUpcomingClasses(studioId): Promise<DataResult<ClassOccurrence[]>> {
    const { data, error } = await getClient()
      .from("class_occurrences")
      .select("*, offering:offerings(*), location:locations(*)")
      .eq("studio_id", studioId)
      .eq("is_cancelled", false)
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true });

    return {
      data: (data as ClassOccurrence[]) ?? null,
      error: error ? { message: error.message } : null,
    };
  },

  async getMemberEntitlements(profileId, studioId): Promise<DataResult<MemberEntitlements>> {
    const client = getClient();
    const [membershipsRes, packsRes] = await Promise.all([
      client
        .from("memberships")
        .select("*, membership_type:membership_types(*)")
        .eq("profile_id", profileId)
        .eq("studio_id", studioId),
      client
        .from("class_packs")
        .select("*, class_pack_type:class_pack_types(*)")
        .eq("profile_id", profileId)
        .eq("studio_id", studioId),
    ]);

    const error = membershipsRes.error || packsRes.error;
    if (error) return { data: null, error: { message: error.message } };

    return {
      data: {
        memberships: (membershipsRes.data as Membership[]) ?? [],
        packs: (packsRes.data as ClassPack[]) ?? [],
      },
      error: null,
    };
  },
};

// ---------------------------------------------------------------------------
// API Provider (Edge Functions)
// ---------------------------------------------------------------------------

const supabaseApi: ApiProvider = {
  async invoke<T = unknown>(functionName: string, body: Record<string, unknown>): Promise<ApiResult<T>> {
    // Native purchase routing cannot be disabled by a request body.
    if (blocksNativePayment(nativeApp, functionName)) {
      return { data: null, error: { message: 'Purchases are not available in this app yet. Sign in to book with existing credits or choose a free class.' } };
    }
    const endpoint = nativeApp && functionName === 'stripe-checkout' ? 'native-checkout'
      : nativeApp && functionName === 'stripe-portal' ? 'native-portal' : functionName;
    const requestBody = nativeApp && ['native-checkout', 'native-portal'].includes(endpoint) ? { ...body, nativeApp } : body;
    const { data, error } = await getClient().functions.invoke(endpoint, { body: requestBody });

    return {
      data: data as T | null,
      error: error ? { message: await apiErrorMessage(error) } : null,
    };
  },
};

// ---------------------------------------------------------------------------
// Combined backend export
// ---------------------------------------------------------------------------

export const supabaseBackend: Backend = {
  auth: supabaseAuth,
  data: supabaseData,
  api: supabaseApi,
  isConfigured,
};
