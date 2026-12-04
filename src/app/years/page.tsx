import Link from "next/link";
import { Suspense } from "react";
import { YearCompareChart } from "@/components/charts";
import { Card, PageSkeleton, Shell } from "@/components/Shell";
import { monthLabel, percent, yearlyComparison, yen, type YearData } from "@/lib/aggregate";
import { hrefWith, loadView, type SearchParams } from "@/lib/view";

export default function YearsPage({ searchParams }: PageProps<"/years">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Years searchParams={searchParams as Promise<SearchParams>} />
    </Suspense>
  );
}

const METRICS = [
  { key: "sales", label: "売上" },
  { key: "gross", label: "粗利" },
] as const;
type Metric = (typeof METRICS)[number]["key"];

/** 新しい年ほど濃い色（古い年は薄く） */
const YEAR_COLORS = ["#cbd5e1", "#94a3b8", "#93c5fd", "#2563eb"];
const yearColor = (i: number, n: number) => YEAR_COLORS[Math.max(0, YEAR_COLORS.length - n + i)];

const tabClass = (active: boolean) =>
  `rounded-md px-4 py-1.5 ${active ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`;

function Diff({ now, before }: { now: number; before: number | null | undefined }) {
  if (before == null || before === 0) return <span className="text-slate-400">—</span>;
  const r = (now - before) / Math.abs(before);
  return (
    <span className={r >= 0 ? "text-emerald-600" : "text-rose-600"}>
      {r >= 0 ? "+" : ""}
      {(r * 100).toFixed(1)}%
    </span>
  );
}

/** 増減の金額。プラスに「+」を付け、色で増減を示す */
function signed(n: number) {
  return <span className={n >= 0 ? "text-emerald-600" : "text-rose-600"}>{n > 0 ? "+" : ""}{yen(n)}</span>;
}

const yearName = (y: YearData) => (y.partialUntil ? `${y.label}（${Number(y.partialUntil.slice(5))}月まで）` : y.label);

