// Missions created in the app: checking what the form sends, and turning it into a
// Google Calendar event. Mission Map's own fields (category, who will appreciate it,
// the exact spot) ride along as private extended properties, which only the creator's
// copy of the event carries and guests never see.

import type { Appreciation, Mission, MissionCategory, UnplacedMission } from "@/lib/events";
import { isObj, str, type Json } from "@/lib/google";

export const LIMITS = { title: 200, place: 200, address: 300, name: 60, line: 120, why: 200, description: 4000, guests: 25 };

export interface NewMission {
  title: string;
  calendarId: string;
  category: MissionCategory;
  /** Local YYYY-MM-DD in the calendar's time zone. */
  date: string;
  /** HH:MM (24h). An end at or before the start runs past midnight. */
  start: string;
  end: string;
  allDay: boolean;
  place: string;
  address: string;
  /** [longitude, latitude], or null to look the place up by name. */
  coords: [number, number] | null;
  guests: string[];
  /** Email the guests an invite from Google Calendar. */
  notify: boolean;
  /** Null when the mission isn't for anyone in particular. */
  appreciate: Appreciation | null;
  description: string;
}

/** What POST /api/missions answers. The new event is a mission when it has a place,
 *  otherwise it joins the "No location" list. */
export type CreateResponse =
  | { status: "ok"; mission: Mission | null; unplaced: UnplacedMission | null; invited: number }
  | { status: "error"; message: string; signIn?: boolean };

