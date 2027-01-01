import { StudioFeatureBoundary } from "@/components/manage/StudioFeatureBoundary";
import { NativeCheckout } from "./components/native/NativeCheckout";
import { CheckoutReturn, CheckoutStatus } from "./pages/CheckoutReturn";
import { NativeStatus } from './components/native/NativeStatus';
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { offersSignUp } from "@/lib/native/platform";
import { HelmetProvider } from "react-helmet-async";
import { StudioAppSmartBanner } from "@/components/marketing/StudioAppSmartBanner";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { DemoProvider } from "@/contexts/DemoContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { LocaleProvider } from "@/contexts/LocaleContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AuthCallback } from "@/components/auth/AuthCallback";
import { SEOHead } from "@/components/seo/SEOHead";
// DemoPanel removed — role selection now happens on landing page + DemoRoleBar
import { DemoRoleBar } from "@/components/DemoRoleBar";
import { Component, lazy, Suspense, type ComponentType, type ErrorInfo, type ReactNode } from "react";

// ---------------------------------------------------------------------------
// Error Boundary — shows the crash instead of a black screen
// ---------------------------------------------------------------------------
class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Tandava] Render crash:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#FFF8EE", color: "#0E0A12", fontFamily: "'Bricolage Grotesque', system-ui, sans-serif", padding: "2rem" }}>
          <div style={{ maxWidth: "32rem", textAlign: "center" }}>
            <h1 style={{ fontWeight: 800, letterSpacing: "-0.04em", fontSize: "2rem", marginBottom: "1rem" }}>Something went wrong</h1>
            <p style={{ opacity: 0.7, marginBottom: "1.5rem" }}>Tandava encountered an error during startup.</p>
            <pre style={{ textAlign: "left", background: "#FFFFFF", border: "1px solid rgba(14, 10, 18, 0.1)", padding: "1rem", borderRadius: "0.5rem", fontSize: "0.75rem", overflow: "auto", maxHeight: "12rem", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {this.state.error.message}
              {"\n\n"}
              {this.state.error.stack}
            </pre>
            <button onClick={() => window.location.reload()} style={{ marginTop: "1.5rem", padding: "0.5rem 1.5rem", background: "#0E0A12", color: "#FFF8EE", border: "none", borderRadius: "9999px", cursor: "pointer", fontWeight: 600 }}>
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Pages that still render demo data rather than real studios (copy audit C-2).
 * Crawlable but noindex: a robots.txt Disallow would stop crawlers from ever
 * seeing the noindex, and linked URLs can be indexed anyway.
 */
function DemoDataPage({ children }: { children: ReactNode }) {
  const { isDemoMode } = useAuth();
  if (!isDemoMode) return <Navigate to="/discover" replace />;
  return (
    <>
      <SEOHead noindex />
      {children}
    </>
  );
}

/**
 * lazy() that survives a deploy. Each build renames its chunks, so a tab opened
 * before a deploy asks for chunk files that no longer exist and the page
 * crashes with "Failed to fetch dynamically imported module". Reload once to
 * pick up the new build; the session flag stops a reload loop if the chunk is
 * genuinely broken.
 */
const CHUNK_RELOAD_KEY = "tandava.chunkReloadAt";
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- matches React.lazy's own constraint
function lazyWithReload<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const mod = await load();
      try {
        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        /* storage blocked */
      }
      return mod;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isChunkError = /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(message);
      let last = 0;
      try {
        last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
      } catch {
        /* storage blocked */
      }
      if (isChunkError && Date.now() - last > 60_000) {
        // Reload only when the guard can be recorded. With storage blocked the
        // flag would never persist and a genuinely broken chunk would reload
        // forever; let the error boundary show its Reload button instead.
        let recorded = false;
        try {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
          recorded = sessionStorage.getItem(CHUNK_RELOAD_KEY) !== null;
        } catch {
          /* storage blocked */
        }
        if (recorded) {
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      }
      throw err;
    }
  });
}

