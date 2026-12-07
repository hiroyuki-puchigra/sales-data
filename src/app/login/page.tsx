import { Suspense } from "react";
import { signIn } from "@/auth";

export const metadata = { title: "ログイン｜売上・粗利ダッシュボード" };

/** Auth.js がエラーのときに付ける ?error= の値ごとの説明 */
const ERRORS: Record<string, string> = {
  AccessDenied: "このGoogleアカウントでは使えません。許可されたメールアドレスでログインしてください。",
  Configuration: "ログインの設定に問題があります（環境変数を確認してください）。",
  Verification: "ログインの有効期限が切れました。もう一度お試しください。",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-16">
      <div className="space-y-1 text-center">
        <h1 className="text-lg font-bold text-slate-900">売上・粗利ダッシュボード</h1>
        <p className="text-sm text-slate-500">許可されたGoogleアカウントでログインしてください。</p>
      </div>
      <Suspense fallback={<div className="h-10" />}>
        <LoginForm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** ログイン後に戻る先。同じサイトの中のパスだけにする（外のサイトへ飛ばさない） */
const safePath = (v: string | undefined) => (v && v.startsWith("/") && !v.startsWith("//") ? v : "/");

async function LoginForm({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const error = first(params.error);
  let callbackUrl = first(params.callbackUrl);
  // proxy からは「http://…/path」の形で来るので、パスだけにする
  if (callbackUrl && /^https?:\/\//.test(callbackUrl)) {
    try {
      const u = new URL(callbackUrl);
      callbackUrl = u.pathname + u.search;
    } catch {
      callbackUrl = "/";
    }
  }
  const redirectTo = safePath(callbackUrl);

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-inset ring-rose-200">
          {ERRORS[error] ?? "ログインできませんでした。もう一度お試しください。"}
        </p>
      )}
      <form
        action={async () => {
          "use server";
          await signIn("google", { redirectTo });
        }}
      >
        <button className="w-full rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-700">
          Googleでログイン
        </button>
      </form>
    </div>
  );
}
