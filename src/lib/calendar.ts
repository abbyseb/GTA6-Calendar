// Turns Google Calendar events into missions, and picks the part of the map to show.

import type { Appreciation, IconKey, Mission, MissionCategory, Person, UnplacedMission } from "@/lib/events";
import { isObj, str, type Json, type WritableCalendar } from "@/lib/google";
import { readMissionProps } from "@/lib/newMission";
import { distanceKm } from "@/lib/format";

export type MissionsResponse =
  | { status: "demo"; configured: boolean; notice?: string }
  | {
      status: "ok";
      user: { name: string; email: string };
      missions: Mission[];
      unplaced: UnplacedMission[];
      days: number;
      /** False until the user signs in again with permission to add events. */
      canWrite: boolean;
      calendars: WritableCalendar[];
      people: Person[];
    }
  | { status: "error"; message: string };

/** Event types that describe the user's day rather than somewhere to go. */
const SKIPPED_TYPES = new Set(["workingLocation", "outOfOffice", "birthday"]);

const CATEGORY_ICON: Record<MissionCategory, IconKey> = { main: "star", side: "flag", other: "dots" };

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  location: string;
  url?: string;
  allDay: boolean;
  date: string;
  start: string;
  end: string;
  category: MissionCategory;
  with?: string;
  appreciate?: Appreciation;
  /** Exact spot saved by Mission Map, so the event needs no geocoding. */
  coords?: [number, number];
  calendar?: string;
  done?: boolean;
  doneAt?: number;
  calendarId?: string;
  eventId?: string;
  tell?: Person[];
  told?: boolean;
}

function localParts(iso: string, timeZone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** Event descriptions written in Google Calendar's editor arrive as HTML; keep only the text. */
export function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function initials(title: string): string {
  const [first = "", second = ""] = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!second) return first.slice(0, 2).replace(/^./, (c) => c.toUpperCase());
  return (first.charAt(0) + second.charAt(0)).toUpperCase();
}

/** Reads one item from the Calendar API, or null for events the map should skip. */
export function parseEvent(item: unknown, timeZone: string, calendar = "", source = 0, calendarId = ""): CalendarEvent | null {
  if (!isObj(item) || item.status === "cancelled") return null;
  if (SKIPPED_TYPES.has(str(item, "eventType") ?? "")) return null;
  const id = str(item, "id");
  const start = isObj(item.start) ? item.start : null;
  const end = isObj(item.end) ? item.end : null;
  if (!id || !start || !end) return null;

  const attendees = Array.isArray(item.attendees) ? item.attendees.filter(isObj) : [];
  const me = attendees.find((a) => a.self === true);
  if (me?.responseStatus === "declined") return null;
  const others = attendees.filter((a: Json) => a.self !== true && a.resource !== true && a.responseStatus !== "declined");
  const names = others.map((a) => str(a, "displayName") ?? (str(a, "email") ?? "").split("@")[0]).filter(Boolean);

  // Only the organiser can change an event for everyone, so only they can tell its guests.
  const organiser = isObj(item.organizer) && item.organizer.self === true;
  const guests = attendees
    .filter((a) => a.self !== true && a.resource !== true && str(a, "email"))
    .map((a) => ({ name: str(a, "displayName") ?? "", email: str(a, "email") ?? "" }));

  const allDay = !!str(start, "date");
  const s = allDay ? { date: str(start, "date") ?? "", time: "00:00" } : localParts(str(start, "dateTime") ?? "", timeZone);
  const e = allDay ? { time: "23:59" } : localParts(str(end, "dateTime") ?? "", timeZone);
  // Events Gmail adds (flights, bookings) carry only Google's "open the Calendar app" notice.
  const description = item.eventType === "fromGmail" ? "" : plainText(str(item, "description") ?? "");
  const saved = readMissionProps(item, description);
  const category: MissionCategory =
    saved.category ?? (allDay || item.eventType === "focusTime" ? "other" : others.length > 0 ? "main" : "side");

  return {
    // Event ids are only unique within a calendar.
    id: source ? `${source}:${id}` : id,
    title: str(item, "summary")?.trim() || "(No title)",
    description,
    location: str(item, "location")?.trim() ?? "",
    url: str(item, "htmlLink"),
    allDay,
    date: s.date,
    start: s.time,
    end: e.time,
    category,
    with: names.length > 3 ? `${names.slice(0, 3).join(", ")} +${names.length - 3}` : names.join(", ") || undefined,
    appreciate: saved.appreciate,
    coords: saved.coords,
    calendar: calendar || undefined,
    done: saved.done,
    doneAt: saved.doneAt,
    calendarId: calendarId || undefined,
    eventId: id,
    tell: organiser && guests.length > 0 ? guests : undefined,
    told: saved.told,
  };
}

