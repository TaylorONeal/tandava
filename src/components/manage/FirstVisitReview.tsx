import { useQuery } from "@tanstack/react-query";
import { data as backend } from "@/lib/backend";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { FirstVisitReturns } from "@/types/attribution";

// SQL returns studio calendar dates. Keep them unchanged across viewer time zones.
const calendar = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

function Results({ report }: { report: FirstVisitReturns }) {
  const { first_visits: total, returned, pending, cohort_start, cohort_end } = report;
  if (total == null || pending == null || (total > 0 && returned == null)) {
    return <p>Incomplete check-in records. Return counts are unavailable.</p>;
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">
        First recorded class · {calendar.format(new Date(cohort_start))} – {calendar.format(new Date(cohort_end))}
      </p>
      {total > 0 ? (
        <p>
          <strong className="text-2xl tabular-nums">{returned} of {total}</strong>{" "}
          checked in again on a later day within 14 days.
        </p>
      ) : (
        <p>No first check-ins recorded for these dates. A return rate isn’t available.</p>
      )}
      <p className="text-sm">First visits still within the 14-day window: {pending}</p>
    </>
  );
}

export function FirstVisitReview({ studioId, profileId }: { studioId: string; profileId: string }) {
  const query = useQuery({
    queryKey: ["first-visit-returns", studioId, profileId],
    queryFn: async () => {
      const { data, error } = await backend.getFirstVisitReturns(studioId);
      if (error || !data) throw new Error("Attendance unavailable");
      return data;
    },
    retry: false,
  });

  return (
    <Card role="region" aria-labelledby="return-heading">
      <CardHeader className="pb-2">
        <h2 id="return-heading" className="text-xl font-semibold">First-visit returns</h2>
      </CardHeader>
      <CardContent className="space-y-3">
        {query.isLoading ? <p role="status">Loading check-ins…</p> : query.isError || !query.data ? (
          <div role="alert" className="space-y-2">
            <p>We couldn’t load attendance.</p>
            <Button type="button" variant="outline" onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : <Results report={query.data} />}
        <p className="border-t pt-3 text-sm text-muted-foreground">
          Each profile counts once, using class dates in studio time. Only recorded check-ins count.
          Missing scans can change the result. This report doesn’t measure purchases or email impact.
        </p>
      </CardContent>
    </Card>
  );
}
