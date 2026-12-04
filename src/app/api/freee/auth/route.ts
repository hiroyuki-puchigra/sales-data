import { NextResponse, type NextRequest } from "next/server";
import { authorizeUrl } from "@/lib/freee";

/**
 * freeeの許可画面へ移動する（初回認証・再認証用）。ブラウザで開く。
 * Phase 5でログイン（Auth.js）を入れるまでは、手元（npm run dev）でだけ使えるようにしておく。
 */
export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "ログイン機能ができるまで、本番では使えません" }, { status: 403 });
  }

  const state = crypto.randomUUID();
  const redirectUri = new URL("/api/freee/callback", request.nextUrl.origin).toString();
  const res = NextResponse.redirect(authorizeUrl(redirectUri, state));
  res.cookies.set("freee_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/api/freee",
    maxAge: 600,
  });
  return res;
}
