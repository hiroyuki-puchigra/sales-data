import { upsertRows, type Row, type Table } from "./sheets";

/** 表記ゆれを吸収するための正規化（全角半角・空白・法人格・敬称） */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/(御中|様|殿)$/g, "")
    .replace(/株式会社|有限会社|合同会社|一般社団法人|\(株\)|\(有\)|\(同\)|㈱|㈲/g, "")
    .toLowerCase();
}

const SELF_NAMES = ["プチグラ株式会社", "プチグラフィックス", "加藤博行"].map(normalizeName);

export const isSelf = (name: string) => SELF_NAMES.includes(normalizeName(name));

/** 発行元と宛名の両方が自社なら内部取引 */
export const isInternal = (issuer: string, recipient: string) => isSelf(issuer) && isSelf(recipient);

const PALETTE = [
  "#2563eb", "#16a34a", "#ea580c", "#9333ea", "#0891b2",
  "#db2777", "#65a30d", "#ca8a04", "#4f46e5", "#dc2626",
];

/** クライアントマスタを引いて client_id を返す。見つからなければ確認待ちの候補として追加する */
export class ClientResolver {
  private byKey = new Map<string, string>();
  private pending: Row[] = [];

  constructor(private table: Table) {
    for (const row of table.rows) {
      const id = String(row.client_id ?? "");
      if (!id) continue;
      const keys = [String(row["表示名"] ?? ""), ...String(row["名寄せキー"] ?? "").split(/[,、]/)];
      for (const k of keys) if (k.trim()) this.byKey.set(normalizeName(k), id);
    }
  }

  resolve(rawName: string): string {
    const key = normalizeName(rawName);
    if (!key) return "";
    const found = this.byKey.get(key);
    if (found) return found;

    const id = this.nextId();
    const display = rawName.replace(/\s*(御中|様)$/, "").trim();
    this.pending.push({
      client_id: id,
      表示名: display,
      名寄せキー: display,
      表示色: PALETTE[(this.table.rows.length + this.pending.length) % PALETTE.length],
      備考: `確認待ち（自動追加 ${new Date().toISOString().slice(0, 10)}）`,
    });
    this.byKey.set(key, id);
    return id;
  }

  private nextId(): string {
    const nums = [...this.table.rows, ...this.pending]
      .map((r) => Number(String(r.client_id).replace(/^C/, "")))
      .filter((n) => Number.isFinite(n));
    return `C${String(Math.max(0, ...nums) + 1).padStart(3, "0")}`;
  }

  async flush(): Promise<number> {
    const rows = this.pending;
    this.pending = [];
    await upsertRows(this.table, rows);
    return rows.length;
  }
}