const MAX_PEOPLE = 60;

/** Guests from the user's events, most frequent first: the people they'd likely tag next. */
export function peopleFrom(items: unknown[]): Person[] {
  const seen = new Map<string, Person & { n: number }>();
  for (const item of items) {
    const attendees = isObj(item) && Array.isArray(item.attendees) ? item.attendees.filter(isObj) : [];
    for (const a of attendees) {
      const email = str(a, "email")?.toLowerCase();
      // Rooms and group calendars have addresses too, but nobody reads their invites.
      if (!email || a.self === true || a.resource === true || email.endsWith("calendar.google.com")) continue;
      const prev = seen.get(email);
      const name = str(a, "displayName") ?? prev?.name ?? "";
      seen.set(email, { email, name, n: (prev?.n ?? 0) + 1 });
    }
  }
  return [...seen.values()]
    .sort((a, b) => b.n - a.n || (a.name || a.email).localeCompare(b.name || b.email))
    .slice(0, MAX_PEOPLE)
    .map(({ name, email }) => ({ name, email }));
}

export function toMission(ev: CalendarEvent, coords: [number, number]): Mission {
  const [place, ...rest] = ev.location.split(",");
  const ini = initials(ev.title);
  return {
    id: ev.id,
    category: ev.category,
    ...(ini ? { initials: ini } : { icon: CATEGORY_ICON[ev.category] }),
    title: ev.title,
    summary: "",
    date: ev.date,
    start: ev.start,
    end: ev.end,
    allDay: ev.allDay || undefined,
    place: place.trim(),
    address: rest.join(",").trim(),
    with: ev.with,
    appreciate: ev.appreciate,
    description: ev.description,
    coords,
    url: ev.url,
    calendar: ev.calendar,
    done: ev.done,
    doneAt: ev.doneAt,
    calendarId: ev.calendarId,
    eventId: ev.eventId,
    tell: ev.tell,
    told: ev.told,
  };
}

/** A string that changes only when the missions on show do, so a background refresh
 *  that found nothing new doesn't rebuild the pins. */
export function missionsSignature(v: Extract<MissionsResponse, { status: "ok" }>): string {
  return JSON.stringify([v.missions, v.unplaced]);
}

export function toUnplaced(ev: CalendarEvent): UnplacedMission {
  return { id: ev.id, title: ev.title, date: ev.date, start: ev.start, allDay: ev.allDay || undefined, url: ev.url };
}

/** Bounds around the user's main cluster of events, so one trip interstate
 *  doesn't zoom the map out to the whole country. Null when there is nothing to show. */
export function focusBounds(points: [number, number][], radiusKm = 60): [[number, number], [number, number]] | null {
  if (points.length === 0) return null;
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const centre: [number, number] = [median(points.map((p) => p[0])), median(points.map((p) => p[1]))];
  const near = points.filter((p) => distanceKm(centre, p) <= radiusKm);
  const use = near.length > 0 ? near : [centre];
  const lngs = use.map((p) => p[0]);
  const lats = use.map((p) => p[1]);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/** Checks the shape of a /api/missions reply before the page trusts it. */
export function isMissionsResponse(v: unknown): v is MissionsResponse {
  if (!isObj(v)) return false;
  if (v.status === "demo") return typeof v.configured === "boolean";
  if (v.status === "ok") {
    return (
      isObj(v.user) &&
      Array.isArray(v.missions) &&
      Array.isArray(v.unplaced) &&
      typeof v.canWrite === "boolean" &&
      Array.isArray(v.calendars) &&
      Array.isArray(v.people)
    );
  }
  return v.status === "error" && typeof v.message === "string";
}
