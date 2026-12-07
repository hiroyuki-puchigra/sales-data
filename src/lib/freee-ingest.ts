/**
 * freee請求書（/iv/invoices）から個人の売上を取り込む。
 * - id は `freee:{請求書id}`。取り消し済みの請求書は取り込まず、以前取り込んでいれば行を消す。
 * - freee から消えた請求書の行も消す。
 * - 個人の売上PDFとの重複を見分けるため、請求書番号 → freeeの請求書 の対応表を返す。
 */
import { ClientResolver, isInternal } from "./clients";
import { freeeCompanyId, freeeGet } from "./freee";
import { linesToCell, parseLines, type Line } from "./pass-through";
import { deleteRowsById, upsertRows, type Row, type Table } from "./sheets";

const ENTITY = "個人";
const ENTITY_NAME = "プチグラフィックス";
const PAGE_SIZE = 100;

type FreeeInvoice = {
  id: number;
  invoice_number: string;
  subject: string | null;
  billing_date: string;
  partner_name: string | null;
  partner_display_name: string | null;
  amount_excluding_tax: number;
  amount_tax: number;
  amount_including_tax: number;
  cancel_status: string;
};

/** 請求書番号の表記ゆれ（全角・空白・大小文字）をそろえる */
export const normalizeInvoiceNo = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toUpperCase();

/** 請求書番号（normalizeInvoiceNo 済み） → freee側の情報（PDFとの重複判定用） */
export type FreeeInvoiceIndex = Map<string, { id: string; canceled: boolean }>;

type FreeeLine = {
  type: string;
  description: string | null;
  quantity: number | null;
  unit_price: string | number | null;
  amount_excluding_tax: number | null;
};

/** 請求書の明細を取る（一覧には明細が入っていないので、1件ずつ詳細を読む） */
async function fetchLines(id: number): Promise<Line[]> {
  const d = await freeeGet<{ invoice?: { lines?: FreeeLine[] } }>(`/iv/invoices/${id}`, { company_id: freeeCompanyId() });
  return (d.invoice?.lines ?? [])
    .filter((l) => l.type === "item")
    .map((l) => ({
      description: l.description ?? "",
      qty: Number(l.quantity) || 0,
      unit_price: Number(l.unit_price) || 0,
      amount_ex_tax: Number(l.amount_excluding_tax) || 0,
    }));
}

export async function fetchFreeeInvoices(): Promise<FreeeInvoice[]> {
  const company_id = freeeCompanyId();
  const all: FreeeInvoice[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { invoices } = await freeeGet<{ invoices: FreeeInvoice[] }>("/iv/invoices", {
      company_id,
      limit: PAGE_SIZE,
      offset,
    });
    all.push(...invoices);
    if (invoices.length < PAGE_SIZE) return all;
  }
}

export function indexInvoices(invoices: FreeeInvoice[]): FreeeInvoiceIndex {
  const index: FreeeInvoiceIndex = new Map();
  for (const inv of invoices) {
    if (!inv.invoice_number) continue;
    const no = normalizeInvoiceNo(inv.invoice_number);
    const canceled = inv.cancel_status === "canceled";
    // 同じ番号が複数あれば、取り消されていない方を優先する
    if (index.get(no)?.canceled === false && canceled) continue;
    index.set(no, { id: `freee:${inv.id}`, canceled });
  }
  return index;
}

function toRow(inv: FreeeInvoice, clientId: string): Row {
  const client = inv.partner_name || inv.partner_display_name || "";
  const mismatch = Math.abs(inv.amount_excluding_tax + inv.amount_tax - inv.amount_including_tax) > 1;
  return {
    id: `freee:${inv.id}`,
    entity: ENTITY,
    source: "freee",
    invoice_no: inv.invoice_number,
    issue_date: inv.billing_date,
    month: inv.billing_date.slice(0, 7),
    client_raw: client,
    client_id: clientId,
    project: inv.subject ?? "",
    amount_ex_tax: inv.amount_excluding_tax,
    tax: inv.amount_tax,
    amount_in_tax: inv.amount_including_tax,
    is_internal: isInternal(ENTITY_NAME, client),
    needs_review: mismatch,
    file_url: `https://invoice.secure.freee.co.jp/reports/invoices/${inv.id}`,
    review_reason: mismatch
      ? `小計${inv.amount_excluding_tax}+税${inv.amount_tax}≠合計${inv.amount_including_tax}`
      : "",
    confidence: 1,
    file_name: inv.invoice_number,
    modified_time: "",
    imported_at: new Date().toISOString(),
    duplicate_of: "",
    exclude_reason: "",
    lines: "",
  };
}

