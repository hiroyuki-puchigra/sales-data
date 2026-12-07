/**
 * freeeの請求書を数件だけ見る（取り込み処理を作る前の確認用）。
 *   npm run freee:invoices            … freee請求書（/iv/invoices）と freee会計（/api/1/invoices）の両方
 *   npm run freee:invoices -- --raw   … 1件目の中身をそのまま表示する
 *   npm run freee:invoices -- --detail … 1件目の詳細（明細 lines）を表示する
 */
import { freeeCompanyId, freeeGet } from "../src/lib/freee";

const raw = process.argv.includes("--raw");
const detail = process.argv.includes("--detail");

async function main() {
  const company_id = freeeCompanyId();
  for (const path of ["/iv/invoices", "/api/1/invoices"]) {
    try {
      const r = await freeeGet<Record<string, unknown>>(path, { company_id, limit: 5 });
      const list = (r.invoices ?? []) as Record<string, unknown>[];
      console.log(`== ${path}：取得できた（この頁 ${list.length}件） meta=${JSON.stringify(r.meta ?? null)}`);
      for (const inv of list) {
        console.log(
          `  id=${inv.id} 番号=${inv.invoice_number} 請求日=${inv.billing_date ?? inv.issue_date} ` +
            `宛名=${inv.partner_name ?? inv.partner_display_name} 件名=${inv.subject ?? inv.title} ` +
            `合計=${inv.total_amount} 税=${inv.amount_tax ?? inv.total_vat} 状態=${inv.sending_status ?? inv.invoice_status ?? ""}`,
        );
      }
      if (raw && list[0]) console.log(JSON.stringify(list[0], null, 1));
      if (detail && list[0] && path === "/iv/invoices") {
        const d = await freeeGet<Record<string, unknown>>(`${path}/${list[0].id}`, { company_id });
        const inv = (d.invoice ?? d) as Record<string, unknown>;
        console.log(`  詳細の項目：${Object.keys(inv).join(", ")}`);
        console.log(JSON.stringify(inv.lines, null, 1));
      }
    } catch (e) {
      console.log(`== ${path}：${e instanceof Error ? e.message : e}`);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
