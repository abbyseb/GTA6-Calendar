// Google OAuth (authorization code + PKCE) and Calendar API calls, server side only.
// Plain fetch keeps the app free of an auth library for one provider and one scope.

import { randomToken, sha256B64url } from "@/lib/session";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";
const MAX_CALENDARS = 15;
/** Public holiday and contacts' birthday calendars: never somewhere to go, so they'd only
 *  fill the "No location" list. */
const NO_PLACE_CALENDAR = /#(holiday|contacts)@group\.v\.calendar\.google\.com$/;

/** Read and write events, so missions made in the app land in Google Calendar.
 *  Narrower than the full calendar scope: it can't create, delete or share calendars. */
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** Read-only list of the user's calendars, to include shared and subscribed ones. */
const CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const SCOPES = ["openid", "email", "profile", CALENDAR_SCOPE, CALENDAR_LIST_SCOPE].join(" ");

export const CALLBACK_PATH = "/api/auth/callback/google";
export const SESSION_COOKIE = "mm_session";
export const OAUTH_COOKIE = "mm_oauth";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

/** Options for the app's own cookies: never readable by page scripts, HTTPS-only when served over HTTPS. */
export function cookieOptions(secure: boolean, path: string, maxAge: number) {
  return { httpOnly: true, secure, sameSite: "lax" as const, path, maxAge };
}

export interface AuthConfig {
  clientId: string;
  clientSecret: string;
  secret: string;
}

/** Null until GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and AUTH_SECRET are all set. */
export function authConfig(): AuthConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const secret = process.env.AUTH_SECRET;
  if (!clientId || !clientSecret || !secret || secret.length < 32) return null;
  return { clientId, clientSecret, secret };
}

export interface Session {
  name: string;
  email: string;
  access: string;
  /** Access token expiry, epoch ms. */
  expires: number;
  refresh?: string;
  /** False for sessions signed in when the app could only read events. */
  canWrite?: boolean;
}

export interface OAuthState {
  state: string;
  verifier: string;
}

// ----- small helpers for narrowing JSON -----

export type Json = Record<string, unknown>;
export const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
export function str(o: Json, k: string): string | undefined {
  const v = o[k];
  return typeof v === "string" ? v : undefined;
}

export function isSession(v: unknown): v is Session {
  return isObj(v) && typeof v.access === "string" && typeof v.expires === "number" && typeof v.email === "string";
}

export function isOAuthState(v: unknown): v is OAuthState {
  return isObj(v) && typeof v.state === "string" && typeof v.verifier === "string";
}

export class GoogleAuthError extends Error {}

// ----- sign-in -----

export async function startSignIn(cfg: AuthConfig, redirectUri: string): Promise<{ url: string; oauth: OAuthState }> {
  const oauth = { state: randomToken(), verifier: randomToken(48) };
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPES,
    state: oauth.state,
    code_challenge: await sha256B64url(oauth.verifier),
    code_challenge_method: "S256",
    // Offline access plus consent makes Google return a refresh token on every sign-in.
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
  });
  return { url: `${AUTH_URL}?${params}`, oauth };
}

async function tokenRequest(body: Record<string, string>): Promise<Json> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok || !isObj(json)) {
    const reason = isObj(json) ? str(json, "error") : undefined;
    throw new GoogleAuthError(reason ?? `token endpoint returned ${res.status}`);
  }
  return json;
}

/** Claims from an ID token that came straight from Google's token endpoint over TLS,
 *  which OpenID Connect allows the client to use without checking the signature. */
function idTokenClaims(idToken: string | undefined): Json {
  const payload = idToken?.split(".")[1];
  if (!payload) return {};
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return isObj(claims) ? claims : {};
  } catch {
    return {};
  }
}

