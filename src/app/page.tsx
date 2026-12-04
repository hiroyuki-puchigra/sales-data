import { Suspense } from "react";
import { CumulativeChart, MonthlyChart } from "@/components/charts";
import { Card, PageSkeleton, Shell } from "@/components/Shell";
import { type MonthlyRow, kpi, monthLabel, monthlySummary, percent, totalOf, yen } from "@/lib/aggregate";
import { loadView, type SearchParams } from "@/lib/view";

export default function DashboardPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard searchParams={searchParams as Promise<SearchParams>} />
    </Suspense>
  );
}

function Change({ now, before }: { now: number; before: number | undefined }) {
  if (before === undefined) return <span className="text-slate-400">全期間のため比較なし</span>;
  if (before === 0) return <span className="text-slate-400">前年同期 データなし</span>;
  const r = (now - before) / Math.abs(before);
  const up = r >= 0;
  return (
    <span className={up ? "text-emerald-600" : "text-rose-600"}>
      前年同期比 {up ? "+" : ""}
      {(r * 100).toFixed(1)}%
    </span>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="tabular mt-1 text-xl font-bold text-slate-900 sm:text-2xl">{value}</p>
      <p className="mt-1 text-xs">{sub}</p>
    </div>
  );
}

/** グラフの下に置く、月ごとの金額の表 */
function MonthlyTable({
  rows, total, showCommon,
}: {
  rows: MonthlyRow[];
  total: Omit<MonthlyRow, "month">;
  showCommon: boolean;
}) {
  const cols: { label: string; value: (r: Omit<MonthlyRow, "month">) => string }[] = [
    { label: "売上", value: (r) => yen(r.sales) },
    { label: "原価", value: (r) => yen(r.cost) },
    { label: "粗利", value: (r) => yen(r.gross) },
    { label: "粗利率", value: (r) => percent(r.rate) },
    ...(showCommon
      ? [
          { label: "共通費", value: (r: Omit<MonthlyRow, "month">) => yen(r.common) },
          { label: "粗利−共通費", value: (r: Omit<MonthlyRow, "month">) => yen(r.operating) },
        ]
      : []),
  ];
  return (
    <div className="-mx-4 mt-4 overflow-x-auto sm:-mx-5">
      <table className="tabular w-full min-w-[560px] text-sm">
        <thead className="border-b border-slate-200 text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 text-left font-medium">月</th>
            {cols.map((c) => (
              <th key={c.label} className="whitespace-nowrap px-3 py-2 text-right font-medium">{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.month} className={r.sales === 0 && r.cost === 0 ? "text-slate-400" : undefined}>
              <td className="whitespace-nowrap px-3 py-1.5">{monthLabel(r.month)}</td>
              {cols.map((c) => (
                <td key={c.label} className="whitespace-nowrap px-3 py-1.5 text-right">{c.value(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-slate-200 font-semibold">
          <tr>
            <td className="px-3 py-2">合計</td>
            {cols.map((c) => (
              <td key={c.label} className="whitespace-nowrap px-3 py-2 text-right">{c.value(total)}</td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const view = await loadView(searchParams);
  const { ds, entity, period } = view;
  const k = kpi(ds, entity, period);
  const monthly = monthlySummary(ds, entity, period.months);
  const total = totalOf(monthly);
  const noCostYet = total.cost === 0;

  return (
    <Shell view={view} path="/" active="/" title="ダッシュボード">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`売上（${period.label}）`} value={yen(k.current.sales)}
          sub={<Change now={k.current.sales} before={k.lastYear?.sales} />} />
        <Kpi label={`粗利（${period.label}）`} value={yen(k.current.gross)}
          sub={<Change now={k.current.gross} before={k.lastYear?.gross} />} />
        <Kpi label={`粗利率（${period.label}）`} value={percent(k.current.rate)}
          sub={<span className="text-slate-500">{k.lastYear ? `前年同期 ${percent(k.lastYear.rate)}` : "全期間のため比較なし"}</span>} />
        <Kpi label="未振り分けの経費" value={`${k.unassignedExpenses.toLocaleString("ja-JP")}件`}
          sub={<span className="text-slate-500">未分類・要確認</span>} />
      </div>
      {k.lastYear && (
        <p className="-mt-3 text-xs text-slate-500">
          前年同期は {monthLabel(k.compareFrom)}〜{monthLabel(k.compareTo)} を前年の同じ月と比べています（{view.taxLabel}）
        </p>
      )}

      {noCostYet && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          原価として振り分けた経費がまだないため、原価は0、粗利は売上と同じになっています（経費の振り分けは Phase 4 で作ります）。
        </p>
      )}

      <Card title="月別の売上・原価・粗利率" note={`${period.label}・${view.taxLabel}`}>
        <dl className="tabular mb-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-slate-500">売上</dt><dd className="font-semibold">{yen(total.sales)}</dd></div>
          <div><dt className="text-xs text-slate-500">原価</dt><dd className="font-semibold">{yen(total.cost)}</dd></div>
          <div><dt className="text-xs text-slate-500">粗利</dt><dd className="font-semibold">{yen(total.gross)}</dd></div>
          <div><dt className="text-xs text-slate-500">粗利率</dt><dd className="font-semibold">{percent(total.rate)}</dd></div>
          {entity === "all" && (
            <>
              <div><dt className="text-xs text-slate-500">共通費</dt><dd className="font-semibold">{yen(total.common)}</dd></div>
              <div>
                <dt className="text-xs text-slate-500">営業利益の目安（粗利−共通費）</dt>
                <dd className="font-semibold">{yen(total.operating)}</dd>
              </div>
            </>
          )}
        </dl>
        <MonthlyChart data={monthly} />
        <MonthlyTable rows={monthly} total={total} showCommon={entity === "all"} />
      </Card>

      <Card title="累計売上高・累計粗利益" note={`${period.label}・${view.taxLabel}`}>
        <CumulativeChart data={monthly} />
      </Card>
    </Shell>
  );
}
