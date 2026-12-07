"use server";

/**
 * 画面から呼ぶ書き込み（Server Actions）。書き込んだら updateTag("sheets") でキャッシュを捨て、すぐ画面に反映する。
 *
 * 注意：Server Action は画面を通さずに POST で直接呼べる。ログイン（Auth.js）は Phase 5 で入れるので、
 * それまでは本番（NODE_ENV=production）では書き込みを止めておく。Phase 5 で canWrite() をログインの確認に置き換える。
 */
import { updateTag } from "next/cache";
import { DEFAULT_TARGETS, runIngest, type IngestSummary } from "@/lib/ingest";
import { assignExpenses, mergeClient, mergeVendor, unmergeVendor, updateClient } from "@/lib/mutations";
import { isCategory, type Allocation } from "@/lib/vendors";

export type ActionResult = { ok: boolean; message: string };

function canWrite(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error("ログインの仕組み（Phase 5）ができるまで、本番では書き込めません");
  }
}

async function run(fn: () => Promise<string>): Promise<ActionResult> {
  try {
    canWrite();
    const message = await fn();
    updateTag("sheets");
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");

/** 経費の振り分けを保存する（ids はカンマ区切り。配分は clientId と ratio を同じ順で複数） */
export async function saveAssignment(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const ids = str(form.get("ids")).split(",").filter(Boolean);
    const category = str(form.get("category"));
    if (!isCategory(category)) throw new Error("category を選んでください");
    const clientIds = form.getAll("clientId").map(str);
    const ratios = form.getAll("ratio").map((v) => Number(str(v)));
    const allocation: Allocation = clientIds
      .map((clientId, i) => ({ clientId, ratio: clientIds.length === 1 ? 1 : ratios[i] }))
      .filter((a) => a.clientId);
    if (category === "原価" && allocation.length > 1 && allocation.some((a) => !(a.ratio > 0))) {
      throw new Error("配分の割合を入れてください");
    }
    const r = await assignExpenses({
      ids,
      category,
      allocation,
      confirm: form.get("confirm") === "on",
      remember: form.get("remember") === "on",
    });
    return `${r.updated}件を「${category}」にしました`;
  });
}

export async function saveVendorMerge(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const alias = str(form.get("alias"));
    const target = str(form.get("target"));
    if (!target || target === alias) {
      await unmergeVendor(alias);
      return `「${alias}」の名寄せを外しました`;
    }
    await mergeVendor(alias, target);
    return `「${alias}」を「${target}」と同じ取引先にしました`;
  });
}

export async function saveClient(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const id = str(form.get("id"));
    await updateClient({
      id,
      name: str(form.get("name")),
      keys: str(form.get("keys")),
      color: str(form.get("color")),
      note: str(form.get("note")),
    });
    return `${id} を保存しました`;
  });
}

export async function saveClientMerge(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return run(async () => {
    const from = str(form.get("from"));
    const to = str(form.get("to"));
    if (!to) throw new Error("まとめる先のクライアントを選んでください");
    const r = await mergeClient(from, to);
    return `${from} を ${to} にまとめました（売上${r.sales}行・経費${r.expenses}行を付け替え）`;
  });
}

export type SyncResult = ActionResult & { results?: IngestSummary[] };

/** 「今すぐ同期」：Driveとfreeeから取り込む（新しいファイル・変わったファイルだけ読む） */
export async function syncNow(): Promise<SyncResult> {
  let results: IngestSummary[] = [];
  const r = await run(async () => {
    results = await runIngest({ targets: DEFAULT_TARGETS });
    const imported = results.reduce((s, x) => s + x.imported, 0);
    const errors = results.reduce((s, x) => s + x.errors, 0);
    return `取り込み ${imported}件${errors ? ` / エラー ${errors}件` : ""}`;
  });
  return { ...r, results };
}