export function isCreateResponse(v: unknown): v is CreateResponse {
  if (!isObj(v)) return false;
  if (v.status === "ok") return typeof v.invited === "number" && "mission" in v && "unplaced" in v;
  return v.status === "error" && typeof v.message === "string";
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
// Deliberately loose: Google does the real check, this only catches typos like a missing @.
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

export const isEmail = (s: string) => s.length <= 254 && EMAIL.test(s);

function isDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** The day after a YYYY-MM-DD date. */
export function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function lngLat(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [lng, lat] = v;
  if (typeof lng !== "number" || typeof lat !== "number") return null;
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
  return [lng, lat];
}

/** The default wording of the appreciation line. */
export const appreciateLine = (name: string) => `${name} will appreciate this`;

function appreciation(v: unknown): Appreciation | null {
  if (!isObj(v)) return null;
  const name = text(v.name, LIMITS.name);
  if (!name) return null;
  const why = text(v.why, LIMITS.why);
  return { name, line: text(v.line, LIMITS.line) || appreciateLine(name), ...(why ? { why } : {}) };
}

/** Checks a create request. Returns the mission, or a message to show the user. */
export function parseNewMission(v: unknown): { ok: true; mission: NewMission } | { ok: false; error: string } {
  if (!isObj(v)) return { ok: false, error: "Nothing to save" };
  const title = text(v.title, LIMITS.title);
  if (!title) return { ok: false, error: "Give the mission a name" };
  const calendarId = text(v.calendarId, 1024);
  if (!calendarId) return { ok: false, error: "Pick a calendar" };
  const category: MissionCategory = v.category === "side" || v.category === "other" ? v.category : "main";

  const date = text(v.date, 10);
  if (!isDate(date)) return { ok: false, error: "Pick a date" };
  const allDay = v.allDay === true;
  const start = allDay ? "00:00" : text(v.start, 5);
  const end = allDay ? "23:59" : text(v.end, 5);
  if (!allDay && (!TIME.test(start) || !TIME.test(end))) return { ok: false, error: "Pick a start and end time" };
  if (!allDay && start === end) return { ok: false, error: "End time must differ from the start" };

  const raw = Array.isArray(v.guests) ? v.guests : [];
  const guests = [...new Set(raw.map((g) => text(g, 254).toLowerCase()).filter(Boolean))];
  const bad = guests.find((g) => !isEmail(g));
  if (bad) return { ok: false, error: `"${bad}" isn't an email address` };
  if (guests.length > LIMITS.guests) return { ok: false, error: `Tag up to ${LIMITS.guests} people` };

  return {
    ok: true,
    mission: {
      title,
      calendarId,
      category,
      date,
      start,
      end,
      allDay,
      place: text(v.place, LIMITS.place),
      address: text(v.address, LIMITS.address),
      coords: lngLat(v.coords),
      guests,
      notify: v.notify !== false,
      appreciate: appreciation(v.appreciate),
      description: text(v.description, LIMITS.description),
    },
  };
}

/** The place as one line for the event's location field. */
export function locationLine(m: Pick<NewMission, "place" | "address">): string {
  if (!m.address || m.address.toLowerCase().startsWith(m.place.toLowerCase())) return m.address || m.place;
  return m.place ? `${m.place}, ${m.address}` : m.address;
}

/** The Calendar API body for a new event. Times are wall-clock times in the calendar's zone. */
export function eventBody(m: NewMission, timeZone: string, coords: [number, number] | null): Json {
  const endDate = m.allDay || m.end <= m.start ? nextDay(m.date) : m.date;
  const props: Record<string, string> = { mmCategory: m.category };
  if (m.appreciate) {
    props.mmFor = m.appreciate.name;
    if (m.appreciate.line !== appreciateLine(m.appreciate.name)) props.mmForLine = m.appreciate.line;
    if (m.appreciate.why) props.mmForWhy = m.appreciate.why;
  }
  if (coords) {
    props.mmLng = coords[0].toFixed(6);
    props.mmLat = coords[1].toFixed(6);
  }
  return {
    summary: m.title,
    description: m.description || undefined,
    location: locationLine(m) || undefined,
    start: m.allDay ? { date: m.date } : { dateTime: `${m.date}T${m.start}:00`, timeZone },
    end: m.allDay ? { date: endDate } : { dateTime: `${endDate}T${m.end}:00`, timeZone },
    attendees: m.guests.length > 0 ? m.guests.map((email) => ({ email })) : undefined,
    extendedProperties: { private: props },
  };
}

// A "♥ Name" line in an event's description, for events written in Google Calendar itself.
const HEART_LINE = /^\s*(?:\+\s*)?(?:♥|❤️?|<3)\s*(.+?)\s*$/mu;

/** Who will appreciate an event: Mission Map's saved fields, or a "♥ Name" description line. */
export function readAppreciation(ext: Json, description: string): Appreciation | undefined {
  const name = str(ext, "mmFor")?.trim().slice(0, LIMITS.name);
  if (name) {
    const why = str(ext, "mmForWhy")?.trim().slice(0, LIMITS.why);
    const line = str(ext, "mmForLine")?.trim().slice(0, LIMITS.line) || appreciateLine(name);
    return { name, line, ...(why ? { why } : {}) };
  }
  const m = HEART_LINE.exec(description);
  if (!m) return undefined;
  // "♥ Lucia will appreciate this" and "♥ Lucia" both work; the name is the first words before "will".
  const rest = m[1].slice(0, LIMITS.line);
  const named = /^(.+?)\s+will\b/iu.exec(rest);
  const who = (named ? named[1] : rest).slice(0, LIMITS.name);
  return { name: who, line: named ? rest : appreciateLine(who) };
}

/** Mission Map's own fields on an event it created; empty for any other event. */
export function readMissionProps(item: Json, description = ""): { category?: MissionCategory; appreciate?: Appreciation; coords?: [number, number]; done?: boolean; doneAt?: number; told?: boolean } {
  const ext = isObj(item.extendedProperties) && isObj(item.extendedProperties.private) ? item.extendedProperties.private : {};
  const cat = str(ext, "mmCategory");
  const lng = Number(str(ext, "mmLng"));
  const lat = Number(str(ext, "mmLat"));
  return {
    category: cat === "main" || cat === "side" || cat === "other" ? cat : undefined,
    appreciate: readAppreciation(ext, description),
    coords: lngLat(str(ext, "mmLng") && str(ext, "mmLat") ? [lng, lat] : null) ?? undefined,
    // Holds the completion time in ms; the earliest versions saved just "1".
    done: !!str(ext, "mmDone") || undefined,
    doneAt: Number(str(ext, "mmDone")) > 1e12 ? Number(str(ext, "mmDone")) : undefined,
    told: str(ext, "mmTold") === "1" || undefined,
  };
}
