/**
 * 集計ロジック（SPEC 第7章）。画面からもスクリプトからも使えるよう、Next.js に依存しない純粋な関数にしている。
 *
 * - 売上 = 売上の amount_ex_tax の合計
 * - 原価 = 経費のうち category=原価 の amount_ex_tax（allocation があれば配分を反映）
 * - 粗利 = 売上 − 原価、粗利率 = 粗利 ÷ 売上
 * - 共通費はクライアント別の粗利に含めない。全体では「粗利 − 共通費」を営業利益の目安として出す
 * - 合算タブでは内部取引（is_internal）を除く
 */
import type { Client, Dataset, ExpenseRecord, SaleRecord } from "./data";

export type EntityTab = "kojin" | "hojin" | "all";
export const ENTITY_TABS: { key: EntityTab; label: string }[] = [
  { key: "all", label: "合算" },
  { key: "kojin", label: "個人" },
  { key: "hojin", label: "法人" },
];

export const UNASSIGNED = "__unassigned__";


// ---------- 絞り込み ----------

export function parseEntity(v: unknown): EntityTab {
  return v === "kojin" || v === "hojin" ? v : "all";
}

function matchEntity<T extends { entity: string; isInternal: boolean }>(r: T, tab: EntityTab): boolean {
  if (tab === "kojin") return r.entity === "個人";
  if (tab === "hojin") return r.entity === "法人";
  return !r.isInternal;
}

// ---------- 期間 ----------

export type Period = { key: string; label: string; months: string[] };

const addMonths = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

const monthRange = (from: string, to: string) => {
  const list: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) list.push(m);
  return list;
};

export const monthLabel = (month: string) => `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月`;
export const shortMonth = (month: string) => `${month.slice(2, 4)}/${Number(month.slice(5))}`;

/**
 * 決算月（1〜12）。個人は12月（暦年）、法人は6月決算（7月〜翌年6月）。
 * 合算は決算月が違う2つを足すので、暦年で区切る。
 */
export const FISCAL_YEAR_END_MONTH: Record<EntityTab, number> = { kojin: 12, hojin: 6, all: 12 };

/**
 * 選べる期間の一覧。直近12ヶ月・データのある年度・全期間。
 * 年度のキーは終わる年（fy2026 は、法人なら 2025年7月〜2026年6月）。
 */
export function periodOptions(ds: Dataset, today: string, tab: EntityTab = "all"): Period[] {
  const months = ds.sales.map((s) => s.month).filter((m) => m <= today).sort();
  const last = months.at(-1) ?? today;
  const first = months[0] ?? today;
  const end = FISCAL_YEAR_END_MONTH[tab];

  const options: Period[] = [{ key: "12m", label: "直近12ヶ月", months: monthRange(addMonths(last, -11), last) }];
  const fyOf = (m: string) => (Number(m.slice(5)) > end ? Number(m.slice(0, 4)) + 1 : Number(m.slice(0, 4)));
  for (let fy = fyOf(last); fy >= fyOf(first); fy--) {
    const to = `${fy}-${String(end).padStart(2, "0")}`;
    options.push({
      key: `fy${fy}`,
      label: end === 12 ? `${fy}年` : `${fy}年${end}月期`,
      months: monthRange(addMonths(to, -11), to),
    });
  }
  options.push({ key: "all", label: "全期間", months: monthRange(first, last) });
  return options;
}

export function resolvePeriod(ds: Dataset, key: unknown, today: string, tab: EntityTab = "all"): Period {
  const options = periodOptions(ds, today, tab);
  return options.find((o) => o.key === key) ?? options[0];
}

// ---------- 原価の配分 ----------

/** 原価1件を、クライアントごとの金額に分ける。クライアントが決まっていない分は UNASSIGNED */
function allocateCost(e: ExpenseRecord): { clientId: string; amount: number }[] {
  if (e.allocation) {
    const total = e.allocation.reduce((s, a) => s + a.ratio, 0);
    return e.allocation.map((a) => ({ clientId: a.clientId, amount: (e.amount * a.ratio) / total }));
  }
  return [{ clientId: e.clientId || UNASSIGNED, amount: e.amount }];
}

// ---------- 月別 ----------

export type MonthlyRow = {
  month: string;
  sales: number;
  cost: number;
  gross: number;
  /** 粗利率（売上0のときは null） */
  rate: number | null;
  common: number;
  /** 粗利 − 共通費（営業利益の目安） */
  operating: number;
};

const rate = (gross: number, sales: number) => (sales > 0 ? gross / sales : null);

export function monthlySummary(ds: Dataset, tab: EntityTab, months: string[], clientId?: string): MonthlyRow[] {
  const map = new Map(months.map((m) => [m, { sales: 0, cost: 0, common: 0 }]));
  for (const s of ds.sales) {
    if (!matchEntity(s, tab) || (clientId && s.clientId !== clientId)) continue;
    const t = map.get(s.month);
    if (t) t.sales += s.amount;
  }
  for (const e of ds.expenses) {
    if (!matchEntity(e, tab)) continue;
    const t = map.get(e.month);
    if (!t) continue;
    if (e.category === "原価") {
      for (const a of allocateCost(e)) if (!clientId || a.clientId === clientId) t.cost += a.amount;
    } else if (e.category === "共通費" && !clientId) {
      t.common += e.amount;
    }
  }
  return months.map((month) => {
    const t = map.get(month)!;
    const gross = t.sales - t.cost;
    return { month, sales: t.sales, cost: t.cost, gross, rate: rate(gross, t.sales), common: t.common, operating: gross - t.common };
  });
}

