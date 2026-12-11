import { NextResponse, type NextRequest } from "next/server";
import {
  authConfig,
  cookieOptions,
  CALLBACK_PATH,
  finishSignIn,
  GoogleAuthError,
  isOAuthState,
  OAUTH_COOKIE,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
} from "@/lib/google";
import { seal, unseal } from "@/lib/session";

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const home = (error?: string) => {
    const res = NextResponse.redirect(new URL(error ? `/?auth_error=${encodeURIComponent(error)}` : "/", origin));
    res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth" });
    return res;
  };

  const cfg = authConfig();
  if (!cfg) return home("not_configured");

  const params = request.nextUrl.searchParams;
  if (params.get("error")) return home(params.get("error") ?? "denied");

  const oauth = await unseal(request.cookies.get(OAUTH_COOKIE)?.value, cfg.secret);
  const code = params.get("code");
  if (!isOAuthState(oauth) || !code || params.get("state") !== oauth.state) return home("state_mismatch");

  try {
    const session = await finishSignIn(cfg, code, oauth.verifier, origin + CALLBACK_PATH);
    const res = home();
    res.cookies.set(SESSION_COOKIE, await seal(session, cfg.secret), cookieOptions(request.nextUrl.protocol === "https:", "/", SESSION_MAX_AGE));
    return res;
  } catch (err) {
    return home(err instanceof GoogleAuthError ? err.message : "sign_in_failed");
  }
}
