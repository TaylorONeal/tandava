/**
 * Extra vendor signatures for this directory, on top of the shared taxonomy's
 * detect.domains (src/data/taxonomy/studio-software.json, a pinned copy that is
 * not edited here). Each hint names a taxonomy id that already exists and the
 * evidence that the domain belongs to that vendor. Move hints to the shared
 * taxonomy when it is next re-copied.
 */
export function withHints(software, hints) {
  const byId = new Map(software.platforms.map((p) => [p.id, p]));
  const platforms = software.platforms.map((p) => ({ ...p, detect: { ...(p.detect ?? {}), domains: [...(p.detect?.domains ?? [])] } }));
  const out = new Map(platforms.map((p) => [p.id, p]));
  for (const h of hints?.hints ?? []) {
    if (!byId.has(h.platform_id)) throw new Error(`detect-hints: unknown platform id ${h.platform_id}`);
    if (!h.evidence) throw new Error(`detect-hints: ${h.platform_id} ${h.domain} has no evidence`);
    const p = out.get(h.platform_id);
    if (!p.detect.domains.includes(h.domain)) p.detect.domains.push(h.domain);
  }
  return { ...software, platforms };
}
