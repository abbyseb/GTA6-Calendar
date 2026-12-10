import { NextResponse, type NextRequest } from "next/server";
import { authConfig, cookieOptions, CALLBACK_PATH, OAUTH_COOKIE, startSignIn } from "@/lib/google";
import { seal } from "@/lib/session";

export async function GET(request: NextRequest) {
  const cfg = authConfig();
  if (!cfg) {
    return new NextResponse("Google sign-in is not set up. See README: Google sign-in setup.", { status: 503 });
  }
  const origin = request.nextUrl.origin;
  const { url, oauth } = await startSignIn(cfg, origin + CALLBACK_PATH);
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_COOKIE, await seal(oauth, cfg.secret), cookieOptions(request.nextUrl.protocol === "https:", "/api/auth", 600));
  return res;
}
