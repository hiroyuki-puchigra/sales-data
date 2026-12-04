/**
 * 売上シートの月ごとの合計（税抜）を出す。手元の請求書との突き合わせ用。
 *   npm run monthly                  … 事業・取得元ごとの月合計
 *   npm run monthly -- 個人 2026-10   … その月の明細も表示する
 * duplicate_of（freee と重複した個人の売上PDF）か exclude_reason（対象の年より前など）が入っている行は合計に含めない。
 */
import { readTable } from "../src/lib/sheets";

const [entity, month] = process.argv.slice(2);
const yen = (n: number) => `¥${n.toLocaleString("ja-JP")}`;

async function main() {
  const { rows } = await readTable("sales");
  const counted = rows.filter((r) => !r.duplicate_of && !r.exclude_reason);
  const dup = rows.filter((r) => r.duplicate_of).length;
  const excluded = rows.filter((r) => !r.duplicate_of && r.exclude_reason).length;

  const totals = new Map<string, { count: number; sum: number }>();
  for (const r of counted) {
    if (entity && r.entity !== entity) continue;
    const key = `${r.month}\t${r.entity}\t${r.source}`;
    const t = totals.get(key) ?? { count: 0, sum: 0 };
    t.count++;
    t.sum += Number(r.amount_ex_tax) || 0;
    totals.set(key, t);
  }
  console.log("月\t事業\t取得元\t件数\t税抜合計");
  for (const [k, t] of [...totals].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`${k}\t${t.count}\t${yen(t.sum)}`);
  }
  console.log(`（freeeと重複のため除外：${dup}行 / 対象外のため除外：${excluded}行）`);

  if (entity && month) {
    console.log(`\n${entity} ${month} の明細`);
    for (const r of rows.filter((r) => r.entity === entity && r.month === month)) {
      console.log(
        `  ${r.issue_date} ${r.source} ${r.invoice_no} ${r.client_raw} ${r.project} 税抜${yen(Number(r.amount_ex_tax))}` +
          (r.duplicate_of ? `（重複→${r.duplicate_of}）` : "") +
          (r.exclude_reason ? `（除外：${r.exclude_reason}）` : ""),
      );
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