export async function finishSignIn(cfg: AuthConfig, code: string, verifier: string, redirectUri: string): Promise<Session> {
  const t = await tokenRequest({
    code,
    code_verifier: verifier,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
  const access = str(t, "access_token");
  if (!access) throw new GoogleAuthError("no access token");
  const granted = (str(t, "scope") ?? "").split(" ");
  if (!granted.includes(CALENDAR_SCOPE)) throw new GoogleAuthError("calendar_scope_denied");
  const claims = idTokenClaims(str(t, "id_token"));
  return {
    name: str(claims, "given_name") ?? str(claims, "name") ?? "",
    email: str(claims, "email") ?? "",
    access,
    expires: Date.now() + (Number(t.expires_in) || 3600) * 1000,
    refresh: str(t, "refresh_token"),
    canWrite: true,
  };
}

/** A session whose access token is good for at least another minute, refreshing it if needed. */
export async function freshSession(cfg: AuthConfig, s: Session): Promise<Session> {
  if (s.expires - Date.now() > 60_000) return s;
  if (!s.refresh) throw new GoogleAuthError("expired");
  const t = await tokenRequest({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    refresh_token: s.refresh,
    grant_type: "refresh_token",
  });
  const access = str(t, "access_token");
  if (!access) throw new GoogleAuthError("no access token");
  return { ...s, access, expires: Date.now() + (Number(t.expires_in) || 3600) * 1000 };
}

export async function revoke(token: string): Promise<void> {
  await fetch(REVOKE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
    cache: "no-store",
  }).catch(() => undefined);
}

// ----- calendar -----

export interface CalendarItem {
  /** Name of the calendar the event came from; empty for the primary calendar. */
  calendar: string;
  /** Position of that calendar in the list, 0 for the primary one. */
  source: number;
  /** Id of that calendar, for updating its events. */
  calendarId: string;
  item: unknown;
}

/** A calendar the user can add events to. */
export interface WritableCalendar {
  id: string;
  name: string;
  primary: boolean;
  timeZone: string;
}

export interface CalendarPage {
  timeZone: string;
  items: CalendarItem[];
  writable: WritableCalendar[];
}

interface CalendarRef {
  id: string;
  name: string;
  primary: boolean;
  timeZone?: string;
  shown: boolean;
  writable: boolean;
}

async function getJson(url: string, access: string): Promise<Json> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${access}` }, cache: "no-store" });
  if (res.status === 401) throw new GoogleAuthError("unauthorized");
  if (!res.ok) throw new Error(`Calendar API returned ${res.status} for ${url.split("?")[0]}`);
  const json: unknown = await res.json();
  if (!isObj(json)) throw new Error("Calendar API returned an unexpected body");
  return json;
}

const PRIMARY_ONLY: CalendarRef = { id: "primary", name: "", primary: true, shown: true, writable: true };

/** Every calendar in the user's list. Sessions from before the calendar-list permission
 *  was added fall back to the primary calendar alone. */
async function calendarList(access: string): Promise<CalendarRef[]> {
  let json: Json;
  try {
    json = await getJson(`${API}/users/me/calendarList?minAccessRole=reader&maxResults=250`, access);
  } catch (err) {
    if (err instanceof GoogleAuthError) throw err;
    return [PRIMARY_ONLY];
  }
  const items = Array.isArray(json.items) ? json.items.filter(isObj) : [];
  const all = items
    .map((c) => ({
      id: str(c, "id") ?? "",
      name: str(c, "summaryOverride") ?? str(c, "summary") ?? "",
      primary: c.primary === true,
      timeZone: str(c, "timeZone"),
      shown: c.primary === true || (c.selected === true && c.hidden !== true),
      writable: c.accessRole === "owner" || c.accessRole === "writer",
    }))
    .filter((c) => c.id && !NO_PLACE_CALENDAR.test(c.id));
  all.sort((a, b) => Number(b.primary) - Number(a.primary));
  return all.length > 0 ? all : [PRIMARY_ONLY];
}

/** The calendars ticked in the user's Google Calendar sidebar. */
function shownCalendars(all: CalendarRef[]): CalendarRef[] {
  const shown = all.filter((c) => c.shown);
  return shown.length > 0 ? shown.slice(0, MAX_CALENDARS) : [PRIMARY_ONLY];
}

/** Shown calendars the user may add events to, primary first. */
function writableCalendars(all: CalendarRef[], fallbackZone: string): WritableCalendar[] {
  return all
    .filter((c) => c.shown && c.writable)
    .map((c) => ({ id: c.id, name: c.name, primary: c.primary, timeZone: c.timeZone ?? fallbackZone }));
}

/** Upcoming events from every shown calendar, recurring events expanded, in start order.
 *  An event that sits on two calendars (an invite copied to a shared one) appears once. */
export async function upcomingEvents(access: string, days: number): Promise<CalendarPage> {
  const now = new Date();
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + days * 86_400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  });
  const all = await calendarList(access);
  const calendars = shownCalendars(all);
  const pages = await Promise.all(
    calendars.map(async (cal) => {
      try {
        return { cal, json: await getJson(`${API}/calendars/${encodeURIComponent(cal.id)}/events?${params}`, access) };
      } catch (err) {
        // One broken subscribed calendar shouldn't hide all the others.
        if (err instanceof GoogleAuthError || cal.primary) throw err;
        return { cal, json: {} };
      }
    }),
  );

  const primary = pages.find((p) => p.cal.primary);
  const timeZone = (primary && str(primary.json, "timeZone")) ?? primary?.cal.timeZone ?? "UTC";
  const seen = new Set<string>();
  const items: CalendarItem[] = [];
  for (const [source, { cal, json }] of pages.entries()) {
    for (const item of Array.isArray(json.items) ? json.items : []) {
      if (!isObj(item)) continue;
      const start = isObj(item.start) ? (str(item.start, "dateTime") ?? str(item.start, "date") ?? "") : "";
      const key = `${str(item, "iCalUID") ?? str(item, "id")}|${start}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ calendar: cal.primary ? "" : cal.name, source, calendarId: cal.id, item });
    }
  }
  items.sort((a, b) => startMs(a.item) - startMs(b.item));
  return { timeZone, items, writable: writableCalendars(all, timeZone) };
}

