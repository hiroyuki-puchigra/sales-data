/**
 * 経費を取引先ごとにまとめて見る（振り分けの状況の確認用）。
 *   npm run expenses            … 取引先ごとの件数・税抜合計・category の内訳
 *   npm run expenses -- 個人     … 事業で絞る
 * 取引先ルールの名寄せキーで表記ゆれをまとめる。
 */
import { readTables } from "../src/lib/sheets";
import { parseVendorRule, VendorIndex, vendorKey } from "../src/lib/vendors";

type Group = {
  names: Set<string>; entities: Set<string>; count: number; sum: number; cats: Map<string, number>; months: string[];
};

const entity = process.argv[2];
const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;

async function main() {
  const { expense: { rows }, vendorRules: rules } = await readTables(["expense", "vendorRules"]);
  const index = new VendorIndex(rules.rows.map(parseVendorRule));
  const groups = new Map<string, Group>();
  for (const r of rows) {
    if (entity && r.entity !== entity) continue;
    const key = vendorKey(index.canonical(String(r.vendor)));
    const g: Group = groups.get(key) ?? { names: new Set(), entities: new Set(), count: 0, sum: 0, cats: new Map(), months: [] };
    g.names.add(String(r.vendor));
    g.entities.add(String(r.entity));
    g.count++;
    g.sum += Number(r.amount_ex_tax) || 0;
    const c = String(r.category || "未分類");
    g.cats.set(c, (g.cats.get(c) ?? 0) + 1);
    g.months.push(String(r.month));
    groups.set(key, g);
  }
  console.log("取引先（表記）\t事業\t件数\t税抜合計\t期間\tcategory");
  for (const g of [...groups.values()].sort((a, b) => b.sum - a.sum)) {
    const months = g.months.filter(Boolean).sort();
    console.log(
      [
        [...g.names].join(" ／ "),
        [...g.entities].join("・"),
        g.count,
        yen(g.sum),
        `${months[0] ?? ""}〜${months.at(-1) ?? ""}`,
        [...g.cats].map(([c, n]) => `${c}${n}`).join(" "),
      ].join("\t"),
    );
  }
  console.log(`（経費：${rows.length}行 / 取引先${groups.size}件）`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
