/**
 * freeeとつながっているかを確かめる（トークンが切れていれば更新する）。
 *   npm run freee:check
 */
import { freeeCompanyId, freeeGet } from "../src/lib/freee";

async function main() {
  const expected = freeeCompanyId();
  const { companies } = await freeeGet<{ companies: { id: number; display_name: string }[] }>("/api/1/companies");
  for (const c of companies) console.log(`${c.id === expected ? "→" : " "} ${c.display_name}（${c.id}）`);
  if (!companies.some((c) => c.id === expected)) {
    console.error("FREEE_COMPANY_ID の事業所にアクセスできません");
    process.exit(1);
  }
  console.log("freeeとつながっています");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
