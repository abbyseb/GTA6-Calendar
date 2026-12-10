import { connection, NextResponse, type NextRequest } from "next/server";
import { parseEvent, toMission, toUnplaced, type MissionsResponse } from "@/lib/calendar";
import { geocodeAll } from "@/lib/geocode";
import {
  authConfig,
  cookieOptions,
  freshSession,
  GoogleAuthError,
  isSession,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  upcomingEvents,
} from "@/lib/google";
import { seal, unseal } from "@/lib/session";

const DAYS = 30;

const json = (body: MissionsResponse) => NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });

/** The signed-in user's upcoming events as missions, or { status: "demo" } when signed out. */
export async function GET(request: NextRequest) {
  // Answer per request: the env and the session cookie are only known at request time.
  await connection();
  const cfg = authConfig();
  if (!cfg) return json({ status: "demo", configured: false });

  const stored = await unseal(request.cookies.get(SESSION_COOKIE)?.value, cfg.secret);
  if (!isSession(stored)) return json({ status: "demo", configured: true });

  try {
    const session = await freshSession(cfg, stored);
    const page = await upcomingEvents(session.access, DAYS);
    const events = page.items.map((i) => parseEvent(i.item, page.timeZone, i.calendar, i.source)).filter((e) => e !== null);
    const places = await geocodeAll(events.map((e) => e.location));

    const missions = [];
    const unplaced = [];
    for (const ev of events) {
      const coords = places.get(ev.location);
      if (coords) missions.push(toMission(ev, coords));
      else unplaced.push(toUnplaced(ev));
    }

    const res = json({ status: "ok", user: { name: session.name, email: session.email }, missions, unplaced, days: DAYS });
    if (session !== stored) {
      res.cookies.set(SESSION_COOKIE, await seal(session, cfg.secret), cookieOptions(request.nextUrl.protocol === "https:", "/", SESSION_MAX_AGE));
    }
    return res;
  } catch (err) {
    if (err instanceof GoogleAuthError) {
      const res = json({ status: "demo", configured: true, notice: "Your Google sign-in expired. Sign in again." });
      res.cookies.delete(SESSION_COOKIE);
      return res;
    }
    console.error("Loading calendar failed", err);
    return json({ status: "error", message: "Couldn't load your calendar. Try again in a moment." });
  }
}