export function totalOf(rows: MonthlyRow[]): Omit<MonthlyRow, "month"> {
  const sales = rows.reduce((s, r) => s + r.sales, 0);
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  const common = rows.reduce((s, r) => s + r.common, 0);
  const gross = sales - cost;
  return { sales, cost, gross, rate: rate(gross, sales), common, operating: gross - common };
}

// ---------- KPI ----------

export type Kpi = {
  /** 期間の合計 */
  current: Omit<MonthlyRow, "month">;
  /** 前年同期の合計。比べられない期間（全期間）は null */
  lastYear: Omit<MonthlyRow, "month"> | null;
  /** 比べた月の範囲（売上がある最後の月まで） */
  compareFrom: string;
  compareTo: string;
  unassignedExpenses: number;
};

/**
 * 期間の合計と、前年同期の合計を出す。
 * 期間の途中までしか売上がないとき（今年など）は、売上がある最後の月までを前年の同じ月と比べる。
 */
export function kpi(ds: Dataset, tab: EntityTab, period: Period): Kpi {
  const rows = monthlySummary(ds, tab, period.months);
  const current = totalOf(rows);
  const lastIdx = rows.findLastIndex((r) => r.sales > 0);
  const compared = rows.slice(0, (lastIdx < 0 ? rows.length - 1 : lastIdx) + 1).map((r) => r.month);
  const lastYear =
    period.key === "all" ? null : totalOf(monthlySummary(ds, tab, compared.map((m) => addMonths(m, -12))));
  return {
    current,
    lastYear,
    compareFrom: compared[0],
    compareTo: compared.at(-1)!,
    unassignedExpenses: unassignedExpenseCount(ds, tab),
  };
}

/** 振り分けが済んでいない経費（未分類・要確認）の件数 */
export function unassignedExpenseCount(ds: Dataset, tab: EntityTab): number {
  return ds.expenses.filter((e) => matchEntity(e, tab) && (e.category === "未分類" || e.needsReview)).length;
}

// ---------- クライアント別 ----------

export type ClientRow = {
  clientId: string;
  name: string;
  color: string;
  sales: number;
  cost: number;
  gross: number;
  rate: number | null;
  invoices: number;
};

export function clientLookup(ds: Dataset): (id: string) => Client {
  const byId = new Map(ds.clients.map((c) => [c.id, c]));
  return (id) =>
    byId.get(id) ??
    (id === UNASSIGNED
      ? { id, name: "クライアント未設定の原価", color: "#94a3b8" }
      : { id, name: id || "（宛名なし）", color: "#64748b" });
}

export function clientSummary(ds: Dataset, tab: EntityTab, months: string[]): ClientRow[] {
  const inPeriod = new Set(months);
  const lookup = clientLookup(ds);
  const map = new Map<string, { sales: number; cost: number; invoices: number }>();
  const get = (id: string) => {
    let t = map.get(id);
    if (!t) map.set(id, (t = { sales: 0, cost: 0, invoices: 0 }));
    return t;
  };
  for (const s of ds.sales) {
    if (!matchEntity(s, tab) || !inPeriod.has(s.month)) continue;
    const t = get(s.clientId || s.clientRaw);
    t.sales += s.amount;
    t.invoices++;
  }
  for (const e of ds.expenses) {
    if (!matchEntity(e, tab) || !inPeriod.has(e.month) || e.category !== "原価") continue;
    for (const a of allocateCost(e)) get(a.clientId).cost += a.amount;
  }
  return [...map].map(([clientId, t]) => {
    const c = lookup(clientId);
    const gross = t.sales - t.cost;
    return { clientId, name: c.name, color: c.color, ...t, gross, rate: rate(gross, t.sales) };
  });
}

/** 円グラフで色が重なったときの予備（見分けやすい順） */
const DISTINCT = [
  "#2563eb", "#16a34a", "#ea580c", "#9333ea", "#0891b2", "#db2777", "#65a30d", "#ca8a04", "#4f46e5", "#dc2626",
];

export type Slice = { key: string; name: string; value: number; color: string };

/**
 * 年ごとのクライアント別売上（円グラフを並べる用）。古い年から順に並べる。
 * 年が違っても同じクライアントは同じ色にする（全年の合計が多い順に色を決め、重なったら予備の色に置き換える）。
 */