const Home = lazyWithReload(() => import("./pages/Home"));
const StudioStorefront = lazyWithReload(() => import("./pages/StudioStorefront"));
const ExpressBooking = lazyWithReload(() => import("./pages/ExpressBooking"));
const SaveDetails = lazyWithReload(() => import("./pages/SaveDetails"));
const Unsubscribe = lazyWithReload(() => import("./pages/Unsubscribe"));
const EmailUpdatesConfirm = lazyWithReload(() => import("./pages/EmailUpdatesConfirm"));
const Index = lazyWithReload(() => import("./pages/Index"));
const Schedule = lazyWithReload(() => import("./pages/Schedule"));
const MySchedule = lazyWithReload(() => import("./pages/MySchedule"));
const Community = lazyWithReload(() => import("./pages/Community"));
const Account = lazyWithReload(() => import("./pages/Account"));
const Studios = lazyWithReload(() => import("./pages/Studios"));
const StudioDetail = lazyWithReload(() => import("./pages/StudioDetail"));
const Instructors = lazyWithReload(() => import("./pages/Instructors"));
const InstructorDetail = lazyWithReload(() => import("./pages/InstructorDetail"));
const OnDemand = lazyWithReload(() => import("./pages/OnDemand"));
const Login = lazyWithReload(() => import("./pages/auth/Login"));
/** Tandava Studio is sign-in only; any sign-up link lands on sign-in with its query kept. */
function SignInOnly() {
  const { search } = useLocation();
  return <Navigate to={`/auth/login${search}`} replace />;
}
const Register = lazyWithReload(() => import("./pages/auth/Register"));
const ResetConfirm = lazyWithReload(() => import("./pages/auth/ResetConfirm"));
const NotFound = lazyWithReload(() => import("./pages/NotFound"));
const Demo = lazyWithReload(() => import("./pages/Demo"));
const OpenSource = lazyWithReload(() => import("./pages/OpenSource"));
const TermsPage = lazyWithReload(() => import("./pages/legal/LegalPage").then((m) => ({ default: m.TermsPage })));
const PrivacyPage = lazyWithReload(() => import("./pages/legal/LegalPage").then((m) => ({ default: m.PrivacyPage })));
const RefundsPage = lazyWithReload(() => import("./pages/legal/LegalPage").then((m) => ({ default: m.RefundsPage })));
const SupportPage = lazyWithReload(() => import("./pages/legal/SupportPage"));
const ResetPassword = lazyWithReload(() => import("./pages/auth/ResetPassword"));
const ForStudios = lazyWithReload(() => import("./pages/ForStudios"));
const LandingPage = lazyWithReload(() => import("./pages/marketing/LandingPage"));
const StudioCalculator = lazyWithReload(() => import("./pages/tools/StudioCalculator"));
const Blog = lazyWithReload(() => import("./pages/Blog"));
const BlogCategory = lazyWithReload(() => import("./pages/blog/BlogCategory"));
const BlogPost = lazyWithReload(() => import("./pages/blog/BlogPost"));

