/**
 * 経費の振り分け画面・データ管理画面で使うデータを読み込む（集計用の data.ts より多くの列を使う）。
 * data.ts と同じく数分だけキャッシュし、書き込んだら updateTag("sheets") で捨てる。
 */
import { cacheLife, cacheTag } from "next/cache";
import type { Row } from "./sheets";
import { CORE_SHEETS, loadSheets } from "./snapshot";
import { parseAllocation, parseVendorRule, VendorIndex, vendorKey, type Allocation, type VendorRule } from "./vendors";

const str = (v: unknown) => (v == null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[,¥]/g, "")) || 0);
const bool = (v: unknown) => v === true || String(v).toUpperCase() === "TRUE";

export type ExpenseItem = {
  id: string;
  entity: string;
  issueDate: string;
  month: string;
  vendorRaw: string;
  /** 名寄せした取引先（取引先ルールの代表の表記） */
  vendor: string;
  vendorKey: string;
  project: string;
  amountExTax: number;
  amountInTax: number;
  category: string;
  clientId: string;
  allocation: Allocation | null;
  needsReview: boolean;
  reviewReason: string;
  isInternal: boolean;
  fileUrl: string;
  fileName: string;
};

export type ClientItem = { id: string; name: string; keys: string; color: string; note: string };

export type ExpenseWork = {
  expenses: ExpenseItem[];
  rules: VendorRule[];
  clients: ClientItem[];
};

/** 振り分けが済んでいない経費（未分類か、読み取りの要確認） */
export const isUnassigned = (e: Pick<ExpenseItem, "category" | "needsReview">) =>
  e.category === "未分類" || e.needsReview;

function toClients(rows: Row[]): ClientItem[] {
  return rows
    .filter((r) => str(r.client_id))
    .map((r) => ({
      id: str(r.client_id),
      name: str(r["表示名"]) || str(r.client_id),
      keys: str(r["名寄せキー"]),
      color: str(r["表示色"]) || "#64748b",
      note: str(r["備考"]),
    }));
}

export async function loadExpenseWork(): Promise<ExpenseWork> {
  "use cache";
  cacheLife("minutes");
  cacheTag("sheets");

  const snap = await loadSheets(CORE_SHEETS);
  const expense = { rows: snap.expense };
  const clients = toClients(snap.clients);
  const rules = snap.vendorRules.filter((r) => str(r.vendor)).map(parseVendorRule);
  const index = new VendorIndex(rules);

  return {
    expenses: expense.rows
      .filter((r) => str(r.id))
      .map((r) => {
        const vendor = index.canonical(str(r.vendor));
        return {
          id: str(r.id),
          entity: str(r.entity),
          issueDate: str(r.issue_date),
          month: str(r.month),
          vendorRaw: str(r.vendor),
          vendor,
          vendorKey: vendorKey(vendor),
          project: str(r.project),
          amountExTax: num(r.amount_ex_tax),
          amountInTax: num(r.amount_in_tax) || num(r.amount_ex_tax) + num(r.tax),
          category: str(r.category) || "未分類",
          clientId: str(r.client_id),
          allocation: parseAllocation(r.allocation),
          needsReview: bool(r.needs_review),
          reviewReason: str(r.review_reason),
          isInternal: bool(r.is_internal),
          fileUrl: str(r.file_url),
          fileName: str(r.file_name),
        };
      }),
    rules,
    clients,
  };
}

export type LogItem = { at: string; kind: string; file: string; result: string; message: string };

export type AdminData = {
  logs: LogItem[];
  /** 最後に取り込みが終わった日時（取込ログの「完了」のうち一番新しいもの） */
  lastSync: string;
  clients: ClientItem[];
  /** クライアントごとの売上の行数（統合するときの目安） */
  salesCountByClient: Record<string, number>;
  rules: VendorRule[];
  /** 経費に出てくる取引先の表記と件数 */
  vendors: { name: string; canonical: string; count: number }[];
};

export async function loadAdmin(): Promise<AdminData> {
  "use cache";
  cacheLife("minutes");
  cacheTag("sheets");

  // 取込ログは長いので、ほかの画面と共通のシートとは分けて読む（読み取りは合わせて2回）
  const [snap, logSnap] = await Promise.all([loadSheets(CORE_SHEETS), loadSheets(["log"] as const)]);
  const log = { rows: logSnap.log };
  const sales = { rows: snap.sales };
  const expense = { rows: snap.expense };
  const clients = toClients(snap.clients);
  const rulesTable = { rows: snap.vendorRules };
  const logs = log.rows
    .map((r) => ({
      at: str(r["実行日時"]),
      kind: str(r["種別"]),
      file: str(r["ファイル"]),
      result: str(r["結果"]),
      message: str(r["エラー内容"]),
    }))
    .reverse();
  const lastSync = logs.find((l) => l.result === "完了")?.at ?? "";

  const salesCountByClient: Record<string, number> = {};
  for (const r of sales.rows) {
    const id = str(r.client_id);
    if (id) salesCountByClient[id] = (salesCountByClient[id] ?? 0) + 1;
  }

  const rules = rulesTable.rows.filter((r) => str(r.vendor)).map(parseVendorRule);
  const index = new VendorIndex(rules);
  const counts = new Map<string, number>();
  for (const r of expense.rows) counts.set(str(r.vendor), (counts.get(str(r.vendor)) ?? 0) + 1);
  const vendors = [...counts]
    .filter(([name]) => name)
    .map(([name, count]) => ({ name, canonical: index.canonical(name), count }))
    .sort((a, b) => a.canonical.localeCompare(b.canonical, "ja") || b.count - a.count);

  return { logs: logs.slice(0, 200), lastSync, clients, salesCountByClient, rules, vendors };
}