/** 中身が変わったかどうかの比較に使う列（取り込み日時や人が直す列は除く） */
const COMPARE = [
  "invoice_no", "issue_date", "client_raw", "project", "amount_ex_tax", "tax", "amount_in_tax", "is_internal", "needs_review",
];

export type FreeeIngestResult = {
  found: number;
  imported: number;
  unchanged: number;
  canceled: number;
  removed: number;
  needsReview: number;
  index: FreeeInvoiceIndex;
  logs: Row[];
};

export async function ingestFreee(sales: Table, clients: ClientResolver): Promise<FreeeIngestResult> {
  const now = () => new Date().toISOString();
  const kindLabel = "個人/売上(freee)";
  const invoices = await fetchFreeeInvoices();
  const active = invoices.filter((i) => i.cancel_status !== "canceled");
  const result: FreeeIngestResult = {
    found: invoices.length, imported: 0, unchanged: 0, canceled: invoices.length - active.length,
    removed: 0, needsReview: 0, index: indexInvoices(invoices), logs: [],
  };

  // freee から消えた・取り消された請求書の行を消す（一覧が空のときは念のため消さない）
  const activeIds = new Set(active.map((i) => `freee:${i.id}`));
  const gone = sales.rows.filter((r) => String(r.id).startsWith("freee:") && !activeIds.has(String(r.id)));
  if (gone.length > 0 && invoices.length > 0) {
    await deleteRowsById(sales, gone.map((r) => String(r.id)));
    result.removed = gone.length;
    for (const r of gone) {
      result.logs.push({
        実行日時: now(), 種別: kindLabel, ファイル: String(r.invoice_no), 結果: "削除",
        エラー内容: `freeeで取り消されたか削除されたため行を削除（${r.month} 税抜¥${r.amount_ex_tax}）`,
      });
    }
  }

  const rows: Row[] = [];
  for (const inv of active) {
    const row = toRow(inv, clients.resolve(inv.partner_name || inv.partner_display_name || ""));
    const current = sales.rows[(sales.rowNumberById.get(String(row.id)) ?? 0) - 2];
    const hasLines = Boolean(current && parseLines(current.lines));
    if (current && hasLines && COMPARE.every((c) => String(current[c]) === String(row[c]))) {
      result.unchanged++;
      continue;
    }
    // 新しい・変わった請求書と、明細がまだない行だけ詳細を読む
    row.lines = linesToCell(await fetchLines(inv.id));
    if (current && COMPARE.every((c) => String(current[c]) === String(row[c]))) {
      rows.push({ ...current, lines: row.lines });
      result.unchanged++;
      continue;
    }
    rows.push(row);
    result.imported++;
    if (row.needs_review) result.needsReview++;
    result.logs.push({
      実行日時: now(), 種別: kindLabel, ファイル: inv.invoice_number,
      結果: row.needs_review ? "要確認" : current ? "更新" : "成功", エラー内容: String(row.review_reason),
    });
  }

  await clients.flush();
  await upsertRows(sales, rows, ["client_id"]);
  result.logs.push({
    実行日時: now(), 種別: kindLabel, ファイル: "（集計）", 結果: "完了",
    エラー内容: `請求書${result.found}件（取消${result.canceled}） / 取込・更新${result.imported}件（要確認${result.needsReview}） / 変更なし${result.unchanged}件 / 削除${result.removed}件`,
  });
  return result;
}
