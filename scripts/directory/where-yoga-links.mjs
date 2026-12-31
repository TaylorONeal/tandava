#!/usr/bin/env node
/**
 * Which studios in this directory also have a page on whereyoga.com, and which towns it covers.
 *
 *   node scripts/directory/where-yoga-links.mjs [--file links.json]
 *
 * Reads   https://whereyoga.com/data/links/tandava-studios.json (our id and their page path; town names and paths)
 *         data/directory/studios.json, to turn ids into slugs
 * Writes  src/data/directory/where-yoga.json: { studios: our slug -> their page path, towns: town -> their page path }
 *
 * Copies page addresses only, no studio facts. The page reads the same file live for
 * what changes in between (src/hooks/useWhereYogaLive.ts). If the file can't be read or looks wrong, the last
 * good copy stays and the refresh carries on.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE = "https://whereyoga.com/data/links/tandava-studios.json";
const PATH = /^\/listing\/[a-z0-9-]+\/$/;
const TOWN_PATH = /^\/[a-z0-9-]+\/$/;

/** Slug -> page path, for ids we publish. Throws on a file that isn't what we expect. */
export function linkMap(file, studios, publicSlugs) {
  if (file?.to !== "tandava-studios" || !Array.isArray(file.links) || file.links.length === 0) throw new Error("not a links file for this directory");
  const slugById = new Map(studios.map((s) => [s.id, s.slug]));
  const out = {};
  for (const { id, path } of file.links) {
    const slug = slugById.get(id);
    if (!slug || !publicSlugs.has(slug) || typeof path !== "string" || !PATH.test(path)) continue;
    out[slug] = path;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/** Town name -> page path. An older file has no towns: null, so the caller keeps its copy. */
export function townMap(file) {
  if (!Array.isArray(file?.towns) || file.towns.length === 0) return null;
  const ok = file.towns.filter((t) => typeof t?.label === "string" && t.label.length <= 60 && typeof t.path === "string" && TOWN_PATH.test(t.path));
  return Object.fromEntries(ok.map((t) => [t.label, t.path]).sort(([a], [b]) => a.localeCompare(b)));
}

const json = async (f) => JSON.parse(await readFile(f, "utf8"));
const OUT = join(root, "src/data/directory/where-yoga.json");
const publicSlugs = async () => new Set((await json(join(root, "src/data/directory/studios.public.json"))).map((s) => s.slug));

/** The last good copy, minus studios we no longer show. */
export const prune = (map, slugs) => Object.fromEntries(Object.entries(map).filter(([slug]) => slugs.has(slug)));

async function main() {
  const i = process.argv.indexOf("--file");
  let file;
  if (i > 0) file = await json(process.argv[i + 1]);
  else {
    const res = await fetch(SOURCE, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    file = await res.json();
  }
  const { studios } = await json(join(root, "data/directory/studios.json"));
  const map = linkMap(file, studios, await publicSlugs());
  const towns = townMap(file) ?? (await json(OUT)).towns;
  await writeFile(OUT, JSON.stringify({ studios: map, towns }, null, 1) + "\n");
  console.log(`${Object.keys(map).length} studios also on whereyoga.com, ${Object.keys(towns).length} towns`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(async (err) => {
    console.log(`::warning::whereyoga.com links not refreshed, keeping the last copy: ${err.message}`);
    const last = await json(OUT);
    await writeFile(OUT, JSON.stringify({ ...last, studios: prune(last.studios, await publicSlugs()) }, null, 1) + "\n");
  });
}
