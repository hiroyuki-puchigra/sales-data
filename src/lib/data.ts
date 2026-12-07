/**
 * 画面で使うデータをスプレッドシートから読み込む（集計に必要な列だけ）。
 * 読み込みは数秒かかるので、数分だけキャッシュする。
 */
import { cacheLife, cacheTag } from "next/cache";
import { readTable, type Row } from "./sheets";

export type Entity = "個人" | "法人";

export type SaleRecord = {
  id: string;
  entity: Entity;
  source: string;
  invoiceNo: string;
  issueDate: string;
  month: string;
  clientRaw: string;
  clientId: string;
  project: string;
  /** 集計に使う金額（既定は税抜。税込表示のときは withTaxBasis で税込に入れ替える）。立て替えた実費は除いてある */
  amount: number;
  amountExTax: number;
  amountInTax: number;
  /** 売上から除いた立て替え実費（税抜・税込）。請求書の金額は amountExTax ＋ passThroughExTax */
  passThroughExTax: number;
  passThroughInTax: number;
  isInternal: boolean;
  fileUrl: string;
};

export type ExpenseRecord = {
  id: string;
  entity: Entity;
  month: string;
  vendor: string;
  category: string;
  clientId: string;
  /** 複数クライアントへの配分。なければ clientId に全額 */
  allocation: { clientId: string; ratio: number }[] | null;
  /** 集計に使う金額（SaleRecord.amount と同じ） */
  amount: number;
  amountExTax: number;
  amountInTax: number;
  isInternal: boolean;
  needsReview: boolean;
};

export type Client = { id: string; name: string; color: string };

export type Dataset = {
  sales: SaleRecord[];
  expenses: ExpenseRecord[];
  clients: Client[];
  loadedAt: string;
  /** 読み込んだ時点の今月（日本時間、YYYY-MM）。現在時刻はキャッシュの中でだけ読む（Cache Components の決まり） */
  thisMonth: string;
};

const str = (v: unknown) => (v == null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[,¥]/g, "")) || 0);
const bool = (v: unknown) => v === true || String(v).toUpperCase() === "TRUE";

function parseAllocation(v: unknown): ExpenseRecord["allocation"] {
  const s = str(v).trim();
  if (!s) return null;
  try {
    const list = JSON.parse(s) as { client_id?: string; ratio?: number }[];
    const parsed = list
      .filter((a) => a.client_id && Number(a.ratio) > 0)
      .map((a) => ({ clientId: String(a.client_id), ratio: Number(a.ratio) }));
    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** 税抜・税込の金額。税込が空なら 税抜＋消費税 で補う */
function amounts(r: Row) {
  const exTax = num(r.amount_ex_tax);
  const inTax = num(r.amount_in_tax) || exTax + num(r.tax);
  return { amount: exTax, amountExTax: exTax, amountInTax: inTax };
}

export type TaxBasis = "ex" | "in";

/** 集計に使う金額を税込に入れ替えたデータを返す（税抜ならそのまま） */
export function withTaxBasis(ds: Dataset, basis: TaxBasis): Dataset {
  if (basis === "ex") return ds;
  return {
    ...ds,
    sales: ds.sales.map((s) => ({ ...s, amount: s.amountInTax })),
    expenses: ds.expenses.map((e) => ({ ...e, amount: e.amountInTax })),
  };
}

/**
 * 売上の金額から立て替えた実費（pass_through_ex_tax）を除く。
 * 税込の実費は、その請求書の税込÷税抜の比率で求める。
 */
function salesAmounts(r: Row) {
  const a = amounts(r);
  const ptEx = num(r.pass_through_ex_tax);
  if (!ptEx) return { ...a, passThroughExTax: 0, passThroughInTax: 0 };
  const ptIn = a.amountExTax ? Math.round((ptEx * a.amountInTax) / a.amountExTax) : ptEx;
  const exTax = a.amountExTax - ptEx;
  return { amount: exTax, amountExTax: exTax, amountInTax: a.amountInTax - ptIn, passThroughExTax: ptEx, passThroughInTax: ptIn };
}

/** 集計から除く行（freeeと重複した個人の売上PDF、対象の年より前など） */
const isExcluded = (r: Row) => Boolean(str(r.duplicate_of) || str(r.exclude_reason));

export async function loadDataset(): Promise<Dataset> {
  "use cache";
  cacheLife("minutes");
  cacheTag("sheets");

  const [sales, expense, clients] = await Promise.all([
    readTable("sales"),
    readTable("expense"),
    readTable("clients"),
  ]);

  return {
    sales: sales.rows
      .filter((r) => str(r.id) && str(r.month) && !isExcluded(r))
      .map((r) => ({
        id: str(r.id),
        entity: str(r.entity) as Entity,
        source: str(r.source),
        invoiceNo: str(r.invoice_no),
        issueDate: str(r.issue_date),
        month: str(r.month),
        clientRaw: str(r.client_raw),
        clientId: str(r.client_id),
        project: str(r.project),
        ...salesAmounts(r),
        isInternal: bool(r.is_internal),
        fileUrl: str(r.file_url),
      })),
    expenses: expense.rows
      .filter((r) => str(r.id) && str(r.month))
      .map((r) => ({
        id: str(r.id),
        entity: str(r.entity) as Entity,
        month: str(r.month),
        vendor: str(r.vendor),
        category: str(r.category) || "未分類",
        clientId: str(r.client_id),
        allocation: parseAllocation(r.allocation),
        ...amounts(r),
        isInternal: bool(r.is_internal),
        needsReview: bool(r.needs_review),
      })),
    clients: clients.rows
      .filter((r) => str(r.client_id))
      .map((r) => ({ id: str(r.client_id), name: str(r["表示名"]) || str(r.client_id), color: str(r["表示色"]) || "#64748b" })),
    loadedAt: new Date().toISOString(),
    thisMonth: new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7),
  };
}
