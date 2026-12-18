import { connection, NextResponse, type NextRequest } from "next/server";
import { reversePlace, searchPlaces, type PlacesResponse } from "@/lib/geocode";
import { authConfig, isSession, SESSION_COOKIE } from "@/lib/google";
import { unseal } from "@/lib/session";

const json = (body: PlacesResponse, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

function point(lon: string | null, lat: string | null): [number, number] | null {
  const x = Number(lon);
  const y = Number(lat);
  if (!lon || !lat || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) return null;
  return [x, y];
}

/** Place search for the new-mission form: ?q=text (near ?lon&lat), or ?at=1 with lon&lat for a dropped pin.
 *  Signed-in users only, so the app isn't an open relay to Photon's free service. */
export async function GET(request: NextRequest) {
  await connection();
  const cfg = authConfig();
  const session = cfg ? await unseal(request.cookies.get(SESSION_COOKIE)?.value, cfg.secret) : null;
  if (!isSession(session)) return json({ status: "error", message: "Sign in to search places" }, 401);

  const params = request.nextUrl.searchParams;
  const at = point(params.get("lon"), params.get("lat"));
  try {
    if (params.get("at")) {
      if (!at) return json({ status: "error", message: "No spot given" }, 400);
      const hit = await reversePlace(at);
      return json({ status: "ok", places: hit ? [hit] : [] });
    }
    const q = (params.get("q") ?? "").trim().slice(0, 200);
    if (q.length < 3) return json({ status: "ok", places: [] });
    return json({ status: "ok", places: await searchPlaces(q, at) });
  } catch (err) {
    console.error("Place search failed", err);
    return json({ status: "error", message: "Place search isn't answering. Try again, or pick the spot on the map." }, 502);
  }
}
