import { useEffect, useState } from "react";
import { readWhereYogaLive, type WhereYogaLive } from "@/lib/directory";

const SOURCE = "https://whereyoga.com/data/links/tandava-studios.json";
let request: Promise<WhereYogaLive | null> | undefined;

const load = () =>
  (request ??= fetch(SOURCE, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(5000) })
    .then((r) => (r.ok ? r.json() : null))
    .then(readWhereYogaLive)
    .catch(() => null));

/**
 * Which studios and towns whereyoga.com shows today, and which have class times.
 * Read once per visit, and only on a page that has a link there. Null until it
 * arrives or when it can't be read; the links then come from our own copy.
 */
export function useWhereYogaLive(wanted: boolean): WhereYogaLive | null {
  const [live, setLive] = useState<WhereYogaLive | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let on = true;
    load().then((x) => on && setLive(x));
    return () => {
      on = false;
    };
  }, [wanted]);
  return live;
}
