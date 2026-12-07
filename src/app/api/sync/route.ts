import { DEFAULT_TARGETS, isTargetKey, runIngest } from "@/lib/ingest";

export const maxDuration = 300;

/**
 * 取り込みを実行する。Vercel Cron（GET）から毎日 18:00 UTC＝日本時間 3:00 に呼ぶ（vercel.json）。
 * Vercel は CRON_SECRET を設定しておくと、それを Authorization ヘッダーに付けて呼ぶ。
 * Authorization: Bearer ${CRON_SECRET} が必要。
 * 例：/api/sync?targets=hojin_sales&limit=3
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const targets = params.get("targets")?.split(",").filter(isTargetKey);
  const limit = Number(params.get("limit")) || undefined;

  const results = await runIngest({
    targets: targets?.length ? targets : DEFAULT_TARGETS,
    limit,
    force: params.get("force") === "1",
  });
  return Response.json({ results });
}
