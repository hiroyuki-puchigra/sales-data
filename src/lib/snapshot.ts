/**
 * 画面で使うシートを、まとめて1回のリクエストで読んでキャッシュする。
 * ダッシュボード・経費の振り分け・データ管理のどの画面も、同じ引数で呼べば同じキャッシュを使う
 * （1回の画面表示で Sheets API を何度も読まないようにするため。読み取りには1分あたりの上限がある）。
 * 書き込んだら updateTag("sheets") で捨てる。
 */
import { cacheLife, cacheTag } from "next/cache";
import { readTables, type Row, type SheetKey } from "./sheets";

/** 集計・振り分けで使うシート */
export const CORE_SHEETS = ["sales", "expense", "clients", "vendorRules"] as const satisfies SheetKey[];

export type Snapshot<K extends SheetKey> = Record<K, Row[]>;

export async function loadSheets<K extends SheetKey>(keys: readonly K[]): Promise<Snapshot<K>> {
  "use cache";
  cacheLife("minutes");
  cacheTag("sheets");

  const tables = await readTables([...keys]);
  const out = {} as Snapshot<K>;
  for (const k of keys) out[k] = tables[k].rows;
  return out;
}
