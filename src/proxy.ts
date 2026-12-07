/**
 * ログインしていない人を、ログイン画面へ移動させる（画面と Server Action の入口）。
 * Server Action と Route Handler は、この外でも中で必ずログインを確かめる（requireUser）。
 *
 * 対象外：ログインの処理（/api/auth）、ログイン画面、毎日の同期（/api/sync。CRON_SECRET で確かめる）、静的ファイル
 */
export { auth as proxy } from "@/auth";

export const config = {
  matcher: ["/((?!api/auth|api/sync|login|_next/static|_next/image|favicon.ico).*)"],
};
