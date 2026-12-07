/**
 * 経費の取引先（vendor）の名寄せと、取引先ルール（振り分けの既定値）。
 *
 * - 取引先ルールの1行が1つの取引先。`vendor` が代表の表記、`名寄せキー` に別の表記をカンマ区切りで入れる
 *   （例：「ダブダブダブ」と「ダブダブダブ 稲葉恭平」）。
 * - 経費を振り分けて保存すると、その取引先の既定値（category・クライアント・配分）を更新する。
 *   次からは同じ取引先の経費に既定値として出す。
 */
import { normalizeName } from "./clients";
import type { Row } from "./sheets";

/** 取引先ルールの照合に使うキー（全角半角・空白・法人格・敬称をそろえる） */
export const vendorKey = (name: string) => normalizeName(name);

export const CATEGORIES = ["原価", "共通費", "未分類"] as const;
export type Category = (typeof CATEGORIES)[number];
export const isCategory = (v: unknown): v is Category => (CATEGORIES as readonly unknown[]).includes(v);

export type Allocation = { clientId: string; ratio: number }[];

export type VendorRule = {
  vendor: string;
  aliases: string[];
  category: Category | "";
  clientId: string;
  allocation: Allocation | null;
  updatedAt: string;
};

const str = (v: unknown) => (v == null ? "" : String(v));

export function parseAllocation(v: unknown): Allocation | null {
  const s = str(v).trim();
  if (!s) return null;
  try {
    const list = JSON.parse(s) as { client_id?: string; ratio?: number }[];
    const parsed = list
      .filter((a) => a.client_id && Number(a.ratio) > 0)
      .map((a) => ({ clientId: String(a.client_id), ratio: Number(a.ratio) }));
    return parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export const allocationToCell = (a: Allocation | null) =>
  a && a.length > 1 ? JSON.stringify(a.map((x) => ({ client_id: x.clientId, ratio: x.ratio }))) : "";

export function parseVendorRule(r: Row): VendorRule {
  const category = str(r["既定のcategory"]);
  return {
    vendor: str(r.vendor),
    aliases: str(r["名寄せキー"]).split(/[,、]/).map((s) => s.trim()).filter(Boolean),
    category: isCategory(category) ? category : "",
    clientId: str(r["既定のclient_id"]),
    allocation: parseAllocation(r["既定のallocation"]),
    updatedAt: str(r["最終更新日"]),
  };
}

export const vendorRuleToRow = (rule: VendorRule): Row => ({
  vendor: rule.vendor,
  既定のcategory: rule.category,
  既定のclient_id: rule.allocation && rule.allocation.length > 1 ? "" : rule.clientId,
  最終更新日: rule.updatedAt,
  名寄せキー: rule.aliases.join(","),
  既定のallocation: allocationToCell(rule.allocation),
});

/** 取引先の表記 → ルール を引く */
export class VendorIndex {
  private byKey = new Map<string, VendorRule>();

  constructor(public rules: VendorRule[]) {
    for (const rule of rules) {
      for (const name of [rule.vendor, ...rule.aliases]) {
        const k = vendorKey(name);
        if (k && !this.byKey.has(k)) this.byKey.set(k, rule);
      }
    }
  }

  find(name: string): VendorRule | undefined {
    return this.byKey.get(vendorKey(name));
  }

  /** 名寄せした代表の表記（ルールがなければそのまま） */
  canonical(name: string): string {
    return this.find(name)?.vendor ?? name;
  }
}
