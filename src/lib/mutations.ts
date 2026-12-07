/**
 * 画面からの書き込み（経費の振り分け、取引先の名寄せ、クライアントマスタの編集）。
 * Next.js に依存しない関数にしておき、Server Action（src/app/actions.ts）から呼ぶ。
 * どれも書き込む前にシートを読み直し、その時点の行に変更を当てる。
 * 読み取りは readTables でまとめて1回にする（Sheets API の読み取りには1分あたりの上限がある）。
 */
import { deleteRowsById, ensureHeader, readTable, readTables, upsertRows, type Row } from "./sheets";
import {
  allocationToCell, isCategory, parseVendorRule, VendorIndex, vendorKey, vendorRuleToRow,
  type Allocation, type Category, type VendorRule,
} from "./vendors";

const today = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const str = (v: unknown) => (v == null ? "" : String(v));

export type AssignInput = {
  ids: string[];
  category: Category;
  /** 原価のクライアント。1件なら client_id、2件以上なら allocation に入れる。空なら未設定 */
  allocation: Allocation;
  /** 読み取りの「要確認」も外す */
  confirm: boolean;
  /** 取引先ルール（次回の既定値）も更新する */
  remember: boolean;
};

/** 配分を検証してそろえる（比率の合計を1にする、同じクライアントはまとめる） */
export function normalizeAllocation(list: Allocation): Allocation {
  const merged = new Map<string, number>();
  for (const a of list) {
    if (!a.clientId || !(a.ratio > 0)) continue;
    merged.set(a.clientId, (merged.get(a.clientId) ?? 0) + a.ratio);
  }
  const total = [...merged.values()].reduce((s, r) => s + r, 0);
  return [...merged].map(([clientId, ratio]) => ({ clientId, ratio: Math.round((ratio / total) * 10000) / 10000 }));
}

export async function assignExpenses(input: AssignInput): Promise<{ updated: number; vendors: string[] }> {
  if (!isCategory(input.category)) throw new Error(`category が不正です: ${input.category}`);
  if (input.ids.length === 0) throw new Error("対象の経費がありません");
  // 共通費・未分類はクライアントにひも付けない
  const allocation = input.category === "原価" ? normalizeAllocation(input.allocation) : [];

  const { expense, vendorRules: rulesTable } = await readTables(["expense", "vendorRules"]);
  const rows: Row[] = [];
  for (const id of input.ids) {
    const n = expense.rowNumberById.get(id);
    if (!n) throw new Error(`経費が見つかりません（シートが変わった可能性があります）: ${id}`);
    const current = expense.rows[n - 2];
    rows.push({
      ...current,
      category: input.category,
      client_id: allocation.length === 1 ? allocation[0].clientId : "",
      allocation: allocationToCell(allocation),
      ...(input.confirm ? { needs_review: false, review_reason: "" } : {}),
    });
  }
  await upsertRows(expense, rows);

  // 取引先ルール：振り分けた取引先の既定値を、今回の設定にする
  const index = new VendorIndex(rulesTable.rows.filter((r) => str(r.vendor)).map(parseVendorRule));
  const vendors = [...new Set(rows.map((r) => index.canonical(str(r.vendor))))].filter(Boolean);
  if (input.remember && input.category !== "未分類") {
    await ensureHeader("vendorRules"); // 取引先ルールに足した列の見出しをそろえる（書き込みだけ）
    const ruleRows = vendors.map((vendor) => {
      const existing = index.find(vendor);
      const rule: VendorRule = {
        vendor: existing?.vendor ?? vendor,
        aliases: existing?.aliases ?? [],
        category: input.category,
        clientId: allocation.length === 1 ? allocation[0].clientId : "",
        allocation: allocation.length > 1 ? allocation : null,
        updatedAt: today(),
      };
      return vendorRuleToRow(rule);
    });
    await upsertRows(rulesTable, ruleRows);
  }
  return { updated: rows.length, vendors };
}

/**
 * 取引先の表記 alias を、取引先 target と同じものとして扱う（target のルールの名寄せキーに足す）。
 * alias が代表の表記としてルールを持っていたら、そのルールは target にまとめて消す。
 */
