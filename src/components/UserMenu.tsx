import { io } from "next/cache";
import { auth, signOut } from "@/auth";

/** ヘッダー右上：ログイン中のメールアドレスとログアウト */
export async function UserMenu() {
  // auth() はクッキーを読む前に現在時刻を使う。先に io() で「リクエストのときに動く」と知らせる
  await io();
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return null;
  return (
    <form
      className="ml-auto flex items-center gap-2 text-xs text-slate-500"
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/login" });
      }}
    >
      <span className="hidden lg:inline">{email}</span>
      <button className="whitespace-nowrap rounded border border-slate-300 px-2 py-1 text-slate-600 hover:bg-slate-50">ログアウト</button>
    </form>
  );
}
