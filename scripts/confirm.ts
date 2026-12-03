/**
 * 「要確認」の行を、人が確認済みにする（needs_review を FALSE にし、確認日を残す）。
 *   npm run confirm -- sales 2025_11.xlsx      （ファイル名かid で指定。法人と個人で同名なら --entity 法人 を付ける）
 * ファイルが更新されたり --force で読み直したりすると、改めて判定し直される。
 */
import { parseArgs } from "node:util";
import { readTable, SHEETS, upsertRows, type SheetKey } from "../src/lib/sheets";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { entity: { type: "string" } },
});
const [key, target] = positionals as [SheetKey, string];
if (!key || !target || !(key in SHEETS) || !(SHEETS[key].columns as readonly string[]).includes("needs_review")) {
  console.error("使い方: npm run confirm -- <sales|expense> <ファイル名またはid> [--entity 法人|個人]");
  process.exit(1);
}

async function main() {
  const table = await readTable(key);
  let hits = table.rows.filter(
    (r) => (r.file_name === target || r.id === target) && (!values.entity || r.entity === values.entity),
  );
  // 同じファイル名が複数あるときは、要確認の行だけに絞る
  if (hits.length > 1) hits = hits.filter((r) => r.needs_review === true);
  if (hits.length !== 1) {
    console.error(`該当する行が${hits.length}件です（1件に絞ってください）`);
    for (const r of hits) console.error(`  ${r.id} ${r.entity} ${r.file_name} ${r.client_raw} ${r.month} ¥${r.amount_ex_tax} 要確認=${r.needs_review}`);
    process.exit(1);
  }
  const row = hits[0];
  const date = new Date().toISOString().slice(0, 10);
  await upsertRows(table, [
    { ...row, needs_review: false, review_reason: `確認済み(${date})：${row.review_reason}` },
  ]);
  console.log(`確認済みにしました: ${row.entity} ${row.file_name}（${row.month} 税抜¥${row.amount_ex_tax}）`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
