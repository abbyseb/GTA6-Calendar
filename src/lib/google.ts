// Google OAuth (authorization code + PKCE) and Calendar API calls, server side only.
// Plain fetch keeps the app free of an auth library for one provider and one scope.

import { randomToken, sha256B64url } from "@/lib/session";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

/** Read-only access to event details; the app never writes to the calendar. */
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
const SCOPES = ["openid", "email", "profile", CALENDAR_SCOPE].join(" ");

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

export interface CalendarPage {
  timeZone: string;
  items: unknown[];
}

/** Upcoming events on the primary calendar, recurring events expanded, in start order. */
export async function upcomingEvents(access: string, days: number): Promise<CalendarPage> {
  const now = new Date();
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + days * 86_400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  });
  const res = await fetch(`${EVENTS_URL}?${params}`, {
    headers: { Authorization: `Bearer ${access}` },
    cache: "no-store",
  });
  if (res.status === 401) throw new GoogleAuthError("unauthorized");
  if (!res.ok) throw new Error(`Calendar API returned ${res.status}`);
  const json: unknown = await res.json();
  if (!isObj(json)) throw new Error("Calendar API returned an unexpected body");
  return {
    timeZone: str(json, "timeZone") ?? "UTC",
    items: Array.isArray(json.items) ? json.items : [],
  };
}
