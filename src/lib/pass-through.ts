/**
 * 立て替えた実費（formrunの月額など、クライアントに代わって払い、そのまま請求しているもの）を売上から外す。
 *
 * - 売上シートの `lines` 列に請求書の明細（JSON）を保存しておく。
 * - 「実費ルール」シートのキーワードが明細の内容に含まれていれば、その行の税抜額を実費とみなす。
 * - 合計を売上シートの `pass_through_ex_tax` に入れ、集計では amount_ex_tax から引く（本人の決定 2026-12-04）。
 *
 * ルールを変えたときは、次の取り込み（`npm run ingest`）で全行の pass_through_ex_tax が付け直される。
 */
import type { Row } from "./sheets";

export type Line = { description: string; qty: number; unit_price: number; amount_ex_tax: number };

/** 実費ルールの初期値（本人のExcelで「売上＝原価」になっていた項目。2026-12-04 の突き合わせから） */
export const DEFAULT_PASS_THROUGH_RULES: Row[] = [
  { キーワード: "formrun", 備考: "formrun月額・formrunメール月額（テル→7月からナカヨシ、DGコミュニケーションズ）" },
  { キーワード: "OneStream", 備考: "OneStream月額" },
  { キーワード: "microCMS", 備考: "microCMS月額" },
  { キーワード: "回線", 備考: "2025年7月 ネット回線費（請求書442〜444）" },
];

/** 比べるときの正規化（全角半角・大小文字・空白） */
const norm = (s: string) => s.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

export function parseRules(rows: Row[]): string[] {
  return rows.map((r) => norm(String(r["キーワード"] ?? ""))).filter(Boolean);
}

export function parseLines(v: unknown): Line[] | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  try {
    const list = JSON.parse(s);
    return Array.isArray(list) ? (list as Line[]) : null;
  } catch {
    return null;
  }
}

export const linesToCell = (lines: Line[]) =>
  JSON.stringify(
    lines.map((l) => ({
      description: l.description,
      qty: l.qty,
      unit_price: l.unit_price,
      amount_ex_tax: l.amount_ex_tax,
    })),
  );

export type PassThrough = { amount: number; note: string };

/** 明細のうち実費ルールに合う行の税抜合計と、どの行が合ったか */
export function passThroughOf(lines: Line[] | null, rules: string[]): PassThrough {
  if (!lines || rules.length === 0) return { amount: 0, note: "" };
  const hits = lines.filter((l) => rules.some((k) => norm(l.description).includes(k)));
  return {
    amount: hits.reduce((s, l) => s + (Number(l.amount_ex_tax) || 0), 0),
    note: hits.map((l) => `${l.description} ¥${l.amount_ex_tax}`).join(" / "),
  };
}

/**
 * 売上の行の pass_through_ex_tax・pass_through_note を今のルールで付け直す。
 * 変わった行だけを返す（シートへの書き込みを減らすため）。
 */
export function refreshPassThrough(rows: Row[], rules: string[]): Row[] {
  const changed: Row[] = [];
  for (const r of rows) {
    const pt = passThroughOf(parseLines(r.lines), rules);
    const amount = pt.amount || "";
    if (String(r.pass_through_ex_tax ?? "") === String(amount) && String(r.pass_through_note ?? "") === pt.note) continue;
    changed.push({ ...r, pass_through_ex_tax: amount, pass_through_note: pt.note });
  }
  return changed;
}
