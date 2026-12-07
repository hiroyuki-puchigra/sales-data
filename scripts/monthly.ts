/**
 * 売上シートの月ごとの合計（税抜）を出す。手元の請求書との突き合わせ用。
 *   npm run monthly                  … 事業・取得元ごとの月合計
 *   npm run monthly -- 個人 2026-10   … その月の明細も表示する
 * duplicate_of（freee と重複した個人の売上PDF）か exclude_reason（対象の年より前など）が入っている行は合計に含めない。
 * 立て替えた実費（pass_through_ex_tax）は売上から引く（画面の集計と同じ）。--gross を付けると引かずに出す。
 *   npm run monthly -- --pass-through  … 実費として除いた明細の一覧
 */
import { readTable } from "../src/lib/sheets";

const gross = process.argv.includes("--gross");
const [entity, month] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const yen = (n: number) => `¥${n.toLocaleString("ja-JP")}`;

async function main() {
  const { rows } = await readTable("sales");
  const counted = rows.filter((r) => !r.duplicate_of && !r.exclude_reason);
  const dup = rows.filter((r) => r.duplicate_of).length;
  const excluded = rows.filter((r) => !r.duplicate_of && r.exclude_reason).length;

  const totals = new Map<string, { count: number; sum: number; passThrough: number }>();
  for (const r of counted) {
    if (entity && r.entity !== entity) continue;
    const key = `${r.month}\t${r.entity}\t${r.source}`;
    const t = totals.get(key) ?? { count: 0, sum: 0, passThrough: 0 };
    const pt = gross ? 0 : Number(r.pass_through_ex_tax) || 0;
    t.count++;
    t.sum += (Number(r.amount_ex_tax) || 0) - pt;
    t.passThrough += pt;
    totals.set(key, t);
  }
  console.log(`月\t事業\t取得元\t件数\t税抜合計${gross ? "（実費を含む）" : "\t除いた実費"}`);
  for (const [k, t] of [...totals].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`${k}\t${t.count}\t${yen(t.sum)}${gross ? "" : `\t${t.passThrough ? yen(t.passThrough) : ""}`}`);
  }
  console.log(`（freeeと重複のため除外：${dup}行 / 対象外のため除外：${excluded}行）`);

  if (process.argv.includes("--pass-through")) {
    const list = counted
      .filter((r) => Number(r.pass_through_ex_tax) && (!entity || r.entity === entity))
      .sort((a, b) => String(a.issue_date).localeCompare(String(b.issue_date)));
    console.log(`\n実費として除いた請求書（${list.length}件、税抜計${yen(list.reduce((s, r) => s + Number(r.pass_through_ex_tax), 0))}）`);
    for (const r of list) {
      console.log(`  ${r.issue_date} ${r.entity} ${r.invoice_no} ${r.client_raw} 実費${yen(Number(r.pass_through_ex_tax))} / 請求${yen(Number(r.amount_ex_tax))}：${r.pass_through_note}`);
    }
  }

  if (entity && month) {
    console.log(`\n${entity} ${month} の明細`);
    for (const r of rows.filter((r) => r.entity === entity && r.month === month)) {
      console.log(
        `  ${r.issue_date} ${r.source} ${r.invoice_no} ${r.client_raw} ${r.project} 税抜${yen(Number(r.amount_ex_tax))}` +
          (r.duplicate_of ? `（重複→${r.duplicate_of}）` : "") +
          (r.exclude_reason ? `（除外：${r.exclude_reason}）` : "") +
          (r.pass_through_ex_tax ? `（実費¥${r.pass_through_ex_tax}：${r.pass_through_note}）` : ""),
      );
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
