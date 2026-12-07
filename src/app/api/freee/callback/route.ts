import type { NextRequest } from "next/server";
import { requireUser } from "@/auth";
import { exchangeCode, freeeCompanyId, freeeGet } from "@/lib/freee";

const page = (status: number, title: string, body: string) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><title>${title}</title>` +
      `<body style="font-family:sans-serif;max-width:40rem;margin:3rem auto;line-height:1.7">` +
      `<h1 style="font-size:1.25rem">${title}</h1><p>${body}</p></body>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** freeeの許可画面から戻ってくる先。トークンを「設定」シートに保存する */
export async function GET(request: NextRequest) {
  try {
    await requireUser();
  } catch {
    return page(401, "ログインしてください", "ダッシュボードにログインしてから、/api/freee/auth を開き直してください。");
  }

  const params = request.nextUrl.searchParams;
  const error = params.get("error");
  if (error) return page(400, "認証がキャンセルされました", escape(error));

  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state || state !== request.cookies.get("freee_oauth_state")?.value) {
    return page(400, "認証に失敗しました", "画面の有効期限が切れたか、別の画面から開かれました。/api/freee/auth からやり直してください。");
  }

  try {
    const redirectUri = new URL("/api/freee/callback", request.nextUrl.origin).toString();
    await exchangeCode(code, redirectUri);

    // 設定した事業所IDで本当に読めるかを確かめる
    const expected = freeeCompanyId();
    const { companies } = await freeeGet<{ companies: { id: number; display_name: string }[] }>("/api/1/companies");
    const company = companies.find((c) => c.id === expected);
    if (!company) {
      const list = companies.map((c) => `${escape(c.display_name)}（${c.id}）`).join("、");
      return page(400, "事業所が見つかりません", `FREEE_COMPANY_ID の事業所にアクセスできません。許可された事業所：${list || "なし"}`);
    }

    const res = page(200, "freeeと連携しました", `事業所「${escape(company.display_name)}」のデータを読み取れるようになりました。この画面は閉じて大丈夫です。`);
    res.headers.append("Set-Cookie", "freee_oauth_state=; Path=/api/freee; Max-Age=0");
    return res;
  } catch (e) {
    return page(500, "認証に失敗しました", escape(e instanceof Error ? e.message : String(e)));
  }
}
