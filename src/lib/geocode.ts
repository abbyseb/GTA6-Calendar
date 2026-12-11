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

/** A search hit: a short name for the card, the rest of the address, and where it is. */
export interface PlaceHit {
  place: string;
  address: string;
  coords: [number, number];
}

export type PlacesResponse = { status: "ok"; places: PlaceHit[] } | { status: "error"; message: string };

export function isPlacesResponse(v: unknown): v is PlacesResponse {
  if (!isObj(v)) return false;
  return v.status === "ok" ? Array.isArray(v.places) : v.status === "error" && typeof v.message === "string";
}

const SEARCH_LIMIT = 6;

function toHit(feature: unknown): PlaceHit | null {
  if (!isObj(feature) || !isObj(feature.geometry) || !isObj(feature.properties)) return null;
  const c = feature.geometry.coordinates;
  if (!Array.isArray(c) || typeof c[0] !== "number" || typeof c[1] !== "number") return null;
  const p = feature.properties;
  const s = (k: string) => (typeof p[k] === "string" ? p[k] : "");
  const street = [s("housenumber"), s("street")].filter(Boolean).join(" ");
  const suburb = s("district") || s("locality") || s("suburb");
  const name = s("name") || street;
  if (!name) return null;
  const address = [street !== name ? street : "", suburb, s("city"), s("state")]
    .filter((part, i, all) => part && all.indexOf(part) === i && part !== name)
    .join(", ");
  return { place: name, address, coords: [c[0], c[1]] };
}

function hits(json: unknown): PlaceHit[] {
  const features = isObj(json) && Array.isArray(json.features) ? json.features : [];
  return features.map(toHit).filter((h): h is PlaceHit => h !== null);
}

async function photonJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "User-Agent": "MissionMap/0.1", "Accept-Language": "en" },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Photon returned ${res.status}`);
  return res.json();
}

/** Places matching what the user typed, nearest to the map's centre first. */
export async function searchPlaces(query: string, near: [number, number] | null): Promise<PlaceHit[]> {
  const params = new URLSearchParams({ q: query, limit: String(SEARCH_LIMIT) });
  if (near) {
    params.set("lon", near[0].toFixed(4));
    params.set("lat", near[1].toFixed(4));
  }
  return hits(await photonJson(`${PHOTON_URL}?${params}`));
}

/** The nearest named place to a spot the user dropped a pin on. */
export async function reversePlace(at: [number, number]): Promise<PlaceHit | null> {
  const params = new URLSearchParams({ lon: at[0].toFixed(6), lat: at[1].toFixed(6), limit: "1" });
  const hit = hits(await photonJson(`https://photon.komoot.io/reverse?${params}`))[0];
  // Keep the exact spot the user chose, not the address point Photon matched.
  return hit ? { ...hit, coords: at } : null;
}
