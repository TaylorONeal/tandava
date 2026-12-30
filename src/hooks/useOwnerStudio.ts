import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { loadOwnerSetup } from "@/lib/hosted/ownerSetup";

/**
 * The studio the signed-in person owns, as the server resolves it. For owner-only
 * screens (Team, payments). `id` is null for someone who owns no studio; an error
 * means ownership could not be verified, so don't guess another studio.
 */
export function useOwnerStudio(enabled = true) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["team-owner", user?.id],
    enabled: enabled && Boolean(user?.id),
    retry: false,
    queryFn: async () => {
      const status = await loadOwnerSetup();
      return { id: status.studioId, name: status.studio?.name };
    },
  });
}
