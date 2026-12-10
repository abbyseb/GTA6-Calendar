// Free-text place lookup with Photon (photon.komoot.io), a free geocoder built on
// OpenStreetMap data. Its public API asks for fair use, so lookups are cached and
// sent a few at a time.

import { isObj } from "@/lib/google";

const PHOTON_URL = "https://photon.komoot.io/api/";
const CONCURRENCY = 3;
const CACHE_LIMIT = 1000;

const cache = new Map<string, [number, number] | null>();

/** Video calls and links have no place on a map. */
export function looksOnline(location: string): boolean {
  return /^(https?:\/\/|www\.)|\b(zoom|google meet|meet\.google|teams|webex|skype|online|virtual|tbc|tba)\b/i.test(location.trim());
}

async function photon(query: string): Promise<[number, number] | null> {
  const params = new URLSearchParams({ q: query, limit: "1" });
  const res = await fetch(`${PHOTON_URL}?${params}`, {
    headers: { "User-Agent": "MissionMap/0.1", "Accept-Language": "en" },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Photon returned ${res.status}`);
  const json: unknown = await res.json();
  const feature = isObj(json) && Array.isArray(json.features) ? json.features[0] : undefined;
  const geometry = isObj(feature) ? feature.geometry : undefined;
  const c = isObj(geometry) ? geometry.coordinates : undefined;
  if (Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number") return [c[0], c[1]];
  return null;
}

/** [longitude, latitude] for a calendar location, or null if it can't be placed.
 *  A venue name the geocoder doesn't know falls back to the address after it. */
export async function geocode(location: string): Promise<[number, number] | null> {
  const key = location.trim().toLowerCase();
  if (cache.has(key)) return cache.get(key) ?? null;
  let hit = await photon(location);
  const rest = location.split(",").slice(1).join(",").trim();
  if (!hit && rest) hit = await photon(rest);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value ?? "");
  cache.set(key, hit);
  return hit;
}

/** Geocodes each distinct location once. Failed lookups map to null and are not cached. */
export async function geocodeAll(locations: string[]): Promise<Map<string, [number, number] | null>> {
  const unique = [...new Set(locations.filter((l) => l.trim() && !looksOnline(l)))];
  const out = new Map<string, [number, number] | null>();
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const loc = unique[next++];
      out.set(loc, await geocode(loc).catch(() => null));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, unique.length) }, worker));
  return out;
}
