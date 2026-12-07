/**
 * ログイン（Auth.js v5、Googleアカウント）。
 * ALLOWED_EMAILS（カンマ区切り）に入っているメールアドレスの人だけがログインできる。
 * 必要な環境変数：AUTH_SECRET / AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET / ALLOWED_EMAILS
 */
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAllowedEmail } from "@/lib/allowed";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  pages: { signIn: "/login", error: "/login" },
  session: { strategy: "jwt", maxAge: 30 * 24 * 3600 },
  callbacks: {
    /** Google で確認済みのメールアドレスが、許可した一覧にあるときだけログインさせる */
    signIn({ profile }) {
      return profile?.email_verified === true && isAllowedEmail(profile.email);
    },
    /** proxy.ts で使う：ログインしていなければログイン画面へ */
    authorized({ auth }) {
      return isAllowedEmail(auth?.user?.email);
    },
  },
});

/** Server Action・Route Handler の中で呼ぶ。ログインしていない、または許可されていない人なら例外にする */
export async function requireUser(): Promise<{ email: string }> {
  const session = await auth();
  const email = session?.user?.email;
  if (!email || !isAllowedEmail(email)) throw new Error("ログインしてください（ログインの期限が切れた可能性があります）");
  return { email };
}