/** The writable calendar with this id, or null if the user can't add events to it. */
export async function writableCalendar(access: string, id: string): Promise<WritableCalendar | null> {
  const all = await calendarList(access);
  const primary = all.find((c) => c.primary);
  const fallbackZone = primary?.timeZone ?? "UTC";
  return writableCalendars(all, fallbackZone).find((c) => c.id === id) ?? null;
}

export class CalendarWriteError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Inserts an event and returns Google's copy of it. With notify, Google emails each guest an invite. */
export async function insertEvent(access: string, calendarId: string, event: Json, notify: boolean): Promise<Json> {
  const params = new URLSearchParams({ sendUpdates: notify ? "all" : "none" });
  const res = await fetch(`${API}/calendars/${encodeURIComponent(calendarId)}/events?${params}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
    body: JSON.stringify(event),
    cache: "no-store",
  });
  if (res.status === 401) throw new GoogleAuthError("unauthorized");
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok || !isObj(json)) {
    const err = isObj(json) && isObj(json.error) ? str(json.error, "message") : undefined;
    throw new CalendarWriteError(err ?? `Calendar API returned ${res.status}`, res.status);
  }
  return json;
}

function startMs(item: unknown): number {
  const start = isObj(item) && isObj(item.start) ? item.start : {};
  return Date.parse(str(start, "dateTime") ?? str(start, "date") ?? "") || 0;
}

/** Marks an event done, or not done, with a private property on the event that holds the time
 *  it was done. A patch merges into the event's other private properties, and null removes the key. */
export async function setEventDone(access: string, calendarId: string, eventId: string, done: boolean): Promise<void> {
  const url = `${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}?sendUpdates=none`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
    body: JSON.stringify({ extendedProperties: { private: { mmDone: done ? String(Date.now()) : null } } }),
    cache: "no-store",
  });
  if (res.status === 401) throw new GoogleAuthError("unauthorized");
  if (!res.ok) {
    const json: unknown = await res.json().catch(() => null);
    const err = isObj(json) && isObj(json.error) ? str(json.error, "message") : undefined;
    throw new CalendarWriteError(err ?? `Calendar API returned ${res.status}`, res.status);
  }
}

/** The organiser can't tell anyone: they don't run the event, or nobody else is on it. */
export class CannotTellError extends Error {}

const escapeHtml = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** Marks an event done and tells its guests, in one update. A calendar event can't carry a
 *  message, so the note goes in the description and Google emails everyone the change. Only
 *  the organiser can edit an event for others, and each event is told once. Returns how many
 *  guests Google was asked to email. */
export async function completeAndTell(access: string, calendarId: string, eventId: string, who: string): Promise<number> {
  const url = `${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
  const headers = { Authorization: `Bearer ${access}` };
  const read = await fetch(url, { headers, cache: "no-store" });
  if (read.status === 401) throw new GoogleAuthError("unauthorized");
  const event: unknown = await read.json().catch(() => null);
  if (!read.ok || !isObj(event)) throw new CalendarWriteError(`Calendar API returned ${read.status}`, read.status);

  const attendees = Array.isArray(event.attendees) ? event.attendees.filter(isObj) : [];
  const guests = attendees.filter((a) => a.self !== true && a.resource !== true);
  const organiser = isObj(event.organizer) && event.organizer.self === true;
  if (!organiser || guests.length === 0) throw new CannotTellError("not_organiser");
  const priv = isObj(event.extendedProperties) && isObj(event.extendedProperties.private) ? event.extendedProperties.private : {};
  if (str(priv, "mmTold") === "1") {
    await setEventDone(access, calendarId, eventId, true);
    return 0;
  }

  // Descriptions written in Google Calendar's editor are HTML; plain ones use newlines.
  const note = `✓ Marked completed by ${who} (Mission Map)`;
  const existing = str(event, "description") ?? "";
  const html = /<[a-z][\s\S]*>/i.test(existing);
  const description = !existing ? note : html ? `${existing}<br><br>${escapeHtml(note)}` : `${existing}\n\n${note}`;

  const res = await fetch(`${url}?sendUpdates=all`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ description, extendedProperties: { private: { mmDone: String(Date.now()), mmTold: "1" } } }),
    cache: "no-store",
  });
  if (res.status === 401) throw new GoogleAuthError("unauthorized");
  if (!res.ok) throw new CalendarWriteError(`Calendar API returned ${res.status}`, res.status);
  return guests.length;
}
