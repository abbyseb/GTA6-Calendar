import { NextResponse, type NextRequest } from "next/server";
import { authConfig, isSession, revoke, SESSION_COOKIE } from "@/lib/google";
import { unseal } from "@/lib/session";

// POST only, so a link or image on another site can't sign the user out.
export async function POST(request: NextRequest) {
  const cfg = authConfig();
  const session = cfg ? await unseal(request.cookies.get(SESSION_COOKIE)?.value, cfg.secret) : null;
  // Revoking the refresh token also ends the app's access in the user's Google account.
  if (isSession(session)) await revoke(session.refresh ?? session.access);
  const res = new NextResponse(null, { status: 204 });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
