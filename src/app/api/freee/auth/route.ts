import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/auth";
import { authorizeUrl } from "@/lib/freee";

/**
 * freeeの許可画面へ移動する（初回認証・再認証用）。ブラウザで開く。
 * ログインしている人だけが使える（proxy.ts に加えて、ここでも確かめる）。
 */
export async function GET(request: NextRequest) {
  try {
    await requireUser();
  } catch {
    return Response.json({ error: "ログインしてください" }, { status: 401 });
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