async function Years({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const view = await loadView(searchParams);
  const { ds, entity, params } = view;
  const metric: Metric = params.metric === "gross" ? "gross" : "sales";
  const metricLabel = METRICS.find((m) => m.key === metric)!.label;
  const years = yearlyComparison(ds, entity, view.periods);

  if (years.length === 0) {
    return (
      <Shell view={view} path="/years" active="/years" title="年別比較" hidePeriod>
        <Card>
          <p className="py-10 text-center text-sm text-slate-500">売上はまだありません</p>
        </Card>
      </Shell>
    );
  }

  const monthLabels = years[0].rows.map((r) => `${Number(r.month.slice(5))}月`);
  const value = (y: YearData, i: number) => y.rows[i][metric];
  const series = (cumulative: boolean) =>
    years.map((y, yi) => ({
      key: y.key,
      label: yearName(y),
      color: yearColor(yi, years.length),
      values: y.rows.map((_, i) => {
        if (i > y.lastIdx) return null;
        return cumulative ? y.rows.slice(0, i + 1).reduce((s, r) => s + r[metric], 0) : value(y, i);
      }),
    }));
  const latest = years.at(-1)!;
  const prev = years.at(-2);

  return (
    <Shell view={view} path="/years" active="/years" title="年別比較" hidePeriod>
      <Card title="年ごとの合計" note={view.taxLabel}>
        <div className="-mx-4 overflow-x-auto sm:-mx-5">
          <table className="tabular w-full min-w-[640px] whitespace-nowrap text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium">年</th>
                <th className="px-3 py-2 text-right font-medium">売上</th>
                <th className="px-3 py-2 text-right font-medium">前年比</th>
                <th className="px-3 py-2 text-right font-medium">原価</th>
                <th className="px-3 py-2 text-right font-medium">粗利</th>
                <th className="px-3 py-2 text-right font-medium">前年比</th>
                <th className="px-3 py-2 text-right font-medium">粗利率</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...years].reverse().map((y) => (
                <tr key={y.key}>
                  <td className="px-3 py-2.5 font-medium">{yearName(y)}</td>
                  <td className="px-3 py-2.5 text-right">{yen(y.total.sales)}</td>
                  <td className="px-3 py-2.5 text-right"><Diff now={y.total.sales} before={y.lastYearSame?.sales} /></td>
                  <td className="px-3 py-2.5 text-right text-slate-600">{yen(y.total.cost)}</td>
                  <td className="px-3 py-2.5 text-right">{yen(y.total.gross)}</td>
                  <td className="px-3 py-2.5 text-right"><Diff now={y.total.gross} before={y.lastYearSame?.gross} /></td>
                  <td className="px-3 py-2.5 text-right">{percent(y.total.rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {latest.partialUntil && latest.lastYearSame && (
          <p className="mt-3 text-xs text-slate-500">
            {latest.label}の前年比は、{monthLabel(latest.rows[0].month)}〜{monthLabel(latest.partialUntil)} を前年の同じ月と比べています。
          </p>
        )}
      </Card>

      <nav className="inline-flex rounded-lg bg-slate-100 p-1 text-sm" aria-label="比べる金額">
        {METRICS.map((m) => (
          <Link
            key={m.key}
            href={hrefWith("/years", params, { metric: m.key === "sales" ? undefined : m.key })}
            className={tabClass(metric === m.key)}
            aria-current={metric === m.key ? "true" : undefined}
          >
            {m.label}で比べる
          </Link>
        ))}
      </nav>

      <Card title={`月別の${metricLabel}（年ごと）`} note={view.taxLabel}>
        <YearCompareChart monthLabels={monthLabels} series={series(false)} kind="bar" />
      </Card>

      <Card title={`累計${metricLabel}（年ごと）`} note={`${view.taxLabel}・年の初めから足し上げ`}>
        <YearCompareChart monthLabels={monthLabels} series={series(true)} kind="line" />
      </Card>

      <Card title={`月別の${metricLabel}の表`} note={view.taxLabel}>
        <div className="-mx-4 overflow-x-auto sm:-mx-5">
          <table className="tabular w-full min-w-[560px] whitespace-nowrap text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium">月</th>
                {years.map((y) => (
                  <th key={y.key} className="px-3 py-2 text-right font-medium">{y.label}</th>
                ))}
                {prev && <th className="px-3 py-2 text-right font-medium">増減</th>}
                {prev && <th className="px-3 py-2 text-right font-medium">前年比</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthLabels.map((m, i) => {
                const done = i <= latest.lastIdx;
                return (
                  <tr key={m} className={done ? undefined : "text-slate-400"}>
                    <td className="px-3 py-1.5">{m}</td>
                    {years.map((y) => (
                      <td key={y.key} className="px-3 py-1.5 text-right">{i <= y.lastIdx ? yen(value(y, i)) : "—"}</td>
                    ))}
                    {prev && (
                      <td className="px-3 py-1.5 text-right">
                        {done ? signed(value(latest, i) - value(prev, i)) : "—"}
                      </td>
                    )}
                    {prev && (
                      <td className="px-3 py-1.5 text-right">
                        {done ? <Diff now={value(latest, i)} before={value(prev, i)} /> : "—"}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-slate-200 font-semibold">
              <tr>
                <td className="px-3 py-2">合計</td>
                {years.map((y) => (
                  <td key={y.key} className="px-3 py-2 text-right">{yen(y.total[metric])}</td>
                ))}
                {prev && latest.lastYearSame && (
                  <>
                    <td className="px-3 py-2 text-right">{signed(latest.total[metric] - latest.lastYearSame[metric])}</td>
                    <td className="px-3 py-2 text-right">
                      <Diff now={latest.total[metric]} before={latest.lastYearSame[metric]} />
                    </td>
                  </>
                )}
              </tr>
            </tfoot>
          </table>
        </div>
        {prev && latest.partialUntil && (
          <p className="mt-3 text-xs text-slate-500">合計行の増減・前年比は、前年の同じ月までの合計と比べています。</p>
        )}
      </Card>
    </Shell>
  );
}