const ManageDashboard = lazyWithReload(() => import("./pages/manage/Dashboard"));
const ScheduleManage = lazyWithReload(() => import("./pages/manage/ScheduleManage"));
const StudentsManage = lazyWithReload(() => import("./pages/manage/Students"));
const TeachersManage = lazyWithReload(() => import("./pages/manage/Teachers"));
const OfferingsManage = lazyWithReload(() => import("./pages/manage/Offerings"));
const FinancialsManage = lazyWithReload(() => import("./pages/manage/Financials"));
const ReportsManage = lazyWithReload(() => import("./pages/manage/Reports"));
const ImportManage = lazyWithReload(() => import("./pages/manage/Import"));
const SettingsManage = lazyWithReload(() => import("./pages/manage/Settings"));
const OnboardingManage = lazyWithReload(() => import("./pages/manage/Onboarding"));
const MemberDetailManage = lazyWithReload(() => import("./pages/manage/MemberDetail"));
const PromoCodesManage = lazyWithReload(() => import("./pages/manage/PromoCodes"));
const EventsManage = lazyWithReload(() => import("./pages/manage/Events"));
const LandingPagesManage = lazyWithReload(() => import("./pages/manage/LandingPages"));
const AnalyticsHubManage = lazyWithReload(() => import("./pages/manage/AnalyticsHub"));
const MemberAnalyticsManage = lazyWithReload(() => import("./pages/manage/MemberAnalytics"));
const SalesAnalyticsManage = lazyWithReload(() => import("./pages/manage/SalesAnalytics"));
const FinancialAnalyticsManage = lazyWithReload(() => import("./pages/manage/FinancialAnalytics"));
const SiteAnalyticsManage = lazyWithReload(() => import("./pages/manage/SiteAnalytics"));
const AttributionSourcesManage = lazyWithReload(() => import("./pages/manage/AttributionSources"));
const AutomationsManage = lazyWithReload(() => import("./pages/manage/Automations"));
const DataConnectorsManage = lazyWithReload(() => import("./pages/manage/DataConnectors"));
const ProductsManage = lazyWithReload(() => import("./pages/manage/Products"));
const InventoryManage = lazyWithReload(() => import("./pages/manage/Inventory"));
const PurchaseOrdersManage = lazyWithReload(() => import("./pages/manage/PurchaseOrders"));
const NotificationSettingsManage = lazyWithReload(() => import("./pages/manage/NotificationSettings"));
const SmsInboxManage = lazyWithReload(() => import("./pages/manage/SmsInbox"));
const UtmBuilderManage = lazyWithReload(() => import("./pages/manage/UtmBuilder"));
const CampaignsManage = lazyWithReload(() => import("./pages/manage/Campaigns"));
const TasksManage = lazyWithReload(() => import("./pages/manage/Tasks"));
const OnDemandManage = lazyWithReload(() => import("./pages/manage/OnDemand"));
const FeatureSettingsManage = lazyWithReload(() => import("./pages/manage/FeatureSettings"));
const AuditLogsManage = lazyWithReload(() => import("./pages/manage/AuditLogs"));
const DataDictionaryManage = lazyWithReload(() => import("./pages/manage/DataDictionary"));
const DefinitionsManage = lazyWithReload(() => import("./pages/manage/Definitions"));
const EmbedSettingsManage = lazyWithReload(() => import("./pages/manage/EmbedSettings"));
const ShareLinksManage = lazyWithReload(() => import("./pages/manage/ShareLinks"));

const NotificationPreferences = lazyWithReload(() => import("./pages/account/NotificationPreferences"));

const TeachDashboard = lazyWithReload(() => import("./pages/teach/Dashboard"));
const TeachSchedule = lazyWithReload(() => import("./pages/teach/Schedule"));
const ScanCheckin = lazyWithReload(() => import("./pages/studio/ScanCheckin"));
const TeachSubs = lazyWithReload(() => import("./pages/teach/Subs"));
const TeachEarnings = lazyWithReload(() => import("./pages/teach/Earnings"));
const TeachAvailability = lazyWithReload(() => import("./pages/teach/Availability"));
const TeachProfile = lazyWithReload(() => import("./pages/teach/Profile"));

const StaffCheckin = lazyWithReload(() => import("./pages/staff/StaffCheckin"));
const StaffWaitlist = lazyWithReload(() => import("./pages/staff/StaffWaitlist"));

const Kiosk = lazyWithReload(() => import("./pages/Kiosk"));

const Discover = lazyWithReload(() => import("./pages/Discover"));
const StudioDirectory = lazyWithReload(() => import("./pages/directory/StudioDirectory"));
const StudioDirectoryDetail = lazyWithReload(() => import("./pages/directory/StudioDirectoryDetail"));
const StudioDirectoryAbout = lazyWithReload(() => import("./pages/directory/DirectoryAbout"));
const EmbedSchedule = lazyWithReload(() => import("./pages/embed/EmbedSchedule"));
const EmbedEvent = lazyWithReload(() => import("./pages/embed/EmbedEvent"));

