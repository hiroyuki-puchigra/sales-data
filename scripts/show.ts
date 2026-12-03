/**
 * スプレッドシートの中身を手元で確認する。
 *   npm run show -- sales      （売上の最新20行）
 *   npm run show -- log 50     （取込ログの最新50行）
 */
import { readTable, SHEETS, type SheetKey } from "../src/lib/sheets";

const key = (process.argv[2] ?? "sales") as SheetKey;
const count = Number(process.argv[3] ?? 20);
if (!(key in SHEETS)) {
  console.error(`不明なシート: ${key}（${Object.keys(SHEETS).join(", ")}）`);
  process.exit(1);
}

readTable(key)
  .then((t) => {
    for (const row of t.rows.slice(-count)) console.log(JSON.stringify(row, null, 1));
    console.log(`（${SHEETS[key].title}：全${t.rows.length}行）`);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
