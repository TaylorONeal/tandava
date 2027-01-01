import { api, data } from "@/lib/backend";

export interface OnboardingStatus {
  studioId: string | null;
  studio?: {
    name?: string; description?: string; timezone?: string; currency?: string;
    primaryColor?: string; secondaryColor?: string; discoverable?: boolean; pageLive?: boolean; address?: string;
    locationName?: string | null;
  } | null;
  completedSteps?: string[];
  currentStep?: string;
  isLaunched?: boolean;
  stripeConnected?: boolean;
  chargesEnabled?: boolean;
  offerings?: { id: string; name: string }[];
  staff?: { id: string; name: string }[];
  rooms?: string[];
}

export async function loadOwnerSetup(): Promise<OnboardingStatus> {
  const dashboard = await data.getMyAdminStudio();
  if (dashboard.error) throw new Error("Could not load studio access");
  // The first admin assignment may predate ownership elsewhere. Only pin an
  // owner assignment. Otherwise let the endpoint resolve a unique active owner.
  const id = dashboard.data?.staff_role === "owner" ? dashboard.data.studio_id : undefined;
  const { data: status, error } = await api.invoke<OnboardingStatus>("onboarding", { step: "status", studioId: id });
  if (error || !status || (status.studioId !== null && !status.studioId?.trim())
      || (id && id !== status.studioId)) throw new Error("Could not verify studio setup");
  return status;
}