const AdminDashboard = lazyWithReload(() => import("./pages/admin/AdminDashboard"));
const AdminStudios = lazyWithReload(() => import("./pages/admin/AdminStudios"));
const AdminUsers = lazyWithReload(() => import("./pages/admin/AdminUsers"));
const AdminBilling = lazyWithReload(() => import("./pages/admin/AdminBilling"));
const AdminFeedback = lazyWithReload(() => import("./pages/admin/AdminFeedback"));
const AdminSettings = lazyWithReload(() => import("./pages/admin/AdminSettings"));

const queryClient = new QueryClient();

const RouteLoadingFallback = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
  </div>
);

const App = () => (
  <AppErrorBoundary>
  <HelmetProvider>
    <QueryClientProvider client={queryClient}>
      <LocaleProvider>
      <DemoProvider>
        <ThemeProvider>
          <AuthProvider>
            <TooltipProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter>
                <NativeStatus />
                <StudioAppSmartBanner />
                <NativeCheckout />
                <DemoRoleBar />
                <Suspense fallback={<RouteLoadingFallback />}>
                <Routes>
                  {/* ---- Root: resolves to the demo landing in demo mode, or the
                       real platform landing / user's workspace in production
                       (see pages/Home.tsx). The demo role picker stays at /demo. ---- */}
                  <Route path="/" element={<Home />} />
                  <Route path="/demo" element={<Demo />} />
                  <Route path="/open-source" element={<OpenSource />} />
                  <Route path="/terms" element={<TermsPage />} />
                  <Route path="/checkout/return" element={<CheckoutReturn />} />
                  <Route path="/checkout/status" element={<ProtectedRoute><CheckoutStatus /></ProtectedRoute>} />
                  <Route path="/privacy" element={<PrivacyPage />} />
                  <Route path="/refunds" element={<RefundsPage />} />
                  <Route path="/support" element={<SupportPage />} />
                  <Route path="/for-studios" element={<ForStudios />} />
                  <Route path="/studio-app" element={<LandingPage route="/studio-app" />} />
                  <Route path="/yoga-studio-software" element={<LandingPage route="/yoga-studio-software" />} />
                  <Route path="/class-booking-software" element={<LandingPage route="/class-booking-software" />} />
                  <Route path="/mindbody-alternatives" element={<LandingPage route="/mindbody-alternatives" />} />
                  <Route path="/tools/studio-calculator" element={<StudioCalculator />} />

                  {/* ---- Public studio storefront (slug-driven; what per-studio
                       subdomains will render). Gated on studios.discoverable. ---- */}
                  <Route path="/discover" element={<Discover />} />
                  <Route path="/s/:slug" element={<StudioStorefront />} />

                  {/* ---- Public yoga studio directory (PRD-028). Static data built
                       from public map data by scripts/directory/. ---- */}
                  <Route path="/studios" element={<StudioDirectory />} />
                  <Route path="/studios/about" element={<StudioDirectoryAbout />} />
                  <Route path="/studios/:slug" element={<StudioDirectoryDetail />} />
                  <Route path="/directory" element={<Navigate to="/studios" replace />} />

                  {/* ---- Express Booking: login-free booking of one class
                       (PRD-020). Public by design — no ProtectedRoute. The
                       express-book Edge Function owns every write. ---- */}
                  <Route path="/s/:slug/book/:occurrenceId" element={<ExpressBooking />} />
                  <Route path="/s/:slug/save-details" element={<SaveDetails />} />
                  <Route path="/unsubscribe" element={<Unsubscribe />} />
                  <Route path="/email-updates" element={<EmailUpdatesConfirm />} />

                  {/* ---- Blog (built but not yet linked in nav; noindex until
                       BLOG_PUBLISHED is flipped on in src/config/blog.ts) ---- */}
                  <Route path="/blog" element={<Blog />} />
                  <Route path="/blog/category/:category" element={<BlogCategory />} />
                  <Route path="/blog/:slug" element={<BlogPost />} />

                  {/* ---- Student-facing routes ---- */}
                  <Route path="/home" element={<DemoDataPage><Index /></DemoDataPage>} />
                  <Route path="/schedule" element={<DemoDataPage><Schedule /></DemoDataPage>} />
                  <Route path="/events" element={<DemoDataPage><Studios /></DemoDataPage>} />
                  <Route path="/events/:id" element={<DemoDataPage><StudioDetail /></DemoDataPage>} />
                  <Route path="/instructors" element={<DemoDataPage><Instructors /></DemoDataPage>} />
                  <Route path="/instructors/:id" element={<DemoDataPage><InstructorDetail /></DemoDataPage>} />
                  <Route path="/on-demand" element={<DemoDataPage><OnDemand /></DemoDataPage>} />

                  {/* ---- Auth routes ---- */}
                  <Route path="/auth/login" element={<Login />} />
                  <Route path="/auth/register" element={offersSignUp() ? <Register /> : <SignInOnly />} />
                  <Route path="/auth/reset" element={<ResetPassword />} />
                  <Route path="/auth/reset-confirm" element={<ResetConfirm />} />
                  <Route path="/auth/callback" element={<AuthCallback />} />
                  {/* Password reset AND guest-to-account claim (PRD-020, ?claim=1). */}

                  {/* ---- Authenticated member routes ---- */}
                  <Route path="/my-schedule" element={<ProtectedRoute permission="member.view_profile"><MySchedule /></ProtectedRoute>} />
                  <Route path="/community" element={<ProtectedRoute permission="member.view_profile"><DemoDataPage><Community /></DemoDataPage></ProtectedRoute>} />
                  <Route path="/account" element={<ProtectedRoute permission="member.view_profile"><Account /></ProtectedRoute>} />
                  <Route path="/account/notifications" element={<ProtectedRoute permission="member.view_profile"><DemoDataPage><NotificationPreferences /></DemoDataPage></ProtectedRoute>} />

                  {/* ---- Platform admin routes (/admin) ---- */}
                  <Route path="/admin" element={<ProtectedRoute permission="platform.admin"><AdminDashboard /></ProtectedRoute>} />
                  <Route path="/admin/studios" element={<ProtectedRoute permission="platform.manage_studios"><AdminStudios /></ProtectedRoute>} />
                  <Route path="/admin/users" element={<ProtectedRoute permission="platform.manage_users"><AdminUsers /></ProtectedRoute>} />
                  <Route path="/admin/billing" element={<ProtectedRoute permission="platform.manage_billing"><AdminBilling /></ProtectedRoute>} />
                  <Route path="/admin/feedback" element={<ProtectedRoute permission="platform.admin"><AdminFeedback /></ProtectedRoute>} />
                  <Route path="/admin/settings" element={<ProtectedRoute permission="platform.admin"><AdminSettings /></ProtectedRoute>} />

                  {/* ---- Studio management routes (/manage) ----
                       Guards: "studio.manage_schedule" = owner + admin (day-to-day mgmt);
                               "studio.manage_settings"  = owner only (settings, money, growth).
                       Demo mode bypasses all guards (see ProtectedRoute). */}
                  <Route path="/manage" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><ManageDashboard /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/schedule" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><ScheduleManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/students" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><StudentsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/teachers" element={<ProtectedRoute permission="studio.manage_settings" unauthorizedRedirect="/manage"><StudioFeatureBoundary><TeachersManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/offerings" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><OfferingsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/financials" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><FinancialsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/reports" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><ReportsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/import" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><ImportManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/settings" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><SettingsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  {/* No permission gate: this is where a new owner *creates* their
                       studio, before they hold any studio role. Authenticated-only;
                       the onboarding edge function authorizes each write. */}
                  <Route path="/manage/onboarding" element={<ProtectedRoute><StudioFeatureBoundary><OnboardingManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/members/:id" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><MemberDetailManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/promo-codes" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><PromoCodesManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/events" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><EventsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/landing-pages" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><LandingPagesManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/analytics" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><AnalyticsHubManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/analytics/members" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><MemberAnalyticsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/analytics/sales" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><SalesAnalyticsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/analytics/financials" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><FinancialAnalyticsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/analytics/site" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><SiteAnalyticsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/analytics/sources" element={<ProtectedRoute permission="studio.manage_members"><StudioFeatureBoundary><AttributionSourcesManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/automations" element={<ProtectedRoute permission="studio.manage_members"><StudioFeatureBoundary><AutomationsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/connectors" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><DataConnectorsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/products" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><ProductsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/inventory" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><InventoryManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/purchase-orders" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><PurchaseOrdersManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/notification-settings" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><NotificationSettingsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/sms-inbox" element={<ProtectedRoute permission="studio.view_inbox"><StudioFeatureBoundary><SmsInboxManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/utm-builder" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><UtmBuilderManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/campaigns" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><CampaignsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/tasks" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><TasksManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/on-demand" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><OnDemandManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/feature-settings" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><FeatureSettingsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/audit-logs" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><AuditLogsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/data-dictionary" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><DataDictionaryManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/definitions" element={<ProtectedRoute permission="studio.manage_schedule"><StudioFeatureBoundary><DefinitionsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/embed" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><EmbedSettingsManage /></StudioFeatureBoundary></ProtectedRoute>} />
                  <Route path="/manage/share" element={<ProtectedRoute permission="studio.manage_settings"><StudioFeatureBoundary><ShareLinksManage /></StudioFeatureBoundary></ProtectedRoute>} />

                  {/* ---- Instructor portal routes (/teach) ---- */}
                  <Route path="/teach" element={<ProtectedRoute permission="studio.teach"><TeachDashboard /></ProtectedRoute>} />
                  <Route path="/teach/schedule" element={<ProtectedRoute permission="studio.teach"><TeachSchedule /></ProtectedRoute>} />
                  <Route path="/teach/availability" element={<ProtectedRoute permission="studio.teach"><TeachAvailability /></ProtectedRoute>} />
                  <Route path="/teach/subs" element={<ProtectedRoute permission="studio.teach"><TeachSubs /></ProtectedRoute>} />
                  <Route path="/teach/earnings" element={<ProtectedRoute permission="studio.teach"><TeachEarnings /></ProtectedRoute>} />
                  <Route path="/teach/profile" element={<ProtectedRoute permission="studio.teach"><TeachProfile /></ProtectedRoute>} />

                  {/* ---- Staff (front desk) routes ---- */}
                  <Route path="/scan" element={<ProtectedRoute><ScanCheckin /></ProtectedRoute>} />
                  <Route path="/staff/checkin" element={<ProtectedRoute permission="studio.checkin"><StaffCheckin /></ProtectedRoute>} />
                  <Route path="/staff/waitlist" element={<ProtectedRoute permission="studio.manage_waitlist"><StaffWaitlist /></ProtectedRoute>} />

                  {/* ---- Embeddable widget (chrome-less, public) ---- */}
                  <Route path="/embed/schedule/:slug" element={<EmbedSchedule />} />
                  <Route path="/embed/event/:id" element={<EmbedEvent />} />

                  {/* ---- Kiosk mode ---- */}
                  <Route path="/kiosk/:studioId" element={<Kiosk />} />

                  {/* ---- Catch-all ---- */}
                  <Route path="*" element={<NotFound />} />
                </Routes>
                </Suspense>
              </BrowserRouter>
            </TooltipProvider>
          </AuthProvider>
        </ThemeProvider>
      </DemoProvider>
      </LocaleProvider>
    </QueryClientProvider>
  </HelmetProvider>
  </AppErrorBoundary>
);

export default App;