export function yearlyClientShares(ds: Dataset, tab: EntityTab, periods: Period[], top = 8) {
  const years = periods.filter((p) => p.key.startsWith("fy")).reverse();
  const perYear = years.map((p) => ({
    period: p,
    rows: clientSummary(ds, tab, p.months).filter((c) => c.sales > 0).sort((a, b) => b.sales - a.sales),
  }));

  const overall = new Map<string, ClientRow & { sum: number }>();
  for (const { rows } of perYear)
    for (const c of rows) {
      const o = overall.get(c.clientId);
      if (o) o.sum += c.sales;
      else overall.set(c.clientId, { ...c, sum: c.sales });
    }
  const used = new Set<string>();
  const colorOf = new Map<string, string>();
  for (const c of [...overall.values()].sort((a, b) => b.sum - a.sum)) {
    let color = c.color.toLowerCase();
    if (used.has(color)) color = DISTINCT.find((d) => !used.has(d)) ?? color;
    used.add(color);
    colorOf.set(c.clientId, color);
  }

  return perYear.map(({ period, rows }) => {
    const slices: Slice[] = rows.slice(0, top).map((c) => ({
      key: c.clientId, name: c.name, value: c.sales, color: colorOf.get(c.clientId)!,
    }));
    const rest = rows.slice(top);
    if (rest.length) {
      slices.push({ key: "__others__", name: `その他（${rest.length}社）`, value: rest.reduce((s, c) => s + c.sales, 0), color: "#cbd5e1" });
    }
    // 売上がある最後の月（今年なら途中まで）
    const lastMonth = rows.length
      ? period.months.filter((m) => ds.sales.some((x) => x.month === m && matchEntity(x, tab))).at(-1)
      : undefined;
    const partial = lastMonth && lastMonth !== period.months.at(-1) ? lastMonth : undefined;
    return { key: period.key, label: period.label, partialUntil: partial, slices, colorOf };
  });
}

// ---------- 年別比較 ----------

export type YearData = {
  key: string;
  label: string;
  rows: MonthlyRow[];
  /** 売上・原価がある最後の月の位置（なければ -1）。これより後の月はまだ来ていない */
  lastIdx: number;
  /** 年の途中までしかないとき、その最後の月 */
  partialUntil?: string;
  total: Omit<MonthlyRow, "month">;
  /** 前年の同じ月（lastIdx まで）の合計。前年のデータがなければ null */
  lastYearSame: Omit<MonthlyRow, "month"> | null;
};

/** データのある年度ごとの月別集計。古い年から順に並べる */
export function yearlyComparison(ds: Dataset, tab: EntityTab, periods: Period[]): YearData[] {
  const years = periods.filter((p) => p.key.startsWith("fy")).reverse();
  const list = years.map((p) => {
    const rows = monthlySummary(ds, tab, p.months);
    const lastIdx = rows.findLastIndex((r) => r.sales !== 0 || r.cost !== 0);
    return { p, rows, lastIdx };
  });
  return list.map(({ p, rows, lastIdx }, i) => {
    const prev = list[i - 1];
    const upTo = lastIdx < 0 ? rows.length - 1 : lastIdx;
    const prevRows = prev?.rows.slice(0, upTo + 1);
    return {
      key: p.key,
      label: p.label,
      rows,
      lastIdx,
      partialUntil: lastIdx >= 0 && lastIdx < rows.length - 1 ? rows[lastIdx].month : undefined,
      total: totalOf(rows),
      lastYearSame: prevRows && prev.lastIdx >= 0 ? totalOf(prevRows) : null,
    };
  });
}

// ---------- クライアント詳細 ----------

/**
 * 案件名から請求月の表記（例：「2026年11月」「（2026年10月）」）を外す。
 * freee の件名には月が付くので、外さないと同じ案件が月ごとに別の案件として数えられる。
 */
export function projectKey(project: string): string {
  const key = project
    .normalize("NFKC")
    .replace(/[(（]?\s*\d{4}\s*年\s*\d{1,2}\s*月(分)?\s*[)）]?/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return key || "（案件名なし）";
}

export function projectBreakdown(ds: Dataset, tab: EntityTab, months: string[], clientId: string) {
  const inPeriod = new Set(months);
  const map = new Map<string, { sales: number; invoices: number; lastMonth: string }>();
  for (const s of ds.sales) {
    if (!matchEntity(s, tab) || !inPeriod.has(s.month) || s.clientId !== clientId) continue;
    const key = projectKey(s.project);
    const t = map.get(key) ?? { sales: 0, invoices: 0, lastMonth: "" };
    t.sales += s.amount;
    t.invoices++;
    if (s.month > t.lastMonth) t.lastMonth = s.month;
    map.set(key, t);
  }
  return [...map].map(([project, t]) => ({ project, ...t })).sort((a, b) => b.sales - a.sales);
}

export function invoicesOf(ds: Dataset, tab: EntityTab, months: string[], clientId: string): SaleRecord[] {
  const inPeriod = new Set(months);
  return ds.sales
    .filter((s) => matchEntity(s, tab) && inPeriod.has(s.month) && s.clientId === clientId)
    .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.invoiceNo.localeCompare(a.invoiceNo));
}

// ---------- 表示 ----------

export const yen = (n: number) => `${n < 0 ? "-" : ""}¥${Math.abs(Math.round(n)).toLocaleString("ja-JP")}`;
export const percent = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(1)}%`);
export const man = (n: number) => `${Math.round(n / 10000).toLocaleString("ja-JP")}万`;
