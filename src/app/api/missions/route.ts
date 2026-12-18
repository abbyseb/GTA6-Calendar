import { connection, NextResponse, type NextRequest } from "next/server";
import { parseEvent, peopleFrom, toMission, toUnplaced, type MissionsResponse } from "@/lib/calendar";
import { geocode, geocodeAll, looksOnline } from "@/lib/geocode";
import {
  authConfig,
  CalendarWriteError,
  CannotTellError,
  completeAndTell,
  cookieOptions,
  freshSession,
  GoogleAuthError,
  insertEvent,
  isObj,
  isSession,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  setEventDone,
  str,
  upcomingEvents,
  writableCalendar,
  type AuthConfig,
  type Session,
} from "@/lib/google";
import { eventBody, locationLine, parseNewMission, type CreateResponse } from "@/lib/newMission";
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
    const events = page.items.map((i) => parseEvent(i.item, page.timeZone, i.calendar, i.source, i.calendarId)).filter((e) => e !== null);
    const places = await geocodeAll(events.filter((e) => !e.coords).map((e) => e.location));

    const missions = [];
    const unplaced = [];
    for (const ev of events) {
      const coords = ev.coords ?? places.get(ev.location);
      if (coords) missions.push(toMission(ev, coords));
      else unplaced.push(toUnplaced(ev));
    }

    const res = json({
      status: "ok",
      user: { name: session.name, email: session.email },
      missions,
      unplaced,
      days: DAYS,
      canWrite: session.canWrite === true,
      calendars: page.writable,
      people: peopleFrom(page.items.map((i) => i.item)),
    });
    return keepSession(res, request, cfg, session, stored);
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

async function keepSession<T extends NextResponse>(res: T, request: NextRequest, cfg: AuthConfig, session: Session, stored: Session): Promise<T> {
  if (session !== stored) {
    res.cookies.set(SESSION_COOKIE, await seal(session, cfg.secret), cookieOptions(request.nextUrl.protocol === "https:", "/", SESSION_MAX_AGE));
  }
  return res;
}

const reply = (body: CreateResponse, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Creates a mission as an event in the user's Google Calendar, inviting any tagged people. */
export async function POST(request: NextRequest) {
  await connection();
  const cfg = authConfig();
  if (!cfg) return reply({ status: "error", message: "Google sign-in isn't set up" }, 503);
  // The session cookie is SameSite=Lax, which already keeps it off cross-site POSTs; checking
  // the Origin as well means no other site can make events in the user's calendar.
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return reply({ status: "error", message: "Request came from another site" }, 403);
  }
  const stored = await unseal(request.cookies.get(SESSION_COOKIE)?.value, cfg.secret);
  if (!isSession(stored)) return reply({ status: "error", message: "Sign in with Google first", signIn: true }, 401);
  if (stored.canWrite !== true) {
    return reply({ status: "error", message: "Sign in again so Mission Map can add events to your calendar", signIn: true }, 403);
  }

  const parsed = parseNewMission(await request.json().catch(() => null));
  if (!parsed.ok) return reply({ status: "error", message: parsed.error }, 400);
  const m = parsed.mission;

  try {
    const session = await freshSession(cfg, stored);
    const calendar = await writableCalendar(session.access, m.calendarId);
    if (!calendar) return reply({ status: "error", message: "You can't add events to that calendar" }, 400);

    const where = locationLine(m);
    const coords = m.coords ?? (where && !looksOnline(where) ? await geocode(where).catch(() => null) : null);
    const created = await insertEvent(session.access, calendar.id, eventBody(m, calendar.timeZone, coords), m.notify);

    const ev = parseEvent(created, calendar.timeZone, calendar.primary ? "" : calendar.name, 0, calendar.id);
    const invited = m.notify ? m.guests.length : 0;
    const body: CreateResponse = ev
      ? { status: "ok", mission: coords ? toMission(ev, coords) : null, unplaced: coords ? null : toUnplaced(ev), invited }
      : { status: "ok", mission: null, unplaced: null, invited };
    return keepSession(reply(body), request, cfg, session, stored);
  } catch (err) {
    if (err instanceof GoogleAuthError) {
      return reply({ status: "error", message: "Your Google sign-in expired. Sign in again.", signIn: true }, 401);
    }
    if (err instanceof CalendarWriteError && err.status === 403) {
      return reply({ status: "error", message: "Google refused: sign in again and allow Mission Map to add events", signIn: true }, 403);
    }
    console.error("Creating event failed", err);
    return reply({ status: "error", message: "Couldn't save to Google Calendar. Try again in a moment." }, 502);
  }
}

/** Marks one of the user's missions done, or not done, on its Google Calendar event. */
export async function PATCH(request: NextRequest) {
  await connection();
  const cfg = authConfig();
  if (!cfg) return reply({ status: "error", message: "Google sign-in isn't set up" }, 503);
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    return reply({ status: "error", message: "Request came from another site" }, 403);
  }
  const stored = await unseal(request.cookies.get(SESSION_COOKIE)?.value, cfg.secret);
  if (!isSession(stored)) return reply({ status: "error", message: "Sign in with Google first", signIn: true }, 401);
  if (stored.canWrite !== true) {
    return reply({ status: "error", message: "Sign in again so Mission Map can save completed missions", signIn: true }, 403);
  }

  const body: unknown = await request.json().catch(() => null);
  const calendarId = isObj(body) ? str(body, "calendarId") : undefined;
  const eventId = isObj(body) ? str(body, "eventId") : undefined;
  if (!calendarId || !eventId || !isObj(body) || typeof body.done !== "boolean") {
    return reply({ status: "error", message: "Missing mission details" }, 400);
  }

  try {
    const session = await freshSession(cfg, stored);
    let told = 0;
    if (body.done && body.notify === true) told = await completeAndTell(session.access, calendarId, eventId, session.name || session.email);
    else await setEventDone(session.access, calendarId, eventId, body.done);
    return keepSession(NextResponse.json({ status: "ok", told }, { headers: { "Cache-Control": "no-store" } }), request, cfg, session, stored);
  } catch (err) {
    if (err instanceof GoogleAuthError) {
      return reply({ status: "error", message: "Your Google sign-in expired. Sign in again.", signIn: true }, 401);
    }
    if (err instanceof CannotTellError) {
      return reply({ status: "error", message: "Only the organiser can tell the guests of an event" }, 400);
    }
    if (err instanceof CalendarWriteError && (err.status === 403 || err.status === 404)) {
      return reply({ status: "error", message: "Google won't let Mission Map change that event" }, 403);
    }
    console.error("Marking mission done failed", err);
    return reply({ status: "error", message: "Couldn't save that. Try again in a moment." }, 502);
  }
}
