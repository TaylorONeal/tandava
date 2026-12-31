/**
 * Extra vendor signatures for this directory, on top of the shared taxonomy's
 * detect.domains (src/data/taxonomy/studio-software.json, a pinned copy that is
 * not edited here). The hints file (src/data/directory/detect-hints.json) can:
 * - add a domain to a platform id that already exists (`hints`), and
 * - add a vendor the taxonomy does not list yet (`platforms`, with `categories`).
 * Every entry needs evidence. Move them to the shared taxonomy when it is next
 * re-copied; ids are permanent either way.
 */
export function withHints(software, hints) {
  const categories = [...(software.categories ?? [])];
  const catIds = new Set(categories.map((c) => c.id));
  for (const c of hints?.categories ?? []) {
    if (catIds.has(c.id)) throw new Error(`detect-hints: category ${c.id} already exists`);
    categories.push(c);
    catIds.add(c.id);
  }
  const platforms = software.platforms.map((p) => ({ ...p, detect: { ...(p.detect ?? {}), domains: [...(p.detect?.domains ?? [])] } }));
  const out = new Map(platforms.map((p) => [p.id, p]));
  for (const p of hints?.platforms ?? []) {
    if (out.has(p.id)) throw new Error(`detect-hints: platform ${p.id} is already in the taxonomy; add a hint instead`);
    if (!p.name || !p.url || !p.evidence) throw new Error(`detect-hints: platform ${p.id} needs name, url and evidence`);
    if (!catIds.has(p.category)) throw new Error(`detect-hints: platform ${p.id} has unknown category ${p.category}`);
    const np = { ...p, detect: { ...(p.detect ?? {}), domains: [...(p.detect?.domains ?? [])] } };
    platforms.push(np);
    out.set(p.id, np);
  }
  for (const h of hints?.hints ?? []) {
    if (!out.has(h.platform_id)) throw new Error(`detect-hints: unknown platform id ${h.platform_id}`);
    if (!h.evidence) throw new Error(`detect-hints: ${h.platform_id} ${h.domain} has no evidence`);
    const p = out.get(h.platform_id);
    if (!p.detect.domains.includes(h.domain)) p.detect.domains.push(h.domain);
  }
  return { ...software, categories, platforms };
}