export async function mergeVendor(alias: string, target: string): Promise<void> {
  alias = alias.trim();
  target = target.trim();
  if (!alias || !target) throw new Error("取引先の表記が空です");
  await ensureHeader("vendorRules");
  const table = await readTable("vendorRules");
  const rules = table.rows.filter((r) => str(r.vendor)).map(parseVendorRule);
  const index = new VendorIndex(rules);
  const targetRule = index.find(target);
  const aliasRule = index.find(alias);
  if (targetRule && aliasRule && targetRule.vendor === aliasRule.vendor) return; // もう同じ

  const base: VendorRule = targetRule ?? {
    vendor: target, aliases: [], category: aliasRule?.category ?? "", clientId: aliasRule?.clientId ?? "",
    allocation: aliasRule?.allocation ?? null, updatedAt: today(),
  };
  const names = [...base.aliases, alias, ...(aliasRule ? [aliasRule.vendor, ...aliasRule.aliases] : [])];
  const seen = new Set([vendorKey(base.vendor)]);
  const aliases = names.filter((n) => {
    const k = vendorKey(n);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  await upsertRows(table, [vendorRuleToRow({ ...base, aliases, updatedAt: today() })]);
  if (aliasRule && aliasRule.vendor !== base.vendor) await deleteRowsById(table, [aliasRule.vendor]);
}

/** 名寄せを外す（alias を、どの取引先のルールの名寄せキーからも消す） */
export async function unmergeVendor(alias: string): Promise<void> {
  const table = await readTable("vendorRules");
  const k = vendorKey(alias);
  const rows = table.rows
    .filter((r) => str(r.vendor))
    .map(parseVendorRule)
    .filter((rule) => rule.aliases.some((a) => vendorKey(a) === k))
    .map((rule) => vendorRuleToRow({ ...rule, aliases: rule.aliases.filter((a) => vendorKey(a) !== k), updatedAt: today() }));
  await upsertRows(table, rows);
}

export type ClientInput = { id: string; name: string; keys: string; color: string; note: string };

export async function updateClient(input: ClientInput): Promise<void> {
  if (!/^#[0-9a-fA-F]{6}$/.test(input.color)) throw new Error(`表示色は #RRGGBB の形で入れてください: ${input.color}`);
  if (!input.name.trim()) throw new Error("表示名が空です");
  const table = await readTable("clients");
  if (!table.rowNumberById.has(input.id)) throw new Error(`クライアントが見つかりません: ${input.id}`);
  await upsertRows(table, [
    { client_id: input.id, 表示名: input.name.trim(), 名寄せキー: input.keys.trim(), 表示色: input.color, 備考: input.note.trim() },
  ]);
}

/**
 * クライアント from を to にまとめる。
 * - 売上・経費の client_id、経費の配分、取引先ルールの既定のクライアントを from → to に付け替える
 * - from の表示名と名寄せキーを to の名寄せキーに足し、from の行を消す（次回からの宛名も to になる）
 */
export async function mergeClient(from: string, to: string): Promise<{ sales: number; expenses: number }> {
  if (from === to) throw new Error("同じクライアントです");
  const { clients, sales, expense, vendorRules: rules } = await readTables(["clients", "sales", "expense", "vendorRules"]);
  const fromRow = clients.rows[(clients.rowNumberById.get(from) ?? 0) - 2];
  const toRow = clients.rows[(clients.rowNumberById.get(to) ?? 0) - 2];
  if (!fromRow || !toRow) throw new Error("クライアントが見つかりません");

  const salesRows = sales.rows.filter((r) => str(r.client_id) === from).map((r) => ({ ...r, client_id: to }));
  await upsertRows(sales, salesRows);

  const swapAlloc = (v: unknown) => str(v).replaceAll(`"client_id":"${from}"`, `"client_id":"${to}"`);
  const expenseRows = expense.rows
    .filter((r) => str(r.client_id) === from || str(r.allocation).includes(`"${from}"`))
    .map((r) => ({ ...r, client_id: str(r.client_id) === from ? to : r.client_id, allocation: swapAlloc(r.allocation) }));
  await upsertRows(expense, expenseRows);

  const ruleRows = rules.rows
    .filter((r) => str(r["既定のclient_id"]) === from || str(r["既定のallocation"]).includes(`"${from}"`))
    .map((r) => ({
      ...r,
      既定のclient_id: str(r["既定のclient_id"]) === from ? to : r["既定のclient_id"],
      既定のallocation: swapAlloc(r["既定のallocation"]),
    }));
  await upsertRows(rules, ruleRows);

  const keys = [...str(toRow["名寄せキー"]).split(","), str(fromRow["表示名"]), ...str(fromRow["名寄せキー"]).split(",")]
    .map((k) => k.trim())
    .filter((k, i, a) => k && a.indexOf(k) === i);
  await upsertRows(clients, [{ ...toRow, 名寄せキー: keys.join(",") }]);
  await deleteRowsById(clients, [from]);
  return { sales: salesRows.length, expenses: expenseRows.length };
}
